const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { supabase, allowedRoles, adminAssignableRoles, rateLimits } = require('../config');
const { PROTECTED_PAGES, ROLE_DASHBOARD } = require('../middleware/authorization');
const { logAudit } = require('../lib/audit');

/**
 * Administrator console.
 *
 * One read model for the Administrator pages (command center, users, roles,
 * activity, security, data, settings) plus a few account-care actions
 * (unlock, sign out everywhere, issue a reset link, clean up test accounts).
 *
 * Rules this file keeps:
 *  - Metadata only. The Administrator sees who, how many, when and whether a
 *    check passed. Evidence titles, hashes, file contents and report text are
 *    never returned here.
 *  - No new tables and no schema changes. Every read tolerates a missing
 *    optional table or column (it just reports zero).
 *  - Every action writes an audit entry (admin_*), and none can be aimed at
 *    the acting administrator's own account.
 */

const DAY = 24 * 3600 * 1000;
const ROLE_LABELS = {
  public_viewer: 'Public Viewer', investigator: 'Investigator', forensic_analyst: 'Forensic Analyst', legal_professional: 'Legal Professional',
  court_official: 'Court Official', evidence_manager: 'Evidence Manager', auditor: 'Auditor', cloud_custodian: 'Cloud Custodian', admin: 'Administrator',
};
const ROLE_ORDER = ['admin', 'investigator', 'evidence_manager', 'forensic_analyst', 'legal_professional', 'court_official', 'auditor', 'cloud_custodian', 'public_viewer'];
const LOCKOUT_FAIL_ACTIONS = /login_failed|login_locked|2fa_failed|permission_denied/i;
const TEST_NAME = /\b(test|diagnostic|demo|dummy|fake|sample)\b/i;
const TEST_MAIL = /^(test|demo|dummy|fake|sample|diag)/i;

const rows = async (query) => {
  try {
    const { data, error } = (await query) || {};
    return error || !Array.isArray(data) ? [] : data;
  } catch (_) { return []; }
};
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
const lastDays = (n) => { const out = []; const t = Date.now(); for (let i = n - 1; i >= 0; i--) out.push(dayKey(t - i * DAY)); return out; };
const parseJson = (s) => { if (s && typeof s === 'object') return s; try { return JSON.parse(s); } catch (_) { return null; } };
const isLocked = (u) => Boolean(u.locked_until && new Date(u.locked_until).getTime() > Date.now());
const actorId = (req) => (req.user && req.user.id) || (req.admin && req.admin.id) || null;
const sinceIso = (days) => new Date(Date.now() - days * DAY).toISOString();

/** Strip everything secret from a user row. */
function safeUser(u) {
  return {
    id: u.id, full_name: u.full_name, email: u.email || null, wallet_address: u.wallet_address || null, role: u.role,
    role_label: ROLE_LABELS[u.role] || u.role, department: u.department || null, jurisdiction: u.jurisdiction || null,
    account_type: u.account_type || 'real', auth_type: u.auth_type || null, email_verified: Boolean(u.email_verified),
    is_active: u.is_active !== false, locked: isLocked(u), locked_until: u.locked_until || null,
    failed_attempts: Number(u.failed_login_attempts || 0), mfa: Boolean(u.totp_enabled || u.mfa_enabled),
    created_at: u.created_at || null, created_by: u.created_by || null, last_updated: u.last_updated || null,
  };
}

async function allUsers() { return rows(supabase.from('users').select('*').order('id', { ascending: true }).limit(5000)); }

/** Last sign-in per user id, from the audit trail. */
function lastSeenMap(logs) {
  const m = {};
  logs.forEach((l) => {
    if (/login/i.test(l.action || '') && (l.result || 'success') === 'success') {
      const k = String(l.user_id);
      if (!m[k] || new Date(l.timestamp) > new Date(m[k])) m[k] = l.timestamp;
    }
  });
  return m;
}

function categoryOf(action) {
  const a = String(action || '');
  if (/login|logout|password|session|2fa|locked|denied|registration|email_verified/i.test(a)) return 'Sign-in and security';
  if (/^admin_|user_|role_|profile_/i.test(a)) return 'Administration';
  if (/court|legal|opinion/i.test(a)) return 'Legal and court';
  if (/archive|custod|retention/i.test(a)) return 'Archive';
  if (/transfer/i.test(a)) return 'Handover';
  if (/case_|member_|note_/i.test(a)) return 'Cases';
  if (/upload|evidence|viewed|download|hash|verif|comparison|report/i.test(a)) return 'Evidence';
  return 'Other';
}

