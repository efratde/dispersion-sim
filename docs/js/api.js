/* =============================================================================
 * api.js — Client-side "API". No backend: every method resolves synthetic data
 * computed live in the browser from synthetic.js + dispersion.js. The method
 * names and return shapes match the original fetch-based client exactly, so the
 * rest of the frontend is unchanged — only the data source moved from a server
 * to in-browser math. This is what makes the demo deployable as a static page.
 * ===========================================================================*/
const SY = window.SYNTH;

// 16-point compass label from a meteorological degree.
function _compass(deg) {
  const d = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
  return d[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

// Per-chemical first-aid / health note for the response protocol.
const HEALTH_NOTES = {
  so2: 'Respiratory irritant. Move upwind to fresh air; aggravates asthma. Seek air if breathing is difficult.',
  h2s: 'Toxic at high concentration; rotten-egg odor fades with exposure. Evacuate low-lying areas immediately.',
  cl2: 'Strong respiratory and eye irritant. Shelter indoors and seal gaps; do not approach the release.',
  nh3: 'Pungent irritant to eyes and airways. Move crosswind to fresh air; flush eyes and skin with water.',
  br2: 'Corrosive, dense vapor that pools in low areas. Move to higher ground upwind; avoid basements.',
};

// Raw scenario (engine inputs) with source coordinates attached.
function _rawScenario(id) {
  const s = SY.SCENARIOS.find(x => x.id === id);
  if (!s) return null;
  const fac = SY.FACILITIES[s.facility] || SY.CENTER;
  return Object.assign({}, s, { source_lat: fac.lat, source_lon: fac.lon });
}

// Frontend-facing scenario shape (dropdown + scenario info panel).
function _apiScenario(s) {
  const fac = SY.FACILITIES[s.facility] || {};
  return {
    id: s.id, name: s.name, severity: s.severity,
    source_lat: fac.lat, source_lon: fac.lon,
    facility: fac.name || s.facility,
    duration_hours: s.duration_h,
    description: s.description,
    chemicals: s.chemicals.map(id => (SY.CHEMICALS[id] || {}).code || id),
  };
}

// Resolve the weather context for a run from the request params.
function _resolveWeather(params) {
  if (params && params.weather_scenario && params.weather_scenario !== 'custom') {
    const w = SY.WEATHER.find(x => x.id === params.weather_scenario);
    if (w) return w;
  }
  if (params && (params.wind_speed_ms || params.wind_dir_deg != null || params.stability_class)) {
    return {
      id: 'custom', label: 'Custom conditions',
      ws: params.wind_speed_ms || 3.0,
      wd: params.wind_dir_deg != null ? params.wind_dir_deg : 270.0,
      stability: params.stability_class || 'D',
      blh: 800, temp: 20, hazard: 'unknown', description: 'Custom user-defined conditions',
      rose8: [0.1,0.15,0.15,0.13,0.12,0.12,0.13,0.10],
      stabilityDist: { A: 0, B: 0.1, C: 0.2, D: 0.4, E: 0.2, F: 0.1 },
      ws_p50: params.wind_speed_ms || 3.0,
    };
  }
  return SY.WEATHER[0];
}

const API = {
  _lastResult: null, _lastWeather: null, _lastScenario: null,

  // --- status ---------------------------------------------------------------
  status() {
    return Promise.resolve({
      climatology_loaded: true,
      precompute: { running: false, completed: 0, total: 0 },
      cache_size: 0,
      chemicals: Object.keys(SY.CHEMICALS).length,
      scenarios: SY.SCENARIOS.length,
      locations: SY.SETTLEMENTS.length,
    });
  },

  // --- scenarios ------------------------------------------------------------
  listScenarios() { return Promise.resolve({ scenarios: SY.SCENARIOS.map(_apiScenario) }); },
  getScenario(id) { const s = SY.SCENARIOS.find(x => x.id === id); return Promise.resolve(s ? _apiScenario(s) : null); },

  runScenario(id, params) {
    const scenario = _rawScenario(id);
    if (!scenario) return Promise.reject(new Error(`Unknown scenario: ${id}`));
    const weather = _resolveWeather(params);
    const out = Dispersion.run(scenario, weather, {
      resolution_m: (params && params.resolution_m) || 1000,
    });

    const result = {
      scenario_id: id,
      mode: (params && params.mode) || 'planning',
      chemicals_modeled: out.chemicals_modeled,
      computation_time_s: out.computation_time_s,
      snapshot_count: out.snapshot_count,
      snapshot_times: out.snapshot_times,
      strike_time: out.strike_time,
      contour_snapshots: out.contour_snapshots,
      location_exposures: out.location_exposures,
      location_timeseries: out.location_timeseries,
      wind_summary: {
        data_strategy: (params && params.mode === 'validation') ? 'constant (synthetic)' : 'synthetic climatology',
        station_count: SY.STATIONS.length,
        predominant_stability: weather.stability,
        blh_mean_m: Math.round(weather.blh),
        default_ws: weather.ws,
        default_wd: weather.wd,
        wind_timeseries: out.wind_timeseries,
      },
    };
    this._lastResult = result; this._lastWeather = weather; this._lastScenario = scenario;
    return Promise.resolve(result);
  },

  // --- chemicals ------------------------------------------------------------
  listChemicals() { return Promise.resolve({ chemicals: SY.list.chemicals() }); },
  getChemical(id) { return Promise.resolve(SY.CHEMICALS[id] || null); },

  // --- locations ------------------------------------------------------------
  listLocations() { return Promise.resolve({ locations: SY.SETTLEMENTS.map(s => Object.assign({}, s)) }); },

  // --- exposure -------------------------------------------------------------
  listExposures(scenarioId) {
    return Promise.resolve({ exposures: this._lastResult ? this._lastResult.location_exposures : {} });
  },

  // --- monitoring (synthetic sensor network) --------------------------------
  listMonitoringStations() {
    return Promise.resolve({
      stations: SY.STATIONS.map(s => Object.assign({}, s, { channels: SY.MONITORED_PARAMS })),
    });
  },

  latestReadings() {
    const now = new Date().toISOString();
    const r = (b, s) => Math.round((b + Math.random() * s) * 10) / 10;
    const readings = SY.STATIONS.map(s => ({
      station_id: s.station_id,
      time: now,
      values: { SO2: r(2, 6), H2S: r(0.5, 3), NH3: r(3, 8), PM10: r(12, 28), 'PM2.5': r(4, 14) },
    }));
    return Promise.resolve({ readings });
  },

  monitoringHistory(station, parameter) {
    const now = Date.now();
    const base = parameter === 'H2S' ? 2.0 : parameter === 'NH3' ? 5.0 : parameter === 'SO2' ? 4.0 : 6.0;
    const readings = [];
    for (let i = 47; i >= 0; i--) {
      const t = new Date(now - i * 1800 * 1000);          // every 30 min over the last 24 h
      const diurnal = 1 + 0.5 * Math.sin((i / 48) * 2 * Math.PI * 2);
      const v = Math.max(0.1, base * diurnal * (0.6 + Math.random() * 0.8));
      readings.push({ time: t.toISOString(), value: Math.round(v * 10) / 10 });
    }
    return Promise.resolve({ readings });
  },

  // --- climatology ----------------------------------------------------------
  getClimatologyContext(month, hour, timePreset, weatherScenario) {
    let w = weatherScenario ? SY.WEATHER.find(x => x.id === weatherScenario) : null;
    if (!w) w = SY.WEATHER[0];
    return Promise.resolve({
      available: true,
      weather_scenario: { hazard: w.hazard, description: w.description, hazard_reason: w.description },
      wind_direction: { rose_8: w.rose8, prevailing_deg: w.wd },
      wind_speed: { p50: w.ws_p50 },
      stability: Object.assign({ predominant: w.stability }, w.stabilityDist),
      blh: { mean: w.blh, p10: Math.round(w.blh * 0.6), p90: Math.round(w.blh * 1.6) },
      temperature_C: { mean: w.temp },
      summary: w.description,
    });
  },

  getClimatologyPresets() {
    return Promise.resolve({ presets: SY.WEATHER.map(w => ({ id: w.id, label: w.label })) });
  },

  // --- emergency-response protocol (derived from the last run) --------------
  getProtocol(scenarioId, params) {
    const result = this._lastResult;
    const scenario = this._lastScenario || _rawScenario(scenarioId) || {};
    const weather = this._lastWeather || SY.WEATHER[0];
    const fac = SY.FACILITIES[scenario.facility] || {};
    const exps = result ? result.location_exposures : {};

    const byAction = a => Object.entries(exps)
      .filter(([, e]) => e.recommended_action === a)
      .map(([name, e]) => ({
        name, population: e.population || 0,
        first_arrival_min: e.first_arrival_min != null ? e.first_arrival_min : 0,
      }))
      .sort((x, y) => x.first_arrival_min - y.first_arrival_min);

    const evac = byAction('evacuate'), shelter = byAction('shelter_in_place'), monitor = byAction('monitor');
    const sumPop = arr => arr.reduce((a, b) => a + (b.population || 0), 0);

    const chems = (scenario.chemicals || []).map(cid => {
      const c = SY.CHEMICALS[cid];
      return c ? { name: c.name, id: c.code, health_notes: HEALTH_NOTES[cid] || 'Follow shelter/evacuation guidance by exposure tier.' } : null;
    }).filter(Boolean);

    return Promise.resolve({
      scenario: { name: scenario.name || '', facility: fac.name || scenario.facility || '', severity: scenario.severity || '' },
      conditions: {
        wind_from: _compass(weather.wd),
        wind_speed_ms: weather.ws,
        plume_direction: _compass((weather.wd + 180) % 360),
      },
      summary: {
        evacuate_population: sumPop(evac), evacuate_count: evac.length,
        shelter_population: sumPop(shelter), shelter_count: shelter.length,
        monitor_population: sumPop(monitor), monitor_count: monitor.length,
      },
      general_instructions: {
        immediate: [
          'Activate the local emergency alert and notify affected settlements.',
          'Establish an inner cordon around the release point; keep responders upwind.',
          'Direct traffic away from the predicted plume corridor.',
        ],
        shelter_in_place: [
          'Go indoors, close all windows and doors, and shut off ventilation and air conditioning.',
          'Seal gaps around doors and windows with damp towels.',
          'Tune to local emergency broadcasts and await the all-clear.',
        ],
      },
      actions: { evacuate: evac, shelter_in_place: shelter },
      chemical_guidance: chems,
      all_clear_criteria: [
        'Monitored concentrations fall below ERPG-1 at all fenceline stations.',
        'No further release confirmed at the source for 30 minutes.',
        'Wind and stability conditions verified to be dispersing the plume away from population.',
      ],
    });
  },
};
