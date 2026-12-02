/**
 * EVID-DGC Auditor charts. Small dependency-free SVG chart kit:
 * area/line, donut, horizontal bars, heatmap, gauge, funnel, radar, sparkline.
 * Everything animates in once and supports hover details.
 */
(function () {
    'use strict';
    var uid = 0;
    function id(p) { uid += 1; return p + uid; }
    function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
    function fmt(n) { return Number(n).toLocaleString('en-IN'); }
    function reduced() { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

    var tip;
    function tooltip() {
        if (!tip) { tip = document.createElement('div'); tip.className = 'au-tip'; document.body.appendChild(tip); }
        return tip;
    }
    function showTip(html, x, y) {
        var t = tooltip(); t.innerHTML = html; t.style.opacity = '1';
        var w = t.offsetWidth, h = t.offsetHeight;
        var left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
        t.style.left = left + 'px'; t.style.top = Math.max(8, y - h - 14) + 'px';
    }
    function hideTip() { if (tip) tip.style.opacity = '0'; }

    function smooth(pts) {
        if (pts.length < 2) return pts.length ? 'M' + pts[0][0] + ' ' + pts[0][1] : '';
        var d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
        for (var i = 0; i < pts.length - 1; i++) {
            var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
            var c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
            var c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
            d += ' C' + c1x.toFixed(1) + ' ' + c1y.toFixed(1) + ',' + c2x.toFixed(1) + ' ' + c2y.toFixed(1) + ',' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
        }
        return d;
    }
    function niceMax(m) {
        if (m <= 5) return 5;
        var p = Math.pow(10, Math.floor(Math.log10(m)));
        var n = m / p;
        return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
    }

    /* ------------------------------------------------------------ area */
    function area(el, o) {
        var W = el.clientWidth || 640, H = o.height || 260;
        var padL = 38, padR = 14, padT = 14, padB = 26;
        var iw = W - padL - padR, ih = H - padT - padB;
        var n = o.labels.length;
        var all = [];
        o.series.forEach(function (s) { s.data.forEach(function (v, i) { all[i] = (o.stacked ? (all[i] || 0) + v : Math.max(all[i] || 0, v)); }); });
        var max = niceMax(Math.max.apply(null, all.concat([1])));
        var x = function (i) { return padL + (n === 1 ? iw / 2 : (iw * i) / (n - 1)); };
        var y = function (v) { return padT + ih - (v / max) * ih; };
        var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" class="au-svg">';
        var defs = '<defs>';
        o.series.forEach(function (s) {
            s._g = id('ag');
            defs += '<linearGradient id="' + s._g + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + s.color + '" stop-opacity="' + (o.stacked ? 0.75 : 0.5) + '"/><stop offset="1" stop-color="' + s.color + '" stop-opacity="0.02"/></linearGradient>';
        });
        var clip = id('ac');
        defs += '<clipPath id="' + clip + '"><rect class="au-reveal" x="0" y="0" width="' + (reduced() ? W : 0) + '" height="' + H + '"/></clipPath>';
        defs += '<filter id="' + clip + 'f" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="4"/></filter></defs>';
        svg += defs;
        for (var g = 0; g <= 4; g++) {
            var gv = (max / 4) * g, gy = y(gv);
            svg += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + gy + '" y2="' + gy + '" stroke="rgba(35,38,45,.08)" stroke-dasharray="3 5"/>';
            svg += '<text x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end" class="au-axis">' + fmt(Math.round(gv)) + '</text>';
        }
        var step = Math.ceil(n / 8);
        o.labels.forEach(function (l, i) { if (i % step === 0 && n - 1 - i >= step * 0.6 || i === n - 1) svg += '<text x="' + x(i) + '" y="' + (H - 7) + '" text-anchor="middle" class="au-axis">' + esc(l) + '</text>'; });
        var base = [];
        for (var i0 = 0; i0 < n; i0++) base.push(0);
        var layers = [];
        o.series.forEach(function (s) {
            var top = s.data.map(function (v, i) { return (o.stacked ? base[i] : 0) + v; });
            layers.push({ s: s, top: top, bottom: o.stacked ? base.slice() : base.map(function () { return 0; }) });
            if (o.stacked) base = top.slice();
        });
        svg += '<g clip-path="url(#' + clip + ')">';
        layers.slice().reverse().forEach(function (L) {
            var pts = L.top.map(function (v, i) { return [x(i), y(v)]; });
            var bot = L.bottom.map(function (v, i) { return [x(i), y(v)]; }).reverse();
            var line = smooth(pts);
            var botPath = smooth(bot).replace(/^M/, 'L');
            svg += '<path d="' + line + ' ' + botPath + ' Z" fill="url(#' + L.s._g + ')"/>';
            svg += '<path d="' + line + '" fill="none" stroke="' + L.s.color + '" stroke-width="' + (o.stacked ? 1.6 : 2.6) + '" stroke-linecap="round" stroke-linejoin="round"' + (o.stacked ? '' : ' filter="url(#' + clip + 'f)" opacity=".35"') + '/>';
            svg += '<path d="' + line + '" fill="none" stroke="' + L.s.color + '" stroke-width="' + (o.stacked ? 1.6 : 2.6) + '" stroke-linecap="round" stroke-linejoin="round"/>';
        });
        svg += '</g>';
        svg += '<line class="au-cross" x1="0" x2="0" y1="' + padT + '" y2="' + (padT + ih) + '" stroke="#d32f2f" stroke-opacity=".5" stroke-dasharray="4 4" style="opacity:0"/>';
        layers.forEach(function (L, k) { svg += '<circle class="au-dot" data-k="' + k + '" r="4.5" fill="#fff" stroke="' + L.s.color + '" stroke-width="2.4" style="opacity:0"/>'; });
        svg += '<rect class="au-hit" x="' + padL + '" y="' + padT + '" width="' + iw + '" height="' + ih + '" fill="transparent"/>';
        svg += '</svg>';
        el.innerHTML = svg;
        var root = el.firstChild, rect = root.querySelector('.au-reveal');
        if (!reduced()) requestAnimationFrame(function () { rect.style.transition = 'width 1.3s cubic-bezier(.2,.7,.3,1)'; rect.setAttribute('width', W); rect.style.width = W + 'px'; });
        var cross = root.querySelector('.au-cross'), dots = root.querySelectorAll('.au-dot');
        root.querySelector('.au-hit').addEventListener('mousemove', function (e) {
            var b = root.getBoundingClientRect(), px = (e.clientX - b.left) * (W / b.width);
            var i = Math.max(0, Math.min(n - 1, Math.round(((px - padL) / iw) * (n - 1))));
            cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.opacity = 1;
            var html = '<b>' + esc(o.labels[i]) + '</b>';
            layers.forEach(function (L, k) {
                dots[k].setAttribute('cx', x(i)); dots[k].setAttribute('cy', y(L.top[i])); dots[k].style.opacity = 1;
                html += '<div><i style="background:' + L.s.color + '"></i>' + esc(L.s.name) + ' <b>' + fmt(L.s.data[i]) + '</b></div>';
            });
            showTip(html, e.clientX, e.clientY);
        });
        root.querySelector('.au-hit').addEventListener('mouseleave', function () { cross.style.opacity = 0; dots.forEach(function (d) { d.style.opacity = 0; }); hideTip(); });
    }

    /* ----------------------------------------------------------- donut */
    function donut(el, items, o) {
        o = o || {};
        var S = o.size || 190, r = S / 2 - 18, c = 2 * Math.PI * r, total = items.reduce(function (a, b) { return a + b.value; }, 0) || 1;
        var svg = '<svg viewBox="0 0 ' + S + ' ' + S + '" width="' + S + '" height="' + S + '" class="au-svg au-donut">';
        svg += '<circle cx="' + S / 2 + '" cy="' + S / 2 + '" r="' + r + '" fill="none" stroke="rgba(35,38,45,.06)" stroke-width="22"/>';
        var off = 0;
        items.forEach(function (it, k) {
            var len = (it.value / total) * c;
            svg += '<circle class="au-arc" data-k="' + k + '" cx="' + S / 2 + '" cy="' + S / 2 + '" r="' + r + '" fill="none" stroke="' + it.color + '" stroke-width="22" stroke-dasharray="0 ' + c + '" data-len="' + Math.max(len - 2, 0) + '" data-c="' + c + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 ' + S / 2 + ' ' + S / 2 + ')" style="transition:stroke-dasharray 1.1s cubic-bezier(.2,.7,.3,1) ' + (k * 0.09) + 's"/>';
            off += len;
        });
        var cv = o.center || { value: fmt(total), label: 'total' };
        svg += '<text x="50%" y="48%" text-anchor="middle" class="au-donut-v">' + esc(cv.value) + '</text><text x="50%" y="62%" text-anchor="middle" class="au-donut-l">' + esc(cv.label) + '</text></svg>';
        var legend = '<div class="au-legend">' + items.map(function (it, k) {
            return '<div class="au-leg" data-k="' + k + '"><i style="background:' + it.color + '"></i><span>' + esc(it.name) + '</span><b>' + fmt(it.value) + '</b></div>';
        }).join('') + '</div>';
        el.innerHTML = '<div class="au-donut-wrap">' + svg + legend + '</div>';
        var arcs = el.querySelectorAll('.au-arc');
        function grow() { arcs.forEach(function (a) { a.setAttribute('stroke-dasharray', a.getAttribute('data-len') + ' ' + a.getAttribute('data-c')); }); }
        if (reduced()) grow(); else requestAnimationFrame(function () { requestAnimationFrame(grow); });
        arcs.forEach(function (a) {
            var k = +a.getAttribute('data-k');
            a.addEventListener('mousemove', function (e) { a.setAttribute('stroke-width', 27); showTip('<b>' + esc(items[k].name) + '</b><div>' + fmt(items[k].value) + ' (' + Math.round(items[k].value / total * 100) + '%)</div>', e.clientX, e.clientY); });
            a.addEventListener('mouseleave', function () { a.setAttribute('stroke-width', 22); hideTip(); });
        });
    }

    /* ------------------------------------------------------------ bars */
    function bars(el, items, o) {
        o = o || {};
        var max = Math.max.apply(null, items.map(function (i) { return i.value; }).concat([1]));
        el.innerHTML = '<div class="au-bars">' + items.map(function (it, k) {
            var col = it.color || '#d32f2f';
            return '<div class="au-bar"><span class="n">' + esc(it.name) + '</span><div class="t"><i style="background:linear-gradient(90deg,' + col + ',' + (it.color2 || '#ff8a8a') + ');transition-delay:' + (k * 0.06) + 's" data-w="' + (it.value / max * 100) + '"></i></div><b>' + fmt(it.value) + (o.suffix || '') + '</b></div>';
        }).join('') + '</div>';
        var bs = el.querySelectorAll('.t i');
        function go() { bs.forEach(function (b) { b.style.width = b.getAttribute('data-w') + '%'; }); }
        if (reduced()) go(); else requestAnimationFrame(function () { requestAnimationFrame(go); });
    }

    /* --------------------------------------------------------- heatmap */
    function heat(el, m) {
        var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        var max = 1; m.forEach(function (r) { r.forEach(function (v) { if (v > max) max = v; }); });
        var html = '<div class="au-heat"><div class="au-heat-hours"><span></span>';
        for (var h = 0; h < 24; h++) html += '<span>' + (h % 3 === 0 ? (h === 0 ? '12a' : h < 12 ? h + 'a' : h === 12 ? '12p' : (h - 12) + 'p') : '') + '</span>';
        html += '</div>';
        [1, 2, 3, 4, 5, 6, 0].forEach(function (d, ri) {
            html += '<div class="au-heat-row"><em>' + days[d] + '</em>';
            m[d].forEach(function (v, hr) {
                var a = v / max;
                var bg = v ? 'rgba(211,47,47,' + (0.14 + a * 0.86).toFixed(2) + ')' : 'rgba(35,38,45,.05)';
                html += '<i style="background:' + bg + ';animation-delay:' + ((ri * 24 + hr) * 6) + 'ms" data-t="' + days[d] + ' ' + hr + ':00 IST, ' + v + ' actions"></i>';
            });
            html += '</div>';
        });
        html += '</div>';
        el.innerHTML = html;
        el.querySelectorAll('.au-heat-row i').forEach(function (c) {
            c.addEventListener('mousemove', function (e) { showTip(esc(c.getAttribute('data-t')), e.clientX, e.clientY); });
            c.addEventListener('mouseleave', hideTip);
        });
    }

    /* ----------------------------------------------------------- gauge */
    function gauge(el, score, o) {
        o = o || {};
        var S = o.size || 250, cx = S / 2, cy = S / 2 + 10, r = S / 2 - 26, a0 = Math.PI * 0.8, a1 = Math.PI * 2.2;
        var col = score >= 90 ? '#1f9d55' : score >= 75 ? '#f0a020' : '#d32f2f';
        function pt(a, rr) { return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]; }
        var s0 = pt(a0, r), e1 = pt(a1, r);
        var arc = 'M' + s0[0] + ' ' + s0[1] + ' A' + r + ' ' + r + ' 0 1 1 ' + e1[0] + ' ' + e1[1];
        var len = r * (a1 - a0), gid = id('gg');
        var svg = '<svg viewBox="0 0 ' + S + ' ' + (S * 0.92) + '" width="' + S + '" class="au-svg au-gauge"><defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8a8a"/><stop offset=".55" stop-color="' + col + '"/><stop offset="1" stop-color="' + col + '"/></linearGradient><filter id="' + gid + 'f"><feGaussianBlur stdDeviation="5"/></filter></defs>';
        for (var t = 0; t <= 40; t++) {
            var a = a0 + (a1 - a0) * (t / 40), p1 = pt(a, r + 12), p2 = pt(a, r + (t % 10 === 0 ? 20 : 16));
            svg += '<line x1="' + p1[0] + '" y1="' + p1[1] + '" x2="' + p2[0] + '" y2="' + p2[1] + '" stroke="rgba(35,38,45,' + (t % 10 === 0 ? .35 : .16) + ')" stroke-width="' + (t % 10 === 0 ? 2 : 1) + '"/>';
        }
        svg += '<path d="' + arc + '" fill="none" stroke="rgba(35,38,45,.08)" stroke-width="16" stroke-linecap="round"/>';
        svg += '<path class="au-g-glow" d="' + arc + '" fill="none" stroke="' + col + '" stroke-width="16" stroke-linecap="round" opacity=".35" filter="url(#' + gid + 'f)" stroke-dasharray="0 ' + len + '" data-len="' + (len * score / 100) + '" data-total="' + len + '"/>';
        svg += '<path class="au-g-val" d="' + arc + '" fill="none" stroke="url(#' + gid + ')" stroke-width="16" stroke-linecap="round" stroke-dasharray="0 ' + len + '" data-len="' + (len * score / 100) + '" data-total="' + len + '"/>';
        svg += '<text x="' + cx + '" y="' + (cy + 4) + '" text-anchor="middle" class="au-g-num">0</text><text x="' + cx + '" y="' + (cy + 28) + '" text-anchor="middle" class="au-g-lab">' + esc(o.label || 'Assurance score') + '</text></svg>';
        el.innerHTML = svg;
        var paths = el.querySelectorAll('.au-g-val, .au-g-glow'), num = el.querySelector('.au-g-num');
        function go() { paths.forEach(function (p) { p.style.transition = 'stroke-dasharray 1.6s cubic-bezier(.2,.7,.3,1)'; p.setAttribute('stroke-dasharray', p.getAttribute('data-len') + ' ' + p.getAttribute('data-total')); }); }
        if (reduced()) { go(); num.textContent = score; return; }
        requestAnimationFrame(function () { requestAnimationFrame(go); });
        var t0 = performance.now();
        (function tick(now) { var k = Math.min(1, (now - t0) / 1500); num.textContent = Math.round(score * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(tick); })(t0);
    }

    /* ---------------------------------------------------------- funnel */
    function funnel(el, steps) {
        var max = Math.max.apply(null, steps.map(function (s) { return s.value; }).concat([1]));
        el.innerHTML = '<div class="au-funnel">' + steps.map(function (s, k) {
            var w = Math.max(18, s.value / max * 100);
            var drop = k ? (steps[k - 1].value ? Math.round((1 - s.value / steps[k - 1].value) * 100) : 0) : null;
            return '<div class="au-fn"><div class="lab">' + esc(s.label) + '</div><div class="shape"><i data-w="' + w + '" style="transition-delay:' + (k * 0.1) + 's"><b>' + fmt(s.value) + '</b></i></div><div class="dr">' + (drop === null ? '' : (drop > 0 ? '-' + drop + '%' : '0%')) + '</div></div>';
        }).join('') + '</div>';
        var is = el.querySelectorAll('.shape i');
        function go() { is.forEach(function (i) { i.style.width = i.getAttribute('data-w') + '%'; }); }
        if (reduced()) go(); else requestAnimationFrame(function () { requestAnimationFrame(go); });
    }

    /* ----------------------------------------------------------- radar */
    function radar(el, axes, o) {
        o = o || {};
        var S = o.size || 260, cx = S / 2, cy = S / 2, R = S / 2 - 46, n = axes.length;
        function pt(i, v) { var a = -Math.PI / 2 + (Math.PI * 2 * i) / n; return [cx + R * v * Math.cos(a), cy + R * v * Math.sin(a)]; }
        var gid = id('rg');
        var svg = '<svg viewBox="0 0 ' + S + ' ' + S + '" width="100%" class="au-svg au-radar"><defs><radialGradient id="' + gid + '"><stop offset="0" stop-color="#ff6b6b" stop-opacity=".15"/><stop offset="1" stop-color="#d32f2f" stop-opacity=".55"/></radialGradient></defs>';
        [0.25, 0.5, 0.75, 1].forEach(function (lv) { svg += '<polygon points="' + axes.map(function (_, i) { return pt(i, lv).join(','); }).join(' ') + '" fill="none" stroke="rgba(35,38,45,.12)"/>'; });
        axes.forEach(function (a, i) {
            var p = pt(i, 1), q = pt(i, 1.2);
            svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0] + '" y2="' + p[1] + '" stroke="rgba(35,38,45,.1)"/>';
            svg += '<text x="' + q[0] + '" y="' + (q[1] + 3) + '" text-anchor="' + (q[0] < cx - 4 ? 'end' : q[0] > cx + 4 ? 'start' : 'middle') + '" class="au-axis">' + esc(a.label) + '</text>';
        });
        svg += '<polygon class="au-rad" points="' + axes.map(function () { return cx + ',' + cy; }).join(' ') + '" fill="url(#' + gid + ')" stroke="#d32f2f" stroke-width="2.2" stroke-linejoin="round" style="transition:all 1.2s cubic-bezier(.2,.7,.3,1)"/>';
        axes.forEach(function (a, i) { var p = pt(i, a.value); svg += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="4" fill="#fff" stroke="#d32f2f" stroke-width="2.2"><title>' + esc(a.label) + ': ' + Math.round(a.value * 100) + '%</title></circle>'; });
        svg += '</svg>';
        el.innerHTML = svg;
        var poly = el.querySelector('.au-rad');
        var final = axes.map(function (a, i) { return pt(i, a.value).join(','); }).join(' ');
        if (reduced()) poly.setAttribute('points', final); else requestAnimationFrame(function () { requestAnimationFrame(function () { poly.setAttribute('points', final); }); });
    }

    /* ------------------------------------------------------- sparkline */
    function spark(data, color, w, h) {
        w = w || 120; h = h || 34;
        var max = Math.max.apply(null, data.concat([1]));
        var pts = data.map(function (v, i) { return [(w * i) / Math.max(data.length - 1, 1), h - 3 - (v / max) * (h - 6)]; });
        var gid = id('sp'), d = smooth(pts);
        return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" class="au-spark"><defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + color + '" stop-opacity=".45"/><stop offset="1" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs><path d="' + d + ' L' + w + ' ' + h + ' L0 ' + h + ' Z" fill="url(#' + gid + ')"/><path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round"/></svg>';
    }

    window.AuChart = { area: area, donut: donut, bars: bars, heat: heat, gauge: gauge, funnel: funnel, radar: radar, spark: spark, fmt: fmt };
})();
