/**
 * EVID-DGC Evidence Manager theme - behavior layer.
 * Icons and small shared helpers. Real data only.
 */
(function () {
    'use strict';

    function refreshIcons() {
        if (!(window.lucide && window.lucide.createIcons)) return;
        window.lucide.createIcons();
        // Strip the attribute from created SVGs so repeat calls do not re-swap them.
        document.querySelectorAll('svg[data-lucide]').forEach(function (svg) { svg.removeAttribute('data-lucide'); });
    }

    function esc(s) {
        var d = document.createElement('div');
        d.textContent = s == null ? '' : String(s);
        return d.innerHTML;
    }

    function renderTypeBars(byType) {
        var box = document.getElementById('mgr-type-bars');
        var totalEl = document.getElementById('mgr-type-total');
        if (!box) return;
        var entries = Object.keys(byType || {}).map(function (k) { return [k, byType[k]]; })
            .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 5);
        var total = entries.reduce(function (n, e) { return n + e[1]; }, 0);
        if (!entries.length) { box.innerHTML = '<span class="type-empty">No evidence yet</span>'; if (totalEl) totalEl.textContent = ''; return; }
        var max = entries[0][1] || 1;
        box.innerHTML = entries.map(function (e) {
            var name = String(e[0]).split('/').pop().replace(/[_-]/g, ' ');
            return '<div class="tb-row"><span class="tb-name">' + esc(name) + '</span><span class="tb-track"><i style="width:' +
                Math.max(6, Math.round(e[1] / max * 100)) + '%"></i></span><b>' + e[1] + '</b></div>';
        }).join('');
        if (totalEl) totalEl.textContent = total + ' items';
    }

    window.ManagerTheme = { refreshIcons: refreshIcons, esc: esc, renderTypeBars: renderTypeBars };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refreshIcons);
    else refreshIcons();
    window.addEventListener('load', refreshIcons);
})();
