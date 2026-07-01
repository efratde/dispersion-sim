/**
 * Monitoring module — live AQ station overlay with threshold alerts.
 * Enhances the basic station markers from MapModule with live data,
 * auto-refresh, and alert animations.
 */
const Monitoring = {
    stations: [],
    latestReadings: {},
    refreshInterval: null,
    REFRESH_MS: 300000, // 5 minutes

    // AQ thresholds for alert coloring (ppb unless noted)
    THRESHOLDS: {
        SO2: { warn: 100, danger: 300, unit: 'ppb' },
        H2S: { warn: 50, danger: 200, unit: 'ppb' },
        Benzene: { warn: 3, danger: 10, unit: 'ppb' },
        Toluene: { warn: 50, danger: 200, unit: 'ppb' },
        PM10: { warn: 100, danger: 250, unit: '\u00B5g/m\u00B3' },
        'PM2.5': { warn: 35, danger: 75, unit: '\u00B5g/m\u00B3' },
        NH3: { warn: 200, danger: 1000, unit: 'ppb' },
    },

    async init() {
        // Load stations and initial readings
        try {
            const [stRes, rdRes] = await Promise.all([
                API.listMonitoringStations(),
                API.latestReadings(),
            ]);
            this.stations = stRes.stations || [];
            this._indexReadings(rdRes.readings || []);
            this.updateMapMarkers();
        } catch (e) {
            console.warn('Monitoring init failed:', e);
        }
    },

    startAutoRefresh() {
        this.stopAutoRefresh();
        this.refreshInterval = setInterval(() => this.refresh(), this.REFRESH_MS);
    },

    stopAutoRefresh() {
        if (this.refreshInterval) {
            clearInterval(this.refreshInterval);
            this.refreshInterval = null;
        }
    },

    async refresh() {
        try {
            const rdRes = await API.latestReadings();
            this._indexReadings(rdRes.readings || []);
            this.updateMapMarkers();
        } catch (e) {
            console.warn('Monitoring refresh failed:', e);
        }
    },

    _indexReadings(readings) {
        this.latestReadings = {};
        readings.forEach(r => {
            this.latestReadings[r.station_id] = r;
        });
    },

    updateMapMarkers() {
        if (!MapModule || !MapModule.layers.monitoring) return;
        MapModule.layers.monitoring.clearLayers();

        this.stations.forEach(s => {
            if (!s.lat || !s.lon) return;

            const reading = this.latestReadings[s.station_id];
            const hasAlert = reading ? this._hasAlert(reading.values) : false;

            const icon = L.divIcon({
                className: `monitoring-marker ${hasAlert ? 'alert' : ''}`,
                iconSize: [12, 12],
                iconAnchor: [6, 6],
            });

            const marker = L.marker([s.lat, s.lon], { icon });
            marker.bindPopup(() => this._buildPopup(s, reading));
            marker.addTo(MapModule.layers.monitoring);
        });
    },

    _hasAlert(values) {
        if (!values) return false;
        for (const [param, val] of Object.entries(values)) {
            const thresh = this.THRESHOLDS[param];
            if (thresh && val > thresh.danger) return true;
        }
        return false;
    },

    _buildPopup(station, reading) {
        let html = `<div class="popup-title">${station.name}</div>`;
        html += `<div class="popup-row"><span class="popup-label">ID</span><span class="popup-value">${station.station_id}</span></div>`;

        if (reading && reading.time) {
            const t = new Date(reading.time);
            html += `<div class="popup-row"><span class="popup-label">Updated</span><span class="popup-value">${t.toLocaleTimeString('en-US', {hour:'2-digit', minute:'2-digit'})}</span></div>`;
        }

        if (reading && reading.values) {
            html += '<div style="margin-top:6px; border-top:1px solid var(--border); padding-top:4px">';
            const params = ['SO2', 'H2S', 'NH3', 'Benzene', 'Toluene', 'PM10', 'PM2.5'];
            params.forEach(p => {
                const val = reading.values[p];
                if (val !== undefined && val !== null) {
                    const thresh = this.THRESHOLDS[p] || {};
                    const unit = thresh.unit || 'ppb';
                    let colorClass = '';
                    if (thresh.danger && val > thresh.danger) colorClass = 'danger';
                    else if (thresh.warn && val > thresh.warn) colorClass = 'warning';

                    html += `<div class="popup-row">
                        <span class="popup-label">${p}</span>
                        <span class="popup-value ${colorClass}">${val.toFixed(1)} ${unit}</span>
                    </div>`;
                }
            });
            html += '</div>';
        } else {
            html += '<div style="margin-top:4px;color:var(--text-secondary);font-size:12px">No recent data</div>';
        }

        // Add "View History" link
        html += `<div style="margin-top:6px;text-align:center">
            <a href="#" onclick="Monitoring.showHistory('${station.name}'); return false;"
               style="color:var(--accent);font-size:12px;text-decoration:none">View History</a>
        </div>`;

        return html;
    },

    async showHistory(stationName) {
        // Fetch SO2 and H2S history for this station
        try {
            const [so2Res, h2sRes] = await Promise.all([
                API.monitoringHistory(stationName, 'SO2'),
                API.monitoringHistory(stationName, 'H2S'),
            ]);

            // If Charts module exists, show the data
            if (typeof Charts !== 'undefined' && Charts.showStationHistory) {
                Charts.showStationHistory(stationName, {
                    SO2: so2Res.readings || [],
                    H2S: h2sRes.readings || [],
                });
            } else {
                console.log(`${stationName} history:`,
                    `SO2: ${(so2Res.readings || []).length} readings`,
                    `H2S: ${(h2sRes.readings || []).length} readings`);
            }
        } catch (e) {
            console.warn('Failed to load history for', stationName, e);
        }
    },
};
