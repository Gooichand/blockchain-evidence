/**
 * EVID-DGC Auditor theme - behavior layer.
 * Shared helpers: escaping, icons, toasts, tilt, spotlight, count-up,
 * overview loading, the animated hero scene and role colours.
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
    function when(d) { return d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'N/A'; }
    function whenFull(d) { return d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'N/A'; }
    function ago(d) {
        if (!d) return 'never';
        var s = Math.max(1, Math.round((Date.now() - new Date(d)) / 1000));
        if (s < 60) return s + 's ago';
        if (s < 3600) return Math.round(s / 60) + 'm ago';
        if (s < 86400) return Math.round(s / 3600) + 'h ago';
        return Math.round(s / 86400) + 'd ago';
    }
    function toast(msg, type) {
        var el = document.createElement('div');
        el.className = 'lg-toast'; el.innerHTML = msg;
        el.style.background = type === 'error' ? 'linear-gradient(135deg,#e53935,#a41f1f)' : 'linear-gradient(135deg,#1f9d55,#157a41)';
        document.body.appendChild(el);
        setTimeout(function () { el.remove(); }, 5200);
    }

    var ROLE_COLORS = {
        investigator: '#d32f2f', evidence_manager: '#f0a020', forensic_analyst: '#2f80ed',
        legal_professional: '#8e44ad', court_official: '#16a085', auditor: '#23262d', cloud_custodian: '#0e7490', admin: '#e84393', system: '#9aa0ab'
    };
    var ROLE_LABELS = {
        investigator: 'Investigator', evidence_manager: 'Evidence Manager', forensic_analyst: 'Forensic Analyst',
        legal_professional: 'Legal Professional', court_official: 'Court Official', auditor: 'Auditor', cloud_custodian: 'Cloud Custodian', admin: 'Administrator', system: 'System'
    };
    var ROLE_ICONS = {
        investigator: 'search', evidence_manager: 'warehouse', forensic_analyst: 'microscope',
        legal_professional: 'scale', court_official: 'landmark', auditor: 'shield-check', cloud_custodian: 'cloud', admin: 'settings'
    };

    function initTilt(root) {
        if (reduced()) return;
        (root || document).querySelectorAll('.tilt:not([data-tilt])').forEach(function (el) {
            el.setAttribute('data-tilt', '1');
            el.addEventListener('mousemove', function (e) {
                var r = el.getBoundingClientRect();
                var x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
                el.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%');
                el.style.setProperty('--my', ((y + 0.5) * 100).toFixed(1) + '%');
                el.style.transition = 'box-shadow .25s';
                el.style.transform = 'perspective(900px) rotateY(' + (x * 12).toFixed(2) + 'deg) rotateX(' + (-y * 12).toFixed(2) + 'deg) translateY(-4px)';
            });
            el.addEventListener('mouseleave', function () { el.style.transition = 'transform .35s cubic-bezier(.2,.7,.3,1), box-shadow .25s'; el.style.transform = ''; });
        });
    }

    /* Count numbers up when they appear. */
    function countUp(el, to, opts) {
        opts = opts || {};
        var isNum = typeof to === 'number' && isFinite(to);
        if (!isNum || reduced()) { el.textContent = (opts.prefix || '') + (isNum ? to.toLocaleString('en-IN') : to) + (opts.suffix || ''); return; }
        var t0 = performance.now(), dur = opts.dur || 1100;
        (function tick(now) {
            var k = Math.min(1, (now - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - k, 3)));
            el.textContent = (opts.prefix || '') + v.toLocaleString('en-IN') + (opts.suffix || '');
            if (k < 1) requestAnimationFrame(tick);
        })(t0);
    }

    /* Hero scene: shield, orbit rings, radar sweep, floating chain blocks. */
    function stage() {
        var blocks = '';
        for (var i = 0; i < 6; i++) blocks += '<span class="au-blk b' + i + '"><i></i></span>';
        return '<div class="au-stage">' +
            '<div class="au-sweep"></div>' +
            '<div class="au-ring r1"><i></i></div><div class="au-ring r2"><i></i></div><div class="au-ring r3"><i></i></div>' +
            '<div class="au-core"><svg viewBox="0 0 120 140" fill="none"><defs><linearGradient id="auS" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#ffb3b3"/></linearGradient></defs>' +
            '<path d="M60 8 L108 26 V66 C108 98 88 120 60 132 C32 120 12 98 12 66 V26 Z" fill="url(#auS)" stroke="rgba(255,255,255,.9)" stroke-width="3"/>' +
            '<path d="M60 20 L98 34 V66 C98 92 82 110 60 121 C38 110 22 92 22 66 V34 Z" fill="rgba(164,31,31,.88)"/>' +
            '<circle cx="60" cy="68" r="22" fill="none" stroke="#fff" stroke-width="3"/><circle class="au-pupil" cx="60" cy="68" r="9" fill="#fff"/><circle cx="60" cy="68" r="3.5" fill="#a41f1f"/>' +
            '<path d="M30 68 C42 50 78 50 90 68 C78 86 42 86 30 68" fill="none" stroke="rgba(255,255,255,.7)" stroke-width="2"/></svg></div>' +
            blocks + '<div class="au-floor"></div></div>';
    }

    /* Overview data: one call, cached briefly so page changes feel instant. */
    var KEY = 'auOverview', TTL = 45000;
    async function overview(force) {
        if (!force) {
            try { var c = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (c && Date.now() - c.t < TTL) return c.d; } catch (_) { /* ignore */ }
        }
        var d = await window.apiClient.get('/auditor/overview', OPTS);
        if (!d || !d.success) throw new Error((d && d.error) || 'Could not load the audit overview');
        try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (_) { /* quota */ }
        return d;
    }

    function guard() {
        if (!localStorage.getItem('currentUser') || !localStorage.getItem('authToken')) { window.location.href = 'index.html'; return false; }
        return true;
    }
    function loading(id) { var n = document.getElementById(id); if (n) n.innerHTML = '<div class="mgr-loading"><div class="spinner"></div><p>Loading...</p></div>'; }
    function empty(icon, t, s) { return '<div class="mgr-empty"><div class="me-ic"><i data-lucide="' + icon + '"></i></div><b>' + t + '</b><span>' + s + '</span></div>'; }

    function csv(rows, name) {
        var out = rows.map(function (r) { return r.map(function (c) { c = c == null ? '' : String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\n');
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([out], { type: 'text/csv' }));
        a.download = name; document.body.appendChild(a); a.click(); a.remove();
    }

    function sevPill(s) {
        var m = { critical: ['pill-danger', 'Critical'], high: ['pill-wait', 'High'], medium: ['pill-info', 'Medium'], low: ['pill-mute', 'Low'] }[s] || ['pill-mute', s];
        return '<span class="pill ' + m[0] + '">' + m[1] + '</span>';
    }

    var DISCLAIMER = 'Audit view of this system\'s own records. It shows what the logs, custody chain and stored hashes say. It does not replace an independent audit and is not a legal finding.';

    window.AuTheme = {
        OPTS: OPTS, esc: esc, icons: icons, when: when, whenFull: whenFull, ago: ago, toast: toast, initTilt: initTilt, countUp: countUp,
        stage: stage, overview: overview, guard: guard, loading: loading, empty: empty, csv: csv, sevPill: sevPill,
        ROLE_COLORS: ROLE_COLORS, ROLE_LABELS: ROLE_LABELS, ROLE_ICONS: ROLE_ICONS, DISCLAIMER: DISCLAIMER
    };

    function boot() {
        document.querySelectorAll('[data-au-stage]').forEach(function (n) { n.innerHTML = stage(); });
        document.querySelectorAll('.au-hero').forEach(function (h) {
            if (reduced()) return;
            h.addEventListener('mousemove', function (e) {
                var r = h.getBoundingClientRect();
                h.style.setProperty('--hx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
                h.style.setProperty('--hy', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
            });
        });
        icons(); initTilt();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
    window.addEventListener('load', function () { icons(); initTilt(); });
})();
