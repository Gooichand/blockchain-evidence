const crypto = require('crypto');
const { supabase } = require('../config');
const { custodyPayload } = require('./custodyController');
const { resolveIdentity } = require('../middleware/identity');

/**
 * Auditor oversight. Read-only analysis of everything every role has done:
 * activity_logs, custody_log (hash chain), evidence, transfers, analysis
 * reports and legal opinions. The only write is issuing an audit report,
 * stored as an activity_logs entry (no schema change).
 */

const ROLE_LABELS = {
  investigator: 'Investigator',
  evidence_manager: 'Evidence Manager',
  forensic_analyst: 'Forensic Analyst',
  legal_professional: 'Legal Professional',
  court_official: 'Court Official',
  auditor: 'Auditor',
  cloud_custodian: 'Cloud Custodian',
  admin: 'Administrator',
  public_viewer: 'Public Viewer',
};
const AUDITED_ROLES = ['investigator', 'evidence_manager', 'forensic_analyst', 'legal_professional', 'court_official', 'auditor', 'cloud_custodian', 'admin'];

const CATEGORY_RULES = [
  ['Sign-in and security', /login|logout|password|session|email_verified|registration|2fa|locked|denied/i],
  ['Audit', /^audit_/i],
  ['Handover', /transfer/i],
  ['Analysis', /analysis|report_generated/i],
  ['Legal', /legal|court|opinion/i],
  ['Cases', /case_|member_|comment|note_/i],
  ['Administration', /admin_|user_created|profile_|retention|role_/i],
  ['Evidence', /upload|evidence|viewed|download|hash|verif|soft_delete|archive|comparison/i],
];
function categoryOf(action) {
  const a = String(action || '');
  for (const [name, re] of CATEGORY_RULES) if (re.test(a)) return name;
  return 'Other';
}

const IST_OFFSET_MIN = 330;
function istParts(ts) {
  const d = new Date(new Date(ts).getTime() + IST_OFFSET_MIN * 60000);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours(), dow: d.getUTCDay() };
}

