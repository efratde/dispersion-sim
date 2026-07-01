/* =============================================================================
 * dispersion.js — In-browser Gaussian-plume atmospheric dispersion engine.
 *
 * Standard public-domain science, computed live from the synthetic inputs in
 * synthetic.js. A finite "slug" Gaussian plume: a ground-level continuous
 * release advected downwind, with Briggs (1973) rural dispersion coefficients,
 * Pasquill–Gifford stability classes, mixing-height capping, and a simple
 * dense-gas modifier. The SAME concentration function feeds both the gridded
 * contour extraction (via d3-contour marching squares) and the point sampling
 * used for settlement exposure — so the map polygons and the per-town numbers
 * are always mutually consistent.
 * ===========================================================================*/
(function (global) {
  'use strict';

  const S = global.SYNTH;
  const MOLAR_VOLUME_L = 24.45;        // L/mol at 25°C, 1 atm
  const DEG_LAT_M = 110540;            // metres per degree latitude
  const DEG_LON_M = 111320;            // metres per degree longitude at equator

  // ---- math helpers ---------------------------------------------------------
  function erf(x) {
    const s = x < 0 ? -1 : 1; x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t
              - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function ppmToUgm3(ppm, molarMass) { return ppm * molarMass * 1000 / MOLAR_VOLUME_L; }

  function fmtPpm(p) {
    if (p >= 10) return String(Math.round(p));
    if (p >= 1) return (Math.round(p * 10) / 10).toString().replace(/\.0$/, '');
    return (Math.round(p * 1000) / 1000).toString();
  }

  // ---- Briggs (1973) rural / open-country dispersion coefficients -----------
  // x in metres downwind; returns {sy, sz} in metres.
  function briggsSigma(stab, x) {
    if (x <= 0) return { sy: 0.1, sz: 0.1 };
    const fy = Math.pow(1 + 0.0001 * x, -0.5);
    let sy, sz;
    switch (stab) {
      case 'A': sy = 0.22 * x * fy; sz = 0.20 * x; break;
      case 'B': sy = 0.16 * x * fy; sz = 0.12 * x; break;
      case 'C': sy = 0.11 * x * fy; sz = 0.08 * x * Math.pow(1 + 0.0002 * x, -0.5); break;
      case 'D': sy = 0.08 * x * fy; sz = 0.06 * x * Math.pow(1 + 0.0015 * x, -0.5); break;
      case 'E': sy = 0.06 * x * fy; sz = 0.03 * x * Math.pow(1 + 0.0003 * x, -1); break;
      case 'F': sy = 0.04 * x * fy; sz = 0.016 * x * Math.pow(1 + 0.0003 * x, -1); break;
      default:  sy = 0.08 * x * fy; sz = 0.06 * x * Math.pow(1 + 0.0015 * x, -0.5);
    }
    return { sy: Math.max(sy, 1), sz: Math.max(sz, 1) };
  }

  const SQRT_2PI = Math.sqrt(2 * Math.PI);

  // ---- core concentration function (µg/m³) ----------------------------------
  // x = downwind distance (m), y = crosswind distance (m). P = plume params.
  // Identical math is used by the grid and by point sampling.
  function concAtMeters(x, y, P) {
    if (x <= 0 || x < P.xTrail - 4 * P.sigX || x > P.xLead + 4 * P.sigX) return 0;
    let { sy, sz } = briggsSigma(P.stability, x);
    if (P.dense) { sy *= 1.45; sz *= 0.72; }   // dense gas: ground-hugging, wider

    // crosswind Gaussian
    const cross = Math.exp(-(y * y) / (2 * sy * sy));
    if (cross < 1e-6) return 0;

    // vertical: ground-level Gaussian with reflection, capped at mixing height
    let vfac;
    if (sz < 0.8 * P.blh) vfac = 1 / (Math.PI * sz);           // Q/(π u σy σz)
    else vfac = 1 / (SQRT_2PI * P.blh);                         // Q/(√2π u σy H)

    // longitudinal envelope of the travelling slug (smooth leading/trailing edge)
    const sx = Math.max(P.sigX, sy);
    const envLead = 0.5 * (1 - erf((x - P.xLead) / (1.41421356 * sx)));
    const envTrail = 0.5 * (1 + erf((x - P.xTrail) / (1.41421356 * sx)));
    const env = envLead * envTrail;
    if (env < 1e-4) return 0;

    // C [g/m³] = Q / (u σy) · vfac · cross · env ; ×1e6 → µg/m³
    return 1e6 * P.Q * vfac * cross * env / (P.u * sy);
  }

  // Build per-(chemical, time) plume parameters.
  function makePlumeParams(chem, weather, Qkg_s, tSec, durationSec) {
    const u = Math.max(weather.ws, 0.5);
    const xLead = u * tSec;                          // leading edge travels at u
    const xTrail = u * Math.max(0, tSec - durationSec);
    return {
      Q: Qkg_s * 1000,                               // g/s
      u, blh: weather.blh, stability: weather.stability,
      dense: !!chem.denseGas,
      xLead, xTrail,
      sigX: briggsSigma(weather.stability, Math.max(xLead, 100)).sy,
    };
  }

  // ---- geometry: lat/lon → along/cross-wind metres --------------------------
  function makeGeom(source, weather) {
    const travelBearing = (weather.wd + 180) % 360;      // wind blows TOWARD this
    const th = travelBearing * Math.PI / 180;
    const sinT = Math.sin(th), cosT = Math.cos(th);
    const cosLat = Math.cos(source.lat * Math.PI / 180);
    return {
      toXY(lat, lon) {
        const dE = (lon - source.lon) * DEG_LON_M * cosLat;
        const dN = (lat - source.lat) * DEG_LAT_M;
        return {
          x: dE * sinT + dN * cosT,                  // downwind
          y: dE * cosT - dN * sinT,                  // crosswind
        };
      },
    };
  }

  // ---- contour tiers for a chemical (µg/m³ thresholds) ----------------------
  function chemTiers(chem) {
    const mm = chem.molarMass, p = chem.ppm;
    const detectPpm = Math.min(p.detect, p.erpg1 * 0.5);     // keep strictly < erpg1
    const tiers = [
      { key: 'detect', ugm3: ppmToUgm3(detectPpm, mm), color: '#5b9bd5', fill: 0.10,
        label: `Detectable (${chem.name})` },
      { key: 'erpg1', ugm3: ppmToUgm3(p.erpg1, mm), color: '#ffd700', fill: 0.18,
        label: `${chem.name} ERPG-1 (${fmtPpm(p.erpg1)} ppm)` },
      { key: 'erpg2', ugm3: ppmToUgm3(p.erpg2, mm), color: '#ff6600', fill: 0.26,
        label: `${chem.name} ERPG-2 (${fmtPpm(p.erpg2)} ppm)` },
      { key: 'erpg3', ugm3: ppmToUgm3(p.erpg3, mm), color: '#ff0033', fill: 0.34,
        label: `${chem.name} ERPG-3 (${fmtPpm(p.erpg3)} ppm)` },
    ];
    // enforce strictly increasing thresholds for d3.contours
    for (let i = 1; i < tiers.length; i++) {
      if (tiers[i].ugm3 <= tiers[i - 1].ugm3) tiers[i].ugm3 = tiers[i - 1].ugm3 * 1.5;
    }
    return tiers;
  }

  // ---- build the lat/lon grid ----------------------------------------------
  function makeGrid(resolution_m) {
    const D = S.DOMAIN;
    const latSpanM = (D.lat_max - D.lat_min) * DEG_LAT_M;
    const cosLat = Math.cos(((D.lat_min + D.lat_max) / 2) * Math.PI / 180);
    const lonSpanM = (D.lon_max - D.lon_min) * DEG_LON_M * cosLat;
    const nx = clamp(Math.round(lonSpanM / resolution_m), 40, 220);
    const ny = clamp(Math.round(latSpanM / resolution_m), 40, 220);
    const lons = new Float64Array(nx), lats = new Float64Array(ny);
    for (let i = 0; i < nx; i++) lons[i] = D.lon_min + (i / (nx - 1)) * (D.lon_max - D.lon_min);
    for (let j = 0; j < ny; j++) lats[j] = D.lat_min + (j / (ny - 1)) * (D.lat_max - D.lat_min);
    return { nx, ny, lons, lats, D };
  }

  function gridGeoTransform(grid) {
    const { nx, ny, D } = grid;
    return ([gx, gy]) => [
      D.lon_min + (gx / (nx - 1)) * (D.lon_max - D.lon_min),
      D.lat_min + (gy / (ny - 1)) * (D.lat_max - D.lat_min),
    ];
  }

  // ---- main entry -----------------------------------------------------------
  // scenario, weather objects from SYNTH; opts.resolution_m, opts.nSnaps.
  // Returns the data pieces api.js assembles into the result.
  function run(scenario, weather, opts) {
    const t0 = (global.performance && performance.now) ? performance.now() : 0;
    const resolution_m = (opts && opts.resolution_m) || 1000;
    const nSnaps = (opts && opts.nSnaps) || 16;

    const chems = scenario.chemicals.map(id => S.CHEMICALS[id]).filter(Boolean);
    const durationSec = scenario.duration_h * 3600;
    const source = { lat: scenario.source_lat, lon: scenario.source_lon };
    const Qper = (scenario.rate_kgs / Math.max(chems.length, 1));   // kg/s per chemical

    // time schedule: leading edge reaches ~40 km, clamped 30 min .. 2.5 h
    const tEnd = clamp(40000 / Math.max(weather.ws, 0.5), 1800, 9000);
    const dt = tEnd / (nSnaps - 1);

    const grid = makeGrid(resolution_m);
    const geomGrid = makeGeom(source, weather);
    const transform = gridGeoTransform(grid);
    const tiersByChem = {}; chems.forEach(c => { tiersByChem[c.id] = chemTiers(c); });

    // precompute along/cross-wind metres for every grid cell (constant in time)
    const X = new Float64Array(grid.nx * grid.ny), Y = new Float64Array(grid.nx * grid.ny);
    for (let j = 0; j < grid.ny; j++) {
      for (let i = 0; i < grid.nx; i++) {
        const xy = geomGrid.toXY(grid.lats[j], grid.lons[i]);
        X[j * grid.nx + i] = xy.x; Y[j * grid.nx + i] = xy.y;
      }
    }

    const strike = new Date();
    const snapshot_times = [];
    const contour_snapshots = [];
    // settlement timeseries: {name:{chemId:[per-snapshot µg/m³]}}
    const locTS = {};
    S.SETTLEMENTS.forEach(s => { locTS[s.name] = {}; chems.forEach(c => locTS[s.name][c.code] = []); });
    const settXY = S.SETTLEMENTS.map(s => geomGrid.toXY(s.lat, s.lon));

    const N = grid.nx * grid.ny;
    const field = new Float64Array(N);

    for (let k = 0; k < nSnaps; k++) {
      const tSec = k * dt;
      const snapTime = new Date(strike.getTime() + tSec * 1000).toISOString();
      snapshot_times.push(snapTime);
      const features = [];

      chems.forEach(chem => {
        const P = makePlumeParams(chem, weather, Qper, tSec, durationSec);

        // grid field for this chemical at this time
        for (let n = 0; n < N; n++) field[n] = concAtMeters(X[n], Y[n], P);

        // settlement point samples (same function → consistent with contours)
        S.SETTLEMENTS.forEach((s, si) => {
          locTS[s.name][chem.code].push(concAtMeters(settXY[si].x, settXY[si].y, P));
        });

        // contours via d3 marching squares
        const tiers = tiersByChem[chem.id];
        const thresholds = tiers.map(t => t.ugm3);
        let geoms;
        try {
          geoms = global.d3.contours().size([grid.nx, grid.ny]).thresholds(thresholds)(field);
        } catch (e) { geoms = []; }
        geoms.forEach(g => {
          if (!g.coordinates || g.coordinates.length === 0) return;
          const tier = tiers.find(t => Math.abs(t.ugm3 - g.value) < 1e-6) ||
                       tiers.reduce((a, b) => Math.abs(b.ugm3 - g.value) < Math.abs(a.ugm3 - g.value) ? b : a);
          const coordinates = g.coordinates.map(poly =>
            poly.map(ring => ring.map(transform)));
          features.push({
            type: 'Feature',
            properties: { color: tier.color, fill_opacity: tier.fill, label: tier.label },
            geometry: { type: 'MultiPolygon', coordinates },
          });
        });
      });

      contour_snapshots.push({ time: snapTime, geojson: { type: 'FeatureCollection', features } });
    }

    // ---- per-settlement exposure summary ------------------------------------
    const erpg2 = {}; chems.forEach(c => { erpg2[c.code] = chemTiers(c)[2].ugm3; });
    const detectU = {}; chems.forEach(c => { detectU[c.code] = chemTiers(c)[0].ugm3; });

    const location_exposures = {};
    S.SETTLEMENTS.forEach(s => {
      const chemEntry = {};
      let focMax = 0, firstArrivalIdx = -1, everExposed = false;
      for (let k = 0; k < nSnaps; k++) {
        let focInst = 0, anyConc = false;
        chems.forEach(c => {
          const conc = locTS[s.name][c.code][k];
          focInst += conc / erpg2[c.code];
          if (conc > detectU[c.code]) anyConc = true;
        });
        if (focInst > focMax) focMax = focInst;
        if (anyConc) { everExposed = true; if (firstArrivalIdx < 0) firstArrivalIdx = k; }
      }
      chems.forEach(c => {
        const arr = locTS[s.name][c.code];
        const peak = Math.max(0, ...arr);
        chemEntry[c.code] = {
          fraction_of_concern: peak / erpg2[c.code],
          peak_concentration_ugm3: peak,
          peak_time: arr.indexOf(peak) >= 0 ? snapshot_times[arr.indexOf(peak)] : null,
        };
      });
      let action = 'all_clear';
      if (focMax >= 1.0) action = 'evacuate';
      else if (focMax >= 0.5) action = 'shelter_in_place';
      else if (focMax >= 0.1) action = 'monitor';
      location_exposures[s.name] = {
        ever_exposed: everExposed,
        fraction_of_concern_max: focMax,
        recommended_action: action,
        first_arrival_min: firstArrivalIdx >= 0 ? Math.round((firstArrivalIdx * dt) / 60) : null,
        population: s.population, lat: s.lat, lon: s.lon, type: s.type,
        chemicals: chemEntry,
      };
    });

    // ---- per-snapshot wind timeseries (cosmetic jitter for the compass) -----
    const wind_timeseries = [];
    for (let k = 0; k < nSnaps; k++) {
      const j1 = Math.sin(k * 1.7) * 0.12, j2 = Math.cos(k * 1.3) * 12;
      wind_timeseries.push({
        ws: Math.round(Math.max(0.3, weather.ws * (1 + j1)) * 10) / 10,
        wd: ((weather.wd + j2) % 360 + 360) % 360,
        stability: weather.stability,
        blh: weather.blh,
      });
    }

    const computation_time_s = t0
      ? Math.round((((global.performance && performance.now) ? performance.now() : 0) - t0)) / 1000
      : 0;

    return {
      strike_time: strike.toISOString(),
      snapshot_times,
      snapshot_count: nSnaps,
      contour_snapshots,
      location_exposures,
      location_timeseries: locTS,
      wind_timeseries,
      chemicals_modeled: chems.map(c => c.name),
      computation_time_s,
    };
  }

  global.Dispersion = { run, briggsSigma, ppmToUgm3, concAtMeters, chemTiers };
})(typeof window !== 'undefined' ? window : globalThis);