function archiveSummary(orderRows) {
  const recs = orderRows.filter((r) => String(r.order_type || '').startsWith('ARCHIVE_')).map((r) => {
    const c = parseJson(r.order_content) || {};
    return { id: r.id, type: String(r.order_type).toUpperCase(), case_id: String(r.case_id), at: r.created_at, c, a: c.archive || {} };
  }).sort((x, y) => y.id - x.id);
  const seals = recs.filter((r) => r.type === 'ARCHIVE_SEAL');
  const checks = {};
  recs.filter((r) => r.type === 'ARCHIVE_CHECK').forEach((r) => { if (!checks[r.case_id]) checks[r.case_id] = r; });
  const holds = {};
  recs.filter((r) => r.type === 'ARCHIVE_RETENTION').slice().reverse().forEach((r) => {
    if (r.a.action === 'HOLD') holds[r.case_id] = true; else if (r.a.action === 'RELEASE_HOLD') holds[r.case_id] = false;
  });
  const bundles = seals.map((s) => {
    const chk = checks[s.case_id];
    return {
      case_id: s.case_id, sealed_at: s.at, items: (s.a.totals && s.a.totals.items) || 0, bytes: (s.a.totals && s.a.totals.bytes) || 0,
      status: chk ? (chk.a.result || 'UNCHECKED') : 'UNCHECKED', last_check_at: chk ? chk.at : null, hold: Boolean(holds[s.case_id]),
    };
  });
  const status = { INTACT: 0, TAMPERED: 0, PARTIAL: 0, UNCHECKED: 0 };
  bundles.forEach((b) => { status[b.status] = (status[b.status] || 0) + 1; });
  return {
    bundles, status, pulls: recs.filter((r) => r.type === 'ARCHIVE_PULL').length, holds: bundles.filter((b) => b.hold).length,
    bytes: bundles.reduce((n, b) => n + Number(b.bytes || 0), 0), items: bundles.reduce((n, b) => n + Number(b.items || 0), 0),
  };
}

function healthScore(f) {
  let s = 100;
  s -= Math.min(20, f.locked * 4);
  s -= Math.min(25, f.tampered * 12);
  s -= Math.min(15, f.criticalAlerts * 5);
  s -= Math.round((1 - f.pinnedRatio) * 12);
  s -= Math.round((1 - f.anchoredRatio) * 10);
  s -= Math.min(10, Math.round(f.failureRate * 40));
  s -= Math.min(8, f.noMfaAdmins * 4);
  return Math.max(0, Math.min(100, s));
}