async function fetchAll(build, max = 5000) {
  const out = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function buildUserIndex(users) {
  const byKey = {};
  (users || []).forEach((u) => {
    const info = { id: u.id, name: u.full_name || u.email || `User ${u.id}`, role: u.role, active: u.is_active !== false, wallet: u.wallet_address || null };
    byKey[String(u.id)] = info;
    byKey[`user_${u.id}`] = info;
    byKey[`user-${u.id}`] = info;
    if (u.wallet_address) byKey[u.wallet_address] = info;
    if (u.email) byKey[u.email] = info;
  });
  return byKey;
}
function who(idx, ref) {
  const info = idx[String(ref)];
  if (info) return info;
  return { id: null, name: ref ? String(ref).slice(0, 14) : 'System', role: 'system', active: true, wallet: null };
}
function parseDetails(d) {
  if (!d) return {};
  if (typeof d === 'object') return d;
  try { const j = JSON.parse(d); return j && typeof j === 'object' ? j : { note: String(d) }; } catch (_) { return { note: String(d).slice(0, 200) }; }
}

async function loadUsers() {
  const { data, error } = await supabase.from('users').select('id, wallet_address, email, full_name, role, is_active');
  if (error) throw error;
  return data || [];
}

function normaliseLog(row, idx) {
  const u = who(idx, row.user_id);
  const det = parseDetails(row.details);
  return {
    id: `log-${row.id}`,
    ts: row.timestamp,
    actor: u.name,
    role: u.role,
    action: row.action,
    category: categoryOf(row.action),
    result: row.result || 'success',
    ip: row.ip_address || null,
    evidence_id: det.evidence_id || null,
    case_id: det.case_id || null,
    detail: det.opinion_action || det.reason || det.note || det.auth_type || null,
    source: 'activity',
  };
}
function normaliseCustody(row) {
  return {
    id: `cus-${row.id}`,
    ts: row.created_at,
    actor: row.actor_name || row.actor || 'Unknown',
    role: row.actor_role || 'system',
    action: row.action,
    category: 'Custody chain',
    result: 'success',
    ip: row.ip_address || null,
    evidence_id: row.evidence_id,
    case_id: row.case_id,
    detail: `entry ${String(row.entry_hash || '').slice(0, 10)}`,
    source: 'custody',
  };
}

/** GET /api/auditor/events */
const listEvents = async (req, res) => {
  try {
    const q = req.query;
    const users = await loadUsers();
    const idx = buildUserIndex(users);
    const days = Math.min(parseInt(q.days, 10) || 90, 365);
    const since = q.from ? new Date(q.from) : new Date(Date.now() - days * 86400000);
    const until = q.to ? new Date(new Date(q.to).getTime() + 86400000) : null;

    const logs = await fetchAll(() => {
      let b = supabase.from('activity_logs').select('id, user_id, action, result, ip_address, details, timestamp').gte('timestamp', since.toISOString()).order('timestamp', { ascending: false });
      if (until) b = b.lte('timestamp', until.toISOString());
      return b;
    }, 4000);
    const custody = await fetchAll(() => {
      let b = supabase.from('custody_log').select('id, evidence_id, case_id, action, actor, actor_name, actor_role, ip_address, entry_hash, created_at').gte('created_at', since.toISOString()).order('created_at', { ascending: false });
      if (until) b = b.lte('created_at', until.toISOString());
      return b;
    }, 3000).catch(() => []);

    let events = logs.map((r) => normaliseLog(r, idx)).concat(custody.map(normaliseCustody));
    events.sort((a, b) => new Date(b.ts) - new Date(a.ts));

    const facets = { roles: {}, categories: {}, results: {} };
    events.forEach((e) => {
      facets.roles[e.role] = (facets.roles[e.role] || 0) + 1;
      facets.categories[e.category] = (facets.categories[e.category] || 0) + 1;
      facets.results[e.result] = (facets.results[e.result] || 0) + 1;
    });

    const text = String(q.q || '').trim().toLowerCase().slice(0, 100);
    events = events.filter((e) => {
      if (q.role && e.role !== q.role) return false;
      if (q.category && e.category !== q.category) return false;
      if (q.result && e.result !== q.result) return false;
      if (q.evidence_id && String(e.evidence_id) !== String(q.evidence_id)) return false;
      if (text && !(`${e.actor} ${e.action} ${e.detail || ''} ${e.evidence_id || ''} ${e.case_id || ''}`.toLowerCase().includes(text))) return false;
      return true;
    });
    const total = events.length;
    const limit = Math.min(parseInt(q.limit, 10) || 100, 1000);
    const offset = Math.max(parseInt(q.offset, 10) || 0, 0);
    res.json({ success: true, total, facets, events: events.slice(offset, offset + limit), generated_at: new Date().toISOString() });
  } catch (e) {
    console.error('Auditor events error:', e);
    res.status(500).json({ success: false, error: 'Failed to load audit events' });
  }
};

function verifyChains(entries) {
  const byEv = {};
  entries.forEach((e) => { (byEv[e.evidence_id] = byEv[e.evidence_id] || []).push(e); });
  const result = {};
  Object.keys(byEv).forEach((evId) => {
    const list = byEv[evId].sort((a, b) => a.id - b.id);
    let prev = null; let broken = null;
    for (const en of list) {
      if (en.prev_hash !== prev) { broken = en.id; break; }
      const re = crypto.createHash('sha256').update(custodyPayload({
        evidenceId: en.evidence_id, caseId: en.case_id, action: en.action, actor: en.actor, details: en.details, prevHash: en.prev_hash,
      })).digest('hex');
      if (re !== en.entry_hash) { broken = en.id; break; }
      prev = en.entry_hash;
    }
    result[evId] = { entries: list.length, valid: broken === null, broken_at: broken, last: list[list.length - 1].created_at };
  });
  return result;
}

/** GET /api/auditor/overview */
const getOverview = async (req, res) => {
  try {
    const now = Date.now();
    const users = await loadUsers();
    const idx = buildUserIndex(users);
    const since30 = new Date(now - 30 * 86400000);

    const [logs, custody, evidence, transfers, opinions, reports, alerts] = await Promise.all([
      fetchAll(() => supabase.from('activity_logs').select('id, user_id, action, result, ip_address, details, timestamp').gte('timestamp', since30.toISOString()).order('timestamp', { ascending: false }), 5000),
      fetchAll(() => supabase.from('custody_log').select('id, evidence_id, case_id, action, actor, actor_name, actor_role, details, prev_hash, entry_hash, created_at').order('id', { ascending: true }), 5000).catch(() => []),
      fetchAll(() => supabase.from('evidence').select('id, case_id, title, type, hash, submitted_by, timestamp, status, ipfs_cid, blockchain_tx_hash, blockchain_verified').order('id', { ascending: false }), 3000),
      fetchAll(() => supabase.from('evidence_transfers').select('id, evidence_id, from_user, from_name, to_user, to_name, status, created_at, responded_at').order('id', { ascending: false }), 3000).catch(() => []),
      fetchAll(() => supabase.from('legal_opinions').select('id, evidence_id, action, created_by, created_at').order('id', { ascending: false }), 2000).catch(() => []),
      fetchAll(() => supabase.from('analysis_reports').select('id, evidence_id, status, report_hash, analyst_wallet, created_at, submitted_at').order('id', { ascending: false }), 2000).catch(() => []),
      fetchAll(() => supabase.from('integrity_alerts').select('id, evidence_id, detected_at, acknowledged').order('id', { ascending: false }), 500).catch(() => []),
    ]);

    // ---- activity analysis
    const events = logs.map((r) => normaliseLog(r, idx));
    const days = [];
    for (let i = 29; i >= 0; i--) days.push(istParts(now - i * 86400000).day);
    const dayIndex = {}; days.forEach((d, i) => { dayIndex[d] = i; });
    const zeros = () => days.map(() => 0);
    const seriesTotal = zeros(); const seriesFail = zeros();
    const seriesByRole = {}; AUDITED_ROLES.forEach((r) => { seriesByRole[r] = zeros(); });
    const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0));
    const categories = {}; const results = { success: 0, failure: 0, denied: 0 };
    const roleStats = {}; AUDITED_ROLES.forEach((r) => { roleStats[r] = { role: r, label: ROLE_LABELS[r], users: 0, events: 0, failed: 0, last_active: null, actions: {}, categories: {}, actors: {} }; });
    users.forEach((u) => { if (roleStats[u.role]) roleStats[u.role].users += 1; });
    const failByUser24 = {}; const offHours = {};

    events.forEach((e) => {
      const p = istParts(e.ts);
      const di = dayIndex[p.day];
      if (di !== undefined) {
        seriesTotal[di] += 1;
        if (seriesByRole[e.role]) seriesByRole[e.role][di] += 1;
        if (e.result !== 'success') seriesFail[di] += 1;
      }
      heatmap[p.dow][p.hour] += 1;
      categories[e.category] = (categories[e.category] || 0) + 1;
      results[e.result] = (results[e.result] || 0) + 1;
      const rs = roleStats[e.role];
      if (rs) {
        rs.events += 1;
        if (e.result !== 'success') rs.failed += 1;
        if (!rs.last_active || new Date(e.ts) > new Date(rs.last_active)) rs.last_active = e.ts;
        rs.actions[e.action] = (rs.actions[e.action] || 0) + 1;
        rs.categories[e.category] = (rs.categories[e.category] || 0) + 1;
        rs.actors[e.actor] = (rs.actors[e.actor] || 0) + 1;
      }
      if (e.result !== 'success' && now - new Date(e.ts) < 86400000) failByUser24[e.actor] = (failByUser24[e.actor] || 0) + 1;
      if ((p.hour >= 22 || p.hour < 6) && e.category !== 'Sign-in and security') offHours[e.actor] = (offHours[e.actor] || 0) + 1;
    });
    const roles = AUDITED_ROLES.map((r) => {
      const s = roleStats[r];
      const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
      return { role: r, label: s.label, users: s.users, events: s.events, failed: s.failed, last_active: s.last_active,
        top_actions: top(s.actions, 5), categories: top(s.categories, 8), top_actors: top(s.actors, 3), series: seriesByRole[r] };
    });

    // ---- custody chains
    const chains = verifyChains(custody);
    const chainIds = Object.keys(chains);
    const brokenChains = chainIds.filter((k) => !chains[k].valid);

    // ---- evidence ledger
    const evRows = evidence.map((e) => {
      const c = chains[e.id];
      return {
        id: e.id, title: e.title, case_id: e.case_id, type: e.type, status: e.status,
        hash: e.hash || null, tx: e.blockchain_tx_hash || null, cid: e.ipfs_cid || null,
        chain_verified: !!e.blockchain_verified,
        submitted_by: who(idx, e.submitted_by).name, submitted_ref: e.submitted_by, timestamp: e.timestamp,
        chain: c ? (c.valid ? 'valid' : 'broken') : 'none', chain_entries: c ? c.entries : 0, chain_broken_at: c ? c.broken_at : null,
      };
    });

    // ---- handovers
    const tstat = { pending: 0, accepted: 0, declined: 0, cancelled: 0 };
    const respHours = []; const aging = [];
    transfers.forEach((t) => {
      tstat[t.status] = (tstat[t.status] || 0) + 1;
      if (t.responded_at && t.status === 'accepted') respHours.push((new Date(t.responded_at) - new Date(t.created_at)) / 3600000);
      if (t.status === 'pending') {
        const h = (now - new Date(t.created_at)) / 3600000;
        if (h > 48) aging.push({ id: t.id, evidence_id: t.evidence_id, from: t.from_name || t.from_user, to: t.to_name || t.to_user, hours: Math.round(h) });
      }
    });
    const avgResp = respHours.length ? respHours.reduce((a, b) => a + b, 0) / respHours.length : null;

    // ---- segregation of duties: same person uploaded and issued the legal opinion on that item
    const evById = {}; evidence.forEach((e) => { evById[e.id] = e; });
    const sod = [];
    opinions.forEach((o) => {
      const e = evById[o.evidence_id];
      if (!e) return;
      const a = who(idx, e.submitted_by); const b = who(idx, o.created_by);
      if (a.id && b.id && a.id === b.id) sod.push({ evidence_id: e.id, person: a.name });
    });

    // ---- controls
    const n = evidence.length;
    const cnt = (f) => evidence.filter(f).length;
    const openAlerts = alerts.filter((a) => !a.acknowledged).length;
    const failUsers = Object.entries(failByUser24).filter(([, c]) => c >= 5);
    const inactiveActive = events.filter((e) => { const u = Object.values(idx).find((x) => x.name === e.actor); return u && u.active === false; }).length;
    const pct = (ok, total) => (!total || ok >= total ? 100 : Math.min(99, Math.round((ok / total) * 100)));
    const ctl = (id, title, why, ok, total, severity) => ({ id, title, why, ok, total, pct: pct(ok, total), status: pct(ok, total) === 100 ? 'pass' : (pct(ok, total) >= 80 ? 'warn' : 'fail'), severity });
    const controls = [
      ctl('C1', 'Every evidence item has a recorded SHA-256 hash', 'The hash is the baseline every later check compares against.', cnt((e) => !!e.hash), n, 'high'),
      ctl('C2', 'Every evidence item is anchored on the blockchain', 'An anchored hash proves the record existed unchanged at that time.', cnt((e) => !!e.blockchain_tx_hash), n, 'high'),
      ctl('C3', 'Every evidence item is pinned to IPFS', 'Content-addressed storage lets anyone re-check the file.', cnt((e) => !!e.ipfs_cid), n, 'medium'),
      ctl('C4', 'Every evidence item has a chain of custody', 'Custody must be unbroken from intake to now.', cnt((e) => chains[e.id]), n, 'high'),
      ctl('C5', 'Every custody chain verifies cryptographically', 'Each entry must hash to the entry that follows it.', chainIds.length - brokenChains.length, chainIds.length, 'critical'),
      ctl('C6', 'No open integrity alerts', 'Open alerts mean a stored file no longer matches its hash.', alerts.length ? alerts.length - openAlerts : 1, alerts.length || 1, 'critical'),
      ctl('C7', 'Handovers answered within 48 hours', 'Evidence waiting for a recipient is evidence nobody is accountable for.', tstat.pending - aging.length + tstat.accepted + tstat.declined + tstat.cancelled, transfers.length, 'medium'),
      ctl('C8', 'Segregation of duties on legal opinions', 'The person who submits evidence should not also issue the legal opinion on it.', opinions.length - sod.length, opinions.length, 'high'),
      ctl('C9', 'No account with repeated failed access in 24 hours', 'Five or more failures or denials in a day can mean probing.', Math.max(Object.keys(failByUser24).length - failUsers.length, 0) + 0, Math.max(Object.keys(failByUser24).length, 0), 'medium'),
      ctl('C10', 'No activity from deactivated accounts', 'Disabled accounts must not appear in the trail.', events.length - inactiveActive, events.length, 'high'),
    ];
    const weight = { critical: 4, high: 3, medium: 2 };
    const wsum = controls.reduce((a, c) => a + weight[c.severity], 0);
    const score = Math.round(controls.reduce((a, c) => a + c.pct * weight[c.severity], 0) / wsum);

    // ---- anomalies
    const anomalies = [];
    brokenChains.forEach((k) => anomalies.push({ severity: 'critical', title: `Custody chain broken on evidence #${k}`, detail: `The hash chain stops matching at entry ${chains[k].broken_at}. Treat the history after that entry as unverified.`, evidence_id: Number(k) }));
    alerts.filter((a) => !a.acknowledged).forEach((a) => anomalies.push({ severity: 'critical', title: `Integrity alert open on evidence #${a.evidence_id}`, detail: 'A re-check found the stored file no longer matches its intake hash.', evidence_id: a.evidence_id }));
    failUsers.forEach(([name, c]) => anomalies.push({ severity: 'high', title: `${name}: ${c} failed or denied actions in 24 hours`, detail: 'Review the sign-in and denied events for this account.', actor: name }));
    sod.slice(0, 5).forEach((s) => anomalies.push({ severity: 'high', title: `${s.person} submitted and gave the legal opinion on evidence #${s.evidence_id}`, detail: 'Duties should be split between two people.', evidence_id: s.evidence_id }));
    aging.slice(0, 5).forEach((a) => anomalies.push({ severity: 'medium', title: `Handover #${a.id} waiting ${a.hours} hours`, detail: `${a.from} to ${a.to} on evidence #${a.evidence_id}.`, evidence_id: a.evidence_id }));
    Object.entries(offHours).filter(([, c]) => c >= 5).slice(0, 4).forEach(([name, c]) => anomalies.push({ severity: 'low', title: `${name}: ${c} actions between 10pm and 6am IST`, detail: 'Outside normal hours. Confirm this was expected.', actor: name }));
    const rank = { critical: 0, high: 1, medium: 2, low: 3 };
    anomalies.sort((a, b) => rank[a.severity] - rank[b.severity]);

    // ---- funnel and recent reports
    const lastOpinion = opinions.length ? opinions[0].created_at : null;
    const issued = events.filter((e) => e.action === 'audit_report_issued').slice(0, 10).map((e) => {
      const row = logs.find((l) => `log-${l.id}` === e.id);
      return { id: e.id, ts: e.ts, actor: e.actor, ...parseDetails(row && row.details) };
    });

    res.json({
      success: true,
      generated_at: new Date(now).toISOString(),
      window_days: 30,
      totals: { events: events.length, users: users.length, evidence: n, transfers: transfers.length, opinions: opinions.length, analysis_reports: reports.length, custody_entries: custody.length },
      score, controls, anomalies,
      series: { days, total: seriesTotal, failed: seriesFail },
      roles, heatmap, categories: Object.entries(categories).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })), results,
      custody: { chains: chainIds.length, valid: chainIds.length - brokenChains.length, broken: brokenChains.map(Number), entries: custody.length },
      evidence: evRows,
      handovers: { ...tstat, avg_response_hours: avgResp === null ? null : Math.round(avgResp * 10) / 10, aging },
      funnel: [
        { label: 'Evidence submitted', value: n },
        { label: 'Handed over', value: new Set(transfers.map((t) => t.evidence_id)).size },
        { label: 'Accepted', value: new Set(transfers.filter((t) => t.status === 'accepted').map((t) => t.evidence_id)).size },
        { label: 'Analysed', value: new Set(reports.filter((r) => r.status !== 'draft').map((r) => r.evidence_id)).size },
        { label: 'Legal opinion', value: new Set(opinions.map((o) => o.evidence_id)).size },
      ],
      opinions: { total: opinions.length, last: lastOpinion },
      issued_reports: issued,
    });
  } catch (e) {
    console.error('Auditor overview error:', e);
    res.status(500).json({ success: false, error: 'Failed to build audit overview' });
  }
};

