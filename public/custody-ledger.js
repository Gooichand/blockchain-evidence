/* Evidence Manager: chain of custody page. Real API data only. */
(function () {
    'use strict';
    const api = () => window.apiClient;
    const esc = (s) => window.ManagerTheme.esc(s);
    const $ = (id) => document.getElementById(id);
    const icons = () => window.ManagerTheme.refreshIcons();
    const opts = { skipWalletAuth: true };

    const ACTION_ICON = { upload: 'upload', uploaded: 'upload', transfer: 'repeat', transferred: 'repeat', accepted: 'check', declined: 'x', view: 'eye', viewed: 'eye', download: 'download', downloaded: 'download', verify: 'shield-check', verified: 'shield-check', analysis: 'microscope', hold: 'lock', archive: 'archive' };
    const iconFor = (a) => { const k = String(a || '').toLowerCase(); for (const key in ACTION_ICON) if (k.includes(key)) return ACTION_ICON[key]; return 'circle-dot'; };
    const when = (d) => d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'N/A';
    const label = (a) => String(a || 'event').replace(/[_-]/g, ' ');

    function toast(msg, type) {
        const el = document.createElement('div');
        el.textContent = msg;
        el.style.cssText = 'position:fixed;top:20px;right:20px;z-index:2000;padding:12px 20px;border-radius:14px;color:#fff;font-weight:600;font-size:.86rem;max-width:420px;box-shadow:0 12px 32px rgba(35,38,45,.25);background:' +
            (type === 'error' ? 'linear-gradient(135deg,#e53935,#a41f1f)' : 'linear-gradient(135deg,#1f9d55,#157a41)');
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 4500);
    }

    function timeline(entries) {
        if (!entries.length) return '<div class="mgr-empty"><div class="me-ic"><i data-lucide="link"></i></div><b>No custody events</b><span>Events appear as soon as this item is handled</span></div>';
        return '<div class="inv-timeline">' + entries.map((e, i) => `
            <div class="tl-item${i === 0 ? ' latest' : ''}">
                <div class="tl-dot"><i data-lucide="${iconFor(e.action)}"></i></div>
                <div class="tl-card" style="display:flex;justify-content:space-between;gap:12px">
                    <div><div class="tl-action">${esc(label(e.action))}</div>
                    <div class="tl-meta">${esc(e.actor_name || e.actor || 'Unknown')}${e.actor_role ? ' &middot; ' + esc(String(e.actor_role).replace(/_/g, ' ')) : ''}${e.case_id ? ' &middot; Case ' + esc(e.case_id) : ''}</div></div>
                    <div class="tl-time">${esc(when(e.created_at))}</div>
                </div>
            </div>`).join('') + '</div>';
    }

    async function loadEvidenceList() {
        const r = await api().get('/evidence');
        const list = r.data || r.evidence || [];
        const opt = '<option value="">Select evidence...</option>' + list.map(e =>
            `<option value="${esc(e.id)}">#${esc(e.id)} - ${esc(e.title || e.file_name || 'Untitled')} (${esc(e.case_id || 'no case')})</option>`).join('');
        $('cuEvidence').innerHTML = opt;
        $('cuTxEvidence').innerHTML = opt;
    }

    async function loadTrail() {
        const id = $('cuEvidence').value;
        $('cuVerify').disabled = !id;
        $('cuVerdict').hidden = true;
        if (!id) { return; }
        $('cuTrail').innerHTML = '<div class="mgr-loading"><div class="spinner"></div><p>Loading trail...</p></div>';
        try {
            const r = await api().get('/custody/evidence/' + encodeURIComponent(id), opts);
            $('cuTrail').innerHTML = timeline((r.entries || []).slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
        } catch (e) {
            $('cuTrail').innerHTML = '<div class="mgr-empty"><b>Could not load trail</b><span>' + esc(e.message || e) + '</span></div>';
        }
        icons();
    }

    async function verify() {
        const id = $('cuEvidence').value;
        if (!id) return;
        const box = $('cuVerdict');
        try {
            const r = await api().get('/custody/evidence/' + encodeURIComponent(id) + '/verify-chain', opts);
            box.hidden = false;
            box.className = 'cu-verdict ' + (r.chain_valid ? 'ok' : 'bad');
            box.innerHTML = r.chain_valid
                ? `<i data-lucide="shield-check"></i><div><b>Chain intact</b><span>${esc(r.entries)} entries recomputed, every hash matches.</span></div>`
                : `<i data-lucide="shield-alert"></i><div><b>Chain broken</b><span>Mismatch found at entry #${esc(r.broken_at_entry)}. Treat this item as tampered until reviewed.</span></div>`;
        } catch (e) { toast('Verification failed: ' + (e.message || e), 'error'); }
        icons();
    }

    function transferRow(t, incoming) {
        const who = incoming ? t.from_name : t.to_name;
        const cls = { pending: 'pill-wait', accepted: 'pill-ok', declined: 'pill-danger' }[t.status] || 'pill-mute';
        return `<div class="cu-transfer">
            <div class="cu-tr-top"><b>Evidence #${esc(t.evidence_id)}</b><span class="pill ${cls}">${esc(t.status)}</span></div>
            <div class="cu-tr-meta">${incoming ? 'From' : 'To'} ${esc(who || 'unknown')} &middot; ${esc(when(t.created_at))}</div>
            <div class="cu-tr-reason">${esc(t.reason || '')}</div>
            ${incoming && t.status === 'pending' ? `<div class="cu-tr-actions">
                <button class="mgr-act" data-accept="${esc(t.id)}" type="button"><i data-lucide="check"></i> Accept custody</button>
                <button class="mgr-act alt" data-decline="${esc(t.id)}" type="button"><i data-lucide="x"></i> Decline</button></div>` : ''}
        </div>`;
    }

    async function loadTransfers() {
        try {
            const r = await api().get('/transfers/mine', opts);
            const inc = r.incoming || [], out = r.outgoing || [];
            $('cuIncoming').textContent = inc.filter(t => t.status === 'pending').length;
            $('cuOutgoing').textContent = out.filter(t => t.status === 'pending').length;
            const section = (title, rows, incoming) => `<div class="cu-sec">${title} <span>${rows.length}</span></div>` +
                (rows.length ? rows.slice(0, 8).map(t => transferRow(t, incoming)).join('') : '<div class="mgr-empty" style="padding:12px 0"><span>Nothing here</span></div>');
            $('cuTransfers').innerHTML = section('Incoming', inc, true) + section('Outgoing', out, false);
            $('cuTransfers').querySelectorAll('[data-accept]').forEach(b => b.onclick = () => respond(b.dataset.accept, 'accept'));
            $('cuTransfers').querySelectorAll('[data-decline]').forEach(b => b.onclick = () => respond(b.dataset.decline, 'decline'));
        } catch (e) {
            $('cuTransfers').innerHTML = '<div class="mgr-empty"><b>Could not load transfers</b><span>' + esc(e.message || e) + '</span></div>';
        }
        icons();
    }

    async function respond(id, action) {
        try {
            await api().post('/transfers/' + encodeURIComponent(id) + '/' + action, {}, opts);
            toast(action === 'accept' ? 'Custody accepted' : 'Transfer declined');
            await Promise.all([loadTransfers(), loadRecent(), $('cuEvidence').value ? loadTrail() : null]);
        } catch (e) { toast('Could not ' + action + ': ' + (e.message || e), 'error'); }
    }

    async function loadRecent() {
        try {
            const r = await api().get('/custody/recent?limit=12', opts);
            const entries = r.entries || [];
            $('cuEvents').textContent = entries.length;
            $('cuRecent').innerHTML = entries.length ? timeline(entries) : timeline([]);
        } catch (e) {
            $('cuRecent').innerHTML = '<div class="mgr-empty"><b>Could not load activity</b><span>' + esc(e.message || e) + '</span></div>';
        }
        icons();
    }

    async function loadRecipients() {
        try {
            const r = await api().get('/transfers/recipients', opts);
            $('cuTxTo').innerHTML = '<option value="">Select recipient...</option>' + (r.recipients || []).map(u =>
                `<option value="${esc(u.user)}">${esc(u.name)} (${esc(String(u.role || '').replace(/_/g, ' '))})</option>`).join('');
        } catch (e) { /* leave empty */ }
    }

    async function submitTransfer(ev) {
        ev.preventDefault();
        const btn = $('cuTxBtn');
        btn.disabled = true;
        try {
            await api().post('/evidence/' + encodeURIComponent($('cuTxEvidence').value) + '/transfer',
                { to_user: $('cuTxTo').value, reason: $('cuTxReason').value.trim() }, opts);
            toast('Transfer request sent');
            $('cuTransferForm').reset();
            await Promise.all([loadTransfers(), loadRecent()]);
        } catch (e) { toast(e.message || 'Transfer failed', 'error'); }
        btn.disabled = false;
    }

    document.addEventListener('DOMContentLoaded', async () => {
        if (!localStorage.getItem('currentUser')) { window.location.href = 'index.html'; return; }
        $('cuEvidence').addEventListener('change', loadTrail);
        $('cuVerify').addEventListener('click', verify);
        $('cuTransferForm').addEventListener('submit', submitTransfer);
        icons();
        await Promise.all([loadEvidenceList().catch(() => {}), loadTransfers(), loadRecent(), loadRecipients()]);
        const pre = new URLSearchParams(location.search).get('id');
        if (pre && [...$('cuEvidence').options].some(o => o.value === pre)) { $('cuEvidence').value = pre; await loadTrail(); }
        icons();
    });
})();
