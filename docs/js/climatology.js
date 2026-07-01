/**
 * Climatology module — fetches climate context, renders wind rose,
 * displays statistics and weather scenario info.
 */
const Climatology = {
    _currentContext: null,

    init() {
        // Wire weather scenario selector
        const weatherSel = document.getElementById('weather-scenario');
        if (weatherSel) {
            weatherSel.addEventListener('change', () => {
                // Show/hide custom overrides
                const custom = document.getElementById('custom-overrides');
                if (custom) {
                    custom.classList.toggle('hidden', weatherSel.value !== 'custom');
                }
                this.refresh();
            });
        }

        // Wire custom override fields to re-fetch context
        for (const id of ['plan-month', 'custom-hour', 'custom-ws', 'custom-wd', 'custom-stability']) {
            const el = document.getElementById(id);
            if (el) el.addEventListener('change', () => {
                if (weatherSel && weatherSel.value === 'custom') this.refresh();
            });
        }

        // Initial fetch
        this.refresh();
    },

    async refresh() {
        const weatherSel = document.getElementById('weather-scenario');
        const scenario = weatherSel ? weatherSel.value : 'summer_sea_breeze';

        try {
            let ctx;
            if (scenario === 'custom') {
                const month = parseInt(document.getElementById('plan-month')?.value) || 3;
                const hour = document.getElementById('custom-hour')?.value;
                ctx = await API.getClimatologyContext(
                    month,
                    hour !== '' ? parseInt(hour) : null,
                    null,
                    null
                );
            } else {
                ctx = await API.getClimatologyContext(null, null, null, scenario);
            }
            this._currentContext = ctx;
            this._renderWeatherInfo(ctx);
            this._renderContext(ctx);
        } catch (e) {
            console.warn('Climatology context not available:', e);
            this._showUnavailable();
        }
    },

    _renderWeatherInfo(ctx) {
        const infoEl = document.getElementById('weather-info');
        if (!infoEl) return;

        const ws = ctx?.weather_scenario;
        if (!ws) {
            infoEl.innerHTML = '';
            return;
        }

        const hazardColors = {
            very_high: '#8b0000',
            high: 'var(--red)',
            medium: 'var(--orange)',
            moderate: 'var(--orange)',
            low: 'var(--green)',
            varies: 'var(--text-secondary)',
            unknown: 'var(--text-secondary)',
        };
        const color = hazardColors[ws.hazard] || hazardColors.unknown;

        infoEl.innerHTML = `
            <div class="weather-hazard" style="border-left: 3px solid ${color}; padding-left: 8px;">
                <div class="weather-hazard-label" style="color:${color}; font-weight:600; font-size:12px; text-transform:uppercase;">
                    ${ws.hazard} hazard
                </div>
                <div class="weather-desc">${ws.description}</div>
                ${ws.hazard_reason ? `<div class="weather-reason">${ws.hazard_reason}</div>` : ''}
            </div>
        `;
    },

    _renderContext(ctx) {
        const container = document.getElementById('climate-context');
        const statsEl = document.getElementById('climate-stats');
        if (!container || !statsEl) return;

        if (!ctx || !ctx.available) {
            this._showUnavailable();
            return;
        }

        container.classList.remove('hidden');

        // Render wind rose
        this._drawWindRose(ctx.wind_direction);

        // Render stats
        const stab = ctx.stability || {};
        const predominant = stab.predominant || 'D';
        const stabNames = {
            A: 'Very Unstable', B: 'Mod. Unstable', C: 'Sl. Unstable',
            D: 'Neutral', E: 'Stable', F: 'Very Stable',
        };

        statsEl.innerHTML = `
            <div class="ctx-row"><span class="ctx-label">Wind</span>
                <span>${ctx.wind_speed?.p50?.toFixed(1) || '?'} m/s from ${this._compass(ctx.wind_direction?.prevailing_deg)}</span></div>
            <div class="ctx-row"><span class="ctx-label">Stability</span>
                <span>${predominant} — ${stabNames[predominant] || predominant}</span></div>
            <div class="ctx-row"><span class="ctx-label">BLH</span>
                <span>${ctx.blh?.mean?.toFixed(0) || '?'}m (${ctx.blh?.p10?.toFixed(0)}-${ctx.blh?.p90?.toFixed(0)})</span></div>
            <div class="ctx-row"><span class="ctx-label">Temp</span>
                <span>${ctx.temperature_C?.mean?.toFixed(0) || '?'}°C</span></div>
            ${ctx.summary ? `<div class="ctx-summary">${ctx.summary}</div>` : ''}
            ${this._renderStabilityBar(stab)}
        `;

        // Auto-fill custom overrides with climatological values
        const wsInput = document.getElementById('custom-ws');
        const wdInput = document.getElementById('custom-wd');
        if (wsInput && !wsInput.value) wsInput.placeholder = `${ctx.wind_speed?.p50?.toFixed(1) || 3}`;
        if (wdInput && !wdInput.value) wdInput.placeholder = `${ctx.wind_direction?.prevailing_deg?.toFixed(0) || 270}`;
    },

    _renderStabilityBar(stab) {
        const classes = ['A', 'B', 'C', 'D', 'E', 'F'];
        const colors = {
            A: '#e74c3c', B: '#e67e22', C: '#f1c40f',
            D: '#2ecc71', E: '#3498db', F: '#9b59b6',
        };
        let bars = '';
        for (const cls of classes) {
            const pct = ((stab[cls] || 0) * 100).toFixed(0);
            if (pct > 0) {
                bars += `<div class="stab-bar" style="width:${Math.max(pct, 3)}%;background:${colors[cls]}" title="${cls}: ${pct}%">${cls}</div>`;
            }
        }
        return bars ? `<div class="ctx-row"><span class="ctx-label">Stability dist.</span></div><div class="stab-bar-container">${bars}</div>` : '';
    },

    _showUnavailable() {
        const container = document.getElementById('climate-context');
        const statsEl = document.getElementById('climate-stats');
        if (container) container.classList.remove('hidden');
        if (statsEl) {
            statsEl.innerHTML = '<div class="ctx-summary">Climatology data not yet available. Run build_climatology.py to generate.</div>';
        }
    },

    _drawWindRose(wd) {
        const canvas = document.getElementById('wind-rose-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const w = canvas.width;
        const h = canvas.height;
        const cx = w / 2;
        const cy = h / 2;
        const maxR = Math.min(cx, cy) - 15;

        ctx.clearRect(0, 0, w, h);

        // Background circles
        ctx.strokeStyle = '#555';
        ctx.lineWidth = 0.5;
        for (let r of [0.33, 0.66, 1.0]) {
            ctx.beginPath();
            ctx.arc(cx, cy, maxR * r, 0, Math.PI * 2);
            ctx.stroke();
        }

        // Cardinal direction labels
        ctx.fillStyle = '#aaa';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
        for (let i = 0; i < 8; i++) {
            const angle = (i * 45 - 90) * Math.PI / 180;
            const lx = cx + (maxR + 10) * Math.cos(angle);
            const ly = cy + (maxR + 10) * Math.sin(angle);
            ctx.fillText(labels[i], lx, ly);
        }

        // Wind rose sectors
        const rose = wd?.rose_8;
        if (!rose || rose.length !== 8) return;

        const maxFreq = Math.max(...rose, 0.01);
        const sectorAngle = Math.PI / 4; // 45 degrees

        for (let i = 0; i < 8; i++) {
            const freq = rose[i];
            if (freq <= 0) continue;

            const r = (freq / maxFreq) * maxR * 0.9;
            const centerAngle = (i * 45 - 90) * Math.PI / 180;
            const halfSector = sectorAngle / 2 - 0.02;

            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, r, centerAngle - halfSector, centerAngle + halfSector);
            ctx.closePath();

            const intensity = freq / maxFreq;
            const hue = 210 - intensity * 150;
            ctx.fillStyle = `hsla(${hue}, 70%, 55%, 0.7)`;
            ctx.fill();
            ctx.strokeStyle = `hsla(${hue}, 70%, 40%, 0.9)`;
            ctx.lineWidth = 1;
            ctx.stroke();
        }

        // Prevailing direction arrow
        if (wd?.prevailing_deg !== undefined) {
            const arrowAngle = (wd.prevailing_deg - 90) * Math.PI / 180;
            const arrowR = maxR * 0.5;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + arrowR * Math.cos(arrowAngle), cy + arrowR * Math.sin(arrowAngle));
            ctx.strokeStyle = '#ff4444';
            ctx.lineWidth = 2;
            ctx.stroke();

            // Arrowhead
            const tipX = cx + arrowR * Math.cos(arrowAngle);
            const tipY = cy + arrowR * Math.sin(arrowAngle);
            const headLen = 8;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX - headLen * Math.cos(arrowAngle - 0.3), tipY - headLen * Math.sin(arrowAngle - 0.3));
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX - headLen * Math.cos(arrowAngle + 0.3), tipY - headLen * Math.sin(arrowAngle + 0.3));
            ctx.stroke();
        }
    },

    _compass(deg) {
        if (deg === undefined || deg === null) return '?';
        const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
        return dirs[Math.round(deg / 45) % 8];
    },
};
