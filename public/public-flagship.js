/* Public Viewer flagship extras: court registry, proof donut, bars, local file hashing. Read-only, released data only. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var reduce = /[?&]static=1/.test(location.search) || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (/[?&]static=1/.test(location.search)) document.documentElement.classList.add('pvx-static');
  function icons() { if (window.lucide) try { window.lucide.createIcons(); } catch (e) {} }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function day(v) { try { return new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); } catch (e) { return ''; } }
  function count(node, to) {
    if (reduce || !isFinite(to)) { node.textContent = to; return; }
    var t0 = null;
    (function f(ts) { if (!t0) t0 = ts; var p = Math.min((ts - t0) / 1100, 1); node.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); })(performance.now ? performance.now() : 0);
  }
  function fetchJson(path) {
    return fetch('/api' + path, { headers: { Accept: 'application/json' } }).then(function (r) { return r.json().then(function (d) { if (!r.ok || d.success === false) throw new Error('failed'); return d; }); });
  }

  /* donut: released evidence confirmed on chain (called from the dashboard script) */
  window.drawProof = function (total, verified) {
    total = Number(total) || 0; verified = Math.min(Number(verified) || 0, total);
    var C = 276.46, pct = total ? Math.round(verified / total * 100) : 0;
    $('lgV').textContent = verified; $('lgU').textContent = total - verified;
    var arc = $('pvxArc'), pc = $('pvxPct'); if (!arc) return;
    pc.textContent = total ? pct + '%' : '0';
    var set = function () { arc.style.strokeDasharray = (C * pct / 100) + ' ' + C; };
    if (reduce) set(); else setTimeout(set, 150);
  };

  function stamp() { var s = $('pvxStamp'); if (s) s.textContent = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }); }

  function registry(list) {
    var box = $('pvxRegistry'); box.innerHTML = '';
    count($('kCourt'), list.length);
    if (!list.length) {
      var e = el('div', 'pvx-empty');
      e.innerHTML = '<i data-lucide="lock"></i><b>No cases released yet</b><span>When the Court releases a case it will appear here, with its proofs.</span>';
      box.appendChild(e); $('pvxBars').innerHTML = ''; $('pvxBars').appendChild(el('div', 'pv-empty', 'Nothing released yet.')); icons(); return;
    }
    list.slice(0, 6).forEach(function (c) {
      var a = el('a', 'pvx-case'); a.href = 'court-public.html?case=' + encodeURIComponent(c.reference);
      var top = el('div', 'pvx-case-top'); top.appendChild(el('span', 'pvx-ref', c.reference)); top.appendChild(el('span', 'pvx-chip', 'Released ' + day(c.released_on))); a.appendChild(top);
      a.appendChild(el('h4', '', c.title || 'Released case'));
      a.appendChild(el('p', '', (c.summary || 'The Court has released this case.').slice(0, 170)));
      var n = c.counts || {}, f = el('div', 'pvx-case-f');
      [['file-text', n.reports || 0, 'reports'], ['hard-drive', n.evidence || 0, 'evidence'], ['gavel', n.orders || 0, 'orders']].forEach(function (x) {
        var s = el('span'); s.innerHTML = '<i data-lucide="' + x[0] + '"></i>'; s.appendChild(document.createTextNode(x[1] + ' ' + (x[1] === 1 ? x[2].replace(/s$/, '') : x[2]))); f.appendChild(s);
      });
      a.appendChild(f); box.appendChild(a);
    });
    /* bars: totals of released items by kind */
    var tot = { Reports: 0, Evidence: 0, Orders: 0 };
    list.forEach(function (c) { var n = c.counts || {}; tot.Reports += n.reports || 0; tot.Evidence += n.evidence || 0; tot.Orders += n.orders || 0; });
    var max = Math.max(1, tot.Reports, tot.Evidence, tot.Orders), bars = $('pvxBars'); bars.innerHTML = '';
    Object.keys(tot).forEach(function (k, i) {
      var row = el('div'), l = el('label', '', k), sp = el('span'), b = el('i'), v = el('b', '', String(tot[k]));
      b.style.width = '0'; sp.appendChild(b); row.appendChild(l); row.appendChild(sp); row.appendChild(v); bars.appendChild(row);
      var w = (tot[k] / max * 100) + '%'; if (reduce) b.style.width = w; else setTimeout(function () { b.style.width = w; }, 200 + i * 120);
    });
    var cs = el('div', 'pvx-bars-note', list.length + ' released case' + (list.length === 1 ? '' : 's')); bars.appendChild(cs);
    icons();
  }

  /* local file fingerprint, then verify through the normal form */
  function initDrop() {
    var drop = $('pvxDrop'), inp = $('pvxFile'); if (!drop) return;
    function go(file) {
      if (!file) return;
      if (!window.crypto || !crypto.subtle) { $('pvxDropNote').textContent = 'This browser cannot fingerprint files. Paste a hash instead.'; return; }
      if (file.size > 200 * 1024 * 1024) { $('pvxDropNote').textContent = 'File is over 200 MB. Paste its hash instead.'; return; }
      $('pvxDropNote').textContent = 'Fingerprinting ' + file.name + ' in your browser...';
      file.arrayBuffer().then(function (buf) { return crypto.subtle.digest('SHA-256', buf); }).then(function (d) {
        var hex = Array.prototype.map.call(new Uint8Array(d), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        $('pvxDropNote').textContent = file.name + ' fingerprinted locally. Checking released records...';
        $('pvVerifyInput').value = hex;
        var f = $('pvVerifyForm'); if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit', { cancelable: true }));
      }).catch(function () { $('pvxDropNote').textContent = 'Could not read that file.'; });
    }
    drop.addEventListener('click', function () { inp.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    inp.addEventListener('change', function () { go(inp.files[0]); });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { go(e.dataTransfer && e.dataTransfer.files[0]); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    stamp(); initDrop();
    ['pvVerifyResult', 'pvRecentCases', 'pvActivityFeed', 'pvSummaryBody'].forEach(function (id) { var n = $(id); if (n && window.MutationObserver) new MutationObserver(function () { icons(); }).observe(n, { childList: true, subtree: true }); });
    fetchJson('/public/court/cases').then(function (d) { registry(d.data || []); }).catch(function () {
      var b = $('pvxRegistry'); b.innerHTML = ''; b.appendChild(el('div', 'pv-error-banner', 'Unable to load the court registry right now.'));
      $('pvxBars').innerHTML = ''; $('kCourt').textContent = '-';
    });
    icons();
  });
})();
