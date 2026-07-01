/**
 * Sidebar panel management — scenario info, exposure list.
 */
const Panels = {

    showScenarioInfo(scenario) {
        const panel = document.getElementById('info-panel');
        const container = document.getElementById('scenario-info');
        panel.classList.remove('hidden');

        const sevClass = `severity-${scenario.severity}`;

        let chemsHtml = '<div class="chem-list">';
        (scenario.chemicals || []).forEach(c => {
            chemsHtml += `<span class="chem-pill">${c}</span>`;
        });
        chemsHtml += '</div>';

        container.innerHTML = `
            <div class="info-row">
                <span class="info-label">Facility</span>
                <span class="info-value">${scenario.facility}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Severity</span>
                <span class="severity-badge ${sevClass}">${scenario.severity}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Duration</span>
                <span class="info-value">${scenario.duration_hours}h</span>
            </div>
            <div class="info-row">
                <span class="info-label">Chemicals</span>
            </div>
            ${chemsHtml}
            ${scenario.description ? `<div style="margin-top:8px;font-size:12px;color:var(--text-secondary)">${scenario.description}</div>` : ''}
        `;
    },

    showExposureList(exposures) {
        const panel = document.getElementById('exposure-panel');
        const container = document.getElementById('exposure-list');
        panel.classList.remove('hidden');

        if (!exposures || Object.keys(exposures).length === 0) {
            container.innerHTML = '<div style="color:var(--text-secondary);font-size:13px">No exposure data yet</div>';
            return;
        }

        // Sort by FoC descending
        const sorted = Object.entries(exposures)
            .sort((a, b) => (b[1].fraction_of_concern_max || 0) - (a[1].fraction_of_concern_max || 0));

        // Summary counts
        const total = sorted.length;
        const exposed = sorted.filter(([,e]) => e.ever_exposed).length;
        const evacuate = sorted.filter(([,e]) => e.recommended_action === 'evacuate').length;
        const shelter = sorted.filter(([,e]) => e.recommended_action === 'shelter_in_place').length;
        const monitor = sorted.filter(([,e]) => e.recommended_action === 'monitor').length;

        let html = '<div class="exposure-summary">';
        html += `<span class="exp-sum-total">${exposed}/${total} exposed</span>`;
        if (evacuate > 0) html += `<span class="exp-sum-tag evac">${evacuate} evacuate</span>`;
        if (shelter > 0) html += `<span class="exp-sum-tag shelt">${shelter} shelter</span>`;
        if (monitor > 0) html += `<span class="exp-sum-tag mon">${monitor} monitor</span>`;
        html += '</div>';

        sorted.forEach(([name, exp]) => {
            if (!exp.ever_exposed) return;

            const foc = exp.fraction_of_concern_max || 0;
            const action = exp.recommended_action || 'all_clear';
            const arrivalStr = exp.first_arrival_min ? `${exp.first_arrival_min.toFixed(0)}m` : '-';
            const popStr = exp.population ? exp.population.toLocaleString() : '';

            // FoC bar width (capped at 100%)
            const barPct = Math.min(foc * 100, 100);
            const barColor = foc >= 1.0 ? '#ff0033' : foc >= 0.5 ? '#ff6600' : foc >= 0.1 ? '#ffd700' : '#5b9bd5';

            const badgeClass = {
                evacuate: 'badge-evacuate',
                shelter_in_place: 'badge-shelter',
                monitor: 'badge-monitor',
                all_clear: 'badge-clear',
            }[action] || 'badge-clear';

            const actionLabel = {
                evacuate: 'EVAC',
                shelter_in_place: 'SHELTER',
                monitor: 'MONITOR',
                all_clear: 'LOW',
            }[action] || 'OK';

            html += `
                <div class="exposure-item" data-location="${name}">
                    <div class="exp-item-top">
                        <span class="name">${name}</span>
                        <span class="exp-meta">${popStr ? popStr + ' pop' : ''} ${arrivalStr !== '-' ? '| ' + arrivalStr : ''}</span>
                        <span class="badge ${badgeClass}">${actionLabel}</span>
                    </div>
                    <div class="exp-item-bar">
                        <div class="exp-bar-fill" style="width:${Math.max(barPct, 0.5)}%;background:${barColor}"></div>
                    </div>
                    <div class="exp-item-foc">${(foc * 100).toFixed(1)}% of health threshold</div>
                </div>
            `;
        });

        if (exposed === 0) {
            html += '<div style="color:var(--text-secondary);font-size:13px;padding:8px">No locations exposed</div>';
        }

        container.innerHTML = html;

        // Click handler: fly to location on map
        container.querySelectorAll('.exposure-item').forEach(el => {
            el.addEventListener('click', () => {
                const locName = el.dataset.location;
                const exp = exposures[locName];
                if (exp && MapModule.map) {
                    MapModule.map.flyTo([exp.lat, exp.lon], 13, { duration: 1 });
                }
            });
        });
    },

    hideAll() {
        document.getElementById('info-panel').classList.add('hidden');
        document.getElementById('timeline-panel').classList.add('hidden');
        document.getElementById('exposure-panel').classList.add('hidden');
    },

    showTimeline() {
        document.getElementById('timeline-panel').classList.remove('hidden');
    },
};
