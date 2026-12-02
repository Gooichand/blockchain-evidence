/**
 * EVID-DGC Cloud Custodian theme - behaviour layer.
 * Needs court-theme.js (shared helpers, drawer, hero) and auditor-charts.js.
 * Adds the vault art, archive data model, status marks and the sealed-bundle
 * drawer (items, integrity check, retrieval, retention) used on every
 * Custodian page.
 */
(function () {
    'use strict';
    var CT = window.CourtTheme, esc = CT.esc, OPTS = CT.OPTS;
    var KEY = 'cvOverview', TTL = 20000;

    function bytes(n) {
        n = Number(n) || 0;
        if (n < 1024) return n + ' B';
        var u = ['KB', 'MB', 'GB', 'TB'], i = -1;
        do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
        return n.toFixed(n < 10 ? 1 : 0) + ' ' + u[i];
    }
    function short(h, n) { h = h == null ? '' : String(h); n = n || 10; return h.length > n * 2 + 3 ? h.slice(0, n) + '...' + h.slice(-6) : h; }
    function hashChip(h) {
        if (!h) return '<span style="color:#8a94a6">none</span>';
        return '<span class="cv-hash" title="Click to copy: ' + esc(h) + '" data-copy="' + esc(h) + '">' + esc(short(h, 8)) + '</span>';
    }
    function stPill(s) { return '<span class="cv-st ' + esc(s) + '">' + esc(({ INTACT: 'Intact', TAMPERED: 'Tampered', PARTIAL: 'Partly verified', UNCHECKED: 'Not checked', MATCH: 'Match', MISMATCH: 'Changed', MISSING: 'Missing', UNVERIFIED: 'Not re-hashed' })[s] || s) + '</span>'; }
    var KIND_ICON = { EVIDENCE: 'package', REPORT: 'file-text', ORDER: 'gavel' };

    async function overview(force) {
        if (!force) { try { var c = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (c && Date.now() - c.t < TTL) return c.d; } catch (_) { /* ignore */ } }
        var d = await window.apiClient.get('/custodian/overview', OPTS);
        if (!d || !d.success) throw new Error((d && d.error) || 'Could not load the archive');
        try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (_) { /* quota */ }
        return d;
    }
    function bust() { try { sessionStorage.removeItem(KEY); } catch (_) { /* ignore */ } }
    async function post(path, body) {
        var r = await window.apiClient.post(path, body, OPTS);
        if (!r || !r.success) throw new Error((r && r.error) || 'Request failed');
        bust(); return r;
    }

    /* ---------- art ---------- */
    function cloud(cls) {
        return '<svg class="cv-cloud ' + cls + '" viewBox="0 0 120 70" fill="none"><path d="M30 62h62a20 20 0 0 0 3-39.8A28 28 0 0 0 41 20 20 20 0 0 0 30 62z" fill="rgba(255,255,255,.94)"/><path d="M30 62h62a20 20 0 0 0 3-39.8" stroke="rgba(142,23,25,.25)" stroke-width="2"/></svg>';
    }
    function vaultArt() {
        var bolts = '', spokes = '', i, a;
        for (i = 0; i < 12; i++) { a = i * 30; bolts += '<circle cx="115" cy="27" r="5" fill="#9fb0c5" stroke="#4f6079" stroke-width="1.5" transform="rotate(' + a + ' 115 115)"/>'; }
        for (i = 0; i < 6; i++) { a = i * 60; spokes += '<rect x="111" y="52" width="8" height="63" rx="4" fill="url(#cvSp)" transform="rotate(' + a + ' 115 115)"/>'; }
        return '<div class="cv-stage"><div class="cv-glow"></div>' + cloud('a') + cloud('b') + cloud('c') +
            '<i class="cv-pkt"></i><i class="cv-pkt"></i><i class="cv-pkt"></i><i class="cv-pkt"></i>' +
            '<div class="cv-door"><svg viewBox="0 0 230 230" fill="none"><defs>' +
            '<linearGradient id="cvBody" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f8fc"/><stop offset=".5" stop-color="#cfd9e6"/><stop offset="1" stop-color="#8fa2bb"/></linearGradient>' +
            '<linearGradient id="cvSp" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8e1719"/><stop offset=".5" stop-color="#ee4a47"/><stop offset="1" stop-color="#8e1719"/></linearGradient>' +
            '<radialGradient id="cvHub" cx=".35" cy=".3"><stop offset="0" stop-color="#ff8a86"/><stop offset="1" stop-color="#7a1010"/></radialGradient></defs>' +
            '<rect x="6" y="6" width="218" height="218" rx="34" fill="url(#cvBody)" stroke="#4f6079" stroke-width="3"/>' +
            '<circle cx="115" cy="115" r="92" fill="#e9eff6" stroke="#4f6079" stroke-width="3"/><circle cx="115" cy="115" r="80" fill="url(#cvBody)" stroke="#7d8da3" stroke-width="2"/>' + bolts +
            '<g class="cv-wheel">' + spokes + '<circle cx="115" cy="115" r="62" stroke="#8e1719" stroke-width="7" fill="none"/></g>' +
            '<circle cx="115" cy="115" r="26" fill="url(#cvHub)" stroke="#5a0b0b" stroke-width="3"/>' +
            '<path d="M104 118a11 11 0 0 1 22 0" stroke="#fff" stroke-width="3.5" stroke-linecap="round" fill="none"/><rect x="101" y="116" width="28" height="19" rx="4" fill="#fff" fill-opacity=".95"/><circle cx="115" cy="125" r="3" fill="#8e1719"/>' +
            '</svg></div></div>';
    }

    /* ---------- the sealed bundle drawer ---------- */
    var current = null;
    async function openArchive(caseId, after) {
        CT.drawer('<div class="mgr-loading"><div class="spinner"></div><p>Opening the sealed bundle...</p></div>');
        try {
            var d = await window.apiClient.get('/custodian/archive/' + encodeURIComponent(caseId), OPTS);
            if (!d || !d.success) throw new Error((d && d.error) || 'Could not open the archive');
            current = { a: d.archive, after: after };
            drawArchive();
        } catch (e) { CT.drawer('<h2>Sealed bundle</h2>' + CT.empty('alert-circle', 'Could not open the archive', esc(e.message || e))); }
    }
    function drawArchive() {
        var a = current.a, t = a.totals, r = a.retention;
        var h = '<div class="ct-plate" style="margin:0 0 8px"><i></i> Sealed bundle</div><h2>' + esc(a.title) + '</h2>' +
            '<div style="font-size:.8rem;color:#5d6b80">' + esc(a.case_id) + ' &nbsp;|&nbsp; sealed ' + esc(CT.when(a.sealed_at)) + ' &nbsp;|&nbsp; ' + stPill(a.status) + (r.hold ? ' &nbsp;<span class="cv-st PARTIAL">On hold</span>' : '') + '</div>' +
            '<dl class="ct-kv"><dt>Bundle hash</dt><dd>' + hashChip(a.bundle_hash) + '</dd><dt>Closed by</dt><dd>' + esc(short(a.closed_by, 14)) + '</dd><dt>Reason</dt><dd>' + esc(a.reason || '') + '</dd>' +
            '<dt>Contents</dt><dd>' + t.evidence + ' evidence, ' + t.reports + ' reports, ' + t.orders + ' court records, ' + t.logs + ' custody log entries (' + CV.bytes(t.bytes) + ')</dd>' +
            '<dt>Kept until</dt><dd>' + esc(CT.day(r.retain_until)) + ' (' + r.years + ' years' + (r.days_left >= 0 ? ', ' + r.days_left + ' days left' : ', retention period over') + ')</dd></dl>';
        h += '<div id="cvMsg"></div><div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 4px">' +
            '<button class="lg-btn sm" type="button" id="cvVerify"><i data-lucide="fingerprint"></i> Verify integrity</button>' +
            '<label style="display:inline-flex;align-items:center;gap:6px;font-size:.76rem;color:#3b475a"><input type="checkbox" id="cvDeep" class="cv-check"> Also re-hash the stored files</label></div>';
        h += '<div class="lg-sec">Archived items <span>' + a.items.length + '</span></div><table class="cv-tbl"><thead><tr><th></th><th>Item</th><th>SHA-256</th><th>Proof</th><th>Check</th></tr></thead><tbody>' + a.items.map(function (i) {
            var proof = i.kind === 'EVIDENCE' ? ((i.blockchain_tx_hash ? '<span class="pill pill-ok">Anchored</span>' : '<span class="pill pill-mute">No anchor</span>') + (i.ipfs_cid ? ' <span class="pill pill-info">IPFS</span>' : '')) : '<span style="color:#8a94a6">sealed copy</span>';
            return '<tr' + (i.check === 'MISMATCH' || i.check === 'MISSING' ? ' class="bad"' : '') + '><td><input type="checkbox" class="cv-check cvPick" value="' + esc(i.key) + '"></td><td><b>' + esc(i.title) + '</b><div style="font-size:.7rem;color:#5d6b80"><i data-lucide="' + (KIND_ICON[i.kind] || 'file') + '" style="width:12px;height:12px;vertical-align:-2px"></i> ' + esc(i.kind.toLowerCase()) + ' ' + esc(i.id) + '</div></td><td>' + hashChip(i.hash) + '</td><td>' + proof + '</td><td>' + stPill(i.check) + '</td></tr>';
        }).join('') + '</tbody></table>';
        h += '<div class="lg-sec">Custody log <span>' + a.logs.count + '</span></div><div style="font-size:.78rem;color:#3b475a">Head hash ' + hashChip(a.logs.head_hash) + ' &nbsp; digest ' + hashChip(a.logs.digest) + '</div>';
        h += '<div class="lg-sec">Retrieve copies (read-only)</div><div class="cv-note"><i data-lucide="eye"></i><span>Tick the items above, then say who asked and why. Nothing is changed or removed from the vault. The pull is logged with your name.</span></div>' +
            '<label class="cv-field">Requested by<input class="form-control" id="cvWho" maxlength="120" placeholder="e.g. Registrar, Court Official, Evidence Manager"></label>' +
            '<label class="cv-field">Reason<textarea class="form-control" id="cvWhy" rows="2" maxlength="1000" placeholder="Why are these items being retrieved?"></textarea></label>' +
            '<button class="lg-btn sm" type="button" id="cvPull"><i data-lucide="download-cloud"></i> Retrieve selected items</button> <button class="lg-btn sm alt" type="button" id="cvAll">Select all</button>';
        h += '<div class="lg-sec">Retention</div><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">' +
            '<label class="cv-field" style="flex:1;min-width:180px;margin:0">Reason<input class="form-control" id="cvRWhy" maxlength="300" placeholder="e.g. Appeal pending"></label>' +
            '<label class="cv-field" style="width:110px;margin:0">Years<input class="form-control" id="cvRYears" type="number" min="1" max="99" value="' + (r.years + 3) + '"></label>' +
            '<button class="lg-btn sm alt" type="button" data-ret="' + (r.hold ? 'RELEASE_HOLD' : 'HOLD') + '"><i data-lucide="' + (r.hold ? 'unlock' : 'lock') + '"></i> ' + (r.hold ? 'Release hold' : 'Place on hold') + '</button>' +
            '<button class="lg-btn sm alt" type="button" data-ret="EXTEND"><i data-lucide="calendar-plus"></i> Extend</button></div>';
        h += '<div class="lg-sec">Integrity checks <span>' + a.checks.length + '</span></div>' + (a.checks.length ? a.checks.slice(0, 6).map(function (c) {
            return '<div class="cv-evt"><div class="ic ' + esc(c.result) + '"><i data-lucide="' + (c.result === 'TAMPERED' ? 'shield-alert' : 'shield-check') + '"></i></div><div><b>' + stPill(c.result) + ' ' + c.matched + ' of ' + c.checked + ' matched</b><span>' + esc(CT.when(c.at)) + ' &middot; ' + (c.source === 'scheduled' ? 'nightly schedule' : 'manual') + (c.deep ? ', files re-hashed' : '') + '</span></div></div>';
        }).join('') : '<div style="font-size:.8rem;color:#8a94a6">Not checked yet.</div>');
        h += '<div class="lg-sec">Retrievals <span>' + a.pulls.length + '</span></div>' + (a.pulls.length ? a.pulls.slice(0, 6).map(function (p) {
            return '<div class="cv-evt"><div class="ic PULL"><i data-lucide="download-cloud"></i></div><div><b>' + p.count + ' item(s) pulled by ' + esc(short(p.by, 14)) + '</b><span>' + esc(CT.when(p.at)) + (p.requester ? ' &middot; for ' + esc(p.requester) : '') + ' &middot; ' + esc(p.reason) + '</span></div></div>';
        }).join('') : '<div style="font-size:.8rem;color:#8a94a6">Nothing has been pulled from this archive.</div>');
        CT.drawer(h);
        wire();
    }
    function msg(kind, html) { var m = document.getElementById('cvMsg'); if (m) { m.innerHTML = '<div class="cv-note ' + kind + '"><i data-lucide="' + (kind === 'bad' ? 'shield-alert' : kind === 'ok' ? 'check-circle-2' : 'info') + '"></i><span>' + html + '</span></div>'; CT.icons(); } }
    async function refresh() { var a = current.a; await openArchive(a.case_id, current.after); if (current.after) current.after(); }
    function wire() {
        var a = current.a, $ = function (id) { return document.getElementById(id); };
        $('cvVerify').onclick = async function () {
            var b = this; b.disabled = true; b.textContent = 'Checking...';
            try {
                var r = await post('/custodian/verify', { caseId: a.case_id, deep: $('cvDeep').checked });
                await refresh();
                var c = r.check;
                msg(c.result === 'TAMPERED' ? 'bad' : c.result === 'PARTIAL' ? 'warn' : 'ok', c.result === 'TAMPERED' ? 'Tamper alert. ' + c.items.filter(function (i) { return i.status === 'MISMATCH' || i.status === 'MISSING'; }).length + ' item(s) no longer match what the Court sealed.' : c.result === 'PARTIAL' ? 'Sealed records match. Some files could not be re-hashed from here.' : 'All ' + c.checked + ' items match the sealed bundle.');
            } catch (e) { b.disabled = false; b.textContent = 'Verify integrity'; msg('bad', esc(e.message)); }
        };
        $('cvAll').onclick = function () { var ps = document.querySelectorAll('.cvPick'), on = !Array.prototype.every.call(ps, function (p) { return p.checked; }); ps.forEach(function (p) { p.checked = on; }); };
        $('cvPull').onclick = async function () {
            var keys = Array.prototype.map.call(document.querySelectorAll('.cvPick:checked'), function (p) { return p.value; });
            if (!keys.length) return msg('warn', 'Tick at least one item first.');
            try {
                var r = await post('/custodian/retrieve', { caseId: a.case_id, keys: keys, reason: $('cvWhy').value, requester: $('cvWho').value });
                await refresh();
                msg(r.warning ? 'warn' : 'ok', 'Retrieved ' + r.items.length + ' item(s), read-only. Logged as pull #' + r.retrieval_id + '.' + (r.warning ? ' ' + esc(r.warning) : ''));
                CT.toast('Retrieved ' + r.items.length + ' item(s), read-only');
            } catch (e) { msg('bad', esc(e.message)); }
        };
        document.querySelectorAll('[data-ret]').forEach(function (btn) {
            btn.onclick = async function () {
                try { await post('/custodian/retention', { caseId: a.case_id, action: btn.getAttribute('data-ret'), years: $('cvRYears').value, reason: $('cvRWhy').value }); await refresh(); msg('ok', 'Retention updated.'); }
                catch (e) { msg('bad', esc(e.message)); }
            };
        });
        CT.icons();
    }
    document.addEventListener('click', function (e) {
        var c = e.target.closest && e.target.closest('[data-copy]');
        if (c && navigator.clipboard) { navigator.clipboard.writeText(c.getAttribute('data-copy')); CT.toast('Hash copied'); }
    });

    var DISCLAIMER = 'The Cloud Custodian keeps sealed copies of what the Court closed. Sealed bundles are never edited; every check compares them with the live records, and every retrieval is read-only and logged. This is the system\'s own record, not a substitute for the official court file.';
    var CV = { OPTS: OPTS, bytes: bytes, short: short, hashChip: hashChip, stPill: stPill, overview: overview, bust: bust, post: post, vaultArt: vaultArt, openArchive: openArchive, KIND_ICON: KIND_ICON, DISCLAIMER: DISCLAIMER };
    window.CvTheme = CV;

    function boot() { document.querySelectorAll('[data-cv-vault]').forEach(function (n) { n.innerHTML = vaultArt(); }); CT.icons(); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