/** POST /api/auditor/report - record that the auditor issued an audit report. */
const issueAuditReport = async (req, res) => {
  try {
    const { title, summary, score, findings } = req.body || {};
    if (!title || typeof title !== 'string' || title.length > 200) return res.status(400).json({ success: false, error: 'A report title is required (max 200 characters)' });
    if (summary && (typeof summary !== 'string' || summary.length > 10000)) return res.status(400).json({ success: false, error: 'Summary is too long' });
    const identity = resolveIdentity(req);
    if (!identity) return res.status(401).json({ success: false, error: 'Authentication required' });
    const details = {
      title, summary: summary || '', score: Number.isFinite(Number(score)) ? Number(score) : null,
      findings: Array.isArray(findings) ? findings.slice(0, 50).map((f) => String(f).slice(0, 300)) : [],
    };
    const { error } = (await supabase.from('activity_logs').insert({
      user_id: identity.display, action: 'audit_report_issued', result: 'success',
      details: JSON.stringify(details), timestamp: new Date().toISOString(),
    })) || {};
    if (error) throw error;
    res.json({ success: true });
  } catch (e) {
    console.error('Issue audit report error:', e);
    res.status(500).json({ success: false, error: 'Failed to record audit report' });
  }
};

module.exports = { getOverview, listEvents, issueAuditReport, categoryOf };
