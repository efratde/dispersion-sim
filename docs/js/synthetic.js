/* =============================================================================
 * synthetic.js  —  Single source of truth for the demo's fictional world.
 *
 * This is a PORTFOLIO DEMONSTRATION app. Everything below is invented:
 * a fictional chemical park, fictional companies, fictional towns, and
 * randomized weather. No real facility, location, person, or measurement is
 * represented. The atmospheric-dispersion physics (Gaussian puff, Briggs
 * sigmas, Pasquill–Gifford stability) is standard public-domain science and is
 * computed live in the browser from the synthetic inputs defined here.
 * ===========================================================================*/
(function (global) {
  'use strict';

  // ---- World anchor: a generic high-plains location (no real facility) ------
  const CENTER = { lat: 38.95, lon: -101.20 };
  const DOMAIN = { lat_min: 38.40, lat_max: 39.50, lon_min: -101.90, lon_max: -100.50 };

  // ---- Chemicals -------------------------------------------------------------
  // Public chemistry only. ERPG tiers (ppm) are illustrative round numbers for
  // the demo's tiering, not regulatory values. density = ratio to air.
  const CHEMICALS = {
    so2: {
      id: 'so2', code: 'SO2', name: 'Sulfur Dioxide', formula: 'SO₂', color: '#d98c2b',
      molarMass: 64.07, density: 2.26,
      ppm: { detect: 0.30, erpg1: 0.30, erpg2: 3.0, erpg3: 25.0 },
    },
    h2s: {
      id: 'h2s', code: 'H2S', name: 'Hydrogen Sulfide', formula: 'H₂S', color: '#b7a93f',
      molarMass: 34.08, density: 1.19,
      ppm: { detect: 0.05, erpg1: 0.10, erpg2: 30.0, erpg3: 100.0 },
    },
    cl2: {
      id: 'cl2', code: 'Cl2', name: 'Chlorine', formula: 'Cl₂', color: '#5fae5f',
      molarMass: 70.90, density: 2.45,
      ppm: { detect: 0.20, erpg1: 1.0, erpg2: 3.0, erpg3: 20.0 },
    },
    nh3: {
      id: 'nh3', code: 'NH3', name: 'Ammonia', formula: 'NH₃', color: '#4f9fd0',
      molarMass: 17.03, density: 0.59,
      ppm: { detect: 5.0, erpg1: 25.0, erpg2: 150.0, erpg3: 750.0 },
    },
    br2: {
      id: 'br2', code: 'Br2', name: 'Bromine', formula: 'Br₂', color: '#9b3b2e',
      molarMass: 159.81, density: 5.51, denseGas: true,
      ppm: { detect: 0.05, erpg1: 0.10, erpg2: 0.50, erpg3: 5.0 },
    },
  };

  // ---- Facilities (fictional companies inside the park) ---------------------
  // A compact industrial cluster (~0.5 km spread) so that, from the towns 6-20 km
  // out, every unit shares essentially the same release geometry.
  const FACILITIES = {
    verdura:  { key: 'verdura',  name: 'Verdura Agrochem',  lat: 38.954, lon: -101.206 },
    haltech:  { key: 'haltech',  name: 'Haltech Halides',   lat: 38.948, lon: -101.195 },
    apex:     { key: 'apex',     name: 'Apex Gases',        lat: 38.953, lon: -101.193 },
    power:    { key: 'power',    name: 'Brackmoor Power',   lat: 38.946, lon: -101.207 },
    rail:     { key: 'rail',     name: 'Central Rail Terminal', lat: 38.951, lon: -101.210 },
    multiple: { key: 'multiple', name: 'Brackmoor Chemical Park (multi-source)', lat: 38.950, lon: -101.200 },
  };

  // ---- Scenarios (fictional industrial-accident release events) -------------
  // rate_kgs = release rate; duration_h = emission duration.
  const SCENARIOS = [
    {
      id: 'verdura_warehouse_fire', name: 'Verdura warehouse fire',
      facility: 'verdura', chemicals: ['so2', 'nh3'],
      rate_kgs: 8.0, duration_h: 3.0, type: 'fire', severity: 'high',
      description: 'Agrochemical storage warehouse fire releasing combustion gases.',
    },
    {
      id: 'haltech_bromine_breach', name: 'Haltech bromine tank breach',
      facility: 'haltech', chemicals: ['br2'],
      rate_kgs: 12.0, duration_h: 2.0, type: 'pool', severity: 'very_high',
      description: 'Bromine storage tank breach with evaporating liquid pool (dense gas).',
    },
    {
      id: 'apex_chlorine_release', name: 'Apex chlorine cylinder release',
      facility: 'apex', chemicals: ['cl2'],
      rate_kgs: 6.0, duration_h: 1.5, type: 'jet', severity: 'high',
      description: 'Pressurized chlorine release from a ruptured cylinder manifold.',
    },
    {
      id: 'power_so2_upset', name: 'Brackmoor Power SO₂ upset',
      facility: 'power', chemicals: ['so2'],
      rate_kgs: 4.0, duration_h: 4.0, type: 'stack', severity: 'moderate',
      description: 'Scrubber failure venting elevated sulfur dioxide from the stack.',
    },
    {
      id: 'rail_terminal_spill', name: 'Central Rail multi-car spill',
      facility: 'rail', chemicals: ['cl2', 'br2'],
      rate_kgs: 7.0, duration_h: 2.0, type: 'pool', severity: 'high',
      description: 'Derailment puncturing chlorine and bromine tank cars.',
    },
    {
      id: 'park_cascade', name: 'Park-wide cascade event',
      facility: 'multiple', chemicals: ['so2', 'h2s', 'cl2'],
      rate_kgs: 15.0, duration_h: 3.0, type: 'fire', severity: 'catastrophic',
      description: 'Cascading failure across multiple units releasing a mixed plume.',
    },
  ];

  // ---- Weather presets (fictional climatology contexts) ---------------------
  // wd = wind FROM direction (deg). ws m/s. stability Pasquill A-F. blh m.
  const WEATHER = [
    {
      id: 'summer_breeze', label: 'Summer afternoon breeze',
      wd: 200, ws: 4.5, stability: 'C', blh: 1200, temp: 30, hazard: 'low',
      description: 'Well-mixed convective afternoon; plumes disperse quickly.',
      rose8: [0.06, 0.07, 0.10, 0.22, 0.24, 0.16, 0.09, 0.06],
      stabilityDist: { A: 0.08, B: 0.20, C: 0.30, D: 0.30, E: 0.07, F: 0.05 },
      ws_p50: 4.2,
    },
    {
      id: 'winter_inversion', label: 'Winter night inversion',
      wd: 90, ws: 1.5, stability: 'F', blh: 90, temp: 6, hazard: 'very_high',
      description: 'Strong surface inversion traps releases near the ground.',
      rose8: [0.10, 0.24, 0.22, 0.12, 0.08, 0.08, 0.08, 0.08],
      stabilityDist: { A: 0.00, B: 0.02, C: 0.08, D: 0.28, E: 0.27, F: 0.35 },
      ws_p50: 1.6,
    },
    {
      id: 'convective_day', label: 'Daytime convective',
      wd: 180, ws: 3.5, stability: 'B', blh: 1600, temp: 26, hazard: 'low',
      description: 'Deep daytime mixing layer; rapid vertical dilution.',
      rose8: [0.07, 0.08, 0.11, 0.20, 0.23, 0.15, 0.10, 0.06],
      stabilityDist: { A: 0.18, B: 0.30, C: 0.26, D: 0.20, E: 0.04, F: 0.02 },
      ws_p50: 3.4,
    },
    {
      id: 'strong_wind', label: 'Strong wind event',
      wd: 300, ws: 11.0, stability: 'D', blh: 1100, temp: 17, hazard: 'moderate',
      description: 'High winds carry the plume far but dilute it strongly.',
      rose8: [0.08, 0.07, 0.06, 0.07, 0.10, 0.18, 0.26, 0.18],
      stabilityDist: { A: 0.00, B: 0.04, C: 0.14, D: 0.66, E: 0.10, F: 0.06 },
      ws_p50: 10.4,
    },
    {
      id: 'calm_night', label: 'Calm stable night',
      wd: 130, ws: 2.0, stability: 'E', blh: 220, temp: 11, hazard: 'high',
      description: 'Light winds, stable layer; slow, concentrated transport.',
      rose8: [0.09, 0.16, 0.22, 0.18, 0.12, 0.09, 0.08, 0.06],
      stabilityDist: { A: 0.00, B: 0.03, C: 0.10, D: 0.30, E: 0.32, F: 0.25 },
      ws_p50: 2.1,
    },
    {
      id: 'autumn_transition', label: 'Autumn transition',
      wd: 110, ws: 3.0, stability: 'D', blh: 650, temp: 19, hazard: 'moderate',
      description: 'Neutral conditions with moderate mixing depth.',
      rose8: [0.10, 0.18, 0.20, 0.16, 0.10, 0.10, 0.08, 0.08],
      stabilityDist: { A: 0.04, B: 0.12, C: 0.22, D: 0.42, E: 0.12, F: 0.08 },
      ws_p50: 3.1,
    },
  ];

  // ---- Settlements (fictional towns at risk) --------------------------------
  // Laid out as a rough ring around the park so that whichever way the wind
  // blows, several towns lie downwind. Each primary wind bearing has a NEAR
  // town (high exposure) and a FAR town (lower exposure), producing a realistic
  // gradient of recommended actions. Coordinates derived geometrically from the
  // park center (38.95, -101.20) by bearing + distance; all fictional.
  const SETTLEMENTS = [
    // West (winter inversion blows the plume due west)
    { name: 'Westbrook',     lat: 38.9500, lon: -101.2694, population: 5200, type: 'town' },
    { name: 'Drywell',       lat: 38.9538, lon: -101.3388, population: 1400, type: 'village' },
    // West-northwest (autumn transition)
    { name: 'Caldera Springs', lat: 38.9777, lon: -101.2979, population: 3600, type: 'town' },
    { name: 'Pinehurst',     lat: 39.0024, lon: -101.3849, population: 1250, type: 'village' },
    // Northwest (calm stable night)
    { name: 'Coldwater',     lat: 38.9963, lon: -101.2709, population: 2800, type: 'town' },
    { name: 'Birchglen',     lat: 39.0446, lon: -101.3398, population: 980,  type: 'village' },
    // North (daytime convective)
    { name: 'Northfield',    lat: 39.0041, lon: -101.2000, population: 4800, type: 'town' },
    { name: 'Ash Hollow',    lat: 39.0851, lon: -101.2061, population: 1100, type: 'village' },
    // North-northeast (summer afternoon breeze)
    { name: 'Glenmara',      lat: 39.0347, lon: -101.1604, population: 3100, type: 'town' },
    { name: 'Riverton',      lat: 39.1087, lon: -101.1176, population: 2050, type: 'town' },
    // East-southeast (strong wind event)
    { name: 'Saltmarsh',     lat: 38.9095, lon: -101.1098, population: 1900, type: 'village' },
    { name: 'Dunmore',       lat: 38.8688, lon: -101.0331, population: 1450, type: 'village' },
    // Filler (east / south-southwest) — realism, rarely downwind
    { name: 'Quarry Bend',   lat: 38.9398, lon: -101.0501, population: 760,  type: 'village' },
    { name: 'Foxridge',      lat: 38.8484, lon: -101.2475, population: 1120, type: 'village' },
  ];

  // ---- Monitoring stations (fictional air-quality sensors) ------------------
  const STATIONS = [
    { station_id: 'PRK-01', name: 'Park North Fence', lat: 38.968, lon: -101.200 },
    { station_id: 'PRK-02', name: 'Park South Fence', lat: 38.932, lon: -101.200 },
    { station_id: 'PRK-03', name: 'Park West Fence',  lat: 38.950, lon: -101.232 },
    { station_id: 'WBK-04', name: 'Westbrook',        lat: 38.9500, lon: -101.2694 },
    { station_id: 'NFD-05', name: 'Northfield',       lat: 39.0041, lon: -101.2000 },
    { station_id: 'SLT-06', name: 'Saltmarsh',        lat: 38.9095, lon: -101.1098 },
  ];

  const MONITORED_PARAMS = ['SO2', 'H2S', 'NH3', 'PM10', 'PM2.5'];

  global.SYNTH = {
    meta: {
      facilityName: 'Brackmoor Chemical Park',
      shortName: 'Brackmoor',
      tagline: 'Atmospheric Dispersion Simulator',
      disclaimer: 'Demonstration app — fictional facility and synthetic data. ' +
                  'Not a real hazard assessment. Dispersion is computed live in the browser.',
      timezone: 'UTC',
      locale: 'en-US',
    },
    CENTER, DOMAIN,
    CHEMICALS, FACILITIES, SCENARIOS, WEATHER, SETTLEMENTS, STATIONS, MONITORED_PARAMS,
    list: {
      chemicals: function () { return Object.values(CHEMICALS); },
      facilities: function () { return Object.values(FACILITIES); },
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
