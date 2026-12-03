/**
 * EVID-DGC Administrator theme - behaviour layer.
 * Needs court-theme.js (shared helpers, drawer) and auditor-charts.js.
 * Adds the control tower radar, role metadata, account drawer (role, status,
 * unlock, sign out, reset link) and the read model used by every
 * Administrator page. Metadata only: no evidence content is ever fetched.
 */
(function () {
    'use strict';
    var CT = window.CourtTheme, esc = CT.esc, OPTS = CT.OPTS;
    var KEY = 'adOverview', TTL = 20000;

    var ROLE = {
        admin: { label: 'Administrator', color: '#e84393', icon: 'settings' },
        investigator: { label: 'Investigator', color: '#d32f2f', icon: 'search' },
        evidence_manager: { label: 'Evidence Manager', color: '#e07a1f', icon: 'warehouse' },
        forensic_analyst: { label: 'Forensic Analyst', color: '#2f80ed', icon: 'microscope' },
        legal_professional: { label: 'Legal Professional', color: '#8e44ad', icon: 'scale' },
        court_official: { label: 'Court Official', color: '#16a085', icon: 'landmark' },
        auditor: { label: 'Auditor', color: '#3b4456', icon: 'shield-check' },
        cloud_custodian: { label: 'Cloud Custodian', color: '#0e7490', icon: 'cloud' },
        public_viewer: { label: 'Public Viewer', color: '#7d8da3', icon: 'eye' }
    };
    var ORDER = ['admin', 'investigator', 'evidence_manager', 'forensic_analyst', 'legal_professional', 'court_official', 'auditor', 'cloud_custodian', 'public_viewer'];
    function role(r) { return ROLE[r] || { label: r || 'Unknown', color: '#7d8da3', icon: 'user' }; }
    function chip(r) { var m = role(r); return '<span class="ad-role" style="--rc:' + m.color + '">' + esc(m.label) + '</span>'; }
    function initials(n) { var p = String(n || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }
    function avatar(n, r) { return '<div class="ad-av" style="--rc:' + role(r).color + '">' + esc(initials(n)) + '</div>'; }
    function bytes(n) {
        n = Number(n) || 0; if (n < 1024) return n + ' B';
        var u = ['KB', 'MB', 'GB', 'TB'], i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
        return n.toFixed(n < 10 ? 1 : 0) + ' ' + u[i];
    }
    function st(kind, text) { return '<span class="ad-st ' + kind + '">' + esc(text) + '</span>'; }
    function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
    function dur(s) { s = Number(s) || 0; var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : m + 'm'; }

    async function get(path, params) {
        var d = await window.apiClient.get('/admin-console' + path, Object.assign({}, OPTS, params ? { params: params } : {}));
        if (!d || !d.success) throw new Error((d && d.error) || 'Request failed');
        return d;
    }
    async function post(path, body) {
        var r = await window.apiClient.post(path, body || {}, OPTS);
        if (!r || !r.success) throw new Error((r && r.error) || 'Request failed');
        try { sessionStorage.removeItem(KEY); } catch (_) { /* ignore */ }
        return r;
    }
    async function put(path, body) {
        var r = await window.apiClient.put(path, body || {}, OPTS);
        if (!r || !r.success) throw new Error((r && r.error) || 'Request failed');
        try { sessionStorage.removeItem(KEY); } catch (_) { /* ignore */ }
        return r;
    }
    async function overview(force) {
        if (!force) { try { var c = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (c && Date.now() - c.t < TTL) return c.d; } catch (_) { /* ignore */ } }
        var d = await get('/overview');
        try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (_) { /* quota */ }
        return d;
    }
    function bust() { try { sessionStorage.removeItem(KEY); } catch (_) { /* ignore */ } }

    /* ---------- art: the control tower ---------- */
    function radar(counts) {
        var roles = ORDER.filter(function (r) { return r !== 'admin'; }), nodes = '', i;
        function ring(list, rad, cls) {
            var h = '<div class="ad-orbit ' + cls + '">';
            list.forEach(function (r, k) {
                var a = (360 / list.length) * k, m = role(r);
                h += '<div class="ad-node" style="background:' + m.color + ';color:' + m.color + ';transform:rotate(' + a + 'deg) translateX(' + rad + 'px) rotate(' + (-a) + 'deg)" title="' + esc(m.label) + (counts && counts[r] != null ? ': ' + counts[r] : '') + '"><i><i data-lucide="' + m.icon + '"></i></i></div>';
            });
            return h + '</div>';
        }
        nodes = ring(roles.slice(0, 4), 62, 'r1') + ring(roles.slice(4), 112, 'r2');
        var pings = ''; for (i = 0; i < 4; i++) pings += '<i class="ad-ping" style="left:' + (30 + i * 14) + '%;top:' + (24 + (i * 23) % 52) + '%;animation-delay:' + (i * 0.9) + 's"></i>';
        return '<div class="ad-stage"><div class="ad-radar"><div class="ad-cross"></div><div class="ad-sweep"></div>' + nodes + pings + '<div class="ad-core"><i data-lucide="shield-check"></i></div></div><div class="ad-glow"></div></div>';
    }

    /* ---------- account drawer ---------- */
    var cur = null;
    async function openUser(id, after) {
        CT.drawer('<div class="mgr-loading"><div class="spinner"></div><p>Opening the account...</p></div>');
        try { var d = await get('/users/' + encodeURIComponent(id)); cur = { d: d, after: after }; drawUser(); }
        catch (e) { CT.drawer('<h2>Account</h2>' + CT.empty('alert-circle', 'Could not open the account', esc(e.message || e))); }
    }
    function drawUser() {
        var d = cur.d, u = d.user, me = null, self = false;
        try { me = JSON.parse(localStorage.getItem('currentUser') || 'null'); } catch (_) { me = null; }
        self = me && String(me.id) === String(u.id);
        var roles = ORDER.filter(function (r) { return r !== 'admin' && r !== 'public_viewer' || r === 'public_viewer'; }).filter(function (r) { return r !== 'admin'; });
        var h = '<div class="ct-plate" style="margin:0 0 8px"><i></i> Account</div>' +
            '<div class="ad-who" style="margin-bottom:6px">' + avatar(u.full_name, u.role) + '<div><b style="font-size:1.1rem">' + esc(u.full_name) + '</b><small>' + esc(u.email || u.wallet_address || '') + '</small></div></div>' +
            '<div>' + chip(u.role) + ' ' + (u.is_active ? st('ok', 'Active') : (u.created_by === 'self_registration' ? st('warn', 'Pending approval') : st('off', 'Deactivated'))) + (u.locked ? ' ' + st('bad', 'Locked') : '') + (u.mfa ? ' ' + st('info', 'Two-factor on') : ' ' + st('warn', 'No two-factor')) + (u.account_type === 'test' ? ' ' + st('warn', 'Test account') : '') + '</div>' +
            '<dl class="ad-kv"><dt>User ID</dt><dd>' + esc(u.id) + '</dd><dt>Sign-in</dt><dd>' + esc(u.auth_type || 'n/a') + (u.email_verified ? ', email verified' : '') + '</dd><dt>Department</dt><dd>' + esc(u.department || 'n/a') + '</dd><dt>Jurisdiction</dt><dd>' + esc(u.jurisdiction || 'n/a') + '</dd><dt>Created</dt><dd>' + esc(CT.when(u.created_at)) + (u.created_by ? ' by ' + esc(String(u.created_by).slice(0, 14)) : '') + '</dd><dt>Failed sign-ins</dt><dd>' + u.failed_attempts + (u.locked ? ' (locked until ' + esc(CT.when(u.locked_until)) + ')' : '') + '</dd></dl>';
        h += '<div id="adMsg"></div>';
        if (self) h += '<div class="ad-note warn"><i data-lucide="user-lock"></i><span>This is your own account. You cannot change its role, deactivate it, lock it or sign it out from here.</span></div>';
        else {
            h += '<div class="lg-sec">Role</div><div class="ad-row2"><select class="form-control" id="adRole">' + roles.map(function (r) { return '<option value="' + r + '"' + (r === u.role ? ' selected' : '') + '>' + esc(role(r).label) + '</option>'; }).join('') + '</select><button class="lg-btn sm" type="button" id="adRoleGo"><i data-lucide="user-cog"></i> Change role</button></div>' +
                (u.role === 'admin' ? '<div class="ad-note warn"><i data-lucide="triangle-alert"></i><span>Administrator roles are changed in the classic workstation only.</span></div>' : '') +
                '<div class="lg-sec">Account care</div><div class="ad-actions">' +
                '<button class="lg-btn sm alt" type="button" id="adAct">' + (u.is_active ? '<i data-lucide="user-x"></i> Deactivate' : (u.created_by === 'self_registration' ? '<i data-lucide="user-check"></i> Approve & activate' : '<i data-lucide="user-check"></i> Reactivate')) + '</button>' +
                '<button class="lg-btn sm alt" type="button" id="adUnlock"' + (u.locked || u.failed_attempts ? '' : ' disabled') + '><i data-lucide="lock-open"></i> Unlock</button>' +
                '<button class="lg-btn sm alt" type="button" id="adOut"><i data-lucide="log-out"></i> Sign out everywhere</button>' +
                '<button class="lg-btn sm alt" type="button" id="adReset"><i data-lucide="key-round"></i> Reset link</button></div><div id="adLink"></div>';
        }
        h += '<div class="lg-sec">Open sessions <span>' + d.sessions.length + '</span></div>' + (d.sessions.length ? d.sessions.map(function (s) { return '<div class="ad-evt"><div class="ic"><i data-lucide="monitor"></i></div><div><b>' + esc(s.device || s.browser || 'Browser session') + '</b><span>' + esc(s.ip_address || 'unknown address') + ' &nbsp;|&nbsp; active ' + esc(CT.ago(s.last_active || s.created_at)) + '</span></div></div>'; }).join('') : '<div style="font-size:.78rem;color:#5a6a80">No open sessions.</div>');
        h += '<div class="lg-sec" style="margin-top:14px">Recent activity <span>' + d.trail.length + '</span></div>' + (d.trail.length ? '<div class="ad-tl">' + d.trail.slice(0, 12).map(function (t) { return '<div class="ad-ti" style="--tc:' + (t.result === 'success' ? '#1f9d55' : '#d32f2f') + '"><b>' + esc(t.action) + '</b><span>' + esc(CT.when(t.timestamp)) + (t.ip_address ? ' &nbsp;|&nbsp; ' + esc(t.ip_address) : '') + (t.result && t.result !== 'success' ? ' &nbsp;|&nbsp; ' + esc(t.result) : '') + '</span></div>'; }).join('') + '</div>' : '<div style="font-size:.78rem;color:#5a6a80">No recorded activity.</div>');
        CT.drawer(h);
        function msg(k, t) { var m = document.getElementById('adMsg'); if (m) m.innerHTML = '<div class="ad-note ' + k + '"><i data-lucide="' + (k === 'ok' ? 'check-circle' : 'circle-alert') + '"></i><span>' + t + '</span></div>'; CT.icons(); }
        async function run(fn, okText) { try { await fn(); var f = await get('/users/' + encodeURIComponent(u.id)); cur.d = f; drawUser(); msg('ok', okText); if (cur.after) cur.after(); } catch (e) { msg('bad', esc(e.message || e)); } }
        var $ = function (i) { return document.getElementById(i); };
        if ($('adRoleGo')) $('adRoleGo').onclick = function () { var nr = $('adRole').value; if (nr === u.role) return msg('warn', 'That is already their role.'); if (!window.confirm('Change ' + u.full_name + ' to ' + role(nr).label + '? Their access changes at once.')) return; run(function () { return put('/admin/users/' + u.id + '/role', { newRole: nr }); }, 'Role changed to ' + esc(role(nr).label) + '.'); };
        if ($('adAct')) $('adAct').onclick = function () { var to = !u.is_active; if (!window.confirm((to ? 'Reactivate ' : 'Deactivate ') + u.full_name + '?')) return; run(function () { return put('/admin/users/' + u.id + '/status', { isActive: to }); }, to ? 'Account reactivated.' : 'Account deactivated.'); };
        if ($('adUnlock')) $('adUnlock').onclick = function () { run(function () { return post('/admin-console/users/' + u.id + '/unlock'); }, 'Account unlocked.'); };
        if ($('adOut')) $('adOut').onclick = function () { if (!window.confirm('Sign ' + u.full_name + ' out of every session?')) return; run(function () { return post('/admin-console/users/' + u.id + '/revoke-sessions'); }, 'All sessions closed.'); };
        if ($('adReset')) $('adReset').onclick = async function () {
            try {
                var r = await post('/admin-console/users/' + u.id + '/reset-link'), full = location.origin + r.link;
                $('adLink').innerHTML = '<div class="ad-note ok"><i data-lucide="key-round"></i><span>One-time link, valid ' + r.expires_in_minutes + ' minutes. Share it with the owner yourself. It is shown only here. Click to copy.</span></div><code class="ad-code" data-copy="' + esc(full) + '">' + esc(full) + '</code>'; CT.icons();
            } catch (e) { msg('bad', esc(e.message || e)); }
        };
    }
    document.addEventListener('click', function (e) { var c = e.target.closest && e.target.closest('[data-copy]'); if (c && navigator.clipboard) { navigator.clipboard.writeText(c.getAttribute('data-copy')); CT.toast('Copied'); } });

    var DISCLAIMER = 'The Administrator console shows accounts, roles, counts and system health. It never shows evidence contents, report text or file data, and every action taken here is written to the audit trail under your name.';
    window.AdTheme = { OPTS: OPTS, ROLE: ROLE, ORDER: ORDER, role: role, chip: chip, avatar: avatar, bytes: bytes, st: st, pct: pct, dur: dur, get: get, post: post, put: put, overview: overview, bust: bust, radar: radar, openUser: openUser, DISCLAIMER: DISCLAIMER };

    function boot() { document.querySelectorAll('[data-ad-radar]').forEach(function (n) { n.innerHTML = radar(null); }); CT.icons(); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