/** GET /api/admin-console/overview */
const getOverview = async (req, res) => {
  try {
    const users = await allUsers();
    const logs = await rows(supabase.from('activity_logs').select('id, user_id, action, result, ip_address, timestamp').gte('timestamp', sinceIso(30)).order('timestamp', { ascending: false }).limit(4000));
    const cases = await rows(supabase.from('cases').select('id, case_number, status, created_at').limit(5000));
    const evidence = await rows(supabase.from('evidence').select('id, case_id, type, file_size, ipfs_cid, blockchain_verified, blockchain_tx_hash, created_at').limit(10000));
    const orderRows = await rows(supabase.from('court_orders').select('id, case_id, order_type, order_content, created_at').like('order_type', 'ARCHIVE_%').order('id', { ascending: false }).limit(2000));
    const alerts = await rows(supabase.from('security_alerts').select('id, severity, title, status, created_at').neq('status', 'resolved').order('created_at', { ascending: false }).limit(50));
    const roleReqs = await rows(supabase.from('role_change_requests').select('id, status').eq('status', 'pending'));
    const adminActs = await rows(supabase.from('admin_actions').select('id, admin_wallet, action_type, target_wallet, timestamp').order('timestamp', { ascending: false }).limit(12));
    const sessions = await rows(supabase.from('user_sessions').select('id, user_id, is_active').eq('is_active', true).limit(5000));

    const byRole = {}; ROLE_ORDER.forEach((r) => { byRole[r] = 0; });
    users.forEach((u) => { byRole[u.role] = (byRole[u.role] || 0) + 1; });
    const active = users.filter((u) => u.is_active !== false).length;
    const locked = users.filter(isLocked).length;
    const mfa = users.filter((u) => u.totp_enabled || u.mfa_enabled).length;
    const noMfaAdmins = users.filter((u) => u.role === 'admin' && u.is_active !== false && !(u.totp_enabled || u.mfa_enabled)).length;

    const days = lastDays(30);
    const idx = {}; days.forEach((d, i) => { idx[d] = i; });
    const series = { days, events: days.map(() => 0), logins: days.map(() => 0), failures: days.map(() => 0), denied: days.map(() => 0) };
    logs.forEach((l) => {
      const i = idx[dayKey(l.timestamp)]; if (i === undefined) return;
      series.events[i]++;
      const res_ = l.result || 'success';
      if (/login/i.test(l.action || '') && res_ === 'success') series.logins[i]++;
      if (res_ === 'failure') series.failures[i]++;
      if (res_ === 'denied') series.denied[i]++;
    });
    const catCount = {}; logs.forEach((l) => { const c = categoryOf(l.action); catCount[c] = (catCount[c] || 0) + 1; });
    const failed = logs.filter((l) => (l.result || 'success') !== 'success').length;
    const failureRate = logs.length ? failed / logs.length : 0;

    const caseStatus = {}; cases.forEach((c) => { const s = c.status || 'unknown'; caseStatus[s] = (caseStatus[s] || 0) + 1; });
    const pinned = evidence.filter((e) => e.ipfs_cid).length;
    const anchored = evidence.filter((e) => e.blockchain_verified || e.blockchain_tx_hash).length;
    const byType = {}; evidence.forEach((e) => { const t = e.type || 'other'; byType[t] = (byType[t] || 0) + 1; });
    const bytes = evidence.reduce((n, e) => n + (Number(e.file_size) || 0), 0);
    const arch = archiveSummary(orderRows);
    const criticalAlerts = alerts.filter((a) => a.severity === 'critical').length;

    const health = healthScore({
      locked, tampered: arch.status.TAMPERED || 0, criticalAlerts, noMfaAdmins, failureRate,
      pinnedRatio: evidence.length ? pinned / evidence.length : 1, anchoredRatio: evidence.length ? anchored / evidence.length : 1,
    });

    const attention = [];
    if (arch.status.TAMPERED) attention.push({ level: 'critical', icon: 'shield-alert', title: `${arch.status.TAMPERED} sealed bundle(s) failed an integrity check`, text: 'The Cloud Custodian and Evidence Manager were alerted. Review the archive.', href: 'admin-data.html' });
    if (criticalAlerts) attention.push({ level: 'critical', icon: 'siren', title: `${criticalAlerts} critical security alert(s) open`, text: 'Open the Security Center to triage.', href: 'admin-security.html' });
    if (locked) attention.push({ level: 'warn', icon: 'lock', title: `${locked} account(s) locked after failed sign-ins`, text: 'Unlock after you confirm the owner.', href: 'admin-security.html' });
    if (roleReqs.length) attention.push({ level: 'warn', icon: 'user-cog', title: `${roleReqs.length} role change request(s) waiting`, text: 'Approve or reject in the classic workstation.', href: 'admin-workstation.html#users' });
    if (noMfaAdmins) attention.push({ level: 'warn', icon: 'key-round', title: `${noMfaAdmins} administrator(s) without two-factor`, text: 'Administrators should always use two-factor sign-in.', href: 'admin-security.html' });
    if (evidence.length && pinned < evidence.length) attention.push({ level: 'info', icon: 'cloud-off', title: `${evidence.length - pinned} evidence item(s) not pinned to IPFS`, text: 'See storage proof coverage.', href: 'admin-data.html' });

    res.json({
      success: true, generated_at: new Date().toISOString(), health, attention,
      totals: {
        users: users.length, active, inactive: users.length - active, locked, mfa, mfa_pct: users.length ? Math.round(mfa / users.length * 100) : 0,
        cases: cases.length, evidence: evidence.length, bytes, pinned, anchored, sessions: sessions.length,
        alerts: alerts.length, role_requests: roleReqs.length, events_30d: logs.length, failures_30d: failed,
        archives: arch.bundles.length, archive_items: arch.items, archive_bytes: arch.bytes,
      },
      by_role: byRole, role_labels: ROLE_LABELS, series, categories: catCount, case_status: caseStatus, by_type: byType,
      archive: { status: arch.status, holds: arch.holds, pulls: arch.pulls },
      feed: adminActs.map((a) => ({ id: a.id, action: a.action_type, by: a.admin_wallet, target: a.target_wallet, at: a.timestamp })),
      note: 'Counts and metadata only. Evidence contents are never shown to the Administrator console.',
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ success: false, error: 'Failed to load the administrator overview' });
  }
};

