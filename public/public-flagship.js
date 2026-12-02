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
  function sha(buf) { return crypto.subtle.digest('SHA-256', buf).then(function (d) { return Array.prototype.map.call(new Uint8Array(d), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }); }
  function download(name, text, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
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
  function hashRow(label, val) { return val ? '<div class="pvx-hr"><small>' + esc(label) + '</small><code>' + esc(val) + '</code><button type="button" class="pvx-cp" data-cp="' + esc(val) + '" aria-label="Copy ' + esc(label) + '"><i data-lucide="copy"></i></button></div>' : ''; }
  function openCase(ref) {
    lastFocus = document.activeElement; var dr = $('pvxDrawer'), body = $('pvxDrBody');
    $('pvxDrRef').textContent = ref; $('pvxDrT').textContent = 'Loading...'; body.innerHTML = '<div class="pv-skeleton"></div><div class="pv-skeleton"></div>';
    dr.classList.add('open'); dr.setAttribute('aria-hidden', 'false'); $('pvxVeil').hidden = false; document.body.classList.add('pvx-lock');
    getJson('/public/court/cases/' + encodeURIComponent(ref)).then(function (c) {
      $('pvxDrT').textContent = c.title || ref;
      var h = '<div class="pvx-dr-meta"><span class="pvx-chip">Status: ' + esc(c.status || '-') + '</span><span class="pvx-chip">Released ' + esc(day(c.released_on)) + '</span>' + (c.jurisdiction ? '<span class="pvx-chip">' + esc(c.jurisdiction) + '</span>' : '') + '</div>' +
        '<p class="pvx-dr-sum">' + esc(c.summary || '') + '</p><div class="pvx-dr-act"><button type="button" class="pvx-btn pvx-btn-ghost sm" id="pvxProof"><i data-lucide="file-json"></i> Download proof sheet</button><button type="button" class="pvx-btn pvx-btn-ghost sm" onclick="window.print()"><i data-lucide="printer"></i> Print</button><a class="pvx-btn pvx-btn-ghost sm" href="court-public.html?case=' + encodeURIComponent(ref) + '"><i data-lucide="arrow-up-right"></i> Full page</a></div>';
      h += '<h4 class="pvx-dh"><i data-lucide="file-text"></i> Reports <em>' + (c.reports || []).length + '</em></h4>' + ((c.reports || []).map(function (r) { return '<div class="pvx-it"><b>' + esc(r.title) + '</b>' + (r.redacted ? '<span class="pvx-chip">Redacted</span>' : '') + '<p>' + esc((r.summary || '').slice(0, 240)) + '</p>' + hashRow('Report hash', r.report_hash) + '</div>'; }).join('') || '<p class="pvx-none">No reports released.</p>');
      h += '<h4 class="pvx-dh"><i data-lucide="hard-drive"></i> Evidence <em>' + (c.evidence || []).length + '</em></h4>' + ((c.evidence || []).map(function (e, i) { return '<div class="pvx-it"><b>' + esc(e.title) + '</b><span class="pvx-chip">' + esc(e.file_type || 'file') + '</span>' + (e.blockchain_tx_hash ? '<span class="pvx-chip ok">Anchored</span>' : '') + (e.note ? '<p>' + esc(e.note) + '</p>' : '') + hashRow('SHA-256', e.hash) + hashRow('IPFS', e.ipfs_cid) + hashRow('Transaction', e.blockchain_tx_hash) +
        '<label class="pvx-chk">Check a file you hold <input type="file" data-chk="' + i + '"></label><span class="pvx-chkout" id="pvxChk' + i + '"></span></div>'; }).join('') || '<p class="pvx-none">No evidence released.</p>');
      h += '<h4 class="pvx-dh"><i data-lucide="gavel"></i> Orders <em>' + (c.orders || []).length + '</em></h4>' + ((c.orders || []).map(function (o) { return '<div class="pvx-it"><b>' + esc(o.title) + '</b>' + (o.ref_no ? '<span class="pvx-chip">' + esc(o.ref_no) + '</span>' : '') + '<p>' + esc((o.text || '').slice(0, 300)) + '</p></div>'; }).join('') || '<p class="pvx-none">No orders released.</p>');
      h += '<p class="pvx-notice"><i data-lucide="landmark"></i> ' + esc(c.notice || 'Released by the Court. The Court may withdraw it at any time.') + '</p>';
      body.innerHTML = h; icons(); markSeen(ref);
      body.querySelectorAll('[data-cp]').forEach(function (b) { b.addEventListener('click', function () { copy(b.dataset.cp, b); }); });
      $('pvxProof').addEventListener('click', function () { download(ref + '-proof-sheet.json', JSON.stringify({ generated_at: new Date().toISOString(), source: location.origin, note: 'Released by the Court. Not the official court file.', case: c }, null, 2), 'application/json'); });
      body.querySelectorAll('[data-chk]').forEach(function (inp) { inp.addEventListener('change', function () {
        var f = inp.files[0], out = $('pvxChk' + inp.dataset.chk), e = c.evidence[+inp.dataset.chk]; if (!f) return; out.textContent = 'Fingerprinting...';
        f.arrayBuffer().then(sha).then(function (hex) { var ok = e.hash && hex.toLowerCase() === String(e.hash).toLowerCase(); out.className = 'pvx-chkout ' + (ok ? 'ok' : 'bad'); out.textContent = ok ? 'Match: this file is the released item' : 'No match with the released hash'; });
      }); });
      var close = $('pvxDrClose'); if (close) close.focus();
    }).catch(function (e) { $('pvxDrT').textContent = 'Not available'; body.innerHTML = '<p class="pv-error-banner">' + esc(e.message || 'Could not load this case.') + '</p>'; });
  }

  /* ---------- verify history, receipts ---------- */
  var lastRes = null, rawVerify = null;
  function hist() { return ls('pvx.hist', []); }
  function addHist(id, ok, d) { var h = hist(); h.unshift({ id: String(id).slice(0, 80), ok: !!ok, at: Date.now(), t: ok && d && d.evidence ? d.evidence.title : '' }); lsSet('pvx.hist', h.slice(0, 10)); renderHist(); }
  function renderHist() {
    var h = hist(), box = $('pvxHistory'); box.innerHTML = '';
    if (!h.length) { box.appendChild(el('p', 'pvx-none', 'No checks yet. Verify something above and it is listed here.')); return; }
    h.forEach(function (x) {
      var b = el('button', 'pvx-hrow'); b.type = 'button';
      b.innerHTML = '<span class="pvx-dot ' + (x.ok ? 'ok' : 'no') + '"></span><span class="pvx-hid">' + esc(x.id.length > 26 ? x.id.slice(0, 12) + '...' + x.id.slice(-8) : x.id) + '</span><small>' + esc(x.ok ? (x.t || 'Match') : 'No public match') + ' &middot; ' + esc(new Date(x.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })) + '</small>';
      b.addEventListener('click', function () { $('pvVerifyInput').value = x.id; $('pvxVerify').scrollIntoView({ behavior: 'smooth' }); var f = $('pvVerifyForm'); setTimeout(function () { if (f.requestSubmit) f.requestSubmit(); }, 300); });
      box.appendChild(b);
    });
  }
  function receipt(d) {
    var e = d.evidence || {}, b = e.blockchain || {};
    return ['EVID-DGC PUBLIC VERIFICATION RECEIPT', '====================================', 'Checked: ' + new Date().toString(), 'Result: MATCH, this record is a publicly released evidence item', '',
      'Evidence ID: ' + e.id, 'Title: ' + e.title, 'Case: ' + (e.case_number || '-'), 'SHA-256: ' + e.hash, 'Transaction: ' + (e.blockchain_tx_hash || '-'), 'Block: ' + (b.block_number != null ? b.block_number : '-'), 'Block time: ' + (b.timestamp || '-'), 'Status: ' + (b.status || '-'), e.explorer_url ? 'Explorer: ' + e.explorer_url : '', '',
      'This receipt records a check against records released by the Court. It is not the official court file and carries no legal force by itself. Blockchain anchoring currently runs on the Polygon Amoy test network.'].join('\n');
  }
  function hookVerify() {
    if (!window.publicAPI || !window.publicAPI.verify) return; rawVerify = window.publicAPI.verify.bind(window.publicAPI);
    window.publicAPI.verify = function (p) { return rawVerify(p).then(function (r) { lastRes = r.data; addHist(p.identifier, r.data && r.data.match, r.data); return r; }); };
    var out = $('pvVerifyResult'); if (!out || !window.MutationObserver) return;
    new MutationObserver(function () {
      icons(); var m = out.querySelector('.pv-result--match'); if (!m || m.querySelector('.pvx-rcpt') || !lastRes || !lastRes.evidence) return;
      var bar = el('div', 'pvx-rcpt'); var b1 = el('button', 'pvx-btn pvx-btn-ghost sm'); b1.type = 'button'; b1.innerHTML = '<i data-lucide="download"></i> Download receipt'; b1.addEventListener('click', function () { download('evid-dgc-verification-receipt.txt', receipt(lastRes)); });
      var b2 = el('button', 'pvx-btn pvx-btn-ghost sm'); b2.type = 'button'; b2.innerHTML = '<i data-lucide="copy"></i> Copy hash'; b2.addEventListener('click', function () { copy(lastRes.evidence.hash, b2); });
      bar.appendChild(b1); bar.appendChild(b2); m.appendChild(bar); icons();
    }).observe(out, { childList: true, subtree: true });
  }

  /* ---------- single drop + batch ---------- */
  function wireDrop(drop, inp, onFiles) {
    drop.addEventListener('click', function () { inp.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    inp.addEventListener('change', function () { onFiles(Array.prototype.slice.call(inp.files)); inp.value = ''; });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { onFiles(Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || [])); });
  }
  function okFile(f, note) { if (!window.crypto || !crypto.subtle) { note.textContent = 'This browser cannot fingerprint files. Paste a hash instead.'; return false; } if (f.size > 200 * 1024 * 1024) { note.textContent = f.name + ' is over 200 MB. Paste its hash instead.'; return false; } return true; }
  function initDrops() {
    var note = $('pvxDropNote');
    wireDrop($('pvxDrop'), $('pvxFile'), function (files) {
      var file = files[0]; if (!file || !okFile(file, note)) return; note.textContent = 'Fingerprinting ' + file.name + ' in your browser...';
      file.arrayBuffer().then(sha).then(function (hex) { note.textContent = file.name + ' fingerprinted locally. Checking released records...'; $('pvVerifyInput').value = hex; var f = $('pvVerifyForm'); if (f.requestSubmit) f.requestSubmit(); }).catch(function () { note.textContent = 'Could not read that file.'; });
    });
    var bn = $('pvxBatchNote'), out = $('pvxBatchOut');
    wireDrop($('pvxBatchDrop'), $('pvxBatchFile'), function (files) {
      files = files.slice(0, 10); if (!files.length) return; out.innerHTML = '';
      var tbl = el('table'); tbl.innerHTML = '<thead><tr><th>File</th><th>SHA-256</th><th>Result</th></tr></thead>'; var tb = el('tbody'); tbl.appendChild(tb); out.appendChild(tbl);
      var chain = Promise.resolve(); var rows = [];
      files.forEach(function (file) {
        var tr = el('tr'); tr.innerHTML = '<td>' + esc(file.name) + '</td><td><code>...</code></td><td><span class="pvx-pill">Working</span></td>'; tb.appendChild(tr);
        chain = chain.then(function () {
          if (!okFile(file, bn)) { tr.children[2].innerHTML = '<span class="pvx-pill bad">Too large</span>'; return; }
          return file.arrayBuffer().then(sha).then(function (hex) {
            tr.children[1].innerHTML = '<code>' + esc(hex.slice(0, 12) + '...' + hex.slice(-6)) + '</code>';
            var run = rawVerify || window.publicAPI.verify.bind(window.publicAPI);
            return run({ identifier: hex }).then(function (r) { var ok = r.data && r.data.match; tr.children[2].innerHTML = ok ? '<span class="pvx-pill ok">Match: ' + esc((r.data.evidence || {}).title || 'released item') + '</span>' : '<span class="pvx-pill bad">No public match</span>'; rows.push([file.name, hex, ok ? 'match' : 'no public match']); })
              .catch(function () { tr.children[2].innerHTML = '<span class="pvx-pill bad">Check failed</span>'; });
          });
        });
      });
      chain.then(function () { var b = el('button', 'pvx-link'); b.type = 'button'; b.innerHTML = '<i data-lucide="download"></i> Download results (CSV)'; b.addEventListener('click', function () { download('evid-dgc-batch-check.csv', 'file,sha256,result\n' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(','); }).join('\n'), 'text/csv'); }); out.appendChild(b); icons(); });
    });
  }

  /* ---------- timeline + ticker ---------- */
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

  /* ---------- learn demo ---------- */
  function initDemo() {
    var inp = $('pvxDemoIn'); if (!inp || !window.crypto || !crypto.subtle) return; var enc = new TextEncoder(), h0 = '';
    function hx(s) { return sha(enc.encode(s)); }
    function show(h1) { var o = '', diff = 0; for (var i = 0; i < h1.length; i++) { if (h1[i] !== h0[i]) { o += '<b>' + h1[i] + '</b>'; diff++; } else o += h1[i]; } $('pvxH1').innerHTML = o; var v = $('pvxVerd'); v.classList.toggle('bad', diff > 0); v.textContent = diff ? 'TAMPERED: ' + diff + ' of 64 characters changed' : 'Matches the original'; }
    hx(inp.value).then(function (h) { h0 = h; $('pvxH0').textContent = h; show(h); });
    inp.addEventListener('input', function () { hx(inp.value).then(show); });
    $('pvxFlip').addEventListener('click', function () { var v = inp.value, k = Math.max(0, v.indexOf('0147')); inp.value = v.slice(0, k + 3) + '8' + v.slice(k + 4); hx(inp.value).then(show); });
  }

  /* ---------- keyboard ---------- */
  function keys() {
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeCase();
      var t = e.target && e.target.tagName; if (/INPUT|TEXTAREA|SELECT/.test(t || '') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); $('pvxCourt').scrollIntoView({ behavior: 'smooth' }); setTimeout(function () { $('pvxFilterQ').focus(); }, 300); }
      if (e.key === 'v' || e.key === 'V') { e.preventDefault(); $('pvxVerify').scrollIntoView({ behavior: 'smooth' }); setTimeout(function () { $('pvVerifyInput').focus(); }, 300); }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var s = $('pvxStamp'); if (s) s.textContent = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    hookVerify(); initDrops(); initDemo(); keys(); renderHist();
    ['pvRecentCases', 'pvActivityFeed', 'pvSummaryBody'].forEach(function (id) { var n = $(id); if (n && window.MutationObserver) new MutationObserver(function () { icons(); }).observe(n, { childList: true, subtree: true }); });
    $('pvxFilterQ').addEventListener('input', function (e) { F.q = e.target.value; renderRegistry(); });
    $('pvxSort').addEventListener('change', function (e) { F.sort = e.target.value; renderRegistry(); });
    $('pvxChips').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; F.f = b.dataset.f; Array.prototype.forEach.call($('pvxChips').children, function (x) { x.classList.toggle('on', x === b); }); renderRegistry(); });
    $('pvxDrClose').addEventListener('click', closeCase); $('pvxVeil').addEventListener('click', closeCase);
    $('pvxClearHist').addEventListener('click', function () { lsSet('pvx.hist', []); renderHist(); });
    getJson('/public/court/cases').then(function (list) {
      ALL = list || []; count($('kCourt'), ALL.length); renderRegistry(); renderFollow(); timeline();
      var tot = { Reports: 0, Evidence: 0, Orders: 0 }; ALL.forEach(function (c) { var n = c.counts || {}; tot.Reports += n.reports || 0; tot.Evidence += n.evidence || 0; tot.Orders += n.orders || 0; });
      var max = Math.max(1, tot.Reports, tot.Evidence, tot.Orders), bars = $('pvxBars'); bars.innerHTML = '';
      if (!ALL.length) { bars.appendChild(el('div', 'pv-empty', 'Nothing released yet.')); }
      else { Object.keys(tot).forEach(function (k, i) { var row = el('div'), sp = el('span'), b = el('i'); b.style.width = '0'; sp.appendChild(b); row.appendChild(el('label', '', k)); row.appendChild(sp); row.appendChild(el('b', '', String(tot[k]))); bars.appendChild(row); var w = (tot[k] / max * 100) + '%'; if (reduce) b.style.width = w; else setTimeout(function () { b.style.width = w; }, 200 + i * 120); });
        bars.appendChild(el('div', 'pvx-bars-note', ALL.length + ' released case' + (ALL.length === 1 ? '' : 's'))); }
    }).catch(function () { var b = $('pvxRegistry'); b.innerHTML = ''; b.appendChild(el('div', 'pv-error-banner', 'Unable to load the court registry right now.')); $('pvxBars').innerHTML = ''; $('kCourt').textContent = '-'; renderFollow(); });
    icons();
  });
})();
