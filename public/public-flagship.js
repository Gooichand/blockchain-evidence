/* Public Viewer flagship: court registry with filters and follow, case drawer, visitor checks, batch check,
   history, receipts, timeline, learn. Read-only. Released data only. Personal lists stay in localStorage. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var STATIC = /[?&]static=1/.test(location.search);
  var reduce = STATIC || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (STATIC) document.documentElement.classList.add('pvx-static');
  var icT = 0; function icons() { if (!window.lucide || icT) return; icT = setTimeout(function () { icT = 0; try { window.lucide.createIcons(); } catch (e) {} }, 60); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function esc(v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function day(v) { try { return new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); } catch (e) { return ''; } }
  function ls(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  function count(node, to) {
    if (reduce || !isFinite(to)) { node.textContent = to; return; }
    var t0 = null; requestAnimationFrame(function f(ts) { if (!t0) t0 = ts; var p = Math.min((ts - t0) / 1100, 1); node.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); });
  }
  function getJson(path) { return fetch('/api' + path, { headers: { Accept: 'application/json' } }).then(function (r) { return r.json().then(function (d) { if (!r.ok || d.success === false) throw new Error(d.error || 'failed'); return d.data; }); }); }
  function copy(text, btn) { var done = function () { if (btn) { var o = btn.innerHTML; btn.textContent = 'Copied'; setTimeout(function () { btn.innerHTML = o; icons(); }, 1100); } }; if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, done); else done(); }

  /* ---------- proof donut (called from the dashboard script) ---------- */
  window.drawProof = function (total, verified) {
    total = Number(total) || 0; verified = Math.min(Number(verified) || 0, total);
    var C = 276.46, pct = total ? Math.round(verified / total * 100) : 0;
    $('lgV').textContent = verified; $('lgU').textContent = total - verified;
    var arc = $('pvxArc'); if (!arc) return; $('pvxPct').textContent = total ? pct + '%' : '0';
    var set = function () { arc.style.strokeDasharray = (C * pct / 100) + ' ' + C; }; if (reduce) set(); else setTimeout(set, 150);
  };

  /* ---------- follow (watchlist) ---------- */
  var ALL = [], F = { q: '', f: 'all', sort: 'new' };
  function follows() { return ls('pvx.follow', {}); }
  function total(c) { var n = c.counts || {}; return (n.reports || 0) + (n.evidence || 0) + (n.orders || 0); }
  function toggleFollow(c) { var f = follows(); if (f[c.reference]) delete f[c.reference]; else f[c.reference] = { seen: total(c), at: Date.now() }; lsSet('pvx.follow', f); renderRegistry(); renderFollow(); }
  function markSeen(ref) { var f = follows(); if (f[ref]) { var c = ALL.filter(function (x) { return x.reference === ref; })[0]; if (c) { f[ref].seen = total(c); lsSet('pvx.follow', f); renderFollow(); renderRegistry(); } } }

  function renderFollow() {
    var f = follows(), box = $('pvxFollowList'), keys = Object.keys(f), nb = $('navFollow'); box.innerHTML = '';
    var mine = ALL.filter(function (c) { return f[c.reference]; });
    if (nb) { nb.hidden = !keys.length; nb.textContent = keys.length; }
    if (!mine.length) { var e = el('div', 'pvx-empty'); e.innerHTML = '<i data-lucide="star"></i><b>You are not following any case</b><span>Star a released case above and it will show up here with a flag when the Court adds something.</span>'; box.appendChild(e); icons(); return; }
    mine.forEach(function (c) {
      var fresh = Math.max(0, total(c) - (f[c.reference].seen || 0));
      var a = el('button', 'pvx-fcard'); a.type = 'button';
      a.innerHTML = '<span class="pvx-ref">' + esc(c.reference) + '</span><b>' + esc(c.title) + '</b><small>' + total(c) + ' released items &middot; since ' + esc(day(f[c.reference].at)) + '</small>' + (fresh ? '<em class="pvx-new">+' + fresh + ' new</em>' : '<em class="pvx-ok">Up to date</em>');
      a.addEventListener('click', function () { openCase(c.reference); }); box.appendChild(a);
    });
    icons();
  }

  /* ---------- registry ---------- */
  function visible() {
    var f = follows(), q = F.q.toLowerCase(), now = Date.now();
    var out = ALL.filter(function (c) {
      if (q && (String(c.title) + ' ' + c.reference + ' ' + c.summary).toLowerCase().indexOf(q) < 0) return false;
      if (F.f === 'criminal' || F.f === 'civil') return String(c.case_type || '').toLowerCase() === F.f;
      if (F.f === 'recent') return now - new Date(c.released_on).getTime() < 30 * 864e5;
      if (F.f === 'followed') return !!f[c.reference];
      return true;
    });
    out.sort(function (a, b) { if (F.sort === 'old') return new Date(a.released_on) - new Date(b.released_on); if (F.sort === 'ev') return ((b.counts || {}).evidence || 0) - ((a.counts || {}).evidence || 0); return new Date(b.released_on) - new Date(a.released_on); });
    return out;
  }
  function renderRegistry() {
    var box = $('pvxRegistry'), list = visible(), f = follows(); box.innerHTML = '';
    $('pvxShown').textContent = list.length + ' of ' + ALL.length + ' shown';
    if (!ALL.length) { var e0 = el('div', 'pvx-empty'); e0.innerHTML = '<i data-lucide="lock"></i><b>No cases released yet</b><span>When the Court releases a case it will appear here, with its proofs.</span>'; box.appendChild(e0); icons(); return; }
    if (!list.length) { var e1 = el('div', 'pvx-empty'); e1.innerHTML = '<i data-lucide="search-x"></i><b>No released case matches</b><span>Clear the filter to see all released cases.</span>'; box.appendChild(e1); icons(); return; }
    list.forEach(function (c) {
      var card = el('article', 'pvx-case'); var n = c.counts || {}, on = !!f[c.reference];
      var fresh = on ? Math.max(0, total(c) - (f[c.reference].seen || 0)) : 0;
      card.innerHTML = '<div class="pvx-case-top"><span class="pvx-ref">' + esc(c.reference) + '</span><span class="pvx-chip">Released ' + esc(day(c.released_on)) + '</span></div>' +
        '<h4>' + esc(c.title || 'Released case') + (fresh ? ' <em class="pvx-new">+' + fresh + ' new</em>' : '') + '</h4><p>' + esc((c.summary || 'The Court has released this case.').slice(0, 170)) + '</p>' +
        '<div class="pvx-case-f"><span><i data-lucide="file-text"></i>' + (n.reports || 0) + ' report' + (n.reports === 1 ? '' : 's') + '</span><span><i data-lucide="hard-drive"></i>' + (n.evidence || 0) + ' evidence</span><span><i data-lucide="gavel"></i>' + (n.orders || 0) + ' order' + (n.orders === 1 ? '' : 's') + '</span></div>' +
        '<div class="pvx-case-a"><button type="button" class="pvx-btn pvx-btn-primary sm" data-open><i data-lucide="panel-right-open"></i> Open case</button><button type="button" class="pvx-star' + (on ? ' on' : '') + '" data-star aria-pressed="' + on + '" aria-label="' + (on ? 'Unfollow' : 'Follow') + ' ' + esc(c.reference) + '"><i data-lucide="star"></i></button></div>';
      card.querySelector('[data-open]').addEventListener('click', function () { openCase(c.reference); });
      card.querySelector('[data-star]').addEventListener('click', function () { toggleFollow(c); });
      box.appendChild(card);
    });
    icons();
  }

  /* ---------- drawer ---------- */
  var lastFocus = null;
  function closeCase() { $('pvxDrawer').classList.remove('open'); $('pvxDrawer').setAttribute('aria-hidden', 'true'); $('pvxVeil').hidden = true; document.body.classList.remove('pvx-lock'); if (lastFocus) try { lastFocus.focus(); } catch (e) {} }
  function hashRow(label, val) { return val ? '<div class="pvx-hr"><small>' + esc(label) + '</small><code>' + esc(val) + '</code></div>' : ''; }
  function sec(id, ic, label, n) { return '<button type="button" class="pvr-rl" data-sec="' + id + '"><i data-lucide="' + ic + '"></i><span>' + label + '</span>' + (n === undefined ? '' : '<em>' + n + '</em>') + '</button>'; }
  function words(s) { return String(s || '').trim().split(/\s+/).filter(Boolean).length; }
  function steps(e) { var s = [['Collected', true], ['Fingerprinted', !!e.hash], ['Stored on IPFS', !!e.ipfs_cid], ['Anchored on blockchain', !!e.blockchain_tx_hash]]; return '<ol class="pvr-steps">' + s.map(function (x) { return '<li class="' + (x[1] ? 'on' : '') + '"><i></i><span>' + x[0] + '</span></li>'; }).join('') + '</ol>'; }
  function mono(label, val) { return val ? '<div class="pvx-hr"><small>' + esc(label) + '</small><code>' + esc(val) + '</code></div>' : ''; }
  function paper(kind, title, meta, text, redacted, extra) {
    return '<article class="pvr-paper"><div class="pvr-wm" aria-hidden="true">VIEW ONLY</div><header><span class="pvr-kind">' + kind + '</span><h4>' + esc(title) + '</h4><div class="pvr-pm">' + meta + '</div></header>' +
      '<div class="pvr-prose">' + (text ? '<p>' + esc(text) + '</p>' : '<p class="pvx-none">The Court released no text for this item.</p>') + (redacted ? '<div class="pvr-redact"><i></i><i></i><i></i><span>Further content withheld by the Court</span></div>' : '') + '</div>' + (extra || '') +
      '<footer><i data-lucide="landmark"></i> Released by the Court. It may be withdrawn at any time.</footer></article>';
  }
  var RS = ls('pvx.read', { size: 1, tone: 'paper', focus: false });
  function readBar() { return '<div class="pvr-bar" role="toolbar" aria-label="Reading options"><span>Reading view</span><div><button type="button" data-rs="size-" aria-label="Smaller text">A-</button><button type="button" data-rs="size+" aria-label="Larger text">A+</button></div><div><button type="button" data-rs="tone" aria-label="Switch page tone"><i data-lucide="sun"></i> Tone</button><button type="button" data-rs="focus" aria-label="Focus mode"><i data-lucide="maximize-2"></i> Focus</button></div></div>'; }
  function applyRS() { var d = $('pvxDrawer'); if (!d) return; d.style.setProperty('--pvr-size', (1.06 * RS.size).toFixed(3) + 'rem'); d.classList.toggle('pvr-cream', RS.tone === 'cream'); d.classList.toggle('pvr-focus', !!RS.focus); }
  function sentences(t) { return String(t || '').replace(/\s+/g, ' ').trim().match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || []; }
  function reportDoc(c, r, i, n, ref) {
    var s = sentences(r.summary).map(function (x) { return x.trim(); }).filter(Boolean), W = words(r.summary), mins = Math.max(1, Math.round(W / 200));
    var docNo = 'RPT-' + String(ref).replace(/[^0-9A-Za-z]/g, '').slice(-6) + '-' + String(i + 1).padStart(2, '0');
    var lead = s[0] || '', rest = s.slice(1);
    var pts = s.length > 1 ? '<aside class="pvr-key"><h5><i data-lucide="list-checks"></i> Key points</h5><ol>' + s.slice(0, 5).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></aside>' : '';
    var body = '<p class="pvr-first">' + esc(lead) + '</p>' + (rest.length ? '<p>' + esc(rest.join(' ')) + '</p>' : '');
    if (!s.length) body = '<p class="pvx-none">The Court released no text for this report.</p>';
    var red = r.redacted ? '<div class="pvr-red"><div class="pvr-red-l"><i data-lucide="shield-alert"></i> Withheld by the Court</div><i></i><i></i><i></i><i></i><i></i><p>Parts of this report are not released to the public. The Court decides what is shown.</p></div>' : '';
    var integ = r.report_hash ? '<div class="pvr-int"><h5><i data-lucide="fingerprint"></i> Report fingerprint</h5><code>' + esc(r.report_hash) + '</code><small>A unique code for this report as the Court released it.</small></div>' : '';
    var nav = '<div class="pvr-pn"><button type="button" data-rp="' + (i - 1) + '"' + (i ? '' : ' disabled') + '><i data-lucide="arrow-left"></i> Previous report</button><span>Report ' + (i + 1) + ' of ' + n + '</span><button type="button" data-rp="' + (i + 1) + '"' + (i < n - 1 ? '' : ' disabled') + '>Next report <i data-lucide="arrow-right"></i></button></div>';
    return '<article class="pvr-doc"><div class="pvr-wm" aria-hidden="true">VIEW ONLY</div>' +
      '<header class="pvr-dh"><div class="pvr-court"><i data-lucide="landmark"></i> Released by the Court</div><div class="pvr-matter">In the matter of</div><div class="pvr-case">' + esc(c.title || ref) + '</div><h4>' + esc(r.title) + '</h4>' +
      '<dl class="pvr-meta"><div><dt>Document</dt><dd>' + esc(docNo) + '</dd></div><div><dt>Case</dt><dd>' + esc(ref) + '</dd></div><div><dt>Released</dt><dd>' + esc(day(r.released_at || c.released_on)) + '</dd></div><div><dt>Length</dt><dd>' + W + ' words · ' + mins + ' min</dd></div><div><dt>Status</dt><dd>' + (r.redacted ? 'Redacted' : 'Full text') + '</dd></div></dl></header>' +
      '<div class="pvr-cols"><div class="pvr-text">' + body + red + '</div>' + pts + '</div>' + integ +
      '<footer><i data-lucide="eye"></i> View only. This report cannot be copied, printed or downloaded here. The Court may withdraw it at any time.</footer></article>' + nav;
  }
  function openCase(ref) {
    lastFocus = document.activeElement; var dr = $('pvxDrawer'), body = $('pvxDrBody');
    $('pvxDrRef').textContent = ref; $('pvxDrT').textContent = 'Loading...'; body.innerHTML = '<div class="pv-skeleton"></div><div class="pv-skeleton"></div>';
    dr.classList.add('open'); dr.setAttribute('aria-hidden', 'false'); $('pvxVeil').hidden = false; document.body.classList.add('pvx-lock');
    getJson('/public/court/cases/' + encodeURIComponent(ref)).then(function (c) {
      $('pvxDrT').textContent = c.title || ref; EVC[ref] = c;
      var R = c.reports || [], E = c.evidence || [], O = c.orders || [], anch = E.filter(function (e) { return e.blockchain_tx_hash; }).length;
      var idx = ALL.map(function (x) { return x.reference; }).indexOf(ref), pv = ALL[idx - 1], nx = ALL[idx + 1];
      var rail = '<nav class="pvr-rail" aria-label="Case sections"><div class="pvr-rail-h"><span class="pvx-chip">' + esc(c.status || '-') + '</span>' + (c.case_type ? '<span class="pvx-chip">' + esc(c.case_type) + '</span>' : '') + '</div>' +
        sec('ov', 'layout-dashboard', 'Overview') + sec('rp', 'file-text', 'Reports', R.length) + sec('ev', 'hard-drive', 'Evidence', E.length) + sec('or', 'gavel', 'Orders', O.length) + sec('rl', 'landmark', 'Release record') +
        '<div class="pvr-rail-nav"><button type="button" data-go="' + (pv ? esc(pv.reference) : '') + '"' + (pv ? '' : ' disabled') + '><i data-lucide="arrow-left"></i> Newer</button><span>' + (idx + 1) + '/' + ALL.length + '</span><button type="button" data-go="' + (nx ? esc(nx.reference) : '') + '"' + (nx ? '' : ' disabled') + '>Older <i data-lucide="arrow-right"></i></button></div></nav>';
      var ov = '<section data-pane="ov"><div class="pvr-tiles"><div><b>' + R.length + '</b><span>Reports</span></div><div><b>' + E.length + '</b><span>Evidence items</span></div><div><b>' + O.length + '</b><span>Court orders</span></div><div><b>' + anch + '/' + E.length + '</b><span>Anchored on blockchain</span></div></div>' +
        '<h4 class="pvr-h">About this case</h4><p class="pvr-lead">' + esc(c.summary || 'No summary released.') + '</p>' +
        '<dl class="pvr-facts"><div><dt>Reference</dt><dd>' + esc(ref) + '</dd></div><div><dt>Status</dt><dd>' + esc(c.status || '-') + '</dd></div><div><dt>Jurisdiction</dt><dd>' + esc(c.jurisdiction || 'Not stated') + '</dd></div><div><dt>Released</dt><dd>' + esc(day(c.released_on)) + '</dd></div></dl>' +
        '<h4 class="pvr-h">Contents</h4><ul class="pvr-toc">' + R.map(function (r, i) { return '<li><button type="button" data-jump="rp" data-i="' + i + '"><i data-lucide="file-text"></i>' + esc(r.title) + '<small>Report</small></button></li>'; }).join('') + E.map(function (e, i) { return '<li><button type="button" data-jump="ev" data-i="' + i + '"><i data-lucide="hard-drive"></i>' + esc(e.title) + '<small>' + esc(e.file_type || 'Evidence') + '</small></button></li>'; }).join('') + O.map(function (o, i) { return '<li><button type="button" data-jump="or" data-i="' + i + '"><i data-lucide="gavel"></i>' + esc(o.title) + '<small>Order</small></button></li>'; }).join('') + '</ul></section>';
      var rp = '<section data-pane="rp" hidden>' + (R.length ? readBar() + '<div class="pvr-tabs">' + R.map(function (r, i) { return '<button type="button" data-tab="rp" data-i="' + i + '" class="' + (i ? '' : 'on') + '">' + esc(r.title) + '</button>'; }).join('') + '</div>' + R.map(function (r, i) { return '<div data-doc="rp" data-i="' + i + '"' + (i ? ' hidden' : '') + '>' + reportDoc(c, r, i, R.length, ref) + '</div>'; }).join('') : '<p class="pvx-none">No reports released.</p>') + '</section>';
      var ev = '<section data-pane="ev" hidden>' + (E.length ? '<div class="pvr-tabs">' + E.map(function (e, i) { return '<button type="button" data-tab="ev" data-i="' + i + '" class="' + (i ? '' : 'on') + '">' + esc(e.title) + '</button>'; }).join('') + '</div>' + E.map(function (e, i) { return '<div data-doc="ev" data-i="' + i + '"' + (i ? ' hidden' : '') + '>' + paper('Evidence', e.title, '<span class="pvx-chip">' + esc(e.file_type || 'file') + '</span>' + (e.blockchain_tx_hash ? '<span class="pvx-chip ok">Anchored</span>' : '<span class="pvx-chip">Released</span>'), e.note || 'The Court released this item as a record only. The file itself stays sealed.', false, '<div class="pvr-ph"><h5>Proof trail</h5>' + steps(e) + '</div><div class="pvr-ph"><h5>Fingerprints</h5>' + mono('SHA-256', e.hash) + mono('IPFS', e.ipfs_cid) + mono('Transaction', e.blockchain_tx_hash) + '</div>') + '</div>'; }).join('') : '<p class="pvx-none">No evidence released.</p>') + '</section>';
      var orr = '<section data-pane="or" hidden>' + (O.length ? O.map(function (o) { return paper('Court order', o.title, (o.ref_no ? '<span class="pvx-chip">' + esc(o.ref_no) + '</span>' : '') + (o.order_date ? '<span>' + esc(day(o.order_date)) + '</span>' : ''), o.text, false, ''); }).join('') : '<p class="pvx-none">No orders released.</p>') + '</section>';
      var rl = '<section data-pane="rl" hidden><h4 class="pvr-h">Release record</h4><ol class="pvr-tl"><li><b>Released to the public</b><span>' + esc(day(c.released_on)) + '</span></li>' + R.concat(E, O).filter(function (x) { return x.released_at; }).map(function (x) { return '<li><b>' + esc(x.title) + '</b><span>' + esc(day(x.released_at)) + '</span></li>'; }).join('') + '</ol><p class="pvx-notice"><i data-lucide="landmark"></i> ' + esc(c.notice || 'Released by the Court. The Court decides what is shown here and may withdraw it at any time.') + '</p><p class="pvx-notice"><i data-lucide="eye"></i> This is a view-only copy. Nothing here can be changed, matched, copied or downloaded.</p></section>';
      body.innerHTML = rail + '<div class="pvr-read"><div class="pvr-prog"><i id="pvxProg"></i></div><div class="pvr-pane" id="pvxPane">' + ov + rp + ev + orr + rl + '</div></div>';
      icons(); markSeen(ref); renderEvidence();
      var pane = $('pvxPane');
      function show(id, i) {
        body.querySelectorAll('[data-pane]').forEach(function (s) { s.hidden = s.dataset.pane !== id; }); body.querySelectorAll('.pvr-rl').forEach(function (b) { b.classList.toggle('on', b.dataset.sec === id); });
        if (i !== undefined) { body.querySelectorAll('[data-doc="' + id + '"]').forEach(function (d) { d.hidden = d.dataset.i !== String(i); }); body.querySelectorAll('[data-tab="' + id + '"]').forEach(function (t) { t.classList.toggle('on', t.dataset.i === String(i)); }); }
        pane.scrollTop = 0;
      }
      show('ov');
      body.querySelectorAll('.pvr-rl').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.sec); }); });
      body.querySelectorAll('[data-jump]').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.jump, +b.dataset.i); }); });
      body.querySelectorAll('[data-tab]').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.tab, +b.dataset.i); }); });
      body.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () { if (b.dataset.go) openCase(b.dataset.go); }); });
      pane.addEventListener('scroll', function () { var m = pane.scrollHeight - pane.clientHeight; $('pvxProg').style.width = (m > 0 ? pane.scrollTop / m * 100 : 0) + '%'; });
      body.querySelectorAll('[data-rp]').forEach(function (b) { b.addEventListener('click', function () { if (!b.disabled) show('rp', +b.dataset.rp); }); });
      body.querySelectorAll('[data-rs]').forEach(function (b) { b.addEventListener('click', function () { var k = b.dataset.rs; if (k === 'size+') RS.size = Math.min(1.5, RS.size + .1); else if (k === 'size-') RS.size = Math.max(.85, RS.size - .1); else if (k === 'tone') RS.tone = RS.tone === 'cream' ? 'paper' : 'cream'; else RS.focus = !RS.focus; lsSet('pvx.read', RS); applyRS(); }); });
      applyRS();
      var close = $('pvxDrClose'); if (close) close.focus();
    }).catch(function (e) { $('pvxDrT').textContent = 'Not available'; body.innerHTML = '<p class="pv-error-banner">' + esc(e.message || 'Could not load this case.') + '</p>'; });
  }

  ['contextmenu', 'copy', 'cut', 'dragstart'].forEach(function (ev) { document.addEventListener(ev, function (e) { if (e.target && e.target.closest && e.target.closest('#pvxDrawer')) e.preventDefault(); }); });
  document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && /^[cps]$/i.test(e.key) && document.getElementById('pvxDrawer').classList.contains('open')) e.preventDefault(); });
  var EVC = {}, EV = { q: '', t: 'all' };
  function loadEvidence() {
    var refs = ALL.map(function (c) { return c.reference; });
    if (!refs.length) { $('pvxEvTable').innerHTML = '<div class="pv-empty">No evidence has been released yet.</div>'; $('pvxEvCount').textContent = ''; return; }
    Promise.all(refs.map(function (r) { return EVC[r] ? Promise.resolve(EVC[r]) : getJson('/public/court/cases/' + encodeURIComponent(r)).then(function (c) { c.reference = c.reference || r; EVC[r] = c; return c; }).catch(function () { return null; }); })).then(renderEvidence);
  }
  function renderEvidence() {
    var tb = $('pvxEvTable'); if (!tb) return; var rows = [], types = {};
    ALL.forEach(function (c) { var d = EVC[c.reference]; if (!d) return; (d.evidence || []).forEach(function (e) { rows.push({ e: e, c: c }); types[e.file_type || 'file'] = 1; }); });
    var chips = $('pvxEvChips'); if (!chips.dataset.built || chips.dataset.n !== String(Object.keys(types).length)) { chips.dataset.built = 1; chips.dataset.n = Object.keys(types).length; chips.innerHTML = ''; ['all'].concat(Object.keys(types)).forEach(function (t) { var b = el('button', EV.t === t ? 'on' : '', t === 'all' ? 'All types' : t); b.type = 'button'; b.addEventListener('click', function () { EV.t = t; Array.prototype.forEach.call(chips.children, function (x) { x.classList.toggle('on', x === b); }); renderEvidence(); }); chips.appendChild(b); }); }
    var q = EV.q.toLowerCase(); rows = rows.filter(function (r) { return (EV.t === 'all' || (r.e.file_type || 'file') === EV.t) && (!q || (r.e.title + ' ' + (r.e.file_type || '') + ' ' + r.c.reference + ' ' + r.c.title).toLowerCase().indexOf(q) >= 0); });
    $('pvxEvCount').textContent = rows.length + ' item' + (rows.length === 1 ? '' : 's');
    tb.innerHTML = rows.length ? '<div class="pvx-evh"><span>Evidence</span><span>Type</span><span>Case</span><span>Proof</span></div>' : '<div class="pv-empty">Nothing matches that filter.</div>';
    rows.forEach(function (r) { var a = el('button', 'pvx-evr'); a.type = 'button'; a.innerHTML = '<span><i data-lucide="hard-drive"></i><b>' + esc(r.e.title) + '</b><small>' + esc((r.e.hash || '').slice(0, 14)) + '...</small></span><span><em class="pvx-chip">' + esc(r.e.file_type || 'file') + '</em></span><span>' + esc(r.c.reference) + '<small>' + esc(r.c.title) + '</small></span><span>' + (r.e.blockchain_tx_hash ? '<em class="pvx-chip ok">Anchored on blockchain</em>' : '<em class="pvx-chip">Released</em>') + '</span>'; a.addEventListener('click', function () { openCase(r.c.reference); }); tb.appendChild(a); });
    icons();
  }
  function timeline() {
    var svg = $('pvxTl'), tick = $('pvxTicker'); if (!svg) return; var now = new Date(), months = [], i;
    for (i = 5; i >= 0; i--) { var d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push({ y: d.getFullYear(), m: d.getMonth(), n: 0, l: d.toLocaleString('en-IN', { month: 'short' }) }); }
    ALL.forEach(function (c) { var d = new Date(c.released_on); months.forEach(function (x) { if (x.y === d.getFullYear() && x.m === d.getMonth()) x.n++; }); });
    var max = Math.max(1, Math.max.apply(null, months.map(function (x) { return x.n; }))), h = '<g stroke="#f1d9d9"><line x1="0" x2="520" y1="30" y2="30"/><line x1="0" x2="520" y1="80" y2="80"/><line x1="0" x2="520" y1="130" y2="130"/></g>';
    months.forEach(function (x, k) { var bh = x.n / max * 110, bx = 20 + k * 84; h += '<rect class="pvx-bar" x="' + bx + '" y="' + (140 - bh) + '" width="48" height="' + bh + '" rx="8" fill="url(#pvxbg)" style="transform-origin:' + (bx + 24) + 'px 140px;animation-delay:' + (k * 90) + 'ms"/><text x="' + (bx + 24) + '" y="' + (132 - bh) + '" text-anchor="middle" font-size="13" font-weight="800" fill="#7a1010">' + (x.n || '') + '</text><text x="' + (bx + 24) + '" y="160" text-anchor="middle" font-size="11" fill="#8a5a5a">' + x.l + '</text>'; });
    svg.innerHTML = '<defs><linearGradient id="pvxbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ef5350"/><stop offset="1" stop-color="#9a1818"/></linearGradient></defs>' + h;
    var latest = ALL.slice().sort(function (a, b) { return new Date(b.released_on) - new Date(a.released_on); }).slice(0, 5); tick.innerHTML = '<small>Latest releases</small>';
    if (!latest.length) tick.appendChild(el('p', 'pvx-none', 'Nothing released yet.'));
    latest.forEach(function (c) { var a = el('button', 'pvx-tk'); a.type = 'button'; a.innerHTML = '<i></i><span><b>' + esc(c.title) + '</b><small>' + esc(c.reference) + ' &middot; ' + esc(day(c.released_on)) + '</small></span>'; a.addEventListener('click', function () { openCase(c.reference); }); tick.appendChild(a); });
  }

  /* ---------- keyboard ---------- */
  function keys() {
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeCase();
      if (document.getElementById('pvxDrawer').classList.contains('open') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { var g = document.querySelectorAll('[data-go]')[e.key === 'ArrowLeft' ? 0 : 1]; if (g && g.dataset.go) g.click(); }
      var t = e.target && e.target.tagName; if (/INPUT|TEXTAREA|SELECT/.test(t || '') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); $('pvxCourt').scrollIntoView({ behavior: 'smooth' }); setTimeout(function () { $('pvxFilterQ').focus(); }, 300); }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var s = $('pvxStamp'); if (s) s.textContent = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    keys();
    ['pvRecentCases', 'pvActivityFeed', 'pvSummaryBody'].forEach(function (id) { var n = $(id); if (n && window.MutationObserver) new MutationObserver(function () { icons(); }).observe(n, { childList: true, subtree: true }); });
    $('pvxFilterQ').addEventListener('input', function (e) { F.q = e.target.value; renderRegistry(); });
    $('pvxEvQ').addEventListener('input', function (e) { EV.q = e.target.value; renderEvidence(); });
    $('pvxSort').addEventListener('change', function (e) { F.sort = e.target.value; renderRegistry(); });
    $('pvxChips').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; F.f = b.dataset.f; Array.prototype.forEach.call($('pvxChips').children, function (x) { x.classList.toggle('on', x === b); }); renderRegistry(); });
    $('pvxDrClose').addEventListener('click', closeCase); $('pvxVeil').addEventListener('click', closeCase);
    getJson('/public/court/cases').then(function (list) {
      ALL = list || []; count($('kCourt'), ALL.length); renderRegistry(); renderFollow(); timeline(); loadEvidence();
      var tot = { Reports: 0, Evidence: 0, Orders: 0 }; ALL.forEach(function (c) { var n = c.counts || {}; tot.Reports += n.reports || 0; tot.Evidence += n.evidence || 0; tot.Orders += n.orders || 0; });
      var max = Math.max(1, tot.Reports, tot.Evidence, tot.Orders), bars = $('pvxBars'); bars.innerHTML = '';
      if (!ALL.length) { bars.appendChild(el('div', 'pv-empty', 'Nothing released yet.')); }
      else { Object.keys(tot).forEach(function (k, i) { var row = el('div'), sp = el('span'), b = el('i'); b.style.width = '0'; sp.appendChild(b); row.appendChild(el('label', '', k)); row.appendChild(sp); row.appendChild(el('b', '', String(tot[k]))); bars.appendChild(row); var w = (tot[k] / max * 100) + '%'; if (reduce) b.style.width = w; else setTimeout(function () { b.style.width = w; }, 200 + i * 120); });
        bars.appendChild(el('div', 'pvx-bars-note', ALL.length + ' released case' + (ALL.length === 1 ? '' : 's'))); }
    }).catch(function () { var b = $('pvxRegistry'); b.innerHTML = ''; b.appendChild(el('div', 'pv-error-banner', 'Unable to load the court registry right now.')); $('pvxBars').innerHTML = ''; $('kCourt').textContent = '-'; renderFollow(); });
    icons();
  });
})();