/** GET /api/admin-console/users */
const getUsers = async (req, res) => {
  try {
    const users = await allUsers();
    const logs = await rows(supabase.from('activity_logs').select('user_id, action, result, timestamp').gte('timestamp', sinceIso(60)).order('timestamp', { ascending: false }).limit(4000));
    const seen = lastSeenMap(logs);
    const sessions = await rows(supabase.from('user_sessions').select('user_id, is_active').eq('is_active', true).limit(5000));
    const sess = {}; sessions.forEach((s) => { sess[String(s.user_id)] = (sess[String(s.user_id)] || 0) + 1; });
    res.json({
      success: true, assignable_roles: adminAssignableRoles.filter((r) => r !== 'admin'), role_labels: ROLE_LABELS,
      users: users.map((u) => Object.assign(safeUser(u), { last_seen: seen[String(u.id)] || null, sessions: sess[String(u.id)] || 0 })),
    });
  } catch (error) {
    console.error('Admin users error:', error);
    res.status(500).json({ success: false, error: 'Failed to load users' });
  }
};

/** GET /api/admin-console/users/:id : one account, its recent trail and sessions. No secrets. */
const getUser = async (req, res) => {
  try {
    const { data: u } = (await supabase.from('users').select('*').eq('id', req.params.id).single()) || {};
    if (!u) return res.status(404).json({ success: false, error: 'User not found' });
    const trail = await rows(supabase.from('activity_logs').select('id, action, result, ip_address, timestamp').eq('user_id', String(u.id)).order('timestamp', { ascending: false }).limit(25));
    const sessions = await rows(supabase.from('user_sessions').select('id, ip_address, device, browser, created_at, last_active, is_active').eq('user_id', u.id).eq('is_active', true).limit(20));
    res.json({ success: true, user: safeUser(u), trail, sessions });
  } catch (error) {
    console.error('Admin user error:', error);
    res.status(500).json({ success: false, error: 'Failed to load the account' });
  }
};

async function targetUser(req, res, { allowSelf = false } = {}) {
  const id = parseInt(req.params.id, 10);
  if (!id) { res.status(400).json({ success: false, error: 'A valid user id is required' }); return null; }
  if (!allowSelf && String(id) === String(actorId(req))) { res.status(400).json({ success: false, error: 'You cannot do this to your own account' }); return null; }
  const { data: u } = (await supabase.from('users').select('*').eq('id', id).single()) || {};
  if (!u) { res.status(404).json({ success: false, error: 'User not found' }); return null; }
  return u;
}
const trail = (req, action, extra) => logAudit(req, { userId: actorId(req), action, result: 'success', details: extra });

/** POST /api/admin-console/users/:id/unlock */
const unlockUser = async (req, res) => {
  try {
    const u = await targetUser(req, res); if (!u) return;
    const { error } = (await supabase.from('users').update({ failed_login_attempts: 0, locked_until: null }).eq('id', u.id)) || {};
    if (error) throw error;
    await trail(req, 'admin_user_unlock', { target_user: u.id, name: u.full_name });
    res.json({ success: true });
  } catch (error) { console.error('Unlock error:', error); res.status(500).json({ success: false, error: 'Failed to unlock the account' }); }
};

/** POST /api/admin-console/users/:id/revoke-sessions */
const revokeSessions = async (req, res) => {
  try {
    const u = await targetUser(req, res); if (!u) return;
    const open = await rows(supabase.from('user_sessions').select('id').eq('user_id', u.id).eq('is_active', true));
    for (const s of open) await supabase.from('user_sessions').update({ is_active: false }).eq('id', s.id);
    await trail(req, 'admin_sessions_revoked', { target_user: u.id, revoked: open.length });
    res.json({ success: true, revoked: open.length });
  } catch (error) { console.error('Revoke error:', error); res.status(500).json({ success: false, error: 'Failed to sign the user out' }); }
};

/** POST /api/admin-console/users/:id/reset-link : a one hour link, shown only to this Administrator. */
const issueResetLink = async (req, res) => {
  try {
    const u = await targetUser(req, res); if (!u) return;
    if (!u.email) return res.status(400).json({ success: false, error: 'This account signs in with a wallet and has no email to reset' });
    const token = crypto.randomBytes(32).toString('hex');
    const { error } = (await supabase.from('password_resets').insert({ email: u.email, token, expires_at: new Date(Date.now() + 3600 * 1000).toISOString(), used: false })) || {};
    if (error) throw error;
    await trail(req, 'admin_reset_link_issued', { target_user: u.id });
    res.json({ success: true, expires_in_minutes: 60, link: `/reset-password.html?token=${token}&email=${encodeURIComponent(u.email)}` });
  } catch (error) { console.error('Reset link error:', error); res.status(500).json({ success: false, error: 'Failed to issue a reset link' }); }
};

