/**
 * EVID-DGC Analyst Workstation: flagship layer.
 * Adds a command centre (charts, focus list), a queue board, a reports strip,
 * tab counters, a greeting and keyboard shortcuts on top of analyst-dashboard.js.
 * Read-only: it only calls GET /analyst/stats, /analyst/queue and /analyst/reports.
 * It does not touch the Forensic Tools tab. Dynamic text is set with textContent.
 */
(function () {
  'use strict';

  var PRIO = { critical: 0, high: 1, medium: 2, low: 3 };
  var state = { stats: null, queue: [], reports: [], failed: {}, loadedOnce: false, view: 'list', chip: '', repFilter: '' };
  var busy = false;

  function el(tag, attrs) {
    var n = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) n.appendChild(x); });
      else n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return n;
  }
  function clear(n) { while (n && n.firstChild) n.removeChild(n.firstChild); return n; }
  function icon(name) { return el('i', { 'data-lucide': name }); }
  function refreshIcons() { if (window.lucide && window.lucide.createIcons) { try { window.lucide.createIcons(); } catch (e) { /* icons are decoration */ } } }
  function title(s) { return String(s || '').replace(/_/g, ' ').replace(/\b\w/g, function (m) { return m.toUpperCase(); }); }
  function get(path) { return window.apiClient.get(path, { skipWalletAuth: true }); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function chart() { return window.AuChart || null; }

  // ------------------------------------------------------------ data
  function load() {
    if (busy || !window.apiClient) return Promise.resolve();
    busy = true;
    var jobs = [
      get('/analyst/stats').then(function (r) { state.stats = (r && r.data) || null; state.failed.stats = false; }).catch(function () { state.failed.stats = true; }),
      get('/analyst/queue?page=1&limit=100').then(function (r) { state.queue = (r && r.data) || []; state.failed.queue = false; }).catch(function () { state.failed.queue = true; }),
      get('/analyst/reports?page=1&limit=100').then(function (r) { state.reports = (r && r.data) || []; state.failed.reports = false; }).catch(function () { state.failed.reports = true; }),
    ];
    return Promise.all(jobs).then(function () {
      busy = false;
      state.loadedOnce = true;
      renderAll();
    });
  }
  var timer = null;
  function soon(ms) { clearTimeout(timer); timer = setTimeout(load, ms || 700); }

  function renderAll() {
    renderGreeting();
    renderCounts();
    renderCommand();
    renderQueueBar();
    renderBoard();
    renderReportStrip();
    refreshIcons();
  }

  // ------------------------------------------------------------ greeting + counts
  function userName() {
    try {
      var cu = localStorage.getItem('currentUser');
      var raw = cu && localStorage.getItem('evidUser_' + cu);
      var u = raw ? JSON.parse(raw) : null;
      if (u && u.full_name) return String(u.full_name).split(' ')[0];
    } catch (e) { /* no stored profile */ }
    return '';
  }
  function renderGreeting() {
    var g = document.getElementById('anGreeting');
    if (!g) return;
    var h = new Date().getHours();
    var part = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    var n = userName();
    var open = state.queue.filter(function (t) { return t.status !== 'completed' && t.status !== 'archived'; }).length;
    var urgent = state.queue.filter(function (t) { return (t.priority === 'critical' || t.priority === 'high') && t.status !== 'completed' && t.status !== 'archived'; }).length;
    var line = part + (n ? ', ' + n : '') + '.';
    if (!state.failed.queue && state.loadedOnce) {
      line += open === 0 ? ' Your queue is clear.' : ' You have ' + open + ' open item' + (open === 1 ? '' : 's') + (urgent ? ', ' + urgent + ' urgent.' : '.');
    }
    g.textContent = line;
  }
  function setCount(view, value) {
    var tab = document.querySelector('.analyst-tab[data-view="' + view + '"]');
    if (!tab) return;
    var b = tab.querySelector('.an-count');
    if (value === null || value === undefined) { if (b) b.remove(); return; }
    if (!b) { b = el('span', { class: 'an-count' }); tab.appendChild(b); }
    b.textContent = String(value);
  }
  function renderCounts() {
    var s = state.stats;
    var open = state.failed.queue ? null : state.queue.filter(function (t) { return t.status !== 'completed' && t.status !== 'archived'; }).length;
    setCount('queue', open);
    setCount('reports', state.failed.reports ? null : state.reports.length);
    if (!s) return;
  }

  // ------------------------------------------------------------ command centre
  function card(span, icon_, label, small, body) {
    return el('section', { class: 'an-card an-span-' + span },
      el('h3', {}, icon(icon_), label, small ? el('small', { text: small }) : null), body);
  }
  function unavailable(msg) { return el('div', { class: 'an-unavail', text: msg }); }

  function dayKey(d) { return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }

  function renderCommand() {
    var root = document.getElementById('anCommand');
    if (!root) return;
    clear(root);
    var s = state.stats;
    var bodies = {};
    ['mix', 'prio', 'gauge', 'act', 'pipe'].forEach(function (k) { bodies[k] = el('div', { class: 'an-body-' + k }); });

    // Up next
    var open = state.queue.filter(function (t) { return t.status !== 'completed' && t.status !== 'archived'; })
      .sort(function (a, b) {
        var pa = PRIO[a.priority] === undefined ? 2 : PRIO[a.priority], pb = PRIO[b.priority] === undefined ? 2 : PRIO[b.priority];
        if (pa !== pb) return pa - pb;
        return new Date(a.assigned_at || 0) - new Date(b.assigned_at || 0);
      }).slice(0, 5);
    var focus;
    if (state.failed.queue) focus = unavailable('Queue could not be loaded. Use Refresh Queue to try again.');
    else if (!open.length) focus = el('div', { class: 'an-empty', text: 'Nothing waiting. Evidence assigned to you will show up here.' });
    else {
      focus = el('ul', { class: 'an-focus' });
      open.forEach(function (t, i) {
        var ev = t.evidence || {};
        focus.appendChild(el('li', {},
          el('span', { class: 'an-rank', text: String(i + 1) }),
          el('div', { style: 'min-width:0' },
            el('div', { class: 'nm', text: ev.name || 'Evidence #' + t.evidence_id }),
            el('div', { class: 'sub' },
              el('span', { class: 'an-chip ' + (t.priority || 'medium'), text: title(t.priority || 'medium') }),
              el('span', { class: 'an-chip ' + t.status, text: title(t.status) }),
              t.case_number ? el('span', { text: '#' + t.case_number }) : null,
              el('span', { class: 'an-mini-prog', 'aria-label': 'Progress ' + (Number(t.progress) || 0) + '%' }, el('i', { style: 'width:' + Math.min(100, Math.max(0, Number(t.progress) || 0)) + '%' })))),
          el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: t.status === 'pending' ? 'Start' : 'Continue',
            onclick: function () { if (window.analystDashboard) window.analystDashboard.openWorkspace(t.id); } })));
      });
    }

    root.appendChild(card(7, 'target', 'Up next', 'by priority, then age', focus));

    // Workload donut
    var pend = s ? num(s.pending) : null, prog = s ? num(s.in_progress) : null, done = s ? num(s.completed) : null;
    if (!s || state.failed.stats || pend === null || prog === null || done === null) {
      bodies.mix.appendChild(unavailable('Task statistics are unavailable right now. Nothing is shown rather than zeros.'));
    } else if (pend + prog + done === 0) {
      bodies.mix.appendChild(el('div', { class: 'an-empty', text: 'No analysis work yet.' }));
    }
    root.appendChild(card(5, 'pie-chart', 'Workload mix', 'all assigned work', bodies.mix));

    // Priority bars (open work, from queue)
    var counts = { critical: 0, high: 0, medium: 0, low: 0 };
    state.queue.forEach(function (t) { if (t.status !== 'completed' && t.status !== 'archived' && counts[t.priority] !== undefined) counts[t.priority]++; });
    if (state.failed.queue) bodies.prio.appendChild(unavailable('Queue could not be loaded.'));
    root.appendChild(card(4, 'flag', 'Open work by priority', 'live queue', bodies.prio));

    // Gauge
    var score = s ? num(s.integrity_score) : null;
    if (score === null) bodies.gauge.appendChild(unavailable('Integrity score is unavailable.'));
    var gw = el('div', { class: 'an-gauge-wrap' }, bodies.gauge);
    var gcard = card(4, 'badge-check', 'Integrity score', 'stored record flags', gw);
    gcard.appendChild(el('p', { class: 'an-note', text: 'Based on stored verification flags. It is not a fresh integrity check; open an item and use Verify for that.' }));
    root.appendChild(gcard);

    // Pipeline funnel
    if (state.failed.reports || state.failed.queue) bodies.pipe.appendChild(unavailable('Pipeline data could not be loaded.'));
    root.appendChild(card(4, 'git-branch', 'Analysis pipeline', 'assigned to report', bodies.pipe));

    // Activity
    var acts = s && Array.isArray(s.recent_activity) ? s.recent_activity : null;
    var actWrap = el('div', {}, bodies.act);
    if (!acts) bodies.act.appendChild(unavailable('Activity feed is unavailable.'));
    root.appendChild(card(12, 'activity', 'Activity, last 14 days', acts ? acts.length + ' recent events' : '', actWrap));

    // Draw charts after layout
    var C = chart();
    if (!C) return;
    requestAnimationFrame(function () {
      try {
        if (s && pend !== null && prog !== null && done !== null && pend + prog + done > 0) {
          C.donut(bodies.mix, [
            { name: 'Pending', value: pend, color: '#f0a020' },
            { name: 'In progress', value: prog, color: '#d32f2f' },
            { name: 'Completed', value: done, color: '#1f9d55' },
          ], { center: { value: String(pend + prog + done), label: 'items' } });
        }
        if (!state.failed.queue) {
          C.bars(bodies.prio, [
            { name: 'Critical', value: counts.critical, color: '#7f0f0f', color2: '#d32f2f' },
            { name: 'High', value: counts.high, color: '#d32f2f', color2: '#ff7a7a' },
            { name: 'Medium', value: counts.medium, color: '#f0a020', color2: '#ffd37a' },
            { name: 'Low', value: counts.low, color: '#1f9d55', color2: '#7fe0a8' },
          ]);
        }
        if (score !== null) C.gauge(bodies.gauge, Math.round(score), { size: 230, label: 'integrity' });
        if (!state.failed.queue && !state.failed.reports) {
          var submitted = state.reports.filter(function (r) { return r.status === 'submitted' || r.status === 'approved'; }).length;
          var assigned = state.queue.length;
          var started = state.queue.filter(function (t) { return t.status !== 'pending'; }).length;
          var finished = state.queue.filter(function (t) { return t.status === 'completed'; }).length;
          if (assigned) C.funnel(bodies.pipe, [
            { label: 'Assigned', value: assigned }, { label: 'Started', value: started },
            { label: 'Completed', value: finished }, { label: 'Report filed', value: submitted },
          ]);
          else bodies.pipe.appendChild(el('div', { class: 'an-empty', text: 'No work assigned yet.' }));
        }
        if (acts) drawActivity(bodies.act, acts, C);
      } catch (e) { /* a chart failure must never break the dashboard */ }
    });
  }

  function drawActivity(host, acts, C) {
    var days = [];
    var base = new Date(); base.setHours(0, 0, 0, 0);
    for (var i = 13; i >= 0; i--) { var d = new Date(base); d.setDate(d.getDate() - i); days.push(d); }
    var idx = {}; days.forEach(function (d, k) { idx[dayKey(d)] = k; });
    var data = days.map(function () { return 0; });
    var inRange = 0;
    acts.forEach(function (a) {
      var t = a && a.timestamp ? new Date(a.timestamp) : null;
      if (!t || isNaN(t)) return;
      var k = idx[dayKey(t)];
      if (k !== undefined) { data[k]++; inRange++; }
    });
    var total = data.reduce(function (a, b) { return a + b; }, 0);
    var peak = Math.max.apply(null, data);
    var best = peak > 0 ? days[data.indexOf(peak)].toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '–';
    var row = el('div', { class: 'an-stat-row' },
      el('div', {}, el('b', { text: String(total) }), el('span', { text: 'Events' })),
      el('div', {}, el('b', { text: String(peak) }), el('span', { text: 'Busiest day' })),
      el('div', {}, el('b', { text: best }), el('span', { text: 'Peak date' })));
    clear(host);
    host.appendChild(row);
    var area = el('div', {});
    host.appendChild(area);
    if (!total) { area.appendChild(el('div', { class: 'an-empty', text: 'No recorded activity in the last 14 days.' })); return; }
    C.area(area, {
      height: 220,
      labels: days.map(function (d) { return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }),
      series: [{ name: 'Activity', color: '#d32f2f', data: data }],
    });
    host.appendChild(el('p', { class: 'an-note', text: 'Built from the most recent events the server returns, so older days can read low.' }));
  }

  // ------------------------------------------------------------ queue board
  function renderQueueBar() {
    var bar = document.getElementById('anQueueBar');
    if (!bar) return;
    clear(bar);
    var seg = el('div', { class: 'an-seg', role: 'group', 'aria-label': 'Queue layout' },
      el('button', { type: 'button', class: state.view === 'list' ? 'on' : '', 'aria-pressed': String(state.view === 'list'), onclick: function () { setView('list'); } }, icon('list'), 'List'),
      el('button', { type: 'button', class: state.view === 'board' ? 'on' : '', 'aria-pressed': String(state.view === 'board'), onclick: function () { setView('board'); } }, icon('layout-grid'), 'Board'));
    var chips = el('div', { class: 'an-qchips', role: 'group', 'aria-label': 'Board priority filter' });
    [['', 'All'], ['critical', 'Critical'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']].forEach(function (c) {
      chips.appendChild(el('button', { type: 'button', class: 'an-qchip' + (state.chip === c[0] ? ' on' : ''), text: c[1],
        onclick: function () { state.chip = c[0]; renderQueueBar(); renderBoard(); } }));
    });
    bar.appendChild(seg);
    if (state.view === 'board') bar.appendChild(chips);
    refreshIcons();
  }
  function setView(v) {
    state.view = v;
    var list = document.getElementById('queueList'), pager = document.getElementById('queuePager'), board = document.getElementById('anBoard');
    var tools = document.querySelector('#view-queue .queue-toolbar');
    if (list) list.hidden = v === 'board';
    if (pager) pager.hidden = v === 'board';
    if (tools) tools.hidden = v === 'board';
    if (board) board.hidden = v !== 'board';
    renderQueueBar();
    renderBoard();
  }
  function renderBoard() {
    var board = document.getElementById('anBoard');
    if (!board) return;
    clear(board);
    if (state.view !== 'board') return;
    if (state.failed.queue) { board.appendChild(unavailable('Queue could not be loaded. Use Refresh to try again.')); board.style.display = 'block'; return; }
    board.style.display = '';
    var cols = [['pending', 'Pending', 'clock'], ['in_progress', 'In progress', 'loader'], ['completed', 'Completed', 'check-circle-2']];
    cols.forEach(function (c) {
      var items = state.queue.filter(function (t) { return (t.status === c[0] || (c[0] === 'completed' && t.status === 'archived')) && (!state.chip || t.priority === state.chip); })
        .sort(function (a, b) { return (PRIO[a.priority] === undefined ? 2 : PRIO[a.priority]) - (PRIO[b.priority] === undefined ? 2 : PRIO[b.priority]); });
      var col = el('div', { class: 'an-col' }, el('h4', {}, icon(c[2]), c[1], el('span', { class: 'an-count', text: String(items.length) })));
      if (!items.length) col.appendChild(el('div', { class: 'an-col-empty', text: 'Nothing here' }));
      items.forEach(function (t) {
        var ev = t.evidence || {};
        col.appendChild(el('button', { type: 'button', class: 'an-bcard ' + (t.priority || 'medium'), 'aria-label': 'Open workspace for ' + (ev.name || 'evidence ' + t.evidence_id),
          onclick: function () { if (window.analystDashboard) window.analystDashboard.openWorkspace(t.id); } },
          el('span', { class: 'an-chip ' + (t.priority || 'medium'), text: title(t.priority || 'medium') }),
          el('div', { class: 't', text: ev.name || 'Evidence #' + t.evidence_id }),
          el('span', { class: 'an-mini-prog', style: 'display:block;width:100%' }, el('i', { style: 'width:' + Math.min(100, Math.max(0, Number(t.progress) || 0)) + '%' })),
          el('div', { class: 'm' }, el('span', { text: t.case_number ? '#' + t.case_number : 'No case' }), el('span', { text: (Number(t.progress) || 0) + '%' }))));
      });
      board.appendChild(col);
    });
    refreshIcons();
  }

  // ------------------------------------------------------------ reports strip
  function renderReportStrip() {
    var host = document.getElementById('anReportStrip');
    if (!host) return;
    clear(host);
    if (state.failed.reports) { host.style.display = 'block'; host.appendChild(unavailable('Report totals could not be loaded.')); return; }
    host.style.display = '';
    var defs = [['draft', 'Drafts', '#f0a020'], ['submitted', 'Submitted', '#3b82f6'], ['approved', 'Approved', '#1f9d55'], ['rejected', 'Rejected', '#b71c1c']];
    defs.forEach(function (d) {
      var n = state.reports.filter(function (r) { return r.status === d[0]; }).length;
      host.appendChild(el('button', { type: 'button', class: 'an-rs' + (state.repFilter === d[0] ? ' on' : ''), 'aria-pressed': String(state.repFilter === d[0]),
        onclick: function () {
          var sel = document.getElementById('reportsStatusFilter');
          state.repFilter = state.repFilter === d[0] ? '' : d[0];
          if (sel) { sel.value = state.repFilter; sel.dispatchEvent(new Event('change', { bubbles: true })); }
          renderReportStrip();
        } },
        el('i', { style: 'background:' + d[2] }), el('b', { text: String(n) }), el('span', { text: d[1] })));
    });
  }

  // ------------------------------------------------------------ shortcuts
  function initKeys() {
    var overlay = document.getElementById('anKeys');
    var btn = document.getElementById('anKeysBtn');
    function show(v) { if (overlay) overlay.hidden = !v; }
    if (btn) btn.addEventListener('click', function () { show(true); });
    if (overlay) overlay.addEventListener('click', function (e) { if (e.target === overlay) show(false); });
    var pendingG = 0;
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable);
      if (e.key === 'Escape') { show(false); return; }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '?') { show(true); return; }
      if (e.key === '/') { var s = document.getElementById('analystGlobalSearch'); if (s) { e.preventDefault(); s.focus(); window.scrollTo({ top: 0, behavior: 'smooth' }); } return; }
      if (e.key === 'g') { pendingG = Date.now(); return; }
      if (pendingG && Date.now() - pendingG < 1200) {
        var map = { d: 'dashboard', q: 'queue', t: 'tools', r: 'reports' };
        var v = map[e.key];
        pendingG = 0;
        if (v && window.analystDashboard) window.analystDashboard.showView(v);
      }
    });
  }

  // ------------------------------------------------------------ boot
  function init() {
    initKeys();
    renderGreeting();
    var hero = document.querySelector('.an-hero');
    if (hero) hero.addEventListener('mousemove', function (e) {
      var r = hero.getBoundingClientRect();
      hero.style.setProperty('--hx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
      hero.style.setProperty('--hy', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
    });
    // Refresh the extras whenever the main dashboard refreshes or the user changes tab.
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest && e.target.closest('#heroContinuePending, #queueRefreshBtn, #reportsRefreshBtn, .analyst-tab, .an-seg, #heroStartAnalysis');
      if (t && !t.closest('.an-seg')) soon(900);
    });
    window.addEventListener('hashchange', function () { soon(500); });
    function syncHero() {
      var active = document.querySelector('.analyst-tab.active');
      var v = active ? active.getAttribute('data-view') : 'dashboard';
      if (hero) hero.classList.toggle('an-compact', v !== 'dashboard');
    }
    var tabsNav = document.querySelector('.analyst-tabs');
    if (tabsNav && window.MutationObserver) new MutationObserver(syncHero).observe(tabsNav, { attributes: true, subtree: true, attributeFilter: ['class'] });
    syncHero();
    setInterval(function () { if (!document.hidden) load(); }, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) soon(300); });
    var wait = 0;
    (function ready() {
      if (window.apiClient) load();
      else if (wait++ < 40) setTimeout(ready, 150);
    })();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
