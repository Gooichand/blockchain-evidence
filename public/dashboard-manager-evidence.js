/**
 * Evidence Manager Display Module
 * Displays evidence inventory and cases for evidence managers (premium red & white theme).
 */

class ManagerEvidenceDisplay {
    constructor() {
        this.evidence = [];
        this.cases = [];
        this.filter = '';
        this.init();
    }

    async init() {
        this.bind();
        await this.loadData();
        this.render();
    }

    bind() {
        if (this._bound) return;
        this._bound = true;
        const search = document.getElementById('mgrInvSearch');
        if (search) search.addEventListener('input', () => { this.filter = search.value.trim().toLowerCase(); this.renderEvidence(); });
        const refresh = document.getElementById('mgrInvRefresh');
        if (refresh) refresh.addEventListener('click', async () => { await this.loadData(); this.render(); });
    }

    async loadData() {
        try {
            [this.evidence, this.cases] = await Promise.all([
                window.storage.getAllEvidence(),
                window.storage.getAllCases()
            ]);
        } catch (error) {
            console.error('Error loading data:', error);
        }
    }

    render() {
        this.renderHealth();
        this.renderEvidence();
        this.renderCases();
        if (window.ManagerTheme) window.ManagerTheme.refreshIcons();
    }

    renderHealth() {
        const list = this.evidence || [];
        const verified = list.filter(e => e.blockchain_verified || e.blockchain_tx_hash).length;
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        set('mgr-hv-verified', verified + ' of ' + list.length);
        set('mgr-hv-unverified', list.length - verified);
        const latest = list.map(e => new Date(e.timestamp || e.created_at || 0).getTime()).filter(Boolean).sort((a, b) => b - a)[0];
        set('mgr-hv-latest', latest ? this.formatDate(latest) : 'None yet');
    }

    emptyState(icon, title, text) {
        return `<div class="mgr-empty"><div class="me-ic"><i data-lucide="${icon}"></i></div><b>${title}</b><span>${text}</span></div>`;
    }

    renderEvidence() {
        const container = document.getElementById('managerEvidenceList');
        if (!container) return;
        const count = document.getElementById('mgrInvCount');

        const all = this.evidence || [];
        if (all.length === 0) {
            if (count) count.textContent = 'No items yet';
            container.innerHTML = this.emptyState('package', 'No evidence in inventory', 'Evidence will appear here once uploaded');
            return;
        }

        const f = this.filter;
        const rows = f ? all.filter(i => [i.id, i.title, i.file_name, i.case_id, i.type, i.hash]
            .some(v => v && String(v).toLowerCase().includes(f))) : all;
        if (count) count.textContent = f ? `${rows.length} of ${all.length} items` : `${all.length} items in inventory`;

        if (rows.length === 0) {
            container.innerHTML = this.emptyState('search-x', 'No matches', 'Try a different title, case or ID');
            return;
        }

        container.innerHTML = `
            <table class="mgr-table">
                <thead>
                    <tr>
                        <th>ID</th><th>Title</th><th>Case</th><th>Type</th><th>Status</th><th>Date</th><th></th>
                    </tr>
                </thead>
                <tbody>
                    ${rows.map(item => {
                        const ok = item.blockchain_verified || item.blockchain_tx_hash;
                        return `
                        <tr>
                            <td class="mono">${this.escapeHtml(item.id || 'N/A')}</td>
                            <td><div class="t-title">${this.escapeHtml(item.title || item.file_name || 'Untitled')}</div>
                                ${item.hash ? `<div class="t-sub mono">${this.escapeHtml(String(item.hash).substring(0, 18))}...</div>` : ''}</td>
                            <td>${this.escapeHtml(item.case_id || 'N/A')}</td>
                            <td><span class="pill pill-type">${this.escapeHtml(item.type || 'Unknown')}</span></td>
                            <td><span class="pill ${ok ? 'pill-ok' : 'pill-wait'}">${ok ? 'Anchored' : 'Pending'}</span></td>
                            <td>${this.formatDate(item.timestamp || item.created_at)}</td>
                            <td><a class="mgr-act" href="evidence-verification.html?id=${encodeURIComponent(item.id)}"><i data-lucide="eye"></i> View</a></td>
                        </tr>`;
                    }).join('')}
                </tbody>
            </table>
        `;
        if (window.ManagerTheme) window.ManagerTheme.refreshIcons();
    }

    renderCases() {
        const container = document.getElementById('managerCaseList');
        if (!container) return;
        const count = document.getElementById('mgrCaseCount');

        if (!this.cases || this.cases.length === 0) {
            if (count) count.textContent = 'No cases yet';
            container.innerHTML = this.emptyState('folder-open', 'No cases available', 'Cases will appear here once created');
            return;
        }
        if (count) count.textContent = `${this.cases.length} cases`;

        container.innerHTML = `
            <table class="mgr-table">
                <thead>
                    <tr><th>Case ID</th><th>Title</th><th>Status</th><th>Created</th><th></th></tr>
                </thead>
                <tbody>
                    ${this.cases.map(caseItem => `
                        <tr>
                            <td class="mono">${this.escapeHtml(caseItem.case_id || caseItem.id || 'N/A')}</td>
                            <td class="t-title">${this.escapeHtml(caseItem.title || caseItem.case_title || 'Untitled')}</td>
                            <td><span class="pill ${this.getStatusClass(caseItem.status)}">${this.escapeHtml(caseItem.status || 'Unknown')}</span></td>
                            <td>${this.formatDate(caseItem.created_at)}</td>
                            <td><a class="mgr-act alt" href="case-timeline.html?id=${encodeURIComponent(caseItem.case_id || caseItem.id)}"><i data-lucide="clock"></i> Timeline</a></td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
    }

    formatDate(dateString) {
        if (!dateString) return 'N/A';
        try {
            return new Date(dateString).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric'
            });
        } catch {
            return 'Invalid Date';
        }
    }

    getStatusClass(status) {
        const map = { open: 'pill-info', active: 'pill-ok', pending: 'pill-wait', closed: 'pill-mute', archived: 'pill-mute' };
        return map[String(status || '').toLowerCase()] || 'pill-mute';
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text == null ? '' : String(text);
        return div.innerHTML;
    }
}

// Auto-initialize when DOM is ready
let managerEvidence;
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        managerEvidence = new ManagerEvidenceDisplay();
    });
} else {
    managerEvidence = new ManagerEvidenceDisplay();
}