/** GET /api/admin-console/roles : the permission matrix. */
const CAPABILITIES = [
  { group: 'Administration', label: 'Create, deactivate and re-role users', roles: ['admin'] },
  { group: 'Administration', label: 'Unlock accounts and sign users out', roles: ['admin'] },
  { group: 'Administration', label: 'See system health and configuration', roles: ['admin'] },
  { group: 'Evidence', label: 'Upload and tag evidence', roles: ['investigator', 'evidence_manager'] },
  { group: 'Evidence', label: 'Manage custody and handover', roles: ['evidence_manager', 'investigator'] },
  { group: 'Evidence', label: 'Run forensic analysis and submit reports', roles: ['forensic_analyst'] },
  { group: 'Legal and court', label: 'Issue legal opinions and holds', roles: ['legal_professional', 'court_official'] },
  { group: 'Legal and court', label: 'Issue court orders, record hearings', roles: ['court_official'] },
  { group: 'Legal and court', label: 'Close a case and seal it for archive', roles: ['court_official'] },
  { group: 'Archive', label: 'Verify and retrieve sealed bundles', roles: ['cloud_custodian', 'admin'] },
  { group: 'Archive', label: 'Read the archive (no changes)', roles: ['auditor', 'cloud_custodian', 'admin'] },
  { group: 'Oversight', label: 'Read the full audit trail', roles: ['auditor', 'admin'] },
  { group: 'Oversight', label: 'Issue audit reports', roles: ['auditor'] },
  { group: 'Public', label: 'Browse released public case records', roles: ROLE_ORDER.slice() },
];
const getRoles = async (req, res) => {
  try {
    const users = await allUsers();
    const counts = {}; users.forEach((u) => { if (u.is_active !== false) counts[u.role] = (counts[u.role] || 0) + 1; });
    const pagesByRole = {}; ROLE_ORDER.forEach((r) => { pagesByRole[r] = []; });
    Object.keys(PROTECTED_PAGES).forEach((p) => PROTECTED_PAGES[p].forEach((r) => { (pagesByRole[r] = pagesByRole[r] || []).push(p); }));
    Object.keys(pagesByRole).forEach((r) => pagesByRole[r].sort());
    res.json({
      success: true, roles: ROLE_ORDER.map((r) => ({
        key: r, label: ROLE_LABELS[r], users: counts[r] || 0, home: ROLE_DASHBOARD[r] || null, pages: pagesByRole[r] || [],
        assignable: r !== 'admin' && adminAssignableRoles.includes(r), registrable: r === 'public_viewer',
      })),
      capabilities: CAPABILITIES, valid_roles: allowedRoles,
      note: 'Pages come straight from the access guard the server enforces. The capability grid is the documented policy for this build.',
    });
  } catch (error) { console.error('Roles error:', error); res.status(500).json({ success: false, error: 'Failed to load roles' }); }
};

/** GET /api/admin-console/activity */
const getActivity = async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 14));
    const logs = await rows(supabase.from('activity_logs').select('id, user_id, action, result, ip_address, details, timestamp').gte('timestamp', sinceIso(days)).order('timestamp', { ascending: false }).limit(1500));
    const admin = await rows(supabase.from('admin_actions').select('id, admin_wallet, action_type, target_wallet, details, timestamp').gte('timestamp', sinceIso(days)).order('timestamp', { ascending: false }).limit(500));
    const users = await allUsers();
    const nameOf = {}; users.forEach((u) => { nameOf[String(u.id)] = u; if (u.wallet_address) nameOf[String(u.wallet_address).toLowerCase()] = u; });
    const who = (k) => { const u = nameOf[String(k).toLowerCase()]; return u ? { name: u.full_name, role: u.role } : { name: null, role: null }; };
    const events = [];
    logs.forEach((l) => {
      const w = who(l.user_id); let d = parseJson(l.details);
      if (d && typeof d === 'object') { delete d.password; delete d.token; } else d = l.details || null;
      events.push({ id: `a${l.id}`, source: 'audit', at: l.timestamp, actor: String(l.user_id), name: w.name, role: w.role, action: l.action, result: l.result || 'success', category: categoryOf(l.action), ip: l.ip_address || null, details: d });
    });
    admin.forEach((a) => {
      const w = who(a.admin_wallet);
      events.push({ id: `m${a.id}`, source: 'admin', at: a.timestamp, actor: String(a.admin_wallet), name: w.name, role: w.role || 'admin', action: a.action_type, result: 'success', category: 'Administration', ip: null, details: a.details || (a.target_wallet ? { target: a.target_wallet } : null) });
    });
    events.sort((x, y) => new Date(y.at) - new Date(x.at));
    const dayList = lastDays(Math.min(days, 30)); const idx = {}; dayList.forEach((d, i) => { idx[d] = i; });
    const series = { days: dayList, ok: dayList.map(() => 0), bad: dayList.map(() => 0) };
    events.forEach((e) => { const i = idx[dayKey(e.at)]; if (i === undefined) return; if (e.result === 'success') series.ok[i]++; else series.bad[i]++; });
    const byCat = {}, byRole = {}, byActor = {};
    events.forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + 1; if (e.role) byRole[e.role] = (byRole[e.role] || 0) + 1; byActor[e.name || e.actor] = (byActor[e.name || e.actor] || 0) + 1; });
    const top = Object.keys(byActor).map((k) => ({ name: k, value: byActor[k] })).sort((a, b) => b.value - a.value).slice(0, 6);
    res.json({ success: true, days, total: events.length, events: events.slice(0, 1200), series, by_category: byCat, by_role: byRole, top_actors: top, role_labels: ROLE_LABELS });
  } catch (error) { console.error('Activity error:', error); res.status(500).json({ success: false, error: 'Failed to load activity' }); }
};

