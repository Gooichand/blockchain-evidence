/* Evidence Manager: intake and handover. Evidence is never uploaded here.
   Investigator -> (transfer, accepted by manager) -> manager -> (transfer, accepted by analyst). */
(function () {
    'use strict';
    window.LegalVerdicts = {
        ADMISSIBLE: { label: 'Admissible', pill: 'pill-ok' },
        ADMISSIBLE_WITH_CONDITIONS: { label: 'Admissible with conditions', pill: 'pill-wait' },
        NOT_ADMISSIBLE: { label: 'Not admissible', pill: 'pill-danger' },
        NEEDS_MORE_INFORMATION: { label: 'Needs more information', pill: 'pill-info' },
        VERIFIED: { label: 'Reviewed', pill: 'pill-mute' }
    };
    const api = () => window.apiClient;
    const opts = { skipWalletAuth: true };
    const $ = (id) => document.getElementById(id);
    const esc = (s) => window.ManagerTheme.esc(s);
    const icons = () => window.ManagerTheme.refreshIcons();
    const when = (d) => d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'N/A';

    let evidence = [];
    let incoming = [], outgoing = [];
    let awaiting = [];
    let analysts = [], legals = [], courts = [], opinions = [], courtRecs = [];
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
        $('heroAwaiting').textContent = pending.length + awaiting.length;
        $('heroCustody').textContent = mine.length;
        $('heroPassed').textContent = outgoing.filter(t => t.status === 'accepted').length;

        const awaitingHtml = awaiting.map(it => `<div class="cu-transfer">
                <div class="cu-tr-top"><b>${esc(it.title)}</b><span class="pill pill-wait">Awaiting receipt</span></div>
                <div class="cu-tr-meta">From ${esc(it.uploader_name || 'Investigator')} &middot; ${esc(when(it.submitted_at))}${it.case_id ? ' &middot; Case ' + esc(it.case_number || it.case_id) : ''}${it.hash ? ' &middot; <span class="mono">' + esc(String(it.hash).slice(0, 14)) + '...</span>' : ''}</div>
                <div class="cu-tr-reason">${esc(it.case_title || '')}</div>
                <div class="cu-tr-actions">
                    <button class="mgr-act alt" type="button" data-verify="${esc(it.id)}"><i data-lucide="search"></i> Verify hash</button>
                    <button class="mgr-act" type="button" data-receive="${esc(it.id)}"><i data-lucide="inbox"></i> Accept custody</button>
                </div></div>`).join('');
        $('incomingList').innerHTML = (awaitingHtml || pending.length) ? awaitingHtml + pending.map(t => {
            const e = byId(t.evidence_id) || {};
            return `<div class="cu-transfer">
                <div class="cu-tr-top"><b>${esc(titleOf(t.evidence_id))}</b><span class="pill pill-wait">Awaiting you</span></div>
                <div class="cu-tr-meta">From ${esc(t.from_name || 'sender')} &middot; ${esc(when(t.created_at))}${e.case_id ? ' &middot; Case ' + esc(e.case_id) : ''}${e.hash ? ' &middot; <span class="mono">' + esc(String(e.hash).slice(0, 14)) + '...</span>' : ''}</div>
                <div class="cu-tr-reason">${esc(t.reason || '')}</div>
                <div class="cu-tr-actions">
                    <button class="mgr-act alt" type="button" data-verify="${esc(t.evidence_id)}"><i data-lucide="search"></i> Verify hash</button>
                    <button class="mgr-act" type="button" data-accept="${esc(t.id)}"><i data-lucide="check"></i> Accept custody</button>
                    <button class="mgr-act alt" type="button" data-decline="${esc(t.id)}"><i data-lucide="x"></i> Decline</button>
                </div></div>`;
        }).join('') : (awaitingHtml ? '' : empty('inbox', 'Nothing waiting', 'Handovers from Investigators, and returns from Analysts and Legal, show up here'));

        $('passedList').innerHTML = outgoing.length ? outgoing.slice(0, 10).map(t => {
            const cls = { pending: 'pill-wait', accepted: 'pill-ok', declined: 'pill-danger' }[t.status] || 'pill-mute';
            const txt = { pending: 'Awaiting recipient', accepted: 'Accepted', declined: 'Declined' }[t.status] || t.status;
            return `<div class="cu-transfer"><div class="cu-tr-top"><b>${esc(titleOf(t.evidence_id))}</b><span class="pill ${cls}">${esc(txt)}</span></div>
                <div class="cu-tr-meta">To ${esc(t.to_name || 'recipient')} &middot; ${esc(when(t.created_at))}</div>
                <div class="cu-tr-reason">${esc(t.reason || '')}</div></div>`;
        }).join('') : empty('send', 'Nothing passed on yet', 'Items you hand to Analysts and Legal Professionals are tracked here');

        const f = search;
        const items = mine.map(byId).filter(Boolean).filter(e => !f || [e.title, e.file_name, e.case_id, e.hash, e.id].some(v => v && String(v).toLowerCase().includes(f)));
        const openIds = new Set(passedOpen.filter(t => t.status === 'pending').map(t => String(t.evidence_id)));
        $('evidenceList').innerHTML = items.length ? items.map(e => {
            const ok = e.blockchain_verified || e.blockchain_tx_hash;
            const busy = openIds.has(String(e.id));
            const lop = opinions.find(o => String(o.evidence_id) === String(e.id));
            const lv = lop ? (window.LegalVerdicts[lop.action] || window.LegalVerdicts.VERIFIED) : null;
            const crs = courtFor(e);
            const lastOrder = crs.filter(r => r.kind === 'order')[0];
            return `<div class="evidence-card">
                <div class="evidence-header"><h3>${esc(e.title || e.file_name || 'Untitled')}</h3>
                    <span>${lv ? `<span class="pill ${lv.pill}">Legal: ${esc(lv.label)}</span> ` : ''}${lastOrder ? `<span class="pill pill-info">Court: ${esc(lastOrder.label)}</span> ` : ''}<span class="pill ${ok ? 'pill-ok' : 'pill-wait'}">${ok ? 'Anchored' : 'Pending'}</span></span></div>
                <div class="evidence-meta">
                    <p><strong>Case:</strong> ${esc(e.case_id || 'N/A')}</p><p><strong>Type:</strong> ${esc(e.type || e.file_type || 'Unknown')}</p>
                    <p><strong>ID:</strong> ${esc(e.id)}</p><p><strong>Hash:</strong> ${e.hash ? esc(String(e.hash).slice(0, 16)) + '...' : 'N/A'}</p>
                </div>
                <div class="evidence-actions">
                    <button class="btn btn-secondary btn-sm" type="button" data-verify="${esc(e.id)}"><i data-lucide="search"></i> Verify hash</button>
                    <a class="btn btn-secondary btn-sm" href="custody-ledger.html?id=${encodeURIComponent(e.id)}"><i data-lucide="link"></i> Custody trail</a>
                    <button class="btn btn-primary btn-sm" type="button" data-pass="${esc(e.id)}" ${busy ? 'disabled title="A handover is already pending"' : ''}><i data-lucide="send"></i> ${busy ? 'Handover pending' : 'Pass on'}</button>
                    ${lop ? `<button class="btn btn-secondary btn-sm" type="button" data-legal="${esc(e.id)}"><i data-lucide="scale"></i> Legal report</button>` : ''}
                    ${crs.length ? `<button class="btn btn-secondary btn-sm" type="button" data-court="${esc(e.id)}"><i data-lucide="landmark"></i> Court record</button>` : ''}
                </div></div>`;
        }).join('') : empty('package-check', mine.length ? 'No matches' : 'No evidence in your custody', mine.length ? 'Try a different search' : 'Accept a handover from an Investigator and it appears here');
        bind();
        icons();
    }

    function bind() {
        document.querySelectorAll('[data-accept]').forEach(b => b.onclick = () => respond(b.dataset.accept, 'accept'));
        document.querySelectorAll('[data-decline]').forEach(b => b.onclick = () => respond(b.dataset.decline, 'decline'));
        document.querySelectorAll('[data-receive]').forEach(b => b.onclick = () => receive(b.dataset.receive));
        document.querySelectorAll('[data-verify]').forEach(b => b.onclick = () => verify(b.dataset.verify));
        document.querySelectorAll('[data-pass]').forEach(b => b.onclick = () => openPass(b.dataset.pass));
        document.querySelectorAll('[data-legal]').forEach(b => b.onclick = () => openLegal(b.dataset.legal));
        document.querySelectorAll('[data-court]').forEach(b => b.onclick = () => openCourt(b.dataset.court));
    }

    async function respond(id, action) {
        try {
            await api().post('/transfers/' + encodeURIComponent(id) + '/' + action, {}, opts);
            toast(action === 'accept' ? 'Custody accepted. The item is now in your custody.' : 'Handover declined.');
            await load();
        } catch (e) { toast('Could not ' + action + ': ' + esc(e.message || e), 'error'); }
    }

    async function receive(id) {
        try {
            await api().post('/intake/' + encodeURIComponent(id) + '/accept', {}, opts);
            toast('Received. The item is now in your custody.');
            await load();
        } catch (e) { toast('Could not receive: ' + esc(e.message || e), 'error'); }
    }

    async function verify(id) {
        try {
            const r = await api().get('/evidence/' + encodeURIComponent(id) + '/verify', opts);
            const d = r.data || r;
            const ok = d.valid === true || d.blockchainVerified === true || d.verified === true || d.status === 'verified';
            toast(ok ? 'Hash verified on blockchain' : 'Hash check inconclusive: ' + esc(d.message || d.error || 'record not found on-chain'), ok ? 'ok' : 'error');
        } catch (e) { toast('Verification failed: ' + esc(e.message || e), 'error'); }
    }

    function recipientsFor(target) { return target === 'legal' ? legals : target === 'court' ? courts : analysts; }
    function fillWho() {
        const target = $('passTarget').value;
        $('passWhoLabel').textContent = target === 'legal' ? 'Legal Professional' : target === 'court' ? 'Court Official' : 'Analyst';
        $('passAnalyst').innerHTML = '<option value="">Select...</option>' + recipientsFor(target).map(a => `<option value="${esc(a.user)}">${esc(a.name)}</option>`).join('');
        const e = byId($('passModal').dataset.evidence);
        const sameCase = e && e.case_id != null && e.case_id !== '' ? caseItems(e.case_id) : [];
        $('passCaseRow').hidden = !((target === 'legal' || target === 'court') && sameCase.length > 1);
        $('passCaseTxt').textContent = `Send the whole case file (${sameCase.length} items in my custody for case ${e ? e.case_id : ''})`;
        $('passReason').placeholder = target === 'legal'
            ? 'What should be examined? Admissibility, certificate, privacy, filing deadline. The analyst report goes with the case file.'
            : target === 'court'
                ? 'Why is this going to the Court? Ready for hearing, production order needed, next date. The analyst and legal reports go with the case file.'
                : 'What should be examined? Priority, deadline, anything the analyst must know.';
    }
    /* Items of one case that are in my custody and not already out with someone. */
    function caseItems(caseId) {
        const pendingOut = new Set(outgoing.filter(t => t.status === 'pending').map(t => String(t.evidence_id)));
        return custodyIds().map(byId).filter(x => x && String(x.case_id) === String(caseId) && !pendingOut.has(String(x.id)));
    }

    function openPass(id) {
        const e = byId(id);
        if (!e) return;
        $('passModal').dataset.evidence = id;
        $('passItem').innerHTML = `<b>${esc(e.title || e.file_name || 'Untitled')}</b><span>#${esc(e.id)} &middot; Case ${esc(e.case_id || 'N/A')}</span>`;
        $('passTarget').value = 'analyst';
        $('passCase').checked = true;
        $('passReason').value = '';
        fillWho();
        $('passModal').classList.add('active');
        icons();
    }
    function closePass() { $('passModal').classList.remove('active'); }

    async function submitPass(ev) {
        ev.preventDefault();
        const id = $('passModal').dataset.evidence;
        const target = $('passTarget').value;
        const e = byId(id);
        let ids = [id];
        if ((target === 'legal' || target === 'court') && !$('passCaseRow').hidden && $('passCase').checked && e) {
            ids = caseItems(e.case_id).map(x => String(x.id));
            if (!ids.includes(String(id))) ids.unshift(String(id));
        }
        const btn = $('passSubmit');
        btn.disabled = true;
        let done = 0;
        try {
            const reason = (target === 'legal' && ids.length > 1 ? 'Case file for legal examination (' + ids.length + ' items). ' : target === 'court' && ids.length > 1 ? 'Case file for the Court (' + ids.length + ' items). ' : '') + $('passReason').value.trim();
            for (const eid of ids) {
                await api().post('/evidence/' + encodeURIComponent(eid) + '/transfer', { to_user: $('passAnalyst').value, reason }, opts);
                done++;
            }
            closePass();
            toast((done > 1 ? done + ' items passed' : 'Passed') + (target === 'legal' ? ' to the Legal Professional.' : target === 'court' ? ' to the Court Official.' : ' to the analyst.') + ' Waiting for them to accept.');
            await load();
        } catch (err) {
            toast((done ? done + ' passed, then stopped: ' : '') + esc(err.message || 'Handover failed'), 'error');
            if (done) await load();
        }
        btn.disabled = false;
    }

    function openLegal(id) {
        const e = byId(id);
        const list = opinions.filter(o => String(o.evidence_id) === String(id));
        $('legalBody').innerHTML = `<div class="pass-item"><b>${esc(e ? (e.title || e.file_name || 'Untitled') : 'Evidence #' + id)}</b><span>#${esc(id)} &middot; Case ${esc(e ? e.case_id || 'N/A' : 'N/A')}</span></div>` +
            (list.length ? list.map(o => { const v = window.LegalVerdicts[o.action] || window.LegalVerdicts.VERIFIED;
                return `<div class="cu-transfer"><div class="cu-tr-top"><b>${esc(v.label)}</b><span class="pill ${v.pill}">${esc(when(o.created_at))}</span></div>
                    <div class="cu-tr-reason" style="white-space:pre-wrap">${esc(o.opinion)}</div></div>`; }).join('') : empty('scale', 'No legal report', 'None issued for this item yet'));
        $('legalModal').classList.add('active');
        icons();
    }

    function courtFor(e) {
        const c = String(e.case_id == null ? '' : e.case_id);
        return courtRecs.filter(r => (c !== '' && String(r.case_pk) === c) || (r.evidence_id != null && String(r.evidence_id) === String(e.id)));
    }
    const COMPL_LABEL = { COMPLIED: 'Complied', PARTIAL: 'Partly complied', UNABLE: 'Unable to comply' };
    function complyBlock(r) {
        const c = courtRecs.filter(x => x.kind === 'compliance' && String(x.ref_id) === String(r.id))[0];
        if (c) return `<div class="cu-tr-meta" style="margin-top:8px"><span class="pill pill-ok">${esc(COMPL_LABEL[c.outcome] || c.outcome)}</span> ${esc(c.text)} &middot; ${esc(when(c.created_at))}</div>`;
        return `<div class="cu-tr-actions" style="margin-top:8px" id="cmp-${esc(r.id)}"><button class="mgr-act" type="button" data-comply="${esc(r.id)}"><i data-lucide="clipboard-check"></i> Report compliance</button></div>`;
    }
    function wireComply(evId) {
        document.querySelectorAll('#courtBody [data-comply]').forEach(b => b.onclick = () => {
            const id = b.dataset.comply, box = $('cmp-' + id);
            box.innerHTML = `<div style="width:100%"><select class="form-control" id="cmpSt-${esc(id)}"><option value="COMPLIED">Complied in full</option><option value="PARTIAL">Partly complied</option><option value="UNABLE">Unable to comply</option></select>
                <textarea class="form-control" id="cmpTx-${esc(id)}" rows="2" style="margin-top:6px" placeholder="What was done, or why it could not be done."></textarea>
                <button class="mgr-act" type="button" id="cmpGo-${esc(id)}" style="margin-top:6px"><i data-lucide="send"></i> Send to the Court</button></div>`;
            icons();
            $('cmpGo-' + id).onclick = async () => {
                const text = $('cmpTx-' + id).value.trim();
                if (!text) { toast('Say what was done', 'error'); return; }
                $('cmpGo-' + id).disabled = true;
                try {
                    const r = await api().post('/court/comply', { refId: id, status: $('cmpSt-' + id).value, text }, opts);
                    if (!r || !r.success) throw new Error((r && r.error) || 'Could not send');
                    toast('Compliance reported to the Court.');
                    const cr = await api().get('/court/orders', opts).catch(() => ({ records: courtRecs }));
                    courtRecs = cr.records || courtRecs;
                    openCourt(evId);
                } catch (e) { toast(e.message || 'Could not send', 'error'); $('cmpGo-' + id).disabled = false; }
            };
        });
    }
    function openCourt(id) {
        const e = byId(id);
        const list = e ? courtFor(e) : [];
        const row = (r) => `<div class="cu-transfer"><div class="cu-tr-top"><b>${esc(r.title)}</b><span class="pill pill-info">${esc(r.label)}</span></div>
            <div class="cu-tr-meta">${esc(when(r.created_at))}${r.ref_no ? ' &middot; ' + esc(r.ref_no) : ''}${r.docket_no ? ' &middot; Docket ' + esc(r.docket_no) : ''}${r.hearing_at ? ' &middot; Hearing ' + esc(when(r.hearing_at)) : ''}</div>
            ${r.text ? `<div class="cu-tr-reason" style="white-space:pre-wrap">${esc(r.text)}</div>` : ''}${r.kind === 'order' ? complyBlock(r) : ''}</div>`;
        $('courtBody').innerHTML = `<div class="pass-item"><b>${esc(e ? (e.title || e.file_name || 'Untitled') : 'Evidence #' + id)}</b><span>#${esc(id)} &middot; Case ${esc(e ? e.case_id || 'N/A' : 'N/A')}</span></div>` +
            (list.length ? list.map(row).join('') : empty('landmark', 'Nothing from the Court', 'No court entries yet for this case'));
        $('courtModal').classList.add('active');
        wireComply(id);
        icons();
    }

    async function load() {
        try {
            const [ev, tr, iq, op, cr] = await Promise.all([api().get('/evidence'), api().get('/transfers/mine', opts), api().get('/intake/queue', opts).catch(() => ({ items: [] })), api().get('/legal/opinions', opts).catch(() => ({ opinions: [] })), api().get('/court/orders', opts).catch(() => ({ records: [] }))]);
            opinions = op.opinions || [];
            courtRecs = cr.records || [];
            evidence = ev.data || ev.evidence || [];
            incoming = tr.incoming || [];
            outgoing = tr.outgoing || [];
            awaiting = iq.items || [];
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
        $('passTarget').addEventListener('change', fillWho);
        $('legalClose').addEventListener('click', () => $('legalModal').classList.remove('active'));
        $('courtClose').addEventListener('click', () => $('courtModal').classList.remove('active'));
        $('passCancel').addEventListener('click', closePass);
        icons();
        try {
            const r = await api().get('/transfers/recipients', opts);
            analysts = (r.recipients || []).filter(u => u.role === 'forensic_analyst');
            legals = (r.recipients || []).filter(u => u.role === 'legal_professional');
            courts = (r.recipients || []).filter(u => u.role === 'court_official');
        } catch (e) { analysts = []; legals = []; courts = []; }
        await load();
    });
})();
