/* Evidence map: people, artefacts and their links for one case.
   Real API data only - every node and line comes from the case record. */
(function () {
    'use strict';

    const api = () => window.apiClient;
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const ROLE = {
        investigator: 'Investigator', evidence_manager: 'Evidence Manager', forensic_analyst: 'Analyst',
        analyst: 'Analyst', legal_professional: 'Legal Professional', court_official: 'Court Official',
        auditor: 'Auditor', admin: 'Administrator', cloud_custodian: 'Cloud Custodian', public_viewer: 'Public Viewer'
    };
    const ACTION = {
        uploaded: { label: 'Uploaded', icon: 'upload', tone: 'red' },
        transfer_accepted: { label: 'Handover accepted', icon: 'check', tone: 'green' },
        transfer_declined: { label: 'Handover declined', icon: 'x', tone: 'amber' },
        hash_verified: { label: 'Hash verified', icon: 'shield-check', tone: 'green' },
        downloaded: { label: 'Downloaded', icon: 'download', tone: 'grey' },
        viewed: { label: 'Viewed', icon: 'eye', tone: 'grey' },
        archived: { label: 'Archived', icon: 'archive', tone: 'grey' },
        admitted: { label: 'Admitted', icon: 'gavel', tone: 'green' }
    };
    const actMeta = (a) => {
        const k = String(a || '').toLowerCase();
        if (ACTION[k]) return ACTION[k];
        for (const key in ACTION) if (k.includes(key.split('_')[0])) return ACTION[key];
        return { label: String(a || 'event').replace(/_/g, ' '), icon: 'circle-dot', tone: 'grey' };
    };
    const TYPES = { photo: 'Photo', video: 'Video', document: 'Document', audio: 'Audio', other: 'Other', image: 'Photo' };
    const typeLabel = (t) => TYPES[String(t || '').toLowerCase()] || (t ? String(t) : 'Item');

    function fmtBytes(n) {
        const b = Number(n);
        if (!isFinite(b) || b <= 0) return '0 B';
        if (b < 1024) return b + ' B';
        if (b < 1048576) return (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' KB';
        return (b / 1048576).toFixed(1) + ' MB';
    }
    function fmtWhen(iso, withTime) {
        if (!iso) return 'N/A';
        const d = new Date(iso);
        if (isNaN(d)) return 'N/A';
        const o = { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' };
        if (withTime) { o.hour = '2-digit'; o.minute = '2-digit'; o.hour12 = true; }
        return d.toLocaleString('en-IN', o);
    }
    function shortWhen(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (isNaN(d)) return '';
        return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
    }
    const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    const icon = (n, cls) => '<i data-lucide="' + n + '"' + (cls ? ' class="' + cls + '"' : '') + '></i>';
    function paintIcons() {
        if (!(window.lucide && window.lucide.createIcons)) return;
        window.lucide.createIcons();
        document.querySelectorAll('svg[data-lucide]').forEach(s => s.removeAttribute('data-lucide'));
    }
    function toast(msg, tone) {
        const el = document.createElement('div');
        el.textContent = msg;
        el.style.cssText = 'position:fixed;top:20px;right:20px;z-index:99999;padding:12px 18px;border-radius:12px;color:#fff;font-weight:600;font-size:.84rem;max-width:420px;box-shadow:0 12px 30px rgba(60,10,10,.25);background:' +
            (tone === 'error' ? 'linear-gradient(135deg,#d32f2f,#8e1414)' : 'linear-gradient(135deg,#1f9d55,#157a41)');
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 4200);
    }

    const state = { cases: [], caseId: null, model: null, focus: null };

    /* ---------------- data ---------------- */
    async function getJSON(path, params) {
        return await api().get(path, { params: params, skipWalletAuth: true });
    }

    async function loadCases() {
        const sel = $('emCase');
        try {
            const res = await getJSON('/cases');
            const list = (res && (res.data || res.cases)) || [];
            state.cases = list;
            if (!list.length) { sel.innerHTML = '<option value="">No cases available</option>'; return; }
            sel.innerHTML = '<option value="">Select a case...</option>' + list.map(c =>
                '<option value="' + esc(c.id) + '">' + esc(c.case_number || ('CASE-' + c.id)) + ' - ' + esc(c.title || 'Untitled') + '</option>'
            ).join('');
            const want = new URLSearchParams(location.search).get('case');
            const hit = want ? list.find(c => String(c.id) === String(want) || String(c.case_number) === String(want)) : null;
            const chosen = hit || list[0];
            sel.value = chosen.id;
            await loadCase(chosen.id);
        } catch (e) {
            sel.innerHTML = '<option value="">Could not load cases</option>';
            $('emMap').innerHTML = '<div class="em-empty">Could not load cases: ' + esc(e && e.message || e) + '</div>';
        }
    }

    async function loadCase(caseId) {
        if (!caseId) return;
        state.caseId = caseId;
        $('emMap').innerHTML = '<div class="em-empty">Loading case record...</div>';
        $('emFlags').innerHTML = '';
        $('emLedger').innerHTML = '<div class="em-empty">Loading ledger...</div>';
        try {
            const safe = (p, params) => getJSON(p, params).catch(() => null);
            const [details, evidenceRes, custodyRes, custodianRes] = await Promise.all([
                safe('/cases/' + encodeURIComponent(caseId) + '/details'),
                safe('/evidence', { case_id: caseId, limit: 200 }),
                safe('/custody/case/' + encodeURIComponent(caseId)),
                safe('/cases/' + encodeURIComponent(caseId) + '/custodians')
            ]);
            const listRow = (state.cases || []).find(c => String(c.id) === String(caseId)) || {};
            const caseInfo = (details && (details.case || details.data)) || listRow;
            const evidence = (evidenceRes && (evidenceRes.data || evidenceRes.evidence)) || [];
            const custody = (custodyRes && custodyRes.entries) || [];
            const custodians = (custodianRes && custodianRes.custodians) || {};
            state.model = buildModel(caseInfo, evidence, custody, custodians);
            renderAll();
            $('emStamp').textContent = 'Loaded ' + shortWhen(new Date().toISOString()) + ' IST';
        } catch (e) {
            $('emMap').innerHTML = '<div class="em-empty">Could not load this case: ' + esc(e && e.message || e) + '</div>';
            $('emLedger').innerHTML = '<div class="em-empty">No ledger loaded.</div>';
        }
    }

    /* ---------------- model ---------------- */
    function buildModel(caseInfo, evidence, custody, custodians) {
        const people = new Map();
        function person(userId, name, role) {
            const key = String(userId || 'unknown');
            if (!people.has(key)) people.set(key, { id: key, name: name || 'Unknown user', role: role || '', items: new Set(), events: [] });
            const p = people.get(key);
            if (!p.role && role) p.role = role;
            if (name && p.name === 'Unknown user') p.name = name;
            return p;
        }
        custody.forEach(e => person(e.actor, e.actor_name, e.actor_role));
        Object.keys(custodians).forEach(k => {
            const c = custodians[k] || {};
            person(c.custodian, c.custodian_name, null);
        });

        const items = evidence.map(ev => {
            const events = custody
                .filter(c => String(c.evidence_id) === String(ev.id))
                .slice()
                .sort((a, b) => (new Date(a.created_at) - new Date(b.created_at)) || (a.id - b.id));
            const holderRec = custodians[String(ev.id)] || null;
            let chainOk = true, breakId = null;
            for (let i = 1; i < events.length; i++) {
                if (events[i].prev_hash && events[i].prev_hash !== events[i - 1].entry_hash) { chainOk = false; breakId = events[i].id; }
            }
            events.forEach(e => { const p = people.get(String(e.actor || 'unknown')); if (p) p.events.push(e); });
            const holder = holderRec ? people.get(String(holderRec.custodian)) : null;
            const viaUploader = !!(holderRec && holderRec.via === 'uploader');
            const anchor = String(ev.blockchain_status || '').toLowerCase();
            return {
                id: ev.id,
                exhibit: ev.exhibit_id || ('EVID-' + ev.id),
                title: ev.title || ev.name || ev.file_name || 'Untitled item',
                fileName: ev.file_name || '',
                type: typeLabel(ev.type),
                size: ev.file_size,
                hash: ev.hash || '',
                cid: ev.ipfs_cid || '',
                submittedBy: ev.submitted_by || '',
                collectedAt: ev.collection_date || ev.timestamp || '',
                uploadedAt: events.length ? events[0].created_at : (ev.timestamp || ''),
                status: ev.status || '',
                redaction: ev.redaction_status || '',
                admission: ev.admission_status || '',
                anchorStatus: anchor,
                anchorError: ev.blockchain_error_message || '',
                hashVerified: !!ev.hash_verified,
                expiry: ev.expiry_date || '',
                legalHold: !!ev.legal_hold,
                tags: ev.tags || [],
                events: events,
                chainOk: chainOk,
                chainBreakId: breakId,
                holder: holderRec ? { id: String(holderRec.custodian), name: holderRec.custodian_name, via: holderRec.via, person: holder } : null,
                viaUploader: viaUploader,
                order: 0
            };
        }).sort((a, b) => (new Date(a.uploadedAt) - new Date(b.uploadedAt)) || (a.id - b.id));
        items.forEach((it, i) => { it.order = i + 1; });

        // edges
        const edges = [];
        items.forEach(it => {
            const byActor = new Map();
            it.events.forEach(e => {
                const k = String(e.actor || 'unknown');
                if (!byActor.has(k)) byActor.set(k, []);
                byActor.get(k).push(e);
            });
            byActor.forEach((evs, actorId) => {
                const acts = [];
                evs.forEach(e => { const m = actMeta(e.action); if (acts.indexOf(m.label) === -1) acts.push(m.label); });
                const isUploader = evs.some(e => String(e.action).toLowerCase().indexOf('upload') === 0);
                const isTransfer = evs.some(e => String(e.action).toLowerCase().indexOf('transfer_accepted') === 0);
                edges.push({ kind: isUploader ? 'intake' : (isTransfer ? 'handover' : 'activity'), from: actorId, to: it.id, actions: acts, count: evs.length });
            });
        });

        const personList = Array.from(people.values()).filter(p => p.events.length || items.some(i => i.holder && i.holder.id === p.id));
        const handovers = [];
        items.forEach(it => {
            it.events.filter(e => String(e.action).toLowerCase().indexOf('transfer_accepted') === 0).forEach(e => {
                handovers.push({ item: it, from: e.details && e.details.from_user, fromName: (e.details && e.details.from_name) || 'uploader', to: String(e.actor), when: e.created_at });
            });
        });

        const dupHashes = new Map();
        items.forEach(it => {
            if (!it.hash) return;
            if (!dupHashes.has(it.hash)) dupHashes.set(it.hash, []);
            dupHashes.get(it.hash).push(it);
        });
        const dupGroups = Array.from(dupHashes.values()).filter(g => g.length > 1);

        return { caseInfo: caseInfo, items: items, people: personList, edges: edges, handovers: handovers, custody: custody, dupGroups: dupGroups };
    }

    /* ---------------- stats + flags ---------------- */
    function renderStats(m) {
        const anchored = m.items.filter(i => /confirmed|anchored|verified/.test(i.anchorStatus) || i.hashVerified).length;
        const handed = m.items.filter(i => i.holder && !i.viaUploader).length;
        const unaccepted = m.items.filter(i => !i.holder || i.viaUploader).length;
        const breaks = m.items.filter(i => !i.chainOk).length;
        const tiles = [
            { n: m.items.length, l: 'Artefacts in case', ic: 'file-text', tone: '' },
            { n: m.people.length, l: 'People on record', ic: 'users', tone: '' },
            { n: m.custody.length, l: 'Custody events', ic: 'link', tone: '' },
            { n: handed, l: 'Handover accepted', ic: 'check', tone: 'ok' },
            { n: unaccepted, l: 'No handover yet', ic: 'clock', tone: unaccepted ? 'warn' : 'ok' },
            { n: breaks, l: 'Chain breaks', ic: 'shield-alert', tone: breaks ? 'warn' : 'ok' }
        ];
        $('emStats').innerHTML = tiles.map(t =>
            '<div class="em-stat"><div class="ic ' + t.tone + '">' + icon(t.ic) + '</div><div><div class="num">' + t.n + '</div><div class="lbl">' + esc(t.l) + '</div></div></div>'
        ).join('');
        paintIcons();
    }

    function renderFlags(m) {
        const flags = [];
        const open = m.items.filter(i => !i.holder || i.viaUploader);
        if (open.length) {
            flags.push({
                tone: 'warn', icon: 'hand',
                t: open.length + ' item' + (open.length === 1 ? '' : 's') + ' still held by the uploader',
                d: open.map(i => i.exhibit).join(', ') + ' - no handover accepted, so custody sits with ' +
                    (open[0].holder ? open[0].holder.name : 'the uploader') + '.'
            });
        } else {
            flags.push({ tone: 'ok', icon: 'check', t: 'Every item has an accepted handover', d: 'Custody has moved off the uploader for all items in this case.' });
        }
        const anchorFail = m.items.filter(i => /fail/.test(i.anchorStatus));
        if (anchorFail.length) {
            const reason = (anchorFail.find(i => i.anchorError) || {}).anchorError || '';
            flags.push({
                tone: 'bad', icon: 'link-2-off',
                t: 'Blockchain anchor failed on ' + anchorFail.length + ' of ' + m.items.length + ' items',
                d: reason ? 'Ledger says: ' + reason + '.' : 'No anchor transaction recorded for these items.'
            });
        } else if (m.items.length) {
            flags.push({ tone: 'ok', icon: 'link', t: 'Every item carries an anchor record', d: 'No anchoring failure recorded in this case.' });
        }
        const admission = m.items.filter(i => /pending/.test(String(i.admission || '').toLowerCase()));
        if (admission.length) {
            flags.push({ tone: 'warn', icon: 'gavel', t: 'Admission pending on ' + admission.length + ' item' + (admission.length === 1 ? '' : 's'), d: 'No court admission decision recorded yet.' });
        }
        const breaks = m.items.filter(i => !i.chainOk);
        if (breaks.length) {
            flags.push({ tone: 'bad', icon: 'shield-alert', t: 'Hash chain broken on ' + breaks.length + ' item' + (breaks.length === 1 ? '' : 's'), d: breaks.map(i => i.exhibit).join(', ') + ' - a ledger entry does not point at the one before it.' });
        } else if (m.items.length) {
            flags.push({ tone: 'ok', icon: 'shield-check', t: 'Custody chain intact on all ' + m.items.length + ' items', d: 'Each ledger entry links to the hash of the entry before it.' });
        }
        if (m.dupGroups.length) {
            flags.push({ tone: 'warn', icon: 'copy', t: 'Identical hashes found', d: m.dupGroups.map(g => g.map(i => i.exhibit).join(' = ')).join('; ') });
        } else if (m.items.length) {
            flags.push({ tone: 'ok', icon: 'copy', t: 'No two items share a hash', d: 'Every artefact in this case has its own SHA-256.' });
        }
        $('emFlags').innerHTML = flags.map(f =>
            '<div class="em-flag ' + f.tone + '"><div class="ic">' + icon(f.icon) + '</div><div><div class="tt">' + esc(f.t) + '</div><div class="ds">' + esc(f.d) + '</div></div></div>'
        ).join('');
        paintIcons();
    }

    /* ---------------- map ---------------- */
    const GEO = { W: 1260, PW: 260, PH: 120, IX: 420, IW: 840, IH: 132, GAP: 12 };

    function ortho(x0, y0, x1, y1, tx) {
        const r = 10, s = y1 >= y0 ? 1 : -1;
        if (Math.abs(y1 - y0) < 24) return 'M ' + x0 + ' ' + y0 + ' H ' + x1;
        return 'M ' + x0 + ' ' + y0 + ' H ' + (tx - r) + ' Q ' + tx + ' ' + y0 + ' ' + tx + ' ' + (y0 + s * r) +
            ' V ' + (y1 - s * r) + ' Q ' + tx + ' ' + y1 + ' ' + (tx + r) + ' ' + y1 + ' H ' + x1;
    }

    function personY(i, n, H) {
        if (n <= 1) return 30;
        const span = Math.min(280, (H - GEO.PH - 60) / (n - 1));
        return 30 + i * span;
    }

    function itemStepHTML(it) {
        return it.events.map((e, i) => {
            const m = actMeta(e.action);
            const last = i === it.events.length - 1;
            return '<div class="em-step">' +
                '<div class="dotwrap"><div class="dot ' + m.tone + '">' + (i + 1) + '</div></div>' +
                '<div class="txt"><div class="act">' + esc(m.label) + '</div><div class="when">' + esc(shortWhen(e.created_at)) + '</div></div>' +
                (last ? '' : '<div class="line"></div>') +
                '</div>';
        }).join('');
    }

    function itemChips(it) {
        const chips = [];
        if (it.holder && !it.viaUploader) chips.push('<span class="em-chip ok">' + icon('shield') + 'With ' + esc(it.holder.name) + '</span>');
        else if (it.holder) chips.push('<span class="em-chip warn">' + icon('hand') + 'Still with uploader</span>');
        if (it.hashVerified) chips.push('<span class="em-chip ok">' + icon('shield-check') + 'Hash verified</span>');
        if (/fail/.test(it.anchorStatus)) chips.push('<span class="em-chip bad">' + icon('link-2-off') + 'Anchor failed</span>');
        else if (/confirmed|anchored/.test(it.anchorStatus)) chips.push('<span class="em-chip ok">' + icon('link') + 'Anchored</span>');
        if (!chips.length) chips.push('<span class="em-chip neutral">' + esc(it.status || 'Recorded') + '</span>');
        return chips.join('');
    }

    function renderMap(m) {
        const wrap = $('emMap');
        if (!m.items.length) {
            wrap.innerHTML = '<div class="em-empty">This case has no evidence yet, so there is no map to draw. Uploaded items appear here with their custody chain.</div>';
            return;
        }
        const H = m.items.length * GEO.IH + (m.items.length - 1) * GEO.GAP;
        const firstAt = (p) => p.events.reduce((min, e) => {
            const t = new Date(e.created_at).getTime();
            return (isFinite(t) && t < min) ? t : min;
        }, Infinity);
        const people = m.people.slice().sort((a, b) => {
            const ta = firstAt(a), tb = firstAt(b);
            if (ta === tb) return String(a.name).localeCompare(String(b.name));
            return ta - tb;
        });
        const pIdx = new Map(people.map((p, i) => [p.id, i]));
        const itemPos = new Map(m.items.map((it, i) => [it.id, { y: i * (GEO.IH + GEO.GAP), cx: GEO.IX, top: i * (GEO.IH + GEO.GAP) + 26, bottom: i * (GEO.IH + GEO.GAP) + 88 }]));

        const paths = [], labels = [];
        const addEdge = (o) => {
            const pi = pIdx.get(o.from);
            if (pi == null) return;
            const py = personY(pi, people.length, H) + 60;
            const tx = 296 + pi * 34;
            const d = ortho(GEO.PW, py, GEO.IX, o.y, tx);
            paths.push('<path d="' + d + '" fill="none" stroke="' + o.stroke + '" stroke-width="' + (o.w || 2) + '"' + (o.dash ? ' stroke-dasharray="' + o.dash + '"' : '') + ' marker-end="url(#' + o.marker + ')" opacity="' + (o.op || 1) + '"/>');
            labels.push('<div class="em-edge-label ' + (o.tone || '') + '" style="left:' + (GEO.IX - 10) + 'px;top:' + o.y + 'px" title="' + esc(o.title || o.text) + '">' + esc(o.text) + '</div>');
        };

        m.items.forEach(it => {
            const pos = itemPos.get(it.id);
            const byActor = new Map();
            it.events.forEach(e => {
                const k = String(e.actor || 'unknown');
                if (!byActor.has(k)) byActor.set(k, []);
                byActor.get(k).push(e);
            });
            byActor.forEach((evs, actorId) => {
                const labelsArr = [];
                evs.forEach(e => { const l = actMeta(e.action).label; if (labelsArr.indexOf(l) === -1) labelsArr.push(l); });
                const uploaded = evs.some(e => String(e.action).toLowerCase().indexOf('upload') === 0);
                const transferred = evs.some(e => String(e.action).toLowerCase().indexOf('transfer_accepted') === 0);
                const isHolder = it.holder && it.holder.id === actorId;
                let text = labelsArr.slice(0, 2).join(' · ');
                if (labelsArr.length > 2) text += ' +' + (labelsArr.length - 2);
                if (isHolder && !it.viaUploader) text = 'Handover accepted';
                addEdge({
                    from: actorId,
                    y: uploaded ? pos.top : pos.bottom,
                    stroke: uploaded ? '#d32f2f' : (transferred ? '#8e1414' : '#c3b7b7'),
                    w: transferred ? 2.6 : 2,
                    dash: transferred ? '' : (uploaded ? '' : '4 4'),
                    marker: 'emArrowRed',
                    tone: transferred ? 'green' : '',
                    text: text,
                    title: labelsArr.join(', ')
                });
            });
            if (it.holder && it.viaUploader) {
                addEdge({
                    from: it.holder.id,
                    y: pos.bottom,
                    stroke: '#b45309',
                    w: 2,
                    dash: '6 5',
                    marker: 'emArrowAmber',
                    tone: 'amber',
                    text: 'No handover recorded',
                    title: 'Current custodian is the uploader: no accepted handover for ' + it.exhibit
                });
            }
        });

        // accepted handovers between two people
        const handoverPairs = new Map();
        m.handovers.forEach(h => {
            const to = String(h.to);
            const from = String(h.from || '');
            if (!from || from === to) return;
            const key = from + '>' + to;
            if (!handoverPairs.has(key)) handoverPairs.set(key, { from: from, to: to, items: [] });
            handoverPairs.get(key).items.push(h.item.exhibit);
        });
        handoverPairs.forEach(hp => {
            const a = pIdx.get(hp.from), b = pIdx.get(hp.to);
            if (a == null || b == null) return;
            const y1 = personY(a, people.length, H) + GEO.PH;
            const y2 = personY(b, people.length, H);
            const x = 130;
            paths.push('<path d="M ' + x + ' ' + y1 + ' L ' + x + ' ' + (y2 - 2) + '" fill="none" stroke="#8e1414" stroke-width="3" marker-end="url(#emArrowDark)"/>');
            labels.push('<div class="em-edge-label green" style="left:' + x + 'px;top:' + ((y1 + y2) / 2) + 'px;transform:translate(-50%,-50%)" title="' + esc(hp.items.join(', ')) + '">handover accepted ×' + hp.items.length + '</div>');
        });

        // identical hashes between items
        m.dupGroups.forEach(g => {
            for (let i = 1; i < g.length; i++) {
                const a = itemPos.get(g[i - 1].id), b = itemPos.get(g[i].id);
                const x = GEO.IX + GEO.IW - 6;
                paths.push('<path d="M ' + x + ' ' + (a.y + 59) + ' C ' + (x + 46) + ' ' + (a.y + 59) + ' ' + (x + 46) + ' ' + (b.y + 59) + ' ' + x + ' ' + (b.y + 59) + '" fill="none" stroke="#6d28d9" stroke-width="2" stroke-dasharray="5 4" marker-end="url(#emArrowDup)"/>');
                labels.push('<div class="em-edge-label dup" style="left:' + (x + 34) + 'px;top:' + ((a.y + b.y) / 2 + 59) + 'px">same hash</div>');
            }
        });

        const personsHTML = people.map((p, i) => {
            const uploads = p.events.filter(e => String(e.action).toLowerCase().indexOf('upload') === 0).length;
            const inCustody = m.items.filter(it => it.holder && it.holder.id === p.id).length;
            const y = personY(i, people.length, H);
            return '<div class="em-node em-person" data-person="' + esc(p.id) + '" style="left:0px;top:' + y + 'px">' +
                '<div class="who"><div class="av">' + esc(initials(p.name)) + '</div><div><div class="nm">' + esc(p.name) + '</div>' +
                '<div class="rl">' + esc(ROLE[String(p.role).toLowerCase()] || String(p.role || 'On the record').replace(/_/g, ' ')) + '</div></div></div>' +
                '<div class="meta"><span><b>' + uploads + '</b> uploaded</span><span><b>' + inCustody + '</b> currently held</span>' +
                '<span><b>' + p.events.length + '</b> ledger events</span></div></div>';
        }).join('');

        const itemsHTML = m.items.map(it => {
            const pos = itemPos.get(it.id);
            return '<div class="em-node em-item' + (it.holder && it.viaUploader ? ' em-attention' : '') + '" data-item="' + esc(it.id) + '" style="left:' + GEO.IX + 'px;top:' + pos.y + 'px">' +
                '<div class="row1"><span class="em-ord">' + it.order + '</span>' +
                '<span class="em-exh">' + esc(it.exhibit) + '</span>' +
                '<span class="em-fn" title="' + esc(it.title) + '">' + esc(it.fileName || it.title) + '</span>' +
                '<span class="em-chip neutral">' + esc(it.type) + '</span>' +
                '<div class="em-chips">' + itemChips(it) + '</div></div>' +
                '<div class="row2"><span class="hash">sha256 ' + esc(String(it.hash).slice(0, 16)) + '…</span><span class="sep">|</span>' +
                '<span>' + esc(fmtBytes(it.size)) + '</span><span class="sep">|</span><span>collected ' + esc(fmtWhen(it.collectedAt)) + '</span>' +
                '<span class="sep">|</span><span>' + esc(it.events.length) + ' custody event' + (it.events.length === 1 ? '' : 's') + '</span></div>' +
                '<div class="em-steps">' + itemStepHTML(it) + '</div></div>';
        }).join('');

        wrap.innerHTML = '<div class="em-canvas" style="width:' + GEO.W + 'px;height:' + (H + 20) + 'px">' +
            '<svg class="em-edges" width="' + GEO.W + '" height="' + (H + 20) + '" viewBox="0 0 ' + GEO.W + ' ' + (H + 20) + '">' +
            '<defs>' +
            '<marker id="emArrowRed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#d32f2f"/></marker>' +
            '<marker id="emArrowDark" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#8e1414"/></marker>' +
            '<marker id="emArrowAmber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#b45309"/></marker>' +
            '<marker id="emArrowDup" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#6d28d9"/></marker>' +
            '</defs>' + paths.join('') + '</svg>' +
            personsHTML + itemsHTML + labels.join('') + '</div>';
        paintIcons();
        bindMap();
    }

    /* ---------------- ledger table ---------------- */
    function renderLedger(m) {
        const rows = m.custody.slice().sort((a, b) => (new Date(a.created_at) - new Date(b.created_at)) || (a.id - b.id));
        if (!rows.length) {
            $('emLedger').innerHTML = '<div class="em-empty">No custody entries recorded for this case yet.</div>';
            return;
        }
        const byId = new Map(m.items.map(i => [String(i.id), i]));
        $('emLedger').innerHTML = '<div class="table-container"><table class="em-table"><thead><tr>' +
            '<th>#</th><th>When</th><th>Action</th><th>Item</th><th>By</th><th>Role</th><th>Chain</th></tr></thead><tbody>' +
            rows.map((e, i) => {
                const meta = actMeta(e.action);
                const it = byId.get(String(e.evidence_id));
                const link = e.prev_hash ? String(e.prev_hash).slice(0, 8) + ' -> ' : 'root -> ';
                return '<tr><td>' + (i + 1) + '</td>' +
                    '<td>' + esc(fmtWhen(e.created_at, true)) + '</td>' +
                    '<td><span class="em-act">' + icon(meta.icon) + esc(meta.label) + '</span></td>' +
                    '<td>' + (it ? '<span class="em-exh">' + esc(it.exhibit) + '</span> ' + esc(it.fileName || it.title) : 'EVID-' + esc(e.evidence_id)) + '</td>' +
                    '<td>' + esc(e.actor_name || e.actor || 'Unknown') + '</td>' +
                    '<td>' + esc(ROLE[String(e.actor_role || '').toLowerCase()] || String(e.actor_role || '-').replace(/_/g, ' ')) + '</td>' +
                    '<td class="mono">' + esc(link + String(e.entry_hash || '').slice(0, 8)) + '</td></tr>';
            }).join('') + '</tbody></table></div>';
        paintIcons();
    }

    /* ---------------- drawer ---------------- */
    function openDrawer(title, sub, html) {
        $('emDrawerTitle').textContent = title;
        $('emDrawerSub').textContent = sub;
        $('emDrawerBody').innerHTML = html;
        $('emDrawer').classList.add('open');
        $('emDrawer').setAttribute('aria-hidden', 'false');
        paintIcons();
    }
    function closeDrawer() {
        $('emDrawer').classList.remove('open');
        $('emDrawer').setAttribute('aria-hidden', 'true');
    }

    function showItem(it) {
        const kv = [
            ['Exhibit', it.exhibit],
            ['File', it.fileName || it.title],
            ['Type', it.type],
            ['Size', fmtBytes(it.size)],
            ['SHA-256', it.hash || '-', true],
            ['IPFS CID', it.cid || '-', true],
            ['Collected', fmtWhen(it.collectedAt, true)],
            ['Uploaded', fmtWhen(it.uploadedAt, true)],
            ['Record status', it.status || '-'],
            ['Current custodian', it.holder ? it.holder.name + (it.viaUploader ? ' (uploader, no handover)' : ' (handover accepted)') : 'Not recorded'],
            ['Redaction', it.redaction || '-'],
            ['Admission', it.admission || '-'],
            ['Anchor', it.anchorStatus || 'not recorded'],
            ['Retention until', it.expiry ? fmtWhen(it.expiry) : '-'],
            ['Legal hold', it.legalHold ? 'Yes' : 'No']
        ];
        const chain = it.events.map((e, i) => {
            const meta = actMeta(e.action);
            const broken = it.chainBreakId && e.id === it.chainBreakId;
            return '<div class="ce' + (broken ? ' broken' : '') + '"><div class="t">' + (i + 1) + '. ' + esc(meta.label) + '</div>' +
                '<div class="m">' + esc(e.actor_name || e.actor) + ' · ' + esc(ROLE[String(e.actor_role || '').toLowerCase()] || '') + ' · ' + esc(fmtWhen(e.created_at, true)) + '</div>' +
                '<div class="h">' + esc(e.prev_hash ? String(e.prev_hash).slice(0, 16) + '…' : 'root') + ' -> ' + esc(String(e.entry_hash || '').slice(0, 16)) + '…</div></div>';
        }).join('');
        openDrawer(it.title, it.exhibit + ' · ' + it.type, '<dl class="em-kv">' +
            kv.map(r => '<dt>' + esc(r[0]) + '</dt><dd' + (r[2] ? ' class="mono"' : '') + '>' + esc(r[1]) + '</dd>').join('') +
            '</dl><h4>Custody chain</h4><div class="em-chain">' + (chain || '<div class="ce">No custody events recorded.</div>') + '</div>' +
            (it.anchorError ? '<h4>Anchor message</h4><div class="em-note">' + esc(it.anchorError) + '</div>' : ''));
    }

    function showPerson(p) {
        const held = state.model.items.filter(i => i.holder && i.holder.id === p.id);
        openDrawer(p.name, (ROLE[String(p.role).toLowerCase()] || 'On the record') + ' · ' + p.events.length + ' ledger events',
            '<dl class="em-kv"><dt>User</dt><dd class="mono">' + esc(p.id) + '</dd>' +
            '<dt>Role</dt><dd>' + esc(ROLE[String(p.role).toLowerCase()] || p.role || '-') + '</dd>' +
            '<dt>Holds now</dt><dd>' + esc(held.length ? held.map(i => i.exhibit).join(', ') : 'Nothing in this case') + '</dd></dl>' +
            '<h4>Their events</h4><div class="em-chain">' + p.events.slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).map(e => {
                const meta = actMeta(e.action);
                const it = state.model.items.find(i => String(i.id) === String(e.evidence_id));
                return '<div class="ce"><div class="t">' + esc(meta.label) + ' · ' + esc(it ? it.exhibit : 'EVID-' + e.evidence_id) + '</div>' +
                    '<div class="m">' + esc(fmtWhen(e.created_at, true)) + '</div></div>';
            }).join('') + '</div>');
    }

    function bindMap() {
        document.querySelectorAll('.em-item').forEach(el => {
            el.addEventListener('click', () => {
                const it = state.model.items.find(i => String(i.id) === String(el.dataset.item));
                if (it) showItem(it);
            });
        });
        document.querySelectorAll('.em-person').forEach(el => {
            el.addEventListener('click', () => {
                const p = state.model.people.find(x => x.id === el.dataset.person);
                if (p) showPerson(p);
            });
        });
    }

    function renderAll() {
        const m = state.model;
        const ci = m.caseInfo || {};
        const sub = $('emMapSub');
        if (sub) {
            const head = [ci.case_number, ci.title].filter(Boolean).join(' - ');
            sub.textContent = (head ? head + ' · ' : '') + 'people on the left, the items they handled on the right; the numbers on each item are its custody order.';
        }
        renderStats(m);
        renderMap(m);
        renderFlags(m);
        renderLedger(m);
    }

    /* ---------------- boot ---------------- */
    document.addEventListener('DOMContentLoaded', function () {
        paintIcons();
        const sel = $('emCase');
        sel.addEventListener('change', (e) => { if (e.target.value) { loadCase(e.target.value); } });
        $('emRefresh').addEventListener('click', () => { if (state.caseId) { loadCase(state.caseId); toast('Map refreshed'); } });
        $('emOpenCase').addEventListener('click', () => {
            if (state.caseId) window.location.href = 'case-timeline.html?case=' + encodeURIComponent(state.caseId);
        });
        $('emDrawerClose').addEventListener('click', closeDrawer);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
        loadCases();
    });
})();