/** GET /api/admin-console/security */
const getSecurity = async (req, res) => {
  try {
    const users = await allUsers();
    const logs = await rows(supabase.from('activity_logs').select('id, user_id, action, result, ip_address, timestamp').gte('timestamp', sinceIso(14)).order('timestamp', { ascending: false }).limit(3000));
    const sessions = await rows(supabase.from('user_sessions').select('id, user_id, ip_address, device, browser, created_at, last_active, is_active').eq('is_active', true).order('last_active', { ascending: false }).limit(100));
    const alerts = await rows(supabase.from('security_alerts').select('id, alert_type, severity, title, message, status, created_at').neq('status', 'resolved').order('created_at', { ascending: false }).limit(30));
    const resets = await rows(supabase.from('password_resets').select('id, email, used, expires_at, created_at').gte('created_at', sinceIso(14)).order('created_at', { ascending: false }).limit(50));
    const byId = {}; users.forEach((u) => { byId[String(u.id)] = u; });
    const bad = logs.filter((l) => LOCKOUT_FAIL_ACTIONS.test(l.action || '') || (l.result || 'success') !== 'success');
    const days = lastDays(14); const idx = {}; days.forEach((d, i) => { idx[d] = i; });
    const series = { days, failed: days.map(() => 0), denied: days.map(() => 0), ok: days.map(() => 0) };
    logs.forEach((l) => {
      const i = idx[dayKey(l.timestamp)]; if (i === undefined) return;
      const r = l.result || 'success';
      if (/login/i.test(l.action || '')) { if (r === 'success') series.ok[i]++; else if (r === 'failure') series.failed[i]++; }
      if (r === 'denied') series.denied[i]++;
    });
    const ipCount = {}; bad.forEach((l) => { if (l.ip_address) ipCount[l.ip_address] = (ipCount[l.ip_address] || 0) + 1; });
    const ips = Object.keys(ipCount).map((ip) => ({ ip, count: ipCount[ip] })).sort((a, b) => b.count - a.count).slice(0, 8);
    const mfaByRole = {}; users.filter((u) => u.is_active !== false).forEach((u) => { const m = mfaByRole[u.role] = mfaByRole[u.role] || { total: 0, mfa: 0 }; m.total++; if (u.totp_enabled || u.mfa_enabled) m.mfa++; });
    res.json({
      success: true, role_labels: ROLE_LABELS,
      locked: users.filter(isLocked).map((u) => ({ id: u.id, full_name: u.full_name, role: u.role, locked_until: u.locked_until, failed_attempts: u.failed_login_attempts || 0 })),
      watch: users.filter((u) => !isLocked(u) && Number(u.failed_login_attempts || 0) >= 2).map((u) => ({ id: u.id, full_name: u.full_name, role: u.role, failed_attempts: u.failed_login_attempts })),
      mfa: { total: users.filter((u) => u.is_active !== false).length, enabled: users.filter((u) => u.is_active !== false && (u.totp_enabled || u.mfa_enabled)).length, by_role: mfaByRole },
      admins_without_mfa: users.filter((u) => u.role === 'admin' && u.is_active !== false && !(u.totp_enabled || u.mfa_enabled)).map((u) => ({ id: u.id, full_name: u.full_name })),
      events: bad.slice(0, 40).map((l) => ({ id: l.id, at: l.timestamp, action: l.action, result: l.result || 'success', ip: l.ip_address || null, user: (byId[String(l.user_id)] || {}).full_name || String(l.user_id) })),
      series, ips, alerts,
      sessions: sessions.map((s) => ({ id: s.id, user: (byId[String(s.user_id)] || {}).full_name || String(s.user_id), user_id: s.user_id, ip: s.ip_address || null, device: s.device || null, browser: s.browser || null, created_at: s.created_at, last_active: s.last_active })),
      resets: { requested: resets.length, used: resets.filter((r) => r.used).length, pending: resets.filter((r) => !r.used && new Date(r.expires_at) > new Date()).length },
      policy: { lockout_after: 5, lockout_minutes: 15, token_days: 7, note: 'Lockout and session limits are enforced by the sign-in service.' },
    });
  } catch (error) { console.error('Security error:', error); res.status(500).json({ success: false, error: 'Failed to load the security centre' }); }
};

