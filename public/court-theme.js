/**
 * EVID-DGC Court Official theme - behaviour layer.
 * Shared by the five court pages: helpers, the courthouse hero, the seal,
 * the court model (filings, dockets, hearings, orders), order templates,
 * paper orders and printing.
 */
(function () {
    'use strict';
    var OPTS = { skipWalletAuth: true };
    function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
    function reduced() { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    function icons() {
        if (!(window.lucide && window.lucide.createIcons)) return;
        window.lucide.createIcons();
        document.querySelectorAll('svg[data-lucide]').forEach(function (svg) { svg.removeAttribute('data-lucide'); });
    }
    function when(d) { return d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'N/A'; }
    function day(d) { return d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'N/A'; }
    function hhmm(d) { return d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''; }
    function ago(d) {
        if (!d) return 'never';
        var s = Math.max(1, Math.round((Date.now() - new Date(d)) / 1000));
        if (s < 60) return s + 's ago'; if (s < 3600) return Math.round(s / 60) + 'm ago';
        if (s < 86400) return Math.round(s / 3600) + 'h ago'; return Math.round(s / 86400) + 'd ago';
    }
    function toast(msg, type) {
        var el = document.createElement('div'); el.className = 'lg-toast'; el.innerHTML = msg;
        el.style.background = type === 'error' ? 'linear-gradient(135deg,#e53935,#a41f1f)' : 'linear-gradient(135deg,#1f9d55,#157a41)';
        document.body.appendChild(el); setTimeout(function () { el.remove(); }, 5200);
    }
    function guard() {
        if (!localStorage.getItem('currentUser') || !localStorage.getItem('authToken')) { window.location.href = 'index.html'; return false; }
        return true;
    }
    function empty(icon, t, s) { return '<div class="mgr-empty"><div class="me-ic"><i data-lucide="' + icon + '"></i></div><b>' + t + '</b><span>' + s + '</span></div>'; }
    function loading(id) { var n = document.getElementById(id); if (n) n.innerHTML = '<div class="mgr-loading"><div class="spinner"></div><p>Loading...</p></div>'; }
    function countUp(el, to, o) {
        o = o || {}; var isNum = typeof to === 'number' && isFinite(to);
        if (!isNum || reduced()) { el.textContent = (o.prefix || '') + (isNum ? to.toLocaleString('en-IN') : to) + (o.suffix || ''); return; }
        var t0 = performance.now(), dur = o.dur || 1000;
        (function tick(now) { var k = Math.min(1, (now - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - k, 3))); el.textContent = (o.prefix || '') + v.toLocaleString('en-IN') + (o.suffix || ''); if (k < 1) requestAnimationFrame(tick); })(t0);
    }
    function initTilt(root) {
        if (reduced()) return;
        (root || document).querySelectorAll('.tilt:not([data-tilt])').forEach(function (el) {
            el.setAttribute('data-tilt', '1');
            el.addEventListener('mousemove', function (e) {
                var r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
                el.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%'); el.style.setProperty('--my', ((y + 0.5) * 100).toFixed(1) + '%');
                el.style.transition = 'box-shadow .25s';
                el.style.transform = 'perspective(900px) rotateY(' + (x * 10).toFixed(2) + 'deg) rotateX(' + (-y * 10).toFixed(2) + 'deg) translateY(-4px)';
            });
            el.addEventListener('mouseleave', function () { el.style.transition = 'transform .35s cubic-bezier(.2,.7,.3,1), box-shadow .25s'; el.style.transform = ''; });
        });
    }
    function csv(rows, name) {
        var out = rows.map(function (r) { return r.map(function (c) { c = c == null ? '' : String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\n');
        var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out], { type: 'text/csv' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    }
    async function sha256(text) {
        var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    }

    /* ---------- art ---------- */
    var uid = 0;
    function seal(size, opts) {
        opts = opts || {}; uid++; var id = 'ctS' + uid, s = size || 80;
        return '<svg class="' + (opts.cls || '') + '" width="' + s + '" height="' + s + '" viewBox="0 0 120 120" fill="none"><defs><path id="' + id + '" d="M60 60 m-44 0 a44 44 0 1 1 88 0 a44 44 0 1 1 -88 0"/></defs>' +
            '<circle cx="60" cy="60" r="57" fill="' + (opts.fill || 'none') + '" stroke="' + (opts.color || '#8b1a1a') + '" stroke-width="3"/><circle cx="60" cy="60" r="51" stroke="' + (opts.color || '#8b1a1a') + '" stroke-width="1"/><circle cx="60" cy="60" r="31" stroke="' + (opts.color || '#8b1a1a') + '" stroke-width="1"/>' +
            '<text font-family="Georgia,serif" font-size="9.5" font-weight="700" letter-spacing="2.4" fill="' + (opts.color || '#8b1a1a') + '"><textPath href="#' + id + '" startOffset="2">COURT OF RECORD * EVID-DGC * SEAL OF THE COURT *</textPath></text>' +
            '<g stroke="' + (opts.color || '#8b1a1a') + '" stroke-width="2" stroke-linecap="round"><path d="M60 38 V82 M44 82 H76"/><path d="M42 48 H78"/><path d="M42 48 L35 64 H49 Z" fill="none"/><path d="M78 48 L71 64 H85 Z" fill="none"/></g></svg>';
    }
    function scalesSvg() {
        return '<svg viewBox="0 0 100 100" fill="none"><g stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M50 14 V82 M32 86 H68"/><path d="M20 28 H80"/><path d="M20 28 L10 56 H30 Z" fill="rgba(255,255,255,.25)"/><path d="M80 28 L70 56 H90 Z" fill="rgba(255,255,255,.25)"/></g><circle cx="50" cy="12" r="5" fill="#f6dd9a"/></svg>';
    }
    function gavelSvg() {
        return '<svg viewBox="0 0 100 100" fill="none"><rect x="8" y="78" width="52" height="10" rx="3" fill="#f6dd9a"/><g class="hit"><rect x="44" y="34" width="46" height="20" rx="6" transform="rotate(-38 67 44)" fill="#f6dd9a" stroke="#b88a2a" stroke-width="2"/><rect x="18" y="52" width="14" height="42" rx="5" transform="rotate(-38 25 73)" fill="#fff" stroke="#e0c47a" stroke-width="2"/></g></svg>';
    }
    function house() {
        var cols = ''; for (var i = 0; i < 6; i++) cols += '<span class="ct-col"></span>';
        return '<div class="ct-house"><div class="ct-glow"></div>' +
            '<div class="ct-float s">' + scalesSvg() + '</div><div class="ct-float g">' + gavelSvg() + '</div>' +
            '<div class="ct-fac"><div class="ct-ped"><div class="ct-emb">' + seal(38, { color: '#fff' }) + '</div></div><div class="ct-ent"></div><div class="ct-cols">' + cols + '</div><div class="ct-steps"></div></div></div>';
    }

    /* ---------- data + model ---------- */
    var KEY = 'ctOverview', TTL = 30000;
    async function overview(force) {
        if (!force) { try { var c = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (c && Date.now() - c.t < TTL) return c.d; } catch (_) { /* ignore */ } }
        var d = await window.apiClient.get('/court/overview', OPTS);
        if (!d || !d.success) throw new Error((d && d.error) || 'Could not load the court office');
        try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (_) { /* quota */ }
        return d;
    }
    function bust() { try { sessionStorage.removeItem(KEY); } catch (_) { /* ignore */ } }

    var STAGES = ['Filed', 'Docketed', 'Hearing set', 'Order passed', 'Disposed'];
    var ORDER_ICON = { PRODUCTION_ORDER: 'package-open', SUMMONS: 'mail-warning', DIRECTIONS: 'signpost', PRESERVATION_ORDER: 'lock-keyhole', ADMISSION_ORDER: 'badge-check', ADJOURNMENT: 'calendar-clock', FINAL_ORDER: 'gavel', ORDER: 'file-text',
        DOCKET_ENTRY: 'book-open-check', OBJECTION: 'octagon-alert', HEARING: 'calendar-days', HEARING_OUTCOME: 'clipboard-check', EXHIBIT: 'tag', CERTIFIED_COPY: 'stamp', JUDGMENT: 'scale', BAIL_ORDER: 'hand-coins', SERVICE_RETURN: 'mailbox', REGISTER_ENTRY: 'book-marked', COMPLIANCE: 'clipboard-check', PUBLIC_RELEASE: 'globe' };
    var TYPE_COLOR = { PRODUCTION_ORDER: '#d32f2f', SUMMONS: '#e07a1f', DIRECTIONS: '#2f80ed', PRESERVATION_ORDER: '#8e44ad', ADMISSION_ORDER: '#1f9d55', ADJOURNMENT: '#f0a020', FINAL_ORDER: '#23262d', ORDER: '#9aa0ab',
        DOCKET_ENTRY: '#b88a2a', OBJECTION: '#c62b2b', HEARING: '#16a085', HEARING_OUTCOME: '#2f80ed', EXHIBIT: '#e84393', CERTIFIED_COPY: '#6b7280', JUDGMENT: '#7b1fa2', BAIL_ORDER: '#00838f', SERVICE_RETURN: '#e07a1f', REGISTER_ENTRY: '#5d4037', COMPLIANCE: '#1f9d55', PUBLIC_RELEASE: '#0277bd' };

    function model(d) {
        var recs = d.records || [], byCase = {};
        recs.forEach(function (r) { (byCase[String(r.case_id)] = byCase[String(r.case_id)] || []).push(r); });
        var outcomes = {}; recs.filter(function (r) { return r.kind === 'outcome'; }).forEach(function (o) { var k = String(o.ref_id); if (!outcomes[k] || o.id > outcomes[k].id) outcomes[k] = o; });
        var hearings = recs.filter(function (r) { return r.kind === 'hearing'; }).map(function (h) {
            var o = outcomes[String(h.id)], st = 'SCHEDULED';
            if (o) st = o.outcome;
            return Object.assign({}, h, { status: st, outcome_rec: o || null });
        });
        var evById = {}; (d.evidence || []).forEach(function (e) { evById[String(e.id)] = e; });
        var caseById = {}; (d.cases || []).forEach(function (c) { caseById[String(c.id)] = c; caseById[String(c.case_number)] = c; });
        var outs = (d.transfers || []).filter(function (t) { return t.dir === 'out'; });
        var filings = (d.transfers || []).filter(function (t) { return t.dir !== 'out'; }).map(function (t) { var e = evById[String(t.evidence_id)] || {}; return Object.assign({}, t, { ev: e, case_key: String(t.case_id != null ? t.case_id : e.case_id) }); });
        var opByEv = {}; (d.opinions || []).forEach(function (o) { (opByEv[String(o.evidence_id)] = opByEv[String(o.evidence_id)] || []).push(o); });
        var repByEv = {}; (d.reports || []).forEach(function (r) { (repByEv[String(r.evidence_id)] = repByEv[String(r.evidence_id)] || []).push(r); });
        var custody = {};
        filings.filter(function (f) { return f.status === 'accepted' && !outs.some(function (o) { return String(o.evidence_id) === String(f.evidence_id) && o.id > f.id && o.status !== 'declined'; }); }).forEach(function (f) { custody[String(f.evidence_id)] = f; });
        var stage = {};
        function caseKeyOf(f) { var c = caseById[f.case_key]; return c ? String(c.case_number) : f.case_key; }
        filings.filter(function (f) { return f.status === 'accepted'; }).forEach(function (f) { stage[caseKeyOf(f)] = Math.max(stage[caseKeyOf(f)] || 0, 0); });
        Object.keys(byCase).forEach(function (k) {
            var rs = byCase[k], s = stage[k] == null ? -1 : stage[k];
            if (rs.some(function (r) { return r.type === 'DOCKET_ENTRY'; })) s = Math.max(s, 1);
            if (rs.some(function (r) { return r.kind === 'hearing'; })) s = Math.max(s, 2);
            if (rs.some(function (r) { return r.kind === 'order'; })) s = Math.max(s, 3);
            if (rs.some(function (r) { return r.type === 'FINAL_ORDER'; })) s = Math.max(s, 4);
            stage[k] = s;
        });
        var compl = {}; recs.filter(function (r) { return r.kind === 'compliance'; }).forEach(function (c) { var k = String(c.ref_id); if (!compl[k] || c.id > compl[k].id) compl[k] = c; });
        var serv = {}; recs.filter(function (r) { return r.kind === 'service'; }).forEach(function (c) { var k = String(c.ref_id); if (!serv[k] || c.id > serv[k].id) serv[k] = c; });
        return { compl: compl, serv: serv, d: d, outs: outs, custody: custody, records: recs, byCase: byCase, hearings: hearings, filings: filings, evById: evById, caseById: caseById, opByEv: opByEv, repByEv: repByEv, stage: stage };
    }
    function docketNo(m, caseKey) { var r = (m.byCase[String(caseKey)] || []).filter(function (x) { return x.docket_no; })[0]; return r ? r.docket_no : null; }
    function sameDay(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }
    function evTitle(e) { return e ? (e.title || e.file_name || 'Evidence #' + e.id) : 'Evidence'; }
    function caseLabel(m, key) { var c = m.caseById[String(key)]; return c ? (c.case_number + ' - ' + c.title) : 'Case ' + key; }
    function statusPill(st) {
        var x = { SCHEDULED: ['pill-info', 'Listed'], HELD: ['pill-ok', 'Held'], ADJOURNED: ['pill-wait', 'Adjourned'], CONCLUDED: ['pill-ok', 'Concluded'], CANCELLED: ['pill-mute', 'Cancelled'] }[st] || ['pill-mute', st];
        return '<span class="pill ' + x[0] + '">' + x[1] + '</span>';
    }

    /* ---------- order templates ---------- */
    var NL = '\n';
    var TEMPLATES = [
        { type: 'PRODUCTION_ORDER', title: 'Production Order', icon: 'package-open', desc: 'Direct production of an item before the court',
          body: function (f) { return 'Upon reading the case file and the report of the Evidence Manager, it is ordered that the custodian of ' + (f.evidence || 'the evidence in this case') + ' shall produce the same, with its custody log and hash record, before this Court on ' + (f.date || '[date]') + '.' + NL + NL + 'The item shall be produced sealed and in the condition in which it is held.'; } },
        { type: 'SUMMONS', title: 'Summons / Notice', icon: 'mail-warning', desc: 'Call a person or officer to appear',
          body: function (f) { return 'WHEREAS the attendance of ' + (f.party || '[name and designation]') + ' is required in the above matter, you are hereby summoned to appear before this Court on ' + (f.date || '[date]') + ' at ' + (f.time || '[time]') + ' to give evidence and to produce the documents in your possession relating to the case.'; } },
        { type: 'DIRECTIONS', title: 'Directions', icon: 'signpost', desc: 'Procedural directions to the parties',
          body: function () { return 'The following directions are issued in the matter:' + NL + NL + '1. The Evidence Manager shall keep all items of this case in sealed custody until further orders.' + NL + '2. The legal report and the analyst report shall be filed in the court record before the next hearing.' + NL + '3. No item shall leave custody except against a written order of this Court.'; } },
        { type: 'PRESERVATION_ORDER', title: 'Preservation / Sealing', icon: 'lock-keyhole', desc: 'Freeze evidence against change or disposal',
          body: function (f) { return 'It is ordered that ' + (f.evidence || 'all digital evidence in this case') + ' be preserved in its present state, sealed, and kept under hash-verified custody. No copying, alteration, deletion or disposal is permitted without the leave of this Court.'; } },
        { type: 'ADMISSION_ORDER', title: 'Admitting Evidence', icon: 'badge-check', desc: 'Admit an item on record and mark it as an exhibit',
          body: function (f) { return 'Having heard the parties and perused the analyst report, the legal report and the hash verification record, ' + (f.evidence || 'the item') + ' is admitted in evidence and shall be marked as an exhibit on the record of this Court.'; } },
        { type: 'ADJOURNMENT', title: 'Adjournment', icon: 'calendar-clock', desc: 'Defer the matter to another date',
          body: function (f) { return 'The matter is adjourned to ' + (f.date || '[date]') + '. The reason for the adjournment is recorded below.' + NL + NL + 'Reason: '; } },
        { type: 'FINAL_ORDER', title: 'Final Order / Disposal', icon: 'gavel', desc: 'Dispose of the matter and direct what happens to the items',
          body: function () { return 'The matter is disposed of. The items held in this case shall be dealt with as follows:' + NL + NL + '1. Items marked as exhibits shall be retained until the period of appeal is over.' + NL + '2. All other items shall be returned to the Evidence Manager for retention or disposal under the retention policy.'; } },
        { type: 'JUDGMENT', title: 'Judgment', icon: 'scale', desc: 'Reasoned judgment with findings and directions',
          body: function (f) { return 'JUDGMENT' + NL + NL + '1. Background. ' + (f.party || '[Brief facts of the matter and the questions before the Court.]') + NL + NL + '2. Evidence considered. The Court has perused the analyst report, the legal report and the hash verification record of the items on file.' + NL + NL + '3. Findings. [Findings on each question, with reasons.]' + NL + NL + '4. Order. [Operative directions.]' + NL + NL + 'Pronounced in open court.'; } },
        { type: 'BAIL_ORDER', title: 'Bail / Bond Order', icon: 'hand-coins', desc: 'Grant or refuse bail, set bond and conditions',
          body: function (f) { return 'Upon hearing the parties, ' + (f.party || '[name of the accused]') + ' is admitted to bail on executing a personal bond of [amount] with [number] surety(ies) of the like amount, subject to these conditions:' + NL + NL + '1. The accused shall not tamper with or approach the evidence held in this case.' + NL + '2. The accused shall attend every hearing on the dates fixed.' + NL + '3. The accused shall not leave the jurisdiction without leave of the Court.'; } },
        { type: 'ORDER', title: 'General Order', icon: 'file-text', desc: 'Any other order of the court', body: function () { return ''; } }
    ];
    function tpl(type) { return TEMPLATES.filter(function (t) { return t.type === type; })[0] || TEMPLATES[TEMPLATES.length - 1]; }

    /* ---------- paper ---------- */
    function paper(o) {
        // o: { title, refNo, caseLine, docketNo, date, body, officer, certified:{digest,copyNo}, cause }
        return '<div class="ct-paper"><div class="wm">' + seal(300, { color: '#8b1a1a' }) + '</div>' +
            '<div class="lh">' + seal(56, { cls: 'seal' }) + '<h2>In the Court of Record</h2><small>EVID-DGC Judicial Evidence Registry</small></div>' +
            '<div class="no"><span>' + (o.refNo ? 'No. ' + esc(o.refNo) : '') + (o.docketNo ? ' &nbsp;|&nbsp; Docket ' + esc(o.docketNo) : '') + '</span><span>Dated: ' + esc(o.date || day(new Date())) + '</span></div>' +
            '<div class="cause">' + (o.caseLine ? 'In the matter of <b>' + esc(o.caseLine) + '</b>' : '') + (o.cause ? '<br>' + esc(o.cause) : '') + '</div>' +
            '<div class="ttl">' + esc(o.title || 'Order') + '</div>' +
            '<div class="body">' + esc(o.body || '') + '</div>' +
            (o.certified ? '<div class="cert"><b>Certified true copy.</b> This copy was generated from court record ' + esc(o.certified.copyOf || '') + ' on ' + esc(o.certified.date) + '. SHA-256 of the record text:<div class="mono">' + esc(o.certified.digest) + '</div></div>' : '') +
            '<div class="sig"><span>' + (o.certified ? 'Copy no. ' + esc(o.certified.copyNo) : '&nbsp;') + '</span><span class="line">' + esc(o.officer || 'Court Official') + '<br><small>Court Official</small></span></div>' +
            '<div class="sealstamp">' + seal(82, { color: '#b3201f' }) + '</div>' +
            '<div class="foot">Generated by the EVID-DGC court office. A system record; confirm the original before relying on it.</div></div>';
    }
    function printPaper(html) {
        var host = document.getElementById('ctPrint');
        if (!host) { host = document.createElement('div'); host.id = 'ctPrint'; document.body.appendChild(host); }
        host.innerHTML = html; document.body.classList.add('ct-printing');
        setTimeout(function () { window.print(); setTimeout(function () { document.body.classList.remove('ct-printing'); }, 400); }, 120);
    }

    async function post(rec) {
        var r = await window.apiClient.post('/court/record', rec, OPTS);
        if (!r || !r.success) throw new Error((r && r.error) || 'Could not save');
        bust(); return r;
    }

    function drawer(html) {
        var el = document.getElementById('ctDrawer');
        if (!el) { el = document.createElement('div'); el.id = 'ctDrawer'; el.className = 'ct-drawer'; el.addEventListener('click', function (e) { if (e.target === el) el.classList.remove('active'); }); document.body.appendChild(el); }
        el.innerHTML = '<div class="dp"><button class="x" type="button" aria-label="Close" id="ctDrawerX">&times;</button>' + html + '</div>';
        el.classList.add('active'); document.getElementById('ctDrawerX').onclick = function () { el.classList.remove('active'); }; icons();
    }
    var VERDICT = { ADMISSIBLE: ['pill-ok', 'Admissible'], ADMISSIBLE_WITH_CONDITIONS: ['pill-wait', 'Admissible with conditions'], NOT_ADMISSIBLE: ['pill-danger', 'Not admissible'], NEEDS_MORE_INFORMATION: ['pill-info', 'Needs more information'], VERIFIED: ['pill-mute', 'Reviewed'] };
    function verdict(a) { var v = VERDICT[a] || VERDICT.VERIFIED; return '<span class="pill ' + v[0] + '">' + v[1] + '</span>'; }
    /* One evidence item as the court sees it (from GET /court/casefile/:id). */
    function fileHtml(cf) {
        var e = cf.evidence || {}, c = cf.case || {}, anch = e.blockchain_verified || e.blockchain_tx_hash;
        var h = '<div class="ct-plate" style="margin:0 0 8px"><i></i> Case file</div><h2>' + esc(evTitle(e)) + '</h2><div style="font-size:.8rem;color:#7a6330">' + esc((c.case_number ? c.case_number + ' - ' : '') + (c.title || ('Case ' + (e.case_id || 'N/A')))) + '</div>' +
            '<dl class="ct-kv"><dt>Evidence ID</dt><dd>#' + esc(e.id) + '</dd><dt>Type</dt><dd>' + esc(e.type || e.file_type || 'Unknown') + '</dd><dt>SHA-256</dt><dd style="font-family:ui-monospace,monospace;font-size:.72rem">' + esc(e.hash || 'N/A') + '</dd>' +
            '<dt>Blockchain</dt><dd>' + (anch ? '<span class="pill pill-ok">Anchored</span>' + (e.blockchain_tx_hash ? ' <span style="font-family:ui-monospace,monospace;font-size:.7rem">' + esc(String(e.blockchain_tx_hash).slice(0, 18)) + '...</span>' : '') : '<span class="pill pill-wait">Not anchored</span>') + '</dd>' +
            (e.ipfs_cid ? '<dt>IPFS</dt><dd style="font-family:ui-monospace,monospace;font-size:.72rem">' + esc(e.ipfs_cid) + '</dd>' : '') + '</dl>';
        h += '<div class="lg-sec">Analyst report <span>' + (cf.analysis_reports || []).length + '</span></div>' + ((cf.analysis_reports || []).length ? cf.analysis_reports.map(function (r) { return '<div class="ct-ti" style="--tc:#2f80ed;margin-left:0"><div class="l1"><b>' + esc(r.title || 'Analysis report') + '</b><span class="pill pill-info">' + esc(r.status || '') + '</span></div><div class="l3">' + esc(r.summary || r.findings || r.conclusion || '') + '</div></div>'; }).join('') : '<div class="ct-notice"><i data-lucide="alert-triangle"></i><span>No analyst report is on file for this item.</span></div>');
        h += '<div class="lg-sec">Legal report <span>' + (cf.opinions || []).length + '</span></div>' + ((cf.opinions || []).length ? cf.opinions.map(function (o) { return '<div class="ct-ti" style="--tc:#8e44ad;margin-left:0"><div class="l1"><b>' + verdict(o.action) + '</b><span class="l2">' + esc(when(o.created_at)) + '</span></div><div class="l3">' + esc(o.opinion) + '</div></div>'; }).join('') : '<div class="ct-notice"><i data-lucide="alert-triangle"></i><span>No legal report is on file for this item.</span></div>');
        if ((cf.siblings || []).length > 1) h += '<div class="lg-sec">Other items in this case <span>' + (cf.siblings.length - 1) + '</span></div>' + cf.siblings.filter(function (x) { return x.id !== e.id; }).map(function (x) { return '<div class="ct-ti" style="--tc:#b88a2a;margin-left:0"><div class="l1"><b>' + esc(evTitle(x)) + '</b><span class="l2">#' + esc(x.id) + '</span></div></div>'; }).join('');
        h += '<div class="lg-sec">Handover trail <span>' + (cf.transfers || []).length + '</span></div>' + ((cf.transfers || []).map(function (t) { return '<div class="ct-ti" style="--tc:#16a085;margin-left:0"><div class="l1"><b>' + esc(t.from_name || t.from_user) + ' to ' + esc(t.to_name || t.to_user) + '</b><span class="pill ' + (t.status === 'accepted' ? 'pill-ok' : t.status === 'pending' ? 'pill-wait' : 'pill-mute') + '">' + esc(t.status) + '</span></div><div class="l2">' + esc(when(t.created_at)) + '</div><div class="l3">' + esc(t.reason || '') + '</div></div>'; }).join('') || '');
        if ((cf.records || []).length) h += '<div class="lg-sec">Court record on this case <span>' + cf.records.length + '</span></div>' + cf.records.slice(0, 8).map(function (r) { return '<div class="ct-ti" style="--tc:' + (TYPE_COLOR[r.type] || '#d32f2f') + ';margin-left:0"><div class="l1"><b>' + esc(r.title) + '</b><span class="pill pill-mute">' + esc(r.label) + '</span></div><div class="l2">' + esc(when(r.created_at)) + '</div></div>'; }).join('');
        return h;
    }
    async function openFile(evidenceId) {
        drawer('<div class="mgr-loading"><div class="spinner"></div><p>Opening the case file...</p></div>');
        try { var cf = await window.apiClient.get('/court/casefile/' + encodeURIComponent(evidenceId), OPTS); if (!cf || !cf.success) throw new Error((cf && cf.error) || 'Could not open'); drawer(fileHtml(cf)); }
        catch (e) { drawer('<h2>Case file</h2>' + empty('alert-circle', 'Could not open the case file', esc(e.message || e))); }
    }

    var DISCLAIMER = 'The court office view of this system\'s own records. Orders and entries here are records kept in EVID-DGC. They are not a substitute for the official court file and carry no legal force by themselves.';

    window.CourtTheme = {
        OPTS: OPTS, esc: esc, icons: icons, when: when, day: day, hhmm: hhmm, ago: ago, toast: toast, guard: guard, empty: empty, loading: loading, countUp: countUp, initTilt: initTilt, csv: csv, sha256: sha256,
        seal: seal, house: house, drawer: drawer, openFile: openFile, fileHtml: fileHtml, verdict: verdict, overview: overview, bust: bust, model: model, docketNo: docketNo, sameDay: sameDay, evTitle: evTitle, caseLabel: caseLabel, statusPill: statusPill,
        STAGES: STAGES, ORDER_ICON: ORDER_ICON, TYPE_COLOR: TYPE_COLOR, TEMPLATES: TEMPLATES, ORDER_TYPES: ['PRODUCTION_ORDER','SUMMONS','DIRECTIONS','PRESERVATION_ORDER','ADMISSION_ORDER','ADJOURNMENT','FINAL_ORDER','JUDGMENT','BAIL_ORDER','ORDER'], tpl: tpl, paper: paper, printPaper: printPaper, post: post, DISCLAIMER: DISCLAIMER
    };

    function boot() {
        document.querySelectorAll('[data-ct-house]').forEach(function (n) { n.innerHTML = house(); });
        document.querySelectorAll('.ct-hero').forEach(function (h) {
            if (reduced()) return;
            h.addEventListener('mousemove', function (e) { var r = h.getBoundingClientRect(); h.style.setProperty('--hx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%'); h.style.setProperty('--hy', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%'); });
        });
        icons(); initTilt();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
    window.addEventListener('load', function () { icons(); initTilt(); });
})();
