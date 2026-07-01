/**
 * Protocol module — renders emergency response protocol in the sidebar.
 */
const Protocol = {
    currentData: null,

    /**
     * Load and display protocol for the current scenario.
     * @param {string} scenarioId
     * @param {Object} params - {date, time, wind_speed_ms, wind_dir_deg}
     */
    async load(scenarioId, params) {
        const panel = document.getElementById('protocol-panel');
        const body = document.getElementById('protocol-body');
        if (!panel || !body) return;

        panel.classList.remove('hidden');
        body.innerHTML = '<div class="spinner"></div> Generating protocol...';

        try {
            this.currentData = await API.getProtocol(scenarioId, params);
            this.render(this.currentData);
        } catch (e) {
            body.innerHTML = `<div style="color:var(--red)">Failed to generate protocol: ${e.message}</div>`;
        }
    },

    render(data) {
        const body = document.getElementById('protocol-body');
        if (!body || !data) return;

        let html = '';

        // Scenario summary
        html += `<div class="protocol-section">
            <div class="protocol-section-title">Scenario: ${data.scenario.name}</div>
            <div class="protocol-meta">${data.scenario.facility} | ${data.scenario.severity}</div>
            <div class="protocol-meta">Wind from ${data.conditions.wind_from} at ${data.conditions.wind_speed_ms} m/s | Plume ${data.conditions.plume_direction}</div>
        </div>`;

        // Population summary
        const s = data.summary;
        html += `<div class="protocol-section">
            <div class="protocol-section-title">Affected Population</div>
            <div class="protocol-stats">`;
        if (s.evacuate_population > 0) {
            html += `<div class="protocol-stat evac"><span class="stat-num">${s.evacuate_population.toLocaleString()}</span><span class="stat-label">Evacuate (${s.evacuate_count} locations)</span></div>`;
        }
        if (s.shelter_population > 0) {
            html += `<div class="protocol-stat shelter"><span class="stat-num">${s.shelter_population.toLocaleString()}</span><span class="stat-label">Shelter (${s.shelter_count} locations)</span></div>`;
        }
        if (s.monitor_population > 0) {
            html += `<div class="protocol-stat monitor"><span class="stat-num">${s.monitor_population.toLocaleString()}</span><span class="stat-label">Monitor (${s.monitor_count} locations)</span></div>`;
        }
        html += '</div></div>';

        // Immediate actions
        if (data.general_instructions && data.general_instructions.immediate) {
            html += `<div class="protocol-section">
                <div class="protocol-section-title">Immediate Actions</div>
                <ul class="protocol-list">`;
            data.general_instructions.immediate.forEach(item => {
                html += `<li>${item}</li>`;
            });
            html += '</ul></div>';
        }

        // Evacuation locations
        if (data.actions.evacuate && data.actions.evacuate.length > 0) {
            html += `<div class="protocol-section protocol-danger">
                <div class="protocol-section-title">EVACUATE</div>`;
            data.actions.evacuate.forEach(loc => {
                const arrival = loc.first_arrival_min ? `${loc.first_arrival_min.toFixed(0)} min` : '?';
                html += `<div class="protocol-location">
                    <span class="protocol-loc-name">${loc.name}</span>
                    <span class="protocol-loc-pop">${(loc.population || 0).toLocaleString()} pop</span>
                    <span class="protocol-loc-arrival">Arrival: ${arrival}</span>
                </div>`;
            });
            html += '</div>';
        }

        // Shelter locations
        if (data.actions.shelter_in_place && data.actions.shelter_in_place.length > 0) {
            html += `<div class="protocol-section protocol-warning">
                <div class="protocol-section-title">SHELTER IN PLACE</div>`;
            data.actions.shelter_in_place.forEach(loc => {
                const arrival = loc.first_arrival_min ? `${loc.first_arrival_min.toFixed(0)} min` : '?';
                html += `<div class="protocol-location">
                    <span class="protocol-loc-name">${loc.name}</span>
                    <span class="protocol-loc-pop">${(loc.population || 0).toLocaleString()} pop</span>
                    <span class="protocol-loc-arrival">Arrival: ${arrival}</span>
                </div>`;
            });
            html += '</div>';
        }

        // Shelter instructions
        if (data.general_instructions && data.general_instructions.shelter_in_place) {
            html += `<div class="protocol-section">
                <div class="protocol-section-title">Shelter Instructions</div>
                <ul class="protocol-list">`;
            data.general_instructions.shelter_in_place.forEach(item => {
                html += `<li>${item}</li>`;
            });
            html += '</ul></div>';
        }

        // Chemical-specific guidance
        if (data.chemical_guidance && data.chemical_guidance.length > 0) {
            html += `<div class="protocol-section">
                <div class="protocol-section-title">Chemical Guidance</div>`;
            data.chemical_guidance.forEach(chem => {
                html += `<div class="protocol-chem">
                    <div class="protocol-chem-name">${chem.name} (${chem.id})</div>
                    <div class="protocol-chem-detail">${chem.health_notes}</div>
                </div>`;
            });
            html += '</div>';
        }

        // All-clear criteria
        if (data.all_clear_criteria && data.all_clear_criteria.length > 0) {
            html += `<div class="protocol-section">
                <div class="protocol-section-title">All-Clear Criteria</div>
                <ul class="protocol-list">`;
            data.all_clear_criteria.forEach(c => {
                html += `<li>${c}</li>`;
            });
            html += '</ul></div>';
        }

        body.innerHTML = html;
    },
};