/** GET /api/admin-console/data : test data, storage proof coverage and archive oversight. */
const testUserCandidates = (users, selfId) => users.filter((u) => u.role !== 'admin' && String(u.id) !== String(selfId) && (u.account_type === 'test' || TEST_NAME.test(u.full_name || '') || TEST_MAIL.test(String(u.email || '').split('@')[0])));
const getData = async (req, res) => {
  try {
    const users = await allUsers();
    const cases = await rows(supabase.from('cases').select('id, case_number, title, status, created_at').limit(5000));
    const evidence = await rows(supabase.from('evidence').select('id, case_id, type, file_size, ipfs_cid, blockchain_verified, blockchain_tx_hash').limit(10000));
    const orderRows = await rows(supabase.from('court_orders').select('id, case_id, order_type, order_content, created_at').like('order_type', 'ARCHIVE_%').order('id', { ascending: false }).limit(2000));
    const holds = await rows(supabase.from('legal_holds').select('id, status').limit(2000));
    const arch = archiveSummary(orderRows);
    const perCase = {}; evidence.forEach((e) => { const k = String(e.case_id); const c = perCase[k] = perCase[k] || { items: 0, bytes: 0, pinned: 0, anchored: 0 }; c.items++; c.bytes += Number(e.file_size) || 0; if (e.ipfs_cid) c.pinned++; if (e.blockchain_verified || e.blockchain_tx_hash) c.anchored++; });
    const caseRefs = new Set(); cases.forEach((c) => { caseRefs.add(String(c.id)); caseRefs.add(String(c.case_number)); });
    const orphans = evidence.filter((e) => !caseRefs.has(String(e.case_id))).length;
    const storage = cases.map((c) => { const p = perCase[String(c.id)] || perCase[String(c.case_number)] || { items: 0, bytes: 0, pinned: 0, anchored: 0 }; return { case_id: c.case_number || String(c.id), items: p.items, bytes: p.bytes, pinned: p.pinned, anchored: p.anchored }; }).filter((s) => s.items).sort((a, b) => b.bytes - a.bytes).slice(0, 12);
    const testUsers = testUserCandidates(users, actorId(req));
    const testCases = cases.filter((c) => TEST_NAME.test(c.title || '') || /^test|^demo/i.test(c.case_number || ''));
    res.json({
      success: true, role_labels: ROLE_LABELS,
      proof: { evidence: evidence.length, pinned: evidence.filter((e) => e.ipfs_cid).length, anchored: evidence.filter((e) => e.blockchain_verified || e.blockchain_tx_hash).length, bytes: evidence.reduce((n, e) => n + (Number(e.file_size) || 0), 0), orphans },
      storage,
      archive: { bundles: arch.bundles.slice(0, 25), status: arch.status, holds: arch.holds, pulls: arch.pulls, items: arch.items, bytes: arch.bytes, waiting: cases.filter((c) => /closed|disposed/i.test(c.status || '')).length - arch.bundles.length > 0 ? cases.filter((c) => /closed|disposed/i.test(c.status || '')).length - arch.bundles.length : 0 },
      legal_holds: holds.filter((h) => !h.status || /active/i.test(h.status)).length,
      test_users: testUsers.map((u) => ({ id: u.id, full_name: u.full_name, email: u.email || null, role: u.role, role_label: ROLE_LABELS[u.role] || u.role, is_active: u.is_active !== false, account_type: u.account_type || 'real', created_at: u.created_at || null })),
      test_cases: testCases.map((c) => ({ id: c.id, case_number: c.case_number, title: c.title, status: c.status })),
      note: 'Cases and evidence are listed as counts only. Test accounts can be deactivated or deleted here. Case and evidence records are never edited by the Administrator.',
    });
  } catch (error) { console.error('Data error:', error); res.status(500).json({ success: false, error: 'Failed to load data management' }); }
};

/**
 * POST /api/admin-console/data/test-users { ids, mode: 'deactivate' | 'delete', confirm }
 * Only accounts the server itself flags as test accounts can be touched.
 * Delete needs the typed word DELETE. Admins and yourself are always refused.
 */
