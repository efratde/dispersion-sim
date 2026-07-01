/**
 * Charts module — canvas-based exposure timeline and station history charts.
 * No external dependencies. Uses HTML5 Canvas 2D.
 */
const Charts = {

    // Chart dimensions
    WIDTH: 320,
    HEIGHT: 160,
    PADDING: { top: 20, right: 20, bottom: 30, left: 50 },

    // Chemical colors
    CHEM_COLORS: {
        SO2: '#ffd700',
        H2S: '#ff6600',
        CS2: '#5b9bd5',
        Br2: '#8b4513',
        Cl2: '#2ecc71',
        NH3: '#9b59b6',
        Benzene: '#e74c3c',
        Toluene: '#3498db',
        CH3Br: '#e67e22',
        Chlorpyrifos: '#1abc9c',
    },

    /**
     * Create an exposure timeline chart for a location popup.
     * Shows concentration vs time for each chemical at that location.
     *
     * @param {Object} exposureData - {chemicals: {chem_id: {peak_concentration_ugm3, peak_time, ...}}}
     * @param {string} strikeTime - ISO string of strike time
     * @param {string[]} snapshotTimes - Array of ISO time strings
     * @returns {HTMLCanvasElement|null}
     */
    createExposureChart(exposureData, strikeTime, snapshotTimes) {
        if (!exposureData || !exposureData.chemicals) return null;

        const chemicals = exposureData.chemicals;
        const chemIds = Object.keys(chemicals).filter(c => chemicals[c].peak_concentration_ugm3 > 0);
        if (chemIds.length === 0) return null;

        const canvas = document.createElement('canvas');
        canvas.width = this.WIDTH;
        canvas.height = this.HEIGHT;
        canvas.style.width = this.WIDTH + 'px';
        canvas.style.height = this.HEIGHT + 'px';
        const ctx = canvas.getContext('2d');

        // Background
        ctx.fillStyle = 'rgba(15, 52, 96, 0.9)';
        ctx.fillRect(0, 0, this.WIDTH, this.HEIGHT);

        const p = this.PADDING;
        const plotW = this.WIDTH - p.left - p.right;
        const plotH = this.HEIGHT - p.top - p.bottom;

        // Find time range
        const t0 = new Date(strikeTime).getTime();
        const times = (snapshotTimes || []).map(t => new Date(t).getTime());
        const tMax = times.length > 0 ? Math.max(...times) : t0 + 6 * 3600000;
        const duration = tMax - t0;

        // Find max concentration
        let maxConc = 0;
        chemIds.forEach(c => {
            maxConc = Math.max(maxConc, chemicals[c].peak_concentration_ugm3);
        });
        if (maxConc <= 0) return null;
        maxConc *= 1.2; // headroom

        // Draw axes
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.left, p.top);
        ctx.lineTo(p.left, p.top + plotH);
        ctx.lineTo(p.left + plotW, p.top + plotH);
        ctx.stroke();

        // X-axis labels (hours)
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '10px -apple-system, sans-serif';
        ctx.textAlign = 'center';
        const totalHours = duration / 3600000;
        const tickInterval = totalHours <= 6 ? 1 : totalHours <= 12 ? 2 : 4;
        for (let h = 0; h <= totalHours; h += tickInterval) {
            const x = p.left + (h / totalHours) * plotW;
            ctx.fillText(`T+${h}h`, x, p.top + plotH + 14);
            // Grid line
            ctx.strokeStyle = 'rgba(255,255,255,0.08)';
            ctx.beginPath();
            ctx.moveTo(x, p.top);
            ctx.lineTo(x, p.top + plotH);
            ctx.stroke();
        }

        // Y-axis labels
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        const nYTicks = 4;
        for (let i = 0; i <= nYTicks; i++) {
            const val = (maxConc * i / nYTicks);
            const y = p.top + plotH - (i / nYTicks) * plotH;
            let label;
            if (val >= 1000) label = (val / 1000).toFixed(1) + 'k';
            else label = val.toFixed(0);
            ctx.fillText(label, p.left - 4, y + 3);
        }

        // Y-axis label
        ctx.save();
        ctx.translate(10, p.top + plotH / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.font = '9px -apple-system, sans-serif';
        ctx.fillText('\u00B5g/m\u00B3', 0, 0);
        ctx.restore();

        // Draw a simple peak indicator for each chemical
        // (We don't have the full time series in the popup data, just peak info)
        chemIds.forEach((chemId, idx) => {
            const chem = chemicals[chemId];
            const color = this.CHEM_COLORS[chemId] || `hsl(${idx * 60}, 70%, 60%)`;
            const peakUgm3 = chem.peak_concentration_ugm3;
            const peakTime = chem.peak_time ? new Date(chem.peak_time).getTime() : t0 + duration * 0.5;

            // Draw a bell-curve approximation centered at peak time
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.beginPath();

            const peakX = p.left + ((peakTime - t0) / duration) * plotW;
            const peakY = p.top + plotH - (peakUgm3 / maxConc) * plotH;
            const spread = plotW * 0.15; // approximate width of exposure bell

            for (let px = 0; px <= plotW; px += 2) {
                const x = p.left + px;
                const t = (px - (peakX - p.left)) / spread;
                const y = p.top + plotH - (peakUgm3 / maxConc) * plotH * Math.exp(-0.5 * t * t);
                if (px === 0) ctx.moveTo(x, Math.min(y, p.top + plotH));
                else ctx.lineTo(x, Math.min(y, p.top + plotH));
            }
            ctx.stroke();

            // Peak marker
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(peakX, peakY, 3, 0, Math.PI * 2);
            ctx.fill();

            // Label
            ctx.font = '10px -apple-system, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(chemId, peakX + 6, peakY - 2);
        });

        return canvas;
    },

    /**
     * Show station history data in a popup or panel.
     * Called from Monitoring.showHistory().
     *
     * @param {string} stationName
     * @param {Object} data - {SO2: [{time, value}], H2S: [{time, value}], ...}
     */
    showStationHistory(stationName, data) {
        const params = Object.keys(data).filter(k => data[k] && data[k].length > 0);
        if (params.length === 0) {
            console.log('No history data for', stationName);
            return;
        }

        // Create or reuse a floating panel
        let panel = document.getElementById('chart-panel');
        if (!panel) {
            panel = document.createElement('div');
            panel.id = 'chart-panel';
            panel.className = 'chart-floating-panel';
            panel.innerHTML = `
                <div class="chart-panel-header">
                    <span class="chart-panel-title"></span>
                    <button onclick="Charts.closePanel()" style="background:none;border:none;color:var(--text-secondary);cursor:pointer;font-size:16px">\u2715</button>
                </div>
                <div class="chart-panel-body"></div>
            `;
            document.getElementById('map').appendChild(panel);
        }
        panel.querySelector('.chart-panel-title').textContent = stationName;
        panel.style.display = 'block';

        const body = panel.querySelector('.chart-panel-body');
        body.innerHTML = '';

        // Create a chart for each parameter
        params.forEach(param => {
            const readings = data[param];
            if (readings.length < 2) return;

            const canvas = this._createTimeSeriesChart(readings, param);
            if (canvas) {
                const wrapper = document.createElement('div');
                wrapper.style.marginBottom = '8px';
                wrapper.appendChild(canvas);
                body.appendChild(wrapper);
            }
        });
    },

    closePanel() {
        const panel = document.getElementById('chart-panel');
        if (panel) panel.style.display = 'none';
    },

    _createTimeSeriesChart(readings, paramName) {
        const canvas = document.createElement('canvas');
        canvas.width = this.WIDTH;
        canvas.height = 120;
        canvas.style.width = this.WIDTH + 'px';
        canvas.style.height = '120px';
        const ctx = canvas.getContext('2d');

        const p = { top: 16, right: 10, bottom: 24, left: 45 };
        const plotW = this.WIDTH - p.left - p.right;
        const plotH = 120 - p.top - p.bottom;

        // Background
        ctx.fillStyle = 'rgba(15, 52, 96, 0.95)';
        ctx.fillRect(0, 0, this.WIDTH, 120);

        // Title
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 11px -apple-system, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(paramName, p.left, 12);

        // Time and value ranges
        const times = readings.map(r => new Date(r.time).getTime());
        const values = readings.map(r => r.value);
        const tMin = Math.min(...times);
        const tMax = Math.max(...times);
        const vMax = Math.max(...values) * 1.2 || 1;
        const duration = tMax - tMin || 1;

        // Axes
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.left, p.top);
        ctx.lineTo(p.left, p.top + plotH);
        ctx.lineTo(p.left + plotW, p.top + plotH);
        ctx.stroke();

        // Draw line
        const color = this.CHEM_COLORS[paramName] || '#5b9bd5';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        readings.forEach((r, i) => {
            const x = p.left + ((times[i] - tMin) / duration) * plotW;
            const y = p.top + plotH - (r.value / vMax) * plotH;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();

        // Fill under
        ctx.lineTo(p.left + plotW, p.top + plotH);
        ctx.lineTo(p.left, p.top + plotH);
        ctx.closePath();
        ctx.fillStyle = color.replace(')', ', 0.15)').replace('rgb', 'rgba');
        // Simple alpha for hex colors
        ctx.globalAlpha = 0.15;
        ctx.fill();
        ctx.globalAlpha = 1.0;

        // X axis: time labels
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '9px -apple-system, sans-serif';
        ctx.textAlign = 'center';
        const nLabels = 4;
        for (let i = 0; i <= nLabels; i++) {
            const t = new Date(tMin + (i / nLabels) * duration);
            const x = p.left + (i / nLabels) * plotW;
            ctx.fillText(t.toLocaleTimeString('en-US', {hour:'2-digit', minute:'2-digit'}), x, p.top + plotH + 14);
        }

        // Y axis: value labels
        ctx.textAlign = 'right';
        for (let i = 0; i <= 3; i++) {
            const val = vMax * i / 3;
            const y = p.top + plotH - (i / 3) * plotH;
            ctx.fillText(val.toFixed(0), p.left - 3, y + 3);
        }

        return canvas;
    },
};
