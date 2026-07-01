/**
 * Utility functions — formatting, coordinate helpers, color scales.
 */
const Utils = {

    /**
     * Format concentration with appropriate units.
     * @param {number} ugm3 - Concentration in ug/m3
     * @param {number} ppb_to_ugm3 - Conversion factor
     * @returns {string} Formatted string
     */
    formatConcentration(ugm3, ppb_to_ugm3) {
        if (ugm3 <= 0) return '0';
        if (ppb_to_ugm3 && ppb_to_ugm3 > 0) {
            const ppm = ugm3 / (ppb_to_ugm3 * 1000);
            if (ppm >= 1) return `${ppm.toFixed(1)} ppm`;
            const ppb = ugm3 / ppb_to_ugm3;
            if (ppb >= 1) return `${ppb.toFixed(0)} ppb`;
        }
        if (ugm3 >= 1000) return `${(ugm3 / 1000).toFixed(1)} mg/m\u00B3`;
        if (ugm3 >= 1) return `${ugm3.toFixed(1)} \u00B5g/m\u00B3`;
        return `${(ugm3 * 1000).toFixed(1)} ng/m\u00B3`;
    },

    /**
     * Format time offset from strike as T+H:MM.
     * @param {Date|string} strikeTime
     * @param {Date|string} currentTime
     * @returns {string}
     */
    formatTimeOffset(strikeTime, currentTime) {
        const t0 = new Date(strikeTime);
        const t1 = new Date(currentTime);
        const diffMin = Math.round((t1 - t0) / 60000);
        if (diffMin < 0) return 'T-' + this._hhmm(-diffMin);
        return 'T+' + this._hhmm(diffMin);
    },

    _hhmm(totalMin) {
        const h = Math.floor(totalMin / 60);
        const m = totalMin % 60;
        return `${h}:${String(m).padStart(2, '0')}`;
    },

    /**
     * Format a Date as local HH:MM.
     * @param {Date|string} dt
     * @returns {string}
     */
    formatLocalTime(dt) {
        const d = new Date(dt);
        return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    },

    /**
     * Format a Date as local YYYY-MM-DD HH:MM.
     * @param {Date|string} dt
     * @returns {string}
     */
    formatDateTime(dt) {
        const d = new Date(dt);
        const date = d.toLocaleDateString('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' });
        const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        return `${date} ${time}`;
    },

    /**
     * Format population number with commas.
     * @param {number} pop
     * @returns {string}
     */
    formatPopulation(pop) {
        if (!pop || pop <= 0) return '0';
        return pop.toLocaleString();
    },

    /**
     * Format distance in km with appropriate precision.
     * @param {number} km
     * @returns {string}
     */
    formatDistance(km) {
        if (km < 1) return `${(km * 1000).toFixed(0)} m`;
        if (km < 10) return `${km.toFixed(1)} km`;
        return `${km.toFixed(0)} km`;
    },

    /**
     * Format wind direction as compass string.
     * @param {number} deg - Meteorological direction (FROM)
     * @returns {string}
     */
    compassDirection(deg) {
        const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
                      'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
        const idx = Math.round(deg / 22.5) % 16;
        return dirs[idx];
    },

    /**
     * Format wind as "X.X m/s from DIR".
     * @param {number} speed_ms
     * @param {number} dir_deg
     * @returns {string}
     */
    formatWind(speed_ms, dir_deg) {
        return `${speed_ms.toFixed(1)} m/s from ${this.compassDirection(dir_deg)}`;
    },

    /**
     * Haversine distance between two lat/lon points in km.
     */
    haversineKm(lat1, lon1, lat2, lon2) {
        const R = 6371;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 +
                  Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                  Math.sin(dLon / 2) ** 2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    },

    /**
     * Get color for recommended action.
     * @param {string} action
     * @returns {string} CSS color
     */
    actionColor(action) {
        const colors = {
            evacuate: 'var(--red)',
            shelter_in_place: 'var(--orange)',
            monitor: 'var(--yellow)',
            all_clear: 'var(--green)',
        };
        return colors[action] || '#666';
    },

    /**
     * Get badge CSS class for recommended action.
     * @param {string} action
     * @returns {string}
     */
    actionBadgeClass(action) {
        const classes = {
            evacuate: 'badge-evacuate',
            shelter_in_place: 'badge-shelter',
            monitor: 'badge-monitor',
            all_clear: 'badge-clear',
        };
        return classes[action] || 'badge-clear';
    },

    /**
     * Format a recommended action for display.
     * @param {string} action
     * @returns {string}
     */
    formatAction(action) {
        return (action || 'all_clear').replace(/_/g, ' ');
    },

    /**
     * Color scale for FoC (fraction of concern) values.
     * @param {number} foc - 0 to >1
     * @returns {string} hex color
     */
    focColor(foc) {
        if (foc >= 1.0) return '#ff0033';
        if (foc >= 0.5) return '#ff6600';
        if (foc >= 0.1) return '#ffd700';
        if (foc > 0) return '#5b9bd5';
        return '#666666';
    },

    /**
     * Severity color.
     * @param {string} severity
     * @returns {string}
     */
    severityColor(severity) {
        const map = {
            low: 'var(--green)',
            low_toxic: 'var(--green)',
            moderate: 'var(--yellow)',
            high: 'var(--orange)',
            very_high: 'var(--red)',
            catastrophic: '#8b0000',
        };
        return map[severity] || '#666';
    },

    /**
     * Debounce helper.
     */
    debounce(fn, delay) {
        let timer;
        return function (...args) {
            clearTimeout(timer);
            timer = setTimeout(() => fn.apply(this, args), delay);
        };
    },
};
