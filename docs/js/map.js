/**
 * Leaflet map initialization and layer management.
 */
const MapModule = {
    map: null,
    layers: {
        contours: null,
        deposition: null,
        toxicLoad: null,
        locations: null,
        monitoring: null,
        wind: null,
        source: null,
        rings: null,
        legend: null,
    },
    tileLayers: {},
    currentTile: null,

    // Domain center (synthetic) — from synthetic.js
    CENTER: [SYNTH.CENTER.lat, SYNTH.CENTER.lon],
    DEFAULT_ZOOM: 10,

    // Store marker references for dynamic updates
    _locationMarkers: {},   // {name: L.marker}
    _locationData: {},      // {name: {loc, exp}}
    _erpg2Cache: {},        // {name: {chem: erpg2_ugm3}}  derived from exposure data

    init() {
        this.map = L.map('map', {
            center: this.CENTER,
            zoom: this.DEFAULT_ZOOM,
            zoomControl: true,
            attributionControl: true,
        });

        // Tile layers
        this.tileLayers.osm = L.tileLayer(
            'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
            { attribution: '&copy; OpenStreetMap contributors', maxZoom: 18 }
        );
        this.tileLayers.satellite = L.tileLayer(
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            { attribution: '&copy; Esri', maxZoom: 18 }
        );
        this.tileLayers.topo = L.tileLayer(
            'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
            { attribution: '&copy; OpenTopoMap', maxZoom: 17 }
        );

        // Default tile
        this.tileLayers.osm.addTo(this.map);
        this.currentTile = 'osm';

        // Layer groups
        this.layers.contours = L.layerGroup().addTo(this.map);
        this.layers.deposition = L.layerGroup();   // off by default
        this.layers.toxicLoad = L.layerGroup();    // off by default
        this.layers.locations = L.layerGroup().addTo(this.map);
        this.layers.monitoring = L.layerGroup().addTo(this.map);
        this.layers.wind = L.layerGroup().addTo(this.map);
        this.layers.source = L.layerGroup().addTo(this.map);
        this.layers.rings = L.layerGroup().addTo(this.map);

        // Add source marker at the release point
        this.addSourceMarker(this.CENTER[0], this.CENTER[1]);

        // Add distance rings
        this.addDistanceRings(this.CENTER[0], this.CENTER[1]);

        // Tile layer selector
        document.getElementById('layer-select').addEventListener('change', (e) => {
            this.switchTiles(e.target.value);
        });

        // Layer toggles
        document.getElementById('toggle-contours').addEventListener('change', (e) => {
            this.toggleLayer('contours', e.target.checked);
        });
        document.getElementById('toggle-deposition').addEventListener('change', (e) => {
            this.toggleLayer('deposition', e.target.checked);
        });
        document.getElementById('toggle-toxic-load').addEventListener('change', (e) => {
            this.toggleLayer('toxicLoad', e.target.checked);
        });
        document.getElementById('toggle-locations').addEventListener('change', (e) => {
            this.toggleLayer('locations', e.target.checked);
        });
        document.getElementById('toggle-monitoring').addEventListener('change', (e) => {
            this.toggleLayer('monitoring', e.target.checked);
        });
        document.getElementById('toggle-wind').addEventListener('change', (e) => {
            const compassEl = document.querySelector('.wind-compass');
            if (compassEl) compassEl.style.display = e.target.checked ? '' : 'none';
        });
    },

    switchTiles(name) {
        if (this.currentTile) {
            this.map.removeLayer(this.tileLayers[this.currentTile]);
        }
        this.tileLayers[name].addTo(this.map);
        this.currentTile = name;
    },

    toggleLayer(name, visible) {
        if (visible) {
            this.layers[name].addTo(this.map);
        } else {
            this.map.removeLayer(this.layers[name]);
        }
    },

    addSourceMarker(lat, lon) {
        this.layers.source.clearLayers();
        const icon = L.divIcon({
            className: 'source-marker',
            iconSize: [16, 16],
            iconAnchor: [8, 8],
        });
        L.marker([lat, lon], { icon, zIndexOffset: 1000 })
            .bindPopup('<div class="popup-title">' + SYNTH.meta.facilityName + '</div>')
            .addTo(this.layers.source);
    },

    addDistanceRings(lat, lon) {
        this.layers.rings.clearLayers();
        const distances = [10, 20, 30, 50, 100]; // km
        distances.forEach(d => {
            L.circle([lat, lon], {
                radius: d * 1000,
                className: 'distance-ring',
                fill: false,
                weight: 1,
                opacity: 0.3,
                dashArray: '5 5',
                interactive: false,
            }).addTo(this.layers.rings);

            // Label
            const labelLat = lat + (d / 111.32);
            L.marker([labelLat, lon], {
                icon: L.divIcon({
                    className: 'ring-label',
                    html: `<span style="color:rgba(255,255,255,0.3);font-size:10px">${d}km</span>`,
                    iconSize: [30, 14],
                    iconAnchor: [15, 7],
                }),
                interactive: false,
            }).addTo(this.layers.rings);
        });
    },

    // Display locations from API — color-coded by exposure level
    showLocations(locations, exposures) {
        this.layers.locations.clearLayers();
        this._locationMarkers = {};
        this._locationData = {};
        this._erpg2Cache = {};

        locations.forEach(loc => {
            const exp = exposures ? exposures[loc.name] : null;
            const foc = exp ? (exp.fraction_of_concern_max || 0) : 0;
            const pop = loc.population || 0;

            // Size by population (log scale)
            const size = Math.max(10, Math.min(28, 6 + Math.log10(Math.max(pop, 100)) * 5));

            const { color: markerColor, border: markerBorder } = this._focColor(foc, exp);

            const icon = L.divIcon({
                className: 'settlement-marker-custom',
                html: this._markerHTML(size, markerColor, markerBorder),
                iconSize: [size, size],
                iconAnchor: [size/2, size/2],
            });

            const marker = L.marker([loc.lat, loc.lon], { icon })
                .bindPopup(this._locationPopup(loc, exp), { maxWidth: 300 });
            marker.addTo(this.layers.locations);

            // Store references for temporal updates
            this._locationMarkers[loc.name] = marker;
            this._locationData[loc.name] = { loc, exp, size };

            // Derive ERPG-2 thresholds from exposure data for per-snapshot FoC
            if (exp && exp.chemicals) {
                this._erpg2Cache[loc.name] = {};
                for (const [chem, detail] of Object.entries(exp.chemicals)) {
                    if (detail.fraction_of_concern > 0 && detail.peak_concentration_ugm3 > 0) {
                        this._erpg2Cache[loc.name][chem] =
                            detail.peak_concentration_ugm3 / detail.fraction_of_concern;
                    }
                }
            }
        });
    },

    // Color mapping for FoC values
    _focColor(foc, exp) {
        if (!exp || !exp.ever_exposed) {
            return { color: '#4a9eff', border: 'rgba(255,255,255,0.5)' };
        } else if (foc >= 1.0) {
            return { color: '#ff0033', border: '#ff4444' };
        } else if (foc >= 0.5) {
            return { color: '#ff6600', border: '#ff8844' };
        } else if (foc >= 0.1) {
            return { color: '#ffd700', border: '#ffe44d' };
        } else if (foc > 0.01) {
            return { color: '#5b9bd5', border: '#7bb5e8' };
        } else {
            return { color: '#2ecc71', border: '#5dde9e' };
        }
    },

    _markerHTML(size, color, border) {
        return `<div style="
            width:${size}px;height:${size}px;border-radius:50%;
            background:${color};
            border:2px solid ${border};
            box-shadow:0 0 6px rgba(0,0,0,0.5);
            display:flex;align-items:center;justify-content:center;
            font-size:${size < 14 ? 7 : 8}px;font-weight:700;color:#fff;
            text-shadow:0 0 2px rgba(0,0,0,0.8);
        "></div>`;
    },

    // Update settlement markers dynamically for a given snapshot index
    updateLocationMarkersForTime(snapshotIndex, locationTimeseries) {
        if (!locationTimeseries) return;

        for (const [name, marker] of Object.entries(this._locationMarkers)) {
            const data = this._locationData[name];
            if (!data) continue;

            const ts = locationTimeseries[name];
            const erpg2 = this._erpg2Cache[name];

            // Compute instantaneous FoC at this snapshot
            let foc = 0;
            if (ts && erpg2) {
                for (const [chem, concArray] of Object.entries(ts)) {
                    if (concArray[snapshotIndex] !== undefined && erpg2[chem]) {
                        foc += concArray[snapshotIndex] / erpg2[chem];
                    }
                }
            }

            // Determine color for current FoC
            const exposed = data.exp && data.exp.ever_exposed;
            const { color, border } = this._focColor(foc, exposed ? data.exp : null);
            const size = data.size;

            // Update icon
            const newIcon = L.divIcon({
                className: 'settlement-marker-custom',
                html: this._markerHTML(size, color, border),
                iconSize: [size, size],
                iconAnchor: [size/2, size/2],
            });
            marker.setIcon(newIcon);
        }
    },

    _locationPopup(loc, exp) {
        let html = `<div class="popup-title">${loc.name}</div>`;

        // Show population and type only if meaningful
        const pop = loc.population || 0;
        const locType = loc.type || '';
        const typeLabels = { city: 'City', town: 'Town', village: 'Village', hamlet: 'Hamlet' };
        const details = [];
        if (pop > 0) details.push(`${pop.toLocaleString()} residents`);
        if (locType && typeLabels[locType]) details.push(typeLabels[locType]);
        if (details.length > 0) {
            html += `<div style="color:var(--text-secondary);font-size:12px;margin-bottom:6px">${details.join(' · ')}</div>`;
        }

        if (!exp || !exp.ever_exposed) {
            html += `<div class="popup-status safe">Not exposed in this scenario</div>`;
            return html;
        }

        const foc = exp.fraction_of_concern_max || 0;
        const action = exp.recommended_action || 'all_clear';

        // Action with color and clear meaning
        const actionInfo = {
            evacuate: { label: 'EVACUATE', cls: 'danger', desc: 'Exceeds health threshold' },
            shelter_in_place: { label: 'SHELTER IN PLACE', cls: 'warning', desc: 'Approaching health threshold' },
            monitor: { label: 'MONITOR', cls: 'caution', desc: 'Above awareness level' },
            all_clear: { label: 'LOW EXPOSURE', cls: 'safe', desc: 'Below health thresholds' },
        };
        const ai = actionInfo[action] || actionInfo.all_clear;

        html += `<div class="popup-action-box ${ai.cls}">
            <span class="popup-action-label">${ai.label}</span>
            <span class="popup-action-desc">${ai.desc}</span>
        </div>`;

        // FoC as progress bar with context
        const focPct = Math.min(foc * 100, 100);
        const focBarColor = foc >= 1.0 ? '#ff0033' : foc >= 0.5 ? '#ff6600' : foc >= 0.1 ? '#ffd700' : '#5b9bd5';
        html += `<div class="popup-foc-section">
            <div class="popup-row">
                <span class="popup-label">Health concern</span>
                <span class="popup-value">${(foc * 100).toFixed(1)}% of action level</span>
            </div>
            <div class="popup-foc-bar">
                <div class="popup-foc-fill" style="width:${Math.max(focPct, 1)}%;background:${focBarColor}"></div>
                <div class="popup-foc-threshold"></div>
            </div>
        </div>`;

        // Arrival time
        if (exp.first_arrival_min !== null && exp.first_arrival_min !== undefined) {
            html += `<div class="popup-row"><span class="popup-label">Plume arrival</span><span class="popup-value">${exp.first_arrival_min.toFixed(0)} min</span></div>`;
        }

        // Chemical details — only show chemicals with meaningful exposure (>0.1% FoC)
        if (exp.chemicals && Object.keys(exp.chemicals).length > 0) {
            const significantChems = Object.entries(exp.chemicals)
                .filter(([, d]) => d.peak_concentration_ugm3 > 0 && (d.fraction_of_concern || 0) >= 0.001);

            if (significantChems.length > 0) {
                html += '<div class="popup-chem-section">';
                html += '<div class="popup-chem-header">Chemical exposure (peak)</div>';
                for (const [chem, detail] of significantChems) {
                    const peak = detail.peak_concentration_ugm3;
                    const chemFoc = detail.fraction_of_concern || 0;
                    const chemPct = (chemFoc * 100).toFixed(1);

                    html += `<div class="popup-chem-row">
                        <span class="popup-chem-name">${chem}</span>
                        <span class="popup-chem-peak">${peak >= 1000 ? (peak/1000).toFixed(1) + ' mg/m\u00B3' : peak.toFixed(1) + ' \u00B5g/m\u00B3'}</span>
                        <span class="popup-chem-foc" style="color:${chemFoc >= 1 ? '#ff0033' : chemFoc >= 0.5 ? '#ff6600' : '#aaa'}">${chemPct}%</span>
                    </div>`;
                }
                html += '</div>';
            }
        }

        return html;
    },

    // Display GeoJSON contours
    showContours(geojsonData) {
        this.layers.contours.clearLayers();
        if (!geojsonData || !geojsonData.features) return;

        L.geoJSON(geojsonData, {
            style: (feature) => ({
                color: feature.properties.color || '#ff0000',
                fillColor: feature.properties.color || '#ff0000',
                fillOpacity: feature.properties.fill_opacity || 0.4,
                weight: 3,
                opacity: 0.9,
            }),
            onEachFeature: (feature, layer) => {
                layer.bindPopup(this._contourPopup(feature.properties), { maxWidth: 280 });
            },
        }).addTo(this.layers.contours);

        // Add floating impact zone labels at polygon centroids
        this._addZoneImpactLabels(geojsonData.features);

        // Update legend
        this._updateLegend(geojsonData.features);
    },

    _contourPopup(props) {
        const label = props.label || '';

        // Parse labels like "Sulfur Dioxide ERPG-2 (0.5 ppm)" or "Detectable (Br2)"
        let chemical = '', tier = '', threshold = '';
        const erpgMatch = label.match(/^(.+?)\s+(ERPG-[123])\s*\((.+?)\)$/);
        const detectMatch = label.match(/^Detectable\s*\((.+?)\)$/);

        if (erpgMatch) {
            chemical = erpgMatch[1];
            tier = erpgMatch[2];
            threshold = erpgMatch[3];
        } else if (detectMatch) {
            chemical = detectMatch[1];
            tier = 'Detectable';
        }

        // ERPG tier descriptions
        const tierInfo = {
            'Detectable': {
                meaning: 'Trace amounts detectable by instruments',
                health: 'No health effects expected',
                action: 'Awareness only',
                cls: 'safe',
            },
            'ERPG-1': {
                meaning: 'Mild, transient health effects possible',
                health: 'Odor, mild irritation — no lasting effects',
                action: 'Monitor situation',
                cls: 'caution',
            },
            'ERPG-2': {
                meaning: 'Irreversible or serious health effects possible',
                health: 'Prolonged exposure may cause lasting harm',
                action: 'Shelter in place',
                cls: 'warning',
            },
            'ERPG-3': {
                meaning: 'Life-threatening health effects',
                health: 'Immediate danger to life',
                action: 'Evacuate immediately',
                cls: 'danger',
            },
        };

        const info = tierInfo[tier] || tierInfo['Detectable'];
        let html = '';
        if (chemical) {
            html += `<div class="popup-title">${chemical}</div>`;
        }
        html += `<div class="popup-action-box ${info.cls}">
            <span class="popup-action-label">${tier}</span>
            <span class="popup-action-desc">${info.meaning}</span>
        </div>`;

        if (threshold) {
            html += `<div class="popup-row"><span class="popup-label">Threshold</span><span class="popup-value">${threshold}</span></div>`;
        }
        html += `<div class="popup-row"><span class="popup-label">Health risk</span><span class="popup-value">${info.health}</span></div>`;
        html += `<div class="popup-row"><span class="popup-label">Recommended</span><span class="popup-value">${info.action}</span></div>`;

        return html;
    },

    // Classify a contour label into an impact tier (higher number = more severe)
    _classifyContourTier(label) {
        if (!label) return { severity: 0, tier: 'trace', text: 'TRACE', css: 'tier-trace' };
        if (label.includes('ERPG-3')) return { severity: 3, tier: 'lifethreat', text: 'LIFE THREAT \u2014 evacuate', css: 'tier-lifethreat' };
        if (label.includes('ERPG-2')) return { severity: 2, tier: 'danger', text: 'DANGER \u2014 shelter immediately', css: 'tier-danger' };
        if (label.includes('ERPG-1')) return { severity: 1, tier: 'caution', text: 'CAUTION \u2014 mild irritation', css: 'tier-caution' };
        return { severity: 0, tier: 'trace', text: 'TRACE', css: 'tier-trace' };
    },

    // Compute centroid of a GeoJSON geometry (Polygon or MultiPolygon)
    _geojsonCentroid(geometry) {
        let coords;
        if (geometry.type === 'MultiPolygon') {
            // Use the largest ring (most coordinates) from all polygons
            let maxLen = 0;
            geometry.coordinates.forEach(poly => {
                const ring = poly[0]; // outer ring
                if (ring.length > maxLen) {
                    maxLen = ring.length;
                    coords = ring;
                }
            });
        } else if (geometry.type === 'Polygon') {
            coords = geometry.coordinates[0]; // outer ring
        }
        if (!coords || coords.length === 0) return null;

        let sumLon = 0, sumLat = 0;
        // Exclude last coord if it duplicates first (closed ring)
        const n = (coords[0][0] === coords[coords.length - 1][0] &&
                   coords[0][1] === coords[coords.length - 1][1])
            ? coords.length - 1 : coords.length;
        for (let i = 0; i < n; i++) {
            sumLon += coords[i][0];
            sumLat += coords[i][1];
        }
        return [sumLat / n, sumLon / n]; // [lat, lon] for Leaflet
    },

    // Add floating impact labels at polygon centroids, showing only the most severe per location
    _addZoneImpactLabels(features) {
        if (!features || features.length === 0) return;

        // Classify each feature and compute its centroid
        const labeled = [];
        features.forEach(f => {
            const label = f.properties.label || '';
            const tierInfo = this._classifyContourTier(label);
            const centroid = this._geojsonCentroid(f.geometry);
            if (!centroid) return;
            labeled.push({ centroid, tierInfo, color: f.properties.color });
        });

        // De-duplicate overlapping labels: if two centroids are very close,
        // keep only the most severe one. Use ~0.01 degrees (~1 km) as threshold.
        const PROXIMITY = 0.01;
        // Sort by severity descending so we process most severe first
        labeled.sort((a, b) => b.tierInfo.severity - a.tierInfo.severity);

        const placed = [];
        labeled.forEach(item => {
            // Check if a more-severe (or equal) label is already placed nearby
            const dominated = placed.some(p =>
                Math.abs(p.centroid[0] - item.centroid[0]) < PROXIMITY &&
                Math.abs(p.centroid[1] - item.centroid[1]) < PROXIMITY
            );
            if (!dominated) {
                placed.push(item);
            }
        });

        // Create markers for each surviving label
        placed.forEach(item => {
            const icon = L.divIcon({
                className: `zone-impact-label ${item.tierInfo.css}`,
                html: item.tierInfo.text,
                iconSize: null, // auto-size
                iconAnchor: [0, 0], // will be centered via CSS
            });
            L.marker(item.centroid, {
                icon,
                interactive: false,
                zIndexOffset: 500,
            }).addTo(this.layers.contours);
        });
    },

    // Clear contours
    clearContours() {
        this.layers.contours.clearLayers();
        this._removeLegend();
    },

    // Contour legend
    _updateLegend(features) {
        this._removeLegend();
        if (!features || features.length === 0) return;

        // Collect unique levels
        const seen = new Map();
        features.forEach(f => {
            const label = f.properties.label || '';
            if (!seen.has(label)) {
                seen.set(label, f.properties.color || '#ff0000');
            }
        });

        const legend = L.control({ position: 'bottomright' });
        legend.onAdd = () => {
            const div = L.DomUtil.create('div', 'contour-legend');
            let html = '<div class="legend-title">Concentration Zones</div>';
            for (const [label, color] of seen) {
                html += `<div class="legend-item">
                    <span class="legend-swatch" style="background:${color}"></span>
                    <span class="legend-label">${label}</span>
                </div>`;
            }
            // Add marker legend
            html += '<div class="legend-title" style="margin-top:8px">Settlements</div>';
            html += `<div class="legend-item"><span class="legend-dot" style="background:#ff0033"></span>Evacuate (FoC &gt; 100%)</div>`;
            html += `<div class="legend-item"><span class="legend-dot" style="background:#ff6600"></span>Shelter (FoC 50-100%)</div>`;
            html += `<div class="legend-item"><span class="legend-dot" style="background:#ffd700"></span>Monitor (FoC 10-50%)</div>`;
            html += `<div class="legend-item"><span class="legend-dot" style="background:#5b9bd5"></span>Detected (FoC 1-10%)</div>`;
            html += `<div class="legend-item"><span class="legend-dot" style="background:#2ecc71"></span>Safe (FoC &lt; 1%)</div>`;
            div.innerHTML = html;
            return div;
        };
        legend.addTo(this.map);
        this._legend = legend;
    },

    _removeLegend() {
        if (this._legend) {
            this.map.removeControl(this._legend);
            this._legend = null;
        }
    },

    // Show monitoring stations
    showMonitoringStations(stations) {
        this.layers.monitoring.clearLayers();

        stations.forEach(s => {
            if (!s.lat || !s.lon) return;

            const icon = L.divIcon({
                className: 'monitoring-marker',
                iconSize: [12, 12],
                iconAnchor: [6, 6],
            });

            L.marker([s.lat, s.lon], { icon })
                .bindPopup(`<div class="popup-title">${s.name}</div>
                    <div class="popup-row"><span class="popup-label">ID</span><span class="popup-value">${s.station_id}</span></div>
                    <div class="popup-row"><span class="popup-label">Channels</span><span class="popup-value">${(s.channels || []).join(', ')}</span></div>`)
                .addTo(this.layers.monitoring);
        });
    },

    // --- Wind compass overlay ---
    _windCompass: null,
    _windTrail: [],      // Recent wind directions for trail effect
    _windTimeseries: null, // Per-snapshot {ws, wd, stability, blh}

    setWindTimeseries(timeseries) {
        this._windTimeseries = timeseries;
        this._windTrail = [];
    },

    updateWindCompass(snapshotIndex) {
        if (!this._windTimeseries || !this._windTimeseries[snapshotIndex]) return;
        const w = this._windTimeseries[snapshotIndex];
        this._drawWindCompass(w.wd, w.ws, w.stability, w.blh, snapshotIndex);
    },

    // Show compass for static (non-timeseries) wind
    showWindStatic(fromDeg, speedMs) {
        this._drawWindCompass(fromDeg, speedMs, '', 0, -1);
    },

    _drawWindCompass(fromDeg, speedMs, stability, blh, snapshotIdx) {
        // Maintain trail of past directions (last 12 snapshots = ~1 hour)
        if (snapshotIdx >= 0) {
            this._windTrail.push({ wd: fromDeg, ws: speedMs });
            if (this._windTrail.length > 12) this._windTrail.shift();
        }

        if (!this._windCompass) {
            this._windCompass = L.control({ position: 'topright' });
            this._windCompass.onAdd = () => {
                const div = L.DomUtil.create('div', 'wind-compass');
                div.innerHTML = '<canvas id="wind-compass-canvas" width="140" height="170"></canvas>';
                L.DomEvent.disableClickPropagation(div);
                return div;
            };
            this._windCompass.addTo(this.map);
        }

        // Wait for canvas to be in DOM
        requestAnimationFrame(() => this._paintCompass(fromDeg, speedMs, stability, blh));
    },

    _paintCompass(fromDeg, speedMs, stability, blh) {
        const canvas = document.getElementById('wind-compass-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width, H = canvas.height;
        const cx = W / 2, cy = 65, r = 52;

        ctx.clearRect(0, 0, W, H);

        // Background
        ctx.fillStyle = 'rgba(15, 15, 30, 0.85)';
        ctx.beginPath();
        ctx.roundRect(0, 0, W, H, 8);
        ctx.fill();

        // Compass circle
        ctx.strokeStyle = 'rgba(255,255,255,0.15)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        // Cardinal directions
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const cardinals = [
            ['N', 0], ['E', 90], ['S', 180], ['W', 270],
        ];
        cardinals.forEach(([label, deg]) => {
            const rad = (deg - 90) * Math.PI / 180;
            ctx.fillText(label, cx + (r + 10) * Math.cos(rad), cy + (r + 10) * Math.sin(rad));
        });

        // Tick marks every 30 degrees
        for (let d = 0; d < 360; d += 30) {
            const rad = (d - 90) * Math.PI / 180;
            const inner = d % 90 === 0 ? r - 8 : r - 4;
            ctx.strokeStyle = d % 90 === 0 ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.15)';
            ctx.beginPath();
            ctx.moveTo(cx + inner * Math.cos(rad), cy + inner * Math.sin(rad));
            ctx.lineTo(cx + r * Math.cos(rad), cy + r * Math.sin(rad));
            ctx.stroke();
        }

        // Wind trail — fading dots showing recent wind history
        this._windTrail.forEach((t, i) => {
            const age = this._windTrail.length - 1 - i;
            const alpha = Math.max(0.08, 0.4 - age * 0.03);
            const travelDeg = (t.wd + 180) % 360;
            const rad = (travelDeg - 90) * Math.PI / 180;
            const dotR = r * 0.75;

            ctx.fillStyle = `rgba(100, 180, 255, ${alpha})`;
            ctx.beginPath();
            ctx.arc(cx + dotR * Math.cos(rad), cy + dotR * Math.sin(rad), 3, 0, Math.PI * 2);
            ctx.fill();

            // Connect trail dots
            if (i > 0) {
                const prev = this._windTrail[i - 1];
                const prevTravelDeg = (prev.wd + 180) % 360;
                const prevRad = (prevTravelDeg - 90) * Math.PI / 180;
                ctx.strokeStyle = `rgba(100, 180, 255, ${alpha * 0.5})`;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(cx + dotR * Math.cos(prevRad), cy + dotR * Math.sin(prevRad));
                ctx.lineTo(cx + dotR * Math.cos(rad), cy + dotR * Math.sin(rad));
                ctx.stroke();
            }
        });

        // Current wind arrow — FROM direction to center, then extends as travel direction
        const travelDeg = (fromDeg + 180) % 360;
        const travelRad = (travelDeg - 90) * Math.PI / 180;
        const fromRad = (fromDeg - 90) * Math.PI / 180;

        // Arrow shaft from edge (FROM side) to opposite edge (TRAVEL side)
        const arrowLen = r * 0.85;
        const tipX = cx + arrowLen * Math.cos(travelRad);
        const tipY = cy + arrowLen * Math.sin(travelRad);
        const tailX = cx + (r * 0.3) * Math.cos(fromRad);
        const tailY = cy + (r * 0.3) * Math.sin(fromRad);

        // Shaft
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();

        // Arrowhead
        const headLen = 10;
        const headAngle = 0.4;
        ctx.fillStyle = 'white';
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(
            tipX - headLen * Math.cos(travelRad - headAngle),
            tipY - headLen * Math.sin(travelRad - headAngle)
        );
        ctx.lineTo(
            tipX - headLen * Math.cos(travelRad + headAngle),
            tipY - headLen * Math.sin(travelRad + headAngle)
        );
        ctx.closePath();
        ctx.fill();

        // Center dot
        ctx.fillStyle = 'rgba(255,100,100,0.8)';
        ctx.beginPath();
        ctx.arc(cx, cy, 3, 0, Math.PI * 2);
        ctx.fill();

        // Text info below compass
        const cardinal = this._degToCardinal(fromDeg);
        ctx.fillStyle = 'white';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${speedMs.toFixed(1)} m/s from ${cardinal}`, cx, cy + r + 22);

        if (stability || blh) {
            ctx.fillStyle = 'rgba(255,255,255,0.5)';
            ctx.font = '10px sans-serif';
            const parts = [];
            if (stability) parts.push(`Stab: ${stability}`);
            if (blh) parts.push(`BLH: ${Math.round(blh)}m`);
            ctx.fillText(parts.join(' | '), cx, cy + r + 37);
        }
    },

    _degToCardinal(deg) {
        const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
                      'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
        return dirs[Math.round(deg / 22.5) % 16];
    },

    removeWindCompass() {
        if (this._windCompass) {
            this.map.removeControl(this._windCompass);
            this._windCompass = null;
        }
        this._windTrail = [];
        this._windTimeseries = null;
    },

    // Display deposition contours
    showDeposition(depositionContours) {
        this.layers.deposition.clearLayers();
        if (!depositionContours || depositionContours.length === 0) return;

        depositionContours.forEach(dep => {
            if (!dep.geojson || !dep.geojson.features) return;

            L.geoJSON(dep.geojson, {
                style: (feature) => ({
                    color: feature.properties.color || '#884444',
                    fillColor: feature.properties.color || '#884444',
                    fillOpacity: feature.properties.fill_opacity || 0.3,
                    weight: 2,
                    opacity: 0.7,
                    dashArray: '4 4',
                }),
                onEachFeature: (feature, layer) => {
                    const props = feature.properties;
                    layer.bindPopup(`<div class="popup-title">Ground Deposition</div>
                        <div class="popup-row"><span class="popup-label">Chemical</span><span class="popup-value">${dep.chemical_id || ''}</span></div>
                        <div class="popup-row"><span class="popup-label">Level</span><span class="popup-value">${props.label || ''}</span></div>
                        <div class="popup-row"><span class="popup-label">Max</span><span class="popup-value">${(dep.max_deposition_ugm2 || 0).toFixed(0)} \u00B5g/m\u00B2</span></div>`);
                },
            }).addTo(this.layers.deposition);
        });

        console.log(`Deposition: ${depositionContours.length} chemical layers rendered`);
    },

    // Display toxic load (cumulative dose) contours
    showToxicLoad(toxicLoadContours) {
        this.layers.toxicLoad.clearLayers();
        if (!toxicLoadContours || toxicLoadContours.length === 0) return;

        toxicLoadContours.forEach(tlc => {
            if (!tlc.geojson || !tlc.geojson.features) return;

            L.geoJSON(tlc.geojson, {
                style: (feature) => ({
                    color: feature.properties.color || '#8e44ad',
                    fillColor: feature.properties.color || '#8e44ad',
                    fillOpacity: feature.properties.fill_opacity || 0.25,
                    weight: 2,
                    opacity: 0.7,
                    dashArray: '6 3',
                }),
                onEachFeature: (feature, layer) => {
                    layer.bindPopup(this._toxicLoadPopup(tlc, feature.properties), { maxWidth: 280 });
                },
            }).addTo(this.layers.toxicLoad);
        });

        console.log(`Toxic load: ${toxicLoadContours.length} layers rendered`);
    },

    _toxicLoadPopup(tlc, props) {
        const label = props.label || '';

        // Parse label like "Sulfur Dioxide toxic load: harmful (prolonged)" or "Combined toxic load: minimal impact"
        let chemical = tlc.chemical_id === 'combined' ? 'All chemicals' : '';
        let severity = '';
        const match = label.match(/^(.+?)\s+toxic load:\s*(.+)$/);
        if (match) {
            if (!chemical) chemical = match[1];
            severity = match[2];
        }

        // Map severity to human-readable impact
        const severityInfo = {
            'minimal impact': { text: 'Low cumulative dose', cls: 'safe', desc: 'Below health concern for any exposure duration' },
            'harmful (prolonged)': { text: 'Harmful with prolonged exposure', cls: 'warning', desc: 'Extended exposure (hours) may cause health effects' },
            'harmful (acute)': { text: 'Harmful — acute dose', cls: 'danger', desc: 'Significant dose even with short exposure' },
        };
        const info = severityInfo[severity] || { text: severity || 'Cumulative exposure zone', cls: 'caution', desc: '' };

        let html = `<div class="popup-title">${chemical || 'Toxic Load'}</div>`;
        html += `<div class="popup-action-box ${info.cls}">
            <span class="popup-action-label">${info.text}</span>
            ${info.desc ? `<span class="popup-action-desc">${info.desc}</span>` : ''}
        </div>`;

        return html;
    },

    // Update source location for a scenario
    setSource(lat, lon) {
        this.addSourceMarker(lat, lon);
        this.addDistanceRings(lat, lon);
    },

    // Fly to area showing the plume. `layers.contours` is an L.layerGroup, which
    // has no getBounds(); union the bounds of its child geoJSON layers instead.
    fitToContours() {
        const bounds = L.latLngBounds([]);
        this.layers.contours.eachLayer((layer) => {
            if (typeof layer.getBounds === 'function') {
                const b = layer.getBounds();
                if (b && b.isValid()) bounds.extend(b);
            }
        });
        if (bounds.isValid()) {
            this.map.fitBounds(bounds.pad(0.2));
        }
    },
};
