/**
 * EVID-DGC Legal Professional theme - behavior layer.
 * Shared helpers: escaping, icons, toasts, 3D tilt, API access, handover data.
 * Real data only.
 */
(function () {
    'use strict';

    var OPTS = { skipWalletAuth: true };

    function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }

    function icons() {
        if (!(window.lucide && window.lucide.createIcons)) return;
        window.lucide.createIcons();
        document.querySelectorAll('svg[data-lucide]').forEach(function (svg) { svg.removeAttribute('data-lucide'); });
    }

    function when(d) {
        return d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'N/A';
    }

    function toast(msg, type) {
        var el = document.createElement('div');
        el.className = 'lg-toast';
        el.innerHTML = msg;
        el.style.background = type === 'error' ? 'linear-gradient(135deg,#e53935,#a41f1f)' : 'linear-gradient(135deg,#1f9d55,#157a41)';
        document.body.appendChild(el);
        setTimeout(function () { el.remove(); }, 5200);
    }

    /* 3D tilt: elements with .tilt lean toward the pointer. */
    function initTilt(root) {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        (root || document).querySelectorAll('.tilt:not([data-tilt])').forEach(function (el) {
            el.setAttribute('data-tilt', '1');
            el.addEventListener('mousemove', function (e) {
                var r = el.getBoundingClientRect();
                var x = (e.clientX - r.left) / r.width - 0.5;
                var y = (e.clientY - r.top) / r.height - 0.5;
                el.style.transition = 'box-shadow .25s';
                el.style.transform = 'perspective(900px) rotateY(' + (x * 12).toFixed(2) + 'deg) rotateX(' + (-y * 12).toFixed(2) + 'deg) translateY(-4px)';
            });
            el.addEventListener('mouseleave', function () {
                el.style.transition = 'transform .35s cubic-bezier(.2,.7,.3,1), box-shadow .25s';
                el.style.transform = '';
            });
        });
    }

    function scalesSVG() {
        return '<svg class="lg-scales" viewBox="0 0 190 210" fill="none" aria-hidden="true">' +
            '<defs><linearGradient id="lgGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#ffb3b3"/></linearGradient>' +
            '<linearGradient id="lgBase" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a8a"/><stop offset="1" stop-color="#7d1212"/></linearGradient></defs>' +
            '<ellipse cx="95" cy="196" rx="62" ry="9" fill="rgba(0,0,0,.28)"/>' +
            '<path d="M58 190 H132 L124 176 H66 Z" fill="url(#lgBase)" stroke="rgba(255,255,255,.8)" stroke-width="2"/>' +
            '<rect x="89" y="52" width="12" height="124" rx="6" fill="url(#lgGold)" stroke="rgba(255,255,255,.8)" stroke-width="1.5"/>' +
            '<g class="beam"><rect x="22" y="48" width="146" height="9" rx="4.5" fill="url(#lgGold)" stroke="rgba(255,255,255,.85)" stroke-width="1.5"/>' +
            '<circle cx="95" cy="52" r="9" fill="#fff" stroke="#c62b2b" stroke-width="3"/>' +
            '<g class="pan-l"><path d="M30 57 L12 112 M30 57 L48 112" stroke="rgba(255,255,255,.85)" stroke-width="1.6"/>' +
            '<path d="M6 112 H54 C54 130 44 138 30 138 C16 138 6 130 6 112 Z" fill="url(#lgGold)" stroke="rgba(255,255,255,.9)" stroke-width="2"/></g>' +
            '<g class="pan-r"><path d="M160 57 L142 112 M160 57 L178 112" stroke="rgba(255,255,255,.85)" stroke-width="1.6"/>' +
            '<path d="M136 112 H184 C184 130 174 138 160 138 C146 138 136 130 136 112 Z" fill="url(#lgGold)" stroke="rgba(255,255,255,.9)" stroke-width="2"/></g></g>' +
            '<path d="M95 30 L99 42 H91 Z" fill="#fff"/></svg>';
    }

    function stage() {
        return '<div class="lg-stage"><div class="plate p1"></div><div class="plate p2"></div><div class="plate p3"></div>' + scalesSVG() + '</div>';
    }

    var api = function () { return window.apiClient; };

    /* Custody state from transfers: latest accepted transfer per item decides. */
    function custodyIds(incoming, outgoing) {
        var latest = {};
        incoming.concat(outgoing)
            .filter(function (t) { return t.status === 'accepted'; })
            .sort(function (a, b) { return new Date(b.responded_at || b.created_at) - new Date(a.responded_at || a.created_at); })
            .forEach(function (t) { var k = String(t.evidence_id); if (!(k in latest)) latest[k] = incoming.indexOf(t) > -1 ? 'me' : 'other'; });
        return Object.keys(latest).filter(function (k) { return latest[k] === 'me'; });
    }

    async function loadWorkload() {
        var res = await Promise.all([api().get('/evidence'), api().get('/transfers/mine', OPTS)]);
        var evidence = res[0].data || res[0].evidence || [];
        var tr = res[1];
        var incoming = tr.incoming || [], outgoing = tr.outgoing || [];
        var mine = custodyIds(incoming, outgoing);
        return { evidence: evidence, incoming: incoming, outgoing: outgoing, mine: mine };
    }

    var VERDICTS = {
        ADMISSIBLE: { label: 'Admissible', pill: 'pill-ok' },
        ADMISSIBLE_WITH_CONDITIONS: { label: 'Admissible with conditions', pill: 'pill-wait' },
        NOT_ADMISSIBLE: { label: 'Not admissible', pill: 'pill-danger' },
        NEEDS_MORE_INFORMATION: { label: 'Needs more information', pill: 'pill-info' },
        VERIFIED: { label: 'Reviewed', pill: 'pill-mute' }
    };

    window.LegalTheme = {
        OPTS: OPTS, esc: esc, icons: icons, when: when, toast: toast, initTilt: initTilt, scalesSVG: scalesSVG, stage: stage,
        custodyIds: custodyIds, loadWorkload: loadWorkload, VERDICTS: VERDICTS
    };

    function boot() {
        document.querySelectorAll('[data-lg-stage]').forEach(function (n) { n.innerHTML = stage(); });
        icons(); initTilt();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
    window.addEventListener('load', function () { icons(); initTilt(); });
})();