const cleanTestUsers = async (req, res) => {
  try {
    const { ids, mode, confirm } = req.body || {};
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ success: false, error: 'Pick at least one test account' });
    if (!['deactivate', 'delete'].includes(mode)) return res.status(400).json({ success: false, error: 'mode must be deactivate or delete' });
    if (mode === 'delete' && confirm !== 'DELETE') return res.status(400).json({ success: false, error: 'Type DELETE to confirm' });
    const allowed = new Map(testUserCandidates(await allUsers(), actorId(req)).map((u) => [String(u.id), u]));
    const done = [], refused = [];
    for (const raw of ids.slice(0, 100)) {
      const u = allowed.get(String(raw));
      if (!u) { refused.push({ id: raw, reason: 'Not a flagged test account' }); continue; }
      const q = mode === 'delete' ? supabase.from('users').delete().eq('id', u.id) : supabase.from('users').update({ is_active: false, last_updated: new Date().toISOString() }).eq('id', u.id);
      const { error } = (await q) || {};
      if (error) refused.push({ id: u.id, reason: mode === 'delete' ? 'Still referenced by other records. Deactivate it instead.' : 'Update failed' });
      else done.push(u.id);
    }
    await trail(req, mode === 'delete' ? 'admin_test_users_deleted' : 'admin_test_users_deactivated', { count: done.length, ids: done });
    res.json({ success: true, done, refused });
  } catch (error) { console.error('Clean error:', error); res.status(500).json({ success: false, error: 'Failed to clean up test accounts' }); }
};

/** GET /api/admin-console/settings : read-only configuration, no secret values. */
const getSettings = async (req, res) => {
  try {
    const env = process.env;
    const has = (k) => Boolean(env[k]);
    let migrations = [];
    try { migrations = fs.readdirSync(path.join(__dirname, '..', 'migrations')).filter((f) => f.endsWith('.sql')).sort().map((f) => ({ name: f, kb: Math.max(1, Math.round(fs.statSync(path.join(__dirname, '..', 'migrations', f)).size / 1024)) })); } catch (_) { migrations = []; }
    const rl = {}; Object.keys(rateLimits || {}).forEach((k) => { rl[k] = { window_minutes: Math.round((rateLimits[k].windowMs || 0) / 60000), max: rateLimits[k].max }; });
    res.json({
      success: true,
      runtime: { node: process.version, env: env.NODE_ENV || 'development', uptime_seconds: Math.round(process.uptime()), memory_mb: Math.round(process.memoryUsage().rss / 1048576), started_at: new Date(Date.now() - process.uptime() * 1000).toISOString() },
      integrations: [
        { key: 'database', name: 'Database (Supabase)', on: has('SUPABASE_URL') && has('SUPABASE_KEY'), detail: 'Primary data store with row level security' },
        { key: 'ipfs', name: 'IPFS pinning (Pinata)', on: has('PINATA_JWT') || has('PINATA_API_KEY'), detail: 'Evidence storage proof' },
        { key: 'chain', name: 'Blockchain anchoring', on: has('POLYGON_RPC_URL') || has('RPC_URL') || has('BLOCKCHAIN_RPC_URL'), detail: 'Evidence hash anchoring on the test network' },
        { key: 'wallet', name: 'Server wallet', on: has('PRIVATE_KEY') || has('SERVER_WALLET_PRIVATE_KEY'), detail: 'Signs anchoring transactions' },
        { key: 'email', name: 'Email delivery', on: has('SMTP_HOST') || has('EMAILJS_SERVICE_ID') || has('RESEND_API_KEY'), detail: 'Verification and notification mail' },
        { key: 'jwt', name: 'Session signing key', on: has('JWT_SECRET'), detail: 'Signs sign-in tokens' },
      ],
      rate_limits: rl,
      access: { roles: ROLE_ORDER, assignable: adminAssignableRoles, protected_pages: Object.keys(PROTECTED_PAGES).length, session_days: 7 },
      policies: [
        { label: 'Sign-in lockout', value: '5 wrong passwords locks the account for 15 minutes' },
        { label: 'Session length', value: '7 days, revocable by the user or an Administrator' },
        { label: 'Closed case retention', value: '7 years by default, can only be extended' },
        { label: 'Administrator reach', value: 'Metadata and account care. No editing of case or evidence contents' },
        { label: 'Self protection', value: 'An Administrator cannot deactivate, re-role or lock out their own account' },
      ],
      migrations,
      note: 'Secret values are never shown. Only whether each setting is present.',
    });
  } catch (error) { console.error('Settings error:', error); res.status(500).json({ success: false, error: 'Failed to load settings' }); }
};

module.exports = { getOverview, getUsers, getUser, unlockUser, revokeSessions, issueResetLink, getRoles, getActivity, getSecurity, getData, cleanTestUsers, getSettings, safeUser, archiveSummary, healthScore };
