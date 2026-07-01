/**
 * Main application entry point — initialization, state management, event wiring.
 */
const App = {
    scenarios: [],
    currentResult: null,
    contoursByTime: {},       // Map from time ISO string → merged GeoJSON
    contourTimeKeys: [],      // Sorted array of contour time keys
    depositionByTime: {},     // Map from time ISO string → deposition contour array
    depositionTimeKeys: [],   // Sorted time keys for deposition snapshots
    toxicLoadByTime: {},      // Map from time ISO string → toxic load contour array
    toxicLoadTimeKeys: [],    // Sorted time keys for toxic load snapshots
    locationTimeseries: null, // {loc_name: {chem_id: [conc_ugm3_per_snapshot]}}
    locations: [],
    _currentMode: 'planning', // 'planning' or 'validation'

    async init() {
        console.log('Brackmoor Dispersion Simulator initializing...');

        // Initialize modules
        MapModule.init();
        Timeline.init();

        // Create map time overlay
        this._createTimeOverlay();

        // Wire timeline to map updates — contours + wind compass + settlement colors
        Timeline.onTimeChange = (index, timeISO) => {
            this.showContoursForTime(timeISO);
            this.showDepositionForTime(timeISO);
            this.showToxicLoadForTime(timeISO);
            this._updateTimeOverlay(index, timeISO);

            // Update settlement marker colors for current exposure
            MapModule.updateLocationMarkersForTime(index, this.locationTimeseries);

            // Update wind compass
            MapModule.updateWindCompass(index);
        };

        // Wire mode toggle
        this._initModeToggle();

        // Load initial data
        try {
            const [statusRes, scenariosRes, locationsRes] = await Promise.all([
                API.status(),
                API.listScenarios(),
                API.listLocations(),
            ]);

            const climTag = statusRes.climatology_loaded ? 'climate' : 'no climate';
            const pc = statusRes.precompute || {};
            const cacheTag = pc.running
                ? `precomputing ${pc.completed}/${pc.total}`
                : (statusRes.cache_size > 0 ? `${statusRes.cache_size} cached` : 'no cache');
            document.getElementById('status-text').textContent =
                `${statusRes.chemicals} chemicals | ${statusRes.scenarios} scenarios | ${statusRes.locations} locations | ${climTag} | ${cacheTag}`;

            // Poll precompute status if running
            if (pc.running) this._pollPrecompute();

            this.scenarios = scenariosRes.scenarios || [];
            this.locations = locationsRes.locations || [];

            // Populate scenario dropdown
            const select = document.getElementById('scenario-select');
            this.scenarios.forEach(s => {
                const opt = document.createElement('option');
                opt.value = s.id;
                opt.textContent = `${s.name} (${s.severity})`;
                select.appendChild(opt);
            });

            // Show locations on map
            MapModule.showLocations(this.locations, null);

            // Load monitoring stations
            try {
                const monRes = await API.listMonitoringStations();
                this._monitoringStations = monRes.stations || [];
                if (this._monitoringStations.length > 0) {
                    MapModule.showMonitoringStations(this._monitoringStations);
                }

                // Initialize monitoring module with live data
                Monitoring.init();
                Monitoring.startAutoRefresh();
            } catch (e) {
                console.warn('Could not load monitoring stations:', e);
                this._monitoringStations = [];
            }

            // Initialize climatology context display
            Climatology.init();

            // Show initial wind compass
            this.updateWindDisplay();

            // Hide run button in planning mode (precomputed)
            this._updateRunButton();

        } catch (err) {
            document.getElementById('status-text').textContent = 'Error connecting to server';
            console.error('Init failed:', err);
        }

        // Wire up scenario selector — auto-run in planning mode
        document.getElementById('scenario-select').addEventListener('change', (e) => {
            const sid = e.target.value;
            if (sid) {
                const s = this.scenarios.find(x => x.id === sid);
                if (s) {
                    Panels.showScenarioInfo(s);
                    MapModule.setSource(s.source_lat, s.source_lon);
                }
                if (this._shouldAutoRun()) this.runScenario();
            } else {
                Panels.hideAll();
            }
        });

        // Wire up weather scenario selector — auto-run in planning mode
        document.getElementById('weather-scenario').addEventListener('change', () => {
            this._updateRunButton();
            if (document.getElementById('scenario-select').value && this._shouldAutoRun()) {
                this.runScenario();
            }
        });

        // Wire up Run button (visible only for validation/custom)
        document.getElementById('run-btn').addEventListener('click', () => this.runScenario());
    },

    _initModeToggle() {
        const planBtn = document.getElementById('mode-planning-btn');
        const valBtn = document.getElementById('mode-validation-btn');
        const planControls = document.getElementById('planning-controls');
        const valControls = document.getElementById('validation-controls');

        if (!planBtn || !valBtn) return;

        planBtn.addEventListener('click', () => {
            this._currentMode = 'planning';
            planBtn.classList.add('active');
            valBtn.classList.remove('active');
            if (planControls) planControls.classList.remove('hidden');
            if (valControls) valControls.classList.add('hidden');
            Climatology.refresh();
            this._updateRunButton();
        });

        valBtn.addEventListener('click', () => {
            this._currentMode = 'validation';
            valBtn.classList.add('active');
            planBtn.classList.remove('active');
            if (valControls) valControls.classList.remove('hidden');
            if (planControls) planControls.classList.add('hidden');
            this._updateRunButton();
        });
    },

    _createTimeOverlay() {
        const overlay = document.createElement('div');
        overlay.id = 'map-time-overlay';
        overlay.className = 'map-time-overlay hidden';
        overlay.innerHTML = '<span class="time-label">T+0:00</span><span class="time-detail"></span>';
        document.getElementById('map').appendChild(overlay);
    },

    _updateTimeOverlay(index, timeISO) {
        const overlay = document.getElementById('map-time-overlay');
        if (!overlay || !this.currentResult) return;

        overlay.classList.remove('hidden');
        const strikeTime = new Date(this.currentResult.strike_time);
        const snapTime = new Date(timeISO);
        const diffMin = Math.round((snapTime - strikeTime) / 60000);
        const hours = Math.floor(diffMin / 60);
        const mins = diffMin % 60;

        overlay.querySelector('.time-label').textContent = `T+${hours}:${String(mins).padStart(2, '0')}`;

        // Show absolute time
        const timeStr = snapTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        overlay.querySelector('.time-detail').textContent = timeStr;

        // Count active features at this time
        const contour = this.contoursByTime[timeISO] ||
            this.contoursByTime[this._nearestContourTime(timeISO)];
        if (contour) {
            const nFeatures = contour.features.length;
            if (nFeatures > 0) {
                overlay.querySelector('.time-detail').textContent += ` | ${nFeatures} zones`;
            }
        }
    },

    _nearestContourTime(timeISO) {
        if (this.contourTimeKeys.length === 0) return null;
        const targetMs = new Date(timeISO).getTime();
        let closest = this.contourTimeKeys[0];
        let closestDiff = Math.abs(new Date(closest).getTime() - targetMs);
        for (const ct of this.contourTimeKeys) {
            const diff = Math.abs(new Date(ct).getTime() - targetMs);
            if (diff < closestDiff) {
                closest = ct;
                closestDiff = diff;
            }
        }
        return closest;
    },

    updateWindDisplay() {
        // Show static wind compass from current controls
        let ws, wd;
        if (this._currentMode === 'validation') {
            ws = parseFloat(document.getElementById('wind-speed')?.value) || 3.0;
            wd = parseFloat(document.getElementById('wind-dir')?.value) || 270.0;
        } else {
            const ctx = Climatology._currentContext;
            if (ctx && ctx.available) {
                ws = ctx.wind_speed?.p50 || 3.0;
                wd = ctx.wind_direction?.prevailing_deg || 270.0;
            } else {
                ws = 3.0;
                wd = 270.0;
            }
        }
        MapModule.showWindStatic(wd, ws);
    },

    _shouldAutoRun() {
        if (this._currentMode !== 'planning') return false;
        const ws = document.getElementById('weather-scenario').value;
        return ws !== 'custom';
    },

    _updateRunButton() {
        const auto = this._shouldAutoRun();
        document.getElementById('run-btn').classList.toggle('hidden', auto);
        document.getElementById('export-btn').classList.toggle('hidden', auto);
    },

    _pollPrecompute() {
        const poll = async () => {
            try {
                const res = await API.status();
                const pc = res.precompute || {};
                const statusEl = document.getElementById('status-text');
                if (pc.running) {
                    const pct = pc.total > 0 ? Math.round(100 * pc.completed / pc.total) : 0;
                    statusEl.textContent = `Precomputing scenarios... ${pct}% (${pc.completed}/${pc.total})`;
                    setTimeout(poll, 5000);
                } else {
                    statusEl.textContent =
                        `${res.chemicals} chemicals | ${res.scenarios} scenarios | ${res.cache_size} cached | Ready`;
                }
            } catch (e) {
                // silently stop polling
            }
        };
        setTimeout(poll, 5000);
    },

    exportResults() {
        if (!this.currentResult) {
            alert('No results to export. Run a scenario first.');
            return;
        }
        const data = {
            exported_at: new Date().toISOString(),
            ...this.currentResult,
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `dispersion_${this.currentResult.scenario_id}_${new Date().toISOString().slice(0,16).replace(/:/g,'-')}.json`;
        a.click();
        URL.revokeObjectURL(url);
    },

    showContoursForTime(timeISO) {
        if (this.contourTimeKeys.length === 0) {
            MapModule.clearContours();
            return;
        }

        if (this.contoursByTime[timeISO]) {
            MapModule.showContours(this.contoursByTime[timeISO]);
            return;
        }

        const nearest = this._nearestContourTime(timeISO);
        if (nearest) {
            MapModule.showContours(this.contoursByTime[nearest]);
        } else {
            MapModule.clearContours();
        }
    },

    showDepositionForTime(timeISO) {
        if (this.depositionTimeKeys.length === 0) return;
        if (!document.getElementById('toggle-deposition')?.checked) return;

        const nearest = this._nearestTimeKey(timeISO, this.depositionTimeKeys);
        if (nearest && this.depositionByTime[nearest]) {
            MapModule.showDeposition(this.depositionByTime[nearest]);
        }
    },

    showToxicLoadForTime(timeISO) {
        if (this.toxicLoadTimeKeys.length === 0) return;
        if (!document.getElementById('toggle-toxic-load')?.checked) return;

        const nearest = this._nearestTimeKey(timeISO, this.toxicLoadTimeKeys);
        if (nearest && this.toxicLoadByTime[nearest]) {
            MapModule.showToxicLoad(this.toxicLoadByTime[nearest]);
        }
    },

    _nearestTimeKey(timeISO, keys) {
        if (keys.length === 0) return null;
        const targetMs = new Date(timeISO).getTime();
        let closest = keys[0];
        let closestDiff = Math.abs(new Date(closest).getTime() - targetMs);
        for (const k of keys) {
            const diff = Math.abs(new Date(k).getTime() - targetMs);
            if (diff < closestDiff) { closest = k; closestDiff = diff; }
        }
        return closest;
    },

    async runScenario() {
        const scenarioId = document.getElementById('scenario-select').value;
        if (!scenarioId) {
            alert('Select a scenario first');
            return;
        }

        const runBtn = document.getElementById('run-btn');
        const progress = document.getElementById('run-progress');

        runBtn.disabled = true;
        if (!this._shouldAutoRun()) {
            progress.classList.remove('hidden');
        }

        // Stop any existing playback
        Timeline.stop();

        try {
            let params;

            if (this._currentMode === 'planning') {
                const weatherScenario = document.getElementById('weather-scenario').value;
                params = {
                    mode: 'planning',
                    weather_scenario: weatherScenario,
                    resolution_m: parseInt(document.getElementById('resolution-select').value),
                };

                // For custom scenario, include all overrides
                if (weatherScenario === 'custom') {
                    params.month = parseInt(document.getElementById('plan-month').value);
                    const hour = document.getElementById('custom-hour').value;
                    if (hour !== '') params.hour = parseInt(hour);
                    const ws = document.getElementById('custom-ws').value;
                    const wd = document.getElementById('custom-wd').value;
                    const stab = document.getElementById('custom-stability').value;
                    if (ws) params.wind_speed_ms = parseFloat(ws);
                    if (wd) params.wind_dir_deg = parseFloat(wd);
                    if (stab) params.stability_class = stab;
                }
            } else {
                params = {
                    mode: 'validation',
                    date: document.getElementById('strike-date').value,
                    time: document.getElementById('strike-time').value,
                    resolution_m: parseInt(document.getElementById('resolution-select').value),
                    wind_speed_ms: parseFloat(document.getElementById('wind-speed').value),
                    wind_dir_deg: parseFloat(document.getElementById('wind-dir').value),
                };
            }

            const result = await API.runScenario(scenarioId, params);
            this.currentResult = result;

            // Update status with meteo info
            const ws = result.wind_summary || {};
            const meteoTag = ws.data_strategy || (this._currentMode === 'planning' ? 'climatological' : 'constant');
            const stationTag = ws.station_count ? ` | ${ws.station_count} stations` : '';
            const stabTag = ws.predominant_stability ? ` | stab=${ws.predominant_stability}` : '';
            const blhTag = ws.blh_mean_m ? ` | BLH=${ws.blh_mean_m}m` : '';
            const modeTag = result.mode === 'planning' ? ' [Planning]' : ' [Validation]';
            document.getElementById('status-text').textContent =
                `${result.computation_time_s}s | ${result.snapshot_count} snaps | ${meteoTag}${stationTag}${stabTag}${blhTag}${modeTag} | ${result.chemicals_modeled.join(', ')}`;

            // Update locations with exposure data
            MapModule.showLocations(this.locations, result.location_exposures);

            // Show exposure panel
            Panels.showExposureList(result.location_exposures);

            // Load protocol
            const protocolParams = this._currentMode === 'planning'
                ? { weather_scenario: params.weather_scenario }
                : { date: params.date, time: params.time };
            Protocol.load(scenarioId, protocolParams);

            // Store location timeseries for temporal marker updates
            this.locationTimeseries = result.location_timeseries || null;

            // Setup wind compass with per-snapshot wind data
            const windTS = result.wind_summary?.wind_timeseries;
            if (windTS && windTS.length > 0) {
                MapModule.setWindTimeseries(windTS);
                MapModule.updateWindCompass(0);
            } else {
                // Fallback: static compass from summary
                const ws = result.wind_summary?.default_ws || 3.0;
                const wd = result.wind_summary?.default_wd || 270.0;
                MapModule.showWindStatic(wd, ws);
            }

            // Build contour index by time for timeline scrubbing
            this.contoursByTime = {};
            if (result.contour_snapshots && result.contour_snapshots.length > 0) {
                result.contour_snapshots.forEach(snap => {
                    const t = snap.time;
                    if (!this.contoursByTime[t]) {
                        this.contoursByTime[t] = { type: 'FeatureCollection', features: [] };
                    }
                    if (snap.geojson && snap.geojson.features) {
                        this.contoursByTime[t].features.push(...snap.geojson.features);
                    }
                });
                this.contourTimeKeys = Object.keys(this.contoursByTime).sort();
                console.log(`Contours: ${result.contour_snapshots.length} snapshots across ${this.contourTimeKeys.length} time steps`);
            } else {
                this.contourTimeKeys = [];
                MapModule.clearContours();
                console.log('No contour snapshots returned');
            }

            // Build dynamic deposition index by time
            this.depositionByTime = {};
            this.depositionTimeKeys = [];
            if (result.deposition_snapshots && result.deposition_snapshots.length > 0) {
                result.deposition_snapshots.forEach(snap => {
                    this.depositionByTime[snap.time] = snap.contours;
                });
                this.depositionTimeKeys = Object.keys(this.depositionByTime).sort();
                console.log(`Deposition: ${this.depositionTimeKeys.length} time steps`);
            } else if (result.deposition_contours && result.deposition_contours.length > 0) {
                // Fallback: old static format — show final state at all times
                MapModule.showDeposition(result.deposition_contours);
                if (document.getElementById('toggle-deposition')?.checked) {
                    MapModule.layers.deposition.addTo(MapModule.map);
                }
            }

            // Build dynamic toxic load index by time
            this.toxicLoadByTime = {};
            this.toxicLoadTimeKeys = [];
            if (result.toxic_load_snapshots && result.toxic_load_snapshots.length > 0) {
                result.toxic_load_snapshots.forEach(snap => {
                    this.toxicLoadByTime[snap.time] = snap.contours;
                });
                this.toxicLoadTimeKeys = Object.keys(this.toxicLoadByTime).sort();
                console.log(`Toxic load: ${this.toxicLoadTimeKeys.length} time steps`);
            } else if (result.toxic_load_contours && result.toxic_load_contours.length > 0) {
                // Fallback: old static format — show final state at all times
                MapModule.showToxicLoad(result.toxic_load_contours);
                if (document.getElementById('toggle-toxic-load')?.checked) {
                    MapModule.layers.toxicLoad.addTo(MapModule.map);
                }
            }

            // Setup timeline and auto-play
            if (result.snapshot_times && result.snapshot_times.length > 0) {
                Timeline.setSnapshots(result.snapshot_times, result.strike_time);
                Panels.showTimeline();

                if (this.contourTimeKeys.length > 0) {
                    const firstTime = this.contourTimeKeys[0];
                    MapModule.showContours(this.contoursByTime[firstTime]);
                    MapModule.fitToContours();

                    setTimeout(() => {
                        Timeline.play();
                    }, 800);
                }
            }

            // Wind compass is already set up above from wind_timeseries

            // Summary of affected locations
            const exposed = Object.values(result.location_exposures).filter(e => e.ever_exposed);
            const evacuate = exposed.filter(e => e.recommended_action === 'evacuate');
            const shelter = exposed.filter(e => e.recommended_action === 'shelter_in_place');

            console.log(`Results: ${exposed.length} exposed, ${evacuate.length} evacuate, ${shelter.length} shelter`);

        } catch (err) {
            console.error('Scenario run failed:', err);
            document.getElementById('status-text').textContent = `Error: ${err.message}`;
        } finally {
            runBtn.disabled = false;
            progress.classList.add('hidden');
        }
    },
};

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', () => App.init());
