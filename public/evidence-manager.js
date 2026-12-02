/* Evidence Manager: intake and handover. Evidence is never uploaded here.
   Investigator -> (transfer, accepted by manager) -> manager -> (transfer, accepted by analyst). */
(function () {
    'use strict';
    const api = () => window.apiClient;
    const opts = { skipWalletAuth: true };
    const $ = (id) => document.getElementById(id);
    const esc = (s) => window.ManagerTheme.esc(s);
    const icons = () => window.ManagerTheme.refreshIcons();
    const when = (d) => d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'N/A';

    let evidence = [];
    let incoming = [], outgoing = [];
    let analysts = [];
    let search = '';

    function toast(msg, type) {
        const el = document.createElement('div');
        el.innerHTML = msg;
        el.style.cssText = 'position:fixed;top:20px;right:20px;z-index:3000;padding:12px 20px;border-radius:14px;color:#fff;font-weight:600;font-size:.86rem;max-width:420px;box-shadow:0 12px 32px rgba(35,38,45,.25);background:' +
            (type === 'error' ? 'linear-gradient(135deg,#e53935,#a41f1f)' : 'linear-gradient(135deg,#1f9d55,#157a41)');
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 5000);
    }
    const byId = (id) => evidence.find(e => String(e.id) === String(id));
    const titleOf = (id) => { const e = byId(id); return e ? (e.title || e.file_name || 'Untitled') : 'Evidence #' + id; };
    const empty = (icon, t, s) => `<div class="mgr-empty"><div class="me-ic"><i data-lucide="${icon}"></i></div><b>${t}</b><span>${s}</span></div>`;

    /* Current custody: latest accepted transfer per item decides. Newest first from the API. */
    function custodyIds() {
        const latest = {};
        incoming.concat(outgoing)
            .filter(t => t.status === 'accepted')
            .sort((a, b) => new Date(b.responded_at || b.created_at) - new Date(a.responded_at || a.created_at))
            .forEach(t => { const k = String(t.evidence_id); if (!(k in latest)) latest[k] = incoming.includes(t) ? 'me' : 'other'; });
        return Object.keys(latest).filter(k => latest[k] === 'me');
    }

    function render() {
        const pending = incoming.filter(t => t.status === 'pending');
        const mine = custodyIds();
        const passedOpen = outgoing.filter(t => t.status === 'pending' || t.status === 'accepted');
        $('heroAwaiting').textContent = pending.length;
        $('heroCustody').textContent = mine.length;
        $('heroPassed').textContent = outgoing.filter(t => t.status === 'accepted').length;

        $('incomingList').innerHTML = pending.length ? pending.map(t => {
            const e = byId(t.evidence_id) || {};
            return `<div class="cu-transfer">
                <div class="cu-tr-top"><b>${esc(titleOf(t.evidence_id))}</b><span class="pill pill-wait">Awaiting you</span></div>
                <div class="cu-tr-meta">From ${esc(t.from_name || 'Investigator')} &middot; ${esc(when(t.created_at))}${e.case_id ? ' &middot; Case ' + esc(e.case_id) : ''}${e.hash ? ' &middot; <span class="mono">' + esc(String(e.hash).slice(0, 14)) + '...</span>' : ''}</div>
                <div class="cu-tr-reason">${esc(t.reason || '')}</div>
                <div class="cu-tr-actions">
                    <button class="mgr-act alt" type="button" data-verify="${esc(t.evidence_id)}"><i data-lucide="search"></i> Verify hash</button>
                    <button class="mgr-act" type="button" data-accept="${esc(t.id)}"><i data-lucide="check"></i> Accept custody</button>
                    <button class="mgr-act alt" type="button" data-decline="${esc(t.id)}"><i data-lucide="x"></i> Decline</button>
                </div></div>`;
        }).join('') : empty('inbox', 'Nothing waiting', 'New handovers from Investigators show up here');

        $('passedList').innerHTML = outgoing.length ? outgoing.slice(0, 10).map(t => {
            const cls = { pending: 'pill-wait', accepted: 'pill-ok', declined: 'pill-danger' }[t.status] || 'pill-mute';
            const txt = { pending: 'Awaiting analyst', accepted: 'Accepted', declined: 'Declined' }[t.status] || t.status;
            return `<div class="cu-transfer"><div class="cu-tr-top"><b>${esc(titleOf(t.evidence_id))}</b><span class="pill ${cls}">${esc(txt)}</span></div>
                <div class="cu-tr-meta">To ${esc(t.to_name || 'Analyst')} &middot; ${esc(when(t.created_at))}</div>
                <div class="cu-tr-reason">${esc(t.reason || '')}</div></div>`;
        }).join('') : empty('send', 'Nothing passed on yet', 'Items you hand to Analysts are tracked here');

        const f = search;
        const items = mine.map(byId).filter(Boolean).filter(e => !f || [e.title, e.file_name, e.case_id, e.hash, e.id].some(v => v && String(v).toLowerCase().includes(f)));
        const openIds = new Set(passedOpen.filter(t => t.status === 'pending').map(t => String(t.evidence_id)));
        $('evidenceList').innerHTML = items.length ? items.map(e => {
            const ok = e.blockchain_verified || e.blockchain_tx_hash;
            const busy = openIds.has(String(e.id));
            return `<div class="evidence-card">
                <div class="evidence-header"><h3>${esc(e.title || e.file_name || 'Untitled')}</h3>
                    <span class="pill ${ok ? 'pill-ok' : 'pill-wait'}">${ok ? 'Anchored' : 'Pending'}</span></div>
                <div class="evidence-meta">
                    <p><strong>Case:</strong> ${esc(e.case_id || 'N/A')}</p><p><strong>Type:</strong> ${esc(e.type || e.file_type || 'Unknown')}</p>
                    <p><strong>ID:</strong> ${esc(e.id)}</p><p><strong>Hash:</strong> ${e.hash ? esc(String(e.hash).slice(0, 16)) + '...' : 'N/A'}</p>
                </div>
                <div class="evidence-actions">
                    <button class="btn btn-secondary btn-sm" type="button" data-verify="${esc(e.id)}"><i data-lucide="search"></i> Verify hash</button>
                    <a class="btn btn-secondary btn-sm" href="custody-ledger.html?id=${encodeURIComponent(e.id)}"><i data-lucide="link"></i> Custody trail</a>
                    <button class="btn btn-primary btn-sm" type="button" data-pass="${esc(e.id)}" ${busy ? 'disabled title="A handover is already pending"' : ''}><i data-lucide="send"></i> ${busy ? 'Handover pending' : 'Pass to Analyst'}</button>
                </div></div>`;
        }).join('') : empty('package-check', mine.length ? 'No matches' : 'No evidence in your custody', mine.length ? 'Try a different search' : 'Accept a handover from an Investigator and it appears here');
        bind();
        icons();
    }

    function bind() {
        document.querySelectorAll('[data-accept]').forEach(b => b.onclick = () => respond(b.dataset.accept, 'accept'));
        document.querySelectorAll('[data-decline]').forEach(b => b.onclick = () => respond(b.dataset.decline, 'decline'));
        document.querySelectorAll('[data-verify]').forEach(b => b.onclick = () => verify(b.dataset.verify));
        document.querySelectorAll('[data-pass]').forEach(b => b.onclick = () => openPass(b.dataset.pass));
    }

    async function respond(id, action) {
        try {
            await api().post('/transfers/' + encodeURIComponent(id) + '/' + action, {}, opts);
            toast(action === 'accept' ? 'Custody accepted. The item is now in your custody.' : 'Handover declined.');
            await load();
        } catch (e) { toast('Could not ' + action + ': ' + esc(e.message || e), 'error'); }
    }

    async function verify(id) {
        try {
            const r = await api().get('/evidence/' + encodeURIComponent(id) + '/verify', opts);
            const d = r.data || r;
            const ok = d.valid === true || d.blockchainVerified === true || d.verified === true || d.status === 'verified';
            toast(ok ? 'Hash verified on blockchain' : 'Hash check inconclusive: ' + esc(d.message || d.error || 'record not found on-chain'), ok ? 'ok' : 'error');
        } catch (e) { toast('Verification failed: ' + esc(e.message || e), 'error'); }
    }

    function openPass(id) {
        const e = byId(id);
        if (!e) return;
        $('passModal').dataset.evidence = id;
        $('passItem').innerHTML = `<b>${esc(e.title || e.file_name || 'Untitled')}</b><span>#${esc(e.id)} &middot; Case ${esc(e.case_id || 'N/A')}</span>`;
        $('passAnalyst').innerHTML = '<option value="">Select analyst...</option>' + analysts.map(a => `<option value="${esc(a.user)}">${esc(a.name)}</option>`).join('');
        $('passReason').value = '';
        $('passModal').classList.add('active');
        icons();
    }
    function closePass() { $('passModal').classList.remove('active'); }

    async function submitPass(ev) {
        ev.preventDefault();
        const id = $('passModal').dataset.evidence;
        const btn = $('passSubmit');
        btn.disabled = true;
        try {
            await api().post('/evidence/' + encodeURIComponent(id) + '/transfer', { to_user: $('passAnalyst').value, reason: $('passReason').value.trim() }, opts);
            closePass();
            toast('Passed to analyst. Waiting for them to accept.');
            await load();
        } catch (e) { toast(esc(e.message || 'Handover failed'), 'error'); }
        btn.disabled = false;
    }

    async function load() {
        try {
            const [ev, tr] = await Promise.all([api().get('/evidence'), api().get('/transfers/mine', opts)]);
            evidence = ev.data || ev.evidence || [];
            incoming = tr.incoming || [];
            outgoing = tr.outgoing || [];
        } catch (e) {
            $('evidenceList').innerHTML = empty('alert-circle', 'Could not load', esc(e.message || e));
            return;
        }
        render();
    }

    document.addEventListener('DOMContentLoaded', async () => {
        if (!localStorage.getItem('currentUser') || !localStorage.getItem('authToken')) { window.location.href = 'index.html'; return; }
        $('searchEvidence').addEventListener('input', (e) => { search = e.target.value.trim().toLowerCase(); render(); });
        $('refreshBtn').addEventListener('click', load);
        $('passForm').addEventListener('submit', submitPass);
        $('passClose').addEventListener('click', closePass);
        $('passCancel').addEventListener('click', closePass);
        icons();
        try {
            const r = await api().get('/transfers/recipients', opts);
            analysts = (r.recipients || []).filter(u => u.role === 'forensic_analyst');
        } catch (e) { analysts = []; }
        await load();
    });
})();
