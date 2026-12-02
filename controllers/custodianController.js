const crypto = require('crypto');
const { supabase } = require('../config');
const { resolveIdentity } = require('../middleware/identity');
const { parseRecord } = require('./courtController');

/**
 * Cloud Custodian: the archive keeper.
 *
 * When the Court closes a case, everything finalized for it (evidence items
 * with their hash and blockchain proof, reports, court orders and the custody
 * log) is sealed into one bundle and handed to the Cloud Custodian. No new
 * tables: each archive event is one court_orders row, kept out of the court's
 * own registers by its record type.
 *
 *   ARCHIVE_SEAL       case closed by the Court, manifest + bundle hash
 *   ARCHIVE_CHECK      an integrity re-check of one sealed bundle
 *   ARCHIVE_PULL       a controlled retrieval (who pulled what, and why)
 *   ARCHIVE_RETENTION  hold / release hold / extend retention
 *
 * The sealed manifest is never edited. Checks compare it with the live
 * records, so any later change to an archived item shows up as a mismatch.
 */
const MAX_LOG_ENTRIES = 400;
const DEFAULT_YEARS = 7;
const DAY = 24 * 3600 * 1000;

function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const sha = (v) => crypto.createHash('sha256').update(typeof v === 'string' ? v : stable(v)).digest('hex');

const caseRefs = (c) => [String(c.id), String(c.case_number || c.id)];
const sizeOf = (e) => Number(e.file_size || e.size || 0) || 0;

async function resolveCase(caseId) {
  const n = parseInt(caseId, 10);
  let q = supabase.from('cases').select('*');
  q = !isNaN(n) ? q.eq('id', n) : q.eq('case_number', String(caseId));
  const { data, error } = (await q.maybeSingle()) || {};
  return error || !data ? null : data;
}

/** Everything finalized for a case, as plain facts to seal. */
async function gather(caseRow) {
  const caseKey = String(caseRow.case_number || caseRow.id);
  const evidence = [];
  for (const ref of caseRefs(caseRow)) {
    const { data } = (await supabase.from('evidence').select('*').eq('case_id', ref)) || {};
    (data || []).forEach((e) => { if (!evidence.some((x) => x.id === e.id)) evidence.push(e); });
  }
  const evIds = evidence.map((e) => e.id);
  let reports = [];
  if (evIds.length) {
    const { data } = (await supabase.from('analysis_reports').select('*').in('evidence_id', evIds).neq('status', 'draft')) || {};
    reports = data || [];
  }
  const { data: rows } = (await supabase.from('court_orders').select('*').eq('case_id', caseKey).order('id', { ascending: true }).limit(1000)) || {};
  const orders = (rows || []).map(parseRecord).filter((r) => r.kind === 'order' || r.kind === 'docket' || r.kind === 'hearing' || r.kind === 'outcome' || r.kind === 'exhibit');
  const orderRaw = {}; (rows || []).forEach((r) => { orderRaw[r.id] = r.order_content; });
  let logs = [];
  if (evIds.length) {
    const { data } = (await supabase.from('custody_log').select('*').in('evidence_id', evIds).order('id', { ascending: true }).limit(2000)) || {};
    logs = data || [];
  }
  return { caseKey, evidence, reports, orders, orderRaw, logs };
}

/** Build the sealed manifest from gathered facts. */
function buildManifest(g) {
  const items = [];
  g.evidence.forEach((e) => items.push({
    key: `EVIDENCE:${e.id}`, kind: 'EVIDENCE', id: e.id, title: e.title || e.file_name || e.name || `Evidence ${e.id}`,
    file_type: e.type || e.file_type || null, hash: e.hash || null, ipfs_cid: e.ipfs_cid || e.ipfs_hash || null,
    blockchain_tx_hash: e.blockchain_tx_hash || null, blockchain_verified: Boolean(e.blockchain_verified), size: sizeOf(e),
  }));
  g.reports.forEach((r) => items.push({
    key: `REPORT:${r.id}`, kind: 'REPORT', id: r.id, title: r.title || 'Analyst report', evidence_id: r.evidence_id, hash: r.report_hash || null, size: 0,
  }));
  g.orders.forEach((o) => items.push({
    key: `ORDER:${o.id}`, kind: 'ORDER', id: o.id, title: o.title || o.label, label: o.label, ref_no: o.ref_no, hash: sha(g.orderRaw[o.id] || ''), size: 0,
  }));
  const entries = g.logs.slice(0, MAX_LOG_ENTRIES).map((l) => ({ id: l.id, evidence_id: l.evidence_id, action: l.action, actor: l.actor_name || l.actor || null, at: l.created_at, entry_hash: l.entry_hash || null }));
  const logs = { count: g.logs.length, head_hash: g.logs.length ? (g.logs[g.logs.length - 1].entry_hash || null) : null, digest: sha(g.logs.map((l) => l.entry_hash || l.id)), entries };
  const totals = { items: items.length, evidence: g.evidence.length, reports: g.reports.length, orders: g.orders.length, logs: logs.count, bytes: items.reduce((a, i) => a + (i.size || 0), 0) };
  const core = { items: items.map((i) => ({ key: i.key, hash: i.hash })), logs: { count: logs.count, digest: logs.digest } };
  return { items, logs, totals, bundle_hash: sha(core) };
}

const latestBy = (recs, keyFn) => { const m = new Map(); recs.slice().sort((a, b) => a.id - b.id).forEach((r) => m.set(keyFn(r), r)); return m; };

async function loadArchiveRows(caseKey) {
  let q = supabase.from('court_orders').select('*');
  if (caseKey) q = q.eq('case_id', String(caseKey));
  const { data } = (await q.order('id', { ascending: false }).limit(3000)) || {};
  return (data || []).filter((r) => String(r.order_type || '').startsWith('ARCHIVE_')).map((r) => {
    let c = null; try { c = JSON.parse(r.order_content); } catch (_) { c = null; }
    return { id: r.id, case_id: String(r.case_id), type: String(r.order_type).toUpperCase(), created_at: r.created_at, created_by: r.created_by, c: c || {}, a: (c && c.archive) || {} };
  });
}

async function activeUsers(roles) {
  try {
    const { data } = (await supabase.from('users').select('id, wallet_address, role').in('role', roles)) || {};
    return (data || []).map((u) => u.wallet_address || `user_${u.id}`);
  } catch (_) { return []; }
}
async function notifyRoles(roles, title, message, data) {
  try {
    const { notifyUser } = require('../services/notificationService');
    const to = await activeUsers(roles);
    for (const w of to) await notifyUser(w, title, message, 'archive_update', data || {});
    return to.length;
  } catch (e) { console.error('archive notification failed:', e.message); return 0; }
}
async function logActivity(user, action, details) {
  try { await supabase.from('activity_logs').insert({ user_id: user, action, details: JSON.stringify(details), timestamp: new Date().toISOString() }); } catch (_) { /* never block */ }
}
async function insertRow(caseKey, type, content, by) {
  const { data: row, error } = (await supabase.from('court_orders').insert({ case_id: caseKey, order_type: type, order_content: JSON.stringify(content), created_by: by }).select().single()) || {};
  if (error) throw error;
  return row;
}

function retentionState(seal, rets) {
  let years = seal.a.retention_years || DEFAULT_YEARS; let hold = false; let holdReason = null; const sealedAt = new Date(seal.created_at);
  rets.filter((r) => r.case_id === seal.case_id).sort((a, b) => a.id - b.id).forEach((r) => {
    if (r.a.action === 'HOLD') { hold = true; holdReason = r.c.text || null; }
    else if (r.a.action === 'RELEASE_HOLD') { hold = false; holdReason = null; }
    else if (r.a.action === 'EXTEND' && r.a.years) years = Math.max(years, Number(r.a.years));
  });
  const until = new Date(sealedAt); until.setFullYear(until.getFullYear() + years);
  return { years, hold, hold_reason: holdReason, retain_until: until.toISOString(), days_left: Math.round((until - Date.now()) / DAY) };
}

/**
 * POST /api/court/close-case { caseId, reason, retentionYears }
 * Court only. Seals the finalized case and hands it to the Cloud Custodian.
 */
const closeCase = async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.caseId) return res.status(400).json({ success: false, error: 'caseId is required' });
    const reason = String(b.reason || '').trim();
    if (reason.length < 5) return res.status(400).json({ success: false, error: 'Write the reason for closing the case (at least 5 characters)' });
    if (reason.length > 2000) return res.status(400).json({ success: false, error: 'Reason is too long (max 2000 characters)' });
    const years = b.retentionYears == null || b.retentionYears === '' ? DEFAULT_YEARS : parseInt(b.retentionYears, 10);
    if (!(years >= 1 && years <= 99)) return res.status(400).json({ success: false, error: 'Retention must be between 1 and 99 years' });
    const identity = resolveIdentity(req);
    if (!identity) return res.status(401).json({ success: false, error: 'Authentication required' });
    const caseRow = await resolveCase(b.caseId);
    if (!caseRow) return res.status(404).json({ success: false, error: 'Case not found' });
    const caseKey = String(caseRow.case_number || caseRow.id);
    const existing = (await loadArchiveRows(caseKey)).find((r) => r.type === 'ARCHIVE_SEAL');
    if (existing) return res.status(409).json({ success: false, error: 'This case is already closed and archived' });

    const g = await gather(caseRow);
    if (!g.evidence.length) return res.status(400).json({ success: false, error: 'This case has no evidence to archive' });
    const m = buildManifest(g);
    const retainUntil = new Date(); retainUntil.setFullYear(retainUntil.getFullYear() + years);
    const content = {
      v: 1, title: `Case closed and archived: ${caseRow.title || caseKey}`, text: reason, outcome: 'ARCHIVED',
      archive: { case_title: caseRow.title || 'Untitled', manifest: { items: m.items, logs: m.logs, totals: m.totals }, bundle_hash: m.bundle_hash, retention_years: years, retain_until: retainUntil.toISOString(), closed_by: identity.display },
    };
    const row = await insertRow(caseKey, 'ARCHIVE_SEAL', content, identity.display);
    await logActivity(identity.display, 'court_case_closed', { case_id: caseKey, record_id: row.id, bundle_hash: m.bundle_hash, items: m.totals.items });
    const sent = await notifyRoles(['cloud_custodian'], `Case ${caseKey} sealed into the archive`, `The Court closed case ${caseKey}. ${m.totals.items} items (${m.totals.evidence} evidence, ${m.totals.reports} reports, ${m.totals.orders} court records) and ${m.totals.logs} custody log entries are sealed in the vault.`, { case_id: caseKey, record_id: row.id });
    await notifyRoles(['evidence_manager'], `Case ${caseKey} is now in the archive`, `The Court closed case ${caseKey} and its evidence, reports and logs were sealed into the Cloud Custodian's archive. Requests to retrieve an archived item go through the Cloud Custodian.`, { case_id: caseKey, record_id: row.id });
    res.json({ success: true, archive: { record_id: row.id, case_id: caseKey, bundle_hash: m.bundle_hash, totals: m.totals, retain_until: retainUntil.toISOString(), custodians_notified: sent } });
  } catch (error) {
    console.error('Close case error:', error);
    res.status(500).json({ success: false, error: 'Could not close and archive the case' });
  }
};

/** GET /api/court/close-preview/:caseId : what closing would seal. Writes nothing. */
const closePreview = async (req, res) => {
  try {
    const caseRow = await resolveCase(req.params.caseId);
    if (!caseRow) return res.status(404).json({ success: false, error: 'Case not found' });
    const caseKey = String(caseRow.case_number || caseRow.id);
    const sealed = (await loadArchiveRows(caseKey)).find((r) => r.type === 'ARCHIVE_SEAL');
    const m = buildManifest(await gather(caseRow));
    res.json({ success: true, case: { id: caseRow.id, case_number: caseKey, title: caseRow.title || 'Untitled' }, already_archived: Boolean(sealed), totals: m.totals,
      items: m.items.map((i) => ({ key: i.key, kind: i.kind, title: i.title, hash: i.hash, ipfs_cid: i.ipfs_cid || null, blockchain_tx_hash: i.blockchain_tx_hash || null })), bundle_hash: m.bundle_hash });
  } catch (error) {
    console.error('Close preview error:', error);
    res.status(500).json({ success: false, error: 'Could not prepare the preview' });
  }
};

/** Court: which cases can be closed, and which are already archived. */
const closableCases = async (req, res) => {
  try {
    const { data: cases } = (await supabase.from('cases').select('*').order('id', { ascending: false }).limit(300)) || {};
    const rows = await loadArchiveRows();
    const sealed = new Map(); rows.filter((r) => r.type === 'ARCHIVE_SEAL').forEach((r) => sealed.set(r.case_id, r));
    res.json({ success: true, cases: (cases || []).map((c) => { const k = String(c.case_number || c.id); const s = sealed.get(k); return { id: c.id, case_number: k, title: c.title || 'Untitled', archived: Boolean(s), archived_at: s ? s.created_at : null, bundle_hash: s ? s.a.bundle_hash : null }; }) });
  } catch (error) {
    console.error('Closable cases error:', error);
    res.status(500).json({ success: false, error: 'Could not load cases' });
  }
};

/** Compare a sealed manifest with the live records. Pure read. */
async function compare(seal, deep) {
  const man = seal.a.manifest || { items: [], logs: {} };
  const out = []; let bad = 0;
  const evItems = man.items.filter((i) => i.kind === 'EVIDENCE');
  const repItems = man.items.filter((i) => i.kind === 'REPORT');
  const ordItems = man.items.filter((i) => i.kind === 'ORDER');
  const liveEv = {}; if (evItems.length) { const { data } = (await supabase.from('evidence').select('*').in('id', evItems.map((i) => i.id))) || {}; (data || []).forEach((e) => { liveEv[e.id] = e; }); }
  const liveRep = {}; if (repItems.length) { const { data } = (await supabase.from('analysis_reports').select('*').in('id', repItems.map((i) => i.id))) || {}; (data || []).forEach((r) => { liveRep[r.id] = r; }); }
  const liveOrd = {}; if (ordItems.length) { const { data } = (await supabase.from('court_orders').select('*').in('id', ordItems.map((i) => i.id))) || {}; (data || []).forEach((r) => { liveOrd[r.id] = r; }); }
  let ipfs = null; if (deep) { try { ipfs = require('../services/storage/ipfsStorageService'); if (!ipfs.isConfigured || !ipfs.isConfigured()) ipfs = null; } catch (_) { ipfs = null; } }

  for (const it of man.items) {
    let status = 'MATCH'; let note = null;
    if (it.kind === 'EVIDENCE') {
      const e = liveEv[it.id];
      if (!e) { status = 'MISSING'; note = 'The evidence record is gone from the live system'; }
      else if (it.hash && e.hash !== it.hash) { status = 'MISMATCH'; note = 'The stored hash differs from the sealed hash'; }
      else if (it.blockchain_tx_hash && e.blockchain_tx_hash && e.blockchain_tx_hash !== it.blockchain_tx_hash) { status = 'MISMATCH'; note = 'The blockchain anchor differs from the sealed anchor'; }
      else if (deep && it.ipfs_cid) {
        if (!ipfs) { status = 'UNVERIFIED'; note = 'File storage is not reachable from here, so the file bytes were not re-hashed'; }
        else {
          try { const buf = await ipfs.getFile(it.ipfs_cid); if (sha(buf) === it.hash) { note = 'File bytes re-hashed and match'; } else { status = 'MISMATCH'; note = 'The file bytes no longer match the sealed hash'; } }
          catch (_) { status = 'UNVERIFIED'; note = 'The file could not be fetched for re-hashing'; }
        }
      }
    } else if (it.kind === 'REPORT') {
      const r = liveRep[it.id];
      if (!r) { status = 'MISSING'; note = 'The report is gone from the live system'; }
      else if (it.hash && r.report_hash !== it.hash) { status = 'MISMATCH'; note = 'The report was changed after it was sealed'; }
    } else if (it.kind === 'ORDER') {
      const o = liveOrd[it.id];
      if (!o) { status = 'MISSING'; note = 'The court record is gone'; }
      else if (sha(o.order_content || '') !== it.hash) { status = 'MISMATCH'; note = 'The court record was changed after it was sealed'; }
    }
    if (status === 'MISMATCH' || status === 'MISSING') bad++;
    out.push({ key: it.key, kind: it.kind, id: it.id, title: it.title, status, note });
  }
  const core = { items: man.items.map((i) => ({ key: i.key, hash: i.hash })), logs: { count: (man.logs || {}).count, digest: (man.logs || {}).digest } };
  const bundleOk = sha(core) === seal.a.bundle_hash;
  if (!bundleOk) bad++;
  const unverified = out.filter((x) => x.status === 'UNVERIFIED').length;
  return { result: bad ? 'TAMPERED' : unverified ? 'PARTIAL' : 'INTACT', bundle_ok: bundleOk, items: out, checked: out.length, matched: out.filter((x) => x.status === 'MATCH').length, bad, unverified };
}

/** Run and record one integrity check. Shared by the manual button and the scheduler. */
async function runCheck(seal, by, source, deep) {
  const cmp = await compare(seal, deep);
  const content = { v: 1, title: `Integrity check: ${cmp.result}`, text: `${cmp.matched} of ${cmp.checked} items matched.`, outcome: cmp.result, archive: { result: cmp.result, source, deep: Boolean(deep), bundle_ok: cmp.bundle_ok, matched: cmp.matched, checked: cmp.checked, bad: cmp.bad, unverified: cmp.unverified, items: cmp.items.filter((x) => x.status !== 'MATCH') } };
  const row = await insertRow(seal.case_id, 'ARCHIVE_CHECK', content, by);
  if (cmp.result === 'TAMPERED') {
    await logActivity(by, 'archive_tamper_alert', { case_id: seal.case_id, record_id: row.id, bad: cmp.bad });
    await notifyRoles(['cloud_custodian', 'evidence_manager', 'auditor', 'admin'], `Archive tamper alert: case ${seal.case_id}`, `The integrity check on the sealed archive of case ${seal.case_id} found ${cmp.bad} item(s) that no longer match what the Court sealed. Review the vault now.`, { case_id: seal.case_id, record_id: row.id });
  } else {
    await logActivity(by, 'archive_integrity_check', { case_id: seal.case_id, record_id: row.id, result: cmp.result });
  }
  return { row, cmp };
}

/** POST /api/custodian/verify { caseId, deep } */
const verifyArchive = async (req, res) => {
  try {
    const identity = resolveIdentity(req);
    if (!identity) return res.status(401).json({ success: false, error: 'Authentication required' });
    const rows = await loadArchiveRows(String(req.body.caseId || ''));
    const seal = rows.find((r) => r.type === 'ARCHIVE_SEAL');
    if (!seal) return res.status(404).json({ success: false, error: 'No sealed archive for this case' });
    const { row, cmp } = await runCheck(seal, identity.display, 'manual', Boolean(req.body.deep));
    res.json({ success: true, check: { id: row.id, result: cmp.result, matched: cmp.matched, checked: cmp.checked, bundle_ok: cmp.bundle_ok, items: cmp.items, at: row.created_at } });
  } catch (error) {
    console.error('Archive verify error:', error);
    res.status(500).json({ success: false, error: 'Could not run the integrity check' });
  }
};

/** Scheduler entry: re-check every sealed archive whose last check is older than maxAgeHours. */
async function runDueChecks(maxAgeHours) {
  const rows = await loadArchiveRows();
  const seals = rows.filter((r) => r.type === 'ARCHIVE_SEAL');
  const lastCheck = latestBy(rows.filter((r) => r.type === 'ARCHIVE_CHECK'), (r) => r.case_id);
  const stats = { checked: 0, tampered: 0 };
  for (const s of seals) {
    const lc = lastCheck.get(s.case_id);
    if (lc && Date.now() - new Date(lc.created_at) < (maxAgeHours || 24) * 3600 * 1000) continue;
    try { const { cmp } = await runCheck(s, 'system-scheduler', 'scheduled', true); stats.checked++; if (cmp.result === 'TAMPERED') stats.tampered++; }
    catch (e) { console.error('scheduled archive check failed:', e.message); }
  }
  return stats;
}

/** POST /api/custodian/retrieve { caseId, keys: [item keys] | 'ALL', reason } : read-only copy plus a log row */
const retrieve = async (req, res) => {
  try {
    const b = req.body || {};
    const identity = resolveIdentity(req);
    if (!identity) return res.status(401).json({ success: false, error: 'Authentication required' });
    const reason = String(b.reason || '').trim();
    if (reason.length < 10) return res.status(400).json({ success: false, error: 'Write why this is being retrieved (at least 10 characters)' });
    if (reason.length > 1000) return res.status(400).json({ success: false, error: 'Reason is too long (max 1000 characters)' });
    const requester = String(b.requester || '').trim().slice(0, 120);
    const rows = await loadArchiveRows(String(b.caseId || ''));
    const seal = rows.find((r) => r.type === 'ARCHIVE_SEAL');
    if (!seal) return res.status(404).json({ success: false, error: 'No sealed archive for this case' });
    const items = seal.a.manifest.items;
    let picked;
    if (b.keys === 'ALL') picked = items;
    else {
      const keys = Array.isArray(b.keys) ? b.keys.map(String) : [];
      if (!keys.length) return res.status(400).json({ success: false, error: 'Choose at least one archived item' });
      if (keys.length > 100) return res.status(400).json({ success: false, error: 'Too many items in one retrieval (max 100)' });
      picked = items.filter((i) => keys.includes(i.key));
      if (picked.length !== keys.length) return res.status(404).json({ success: false, error: 'One or more items are not part of this archive' });
    }
    const lastCheck = rows.filter((r) => r.type === 'ARCHIVE_CHECK')[0] || null;
    const content = { v: 1, title: `Retrieval: ${picked.length} item(s)`, text: reason, outcome: 'RETRIEVED', archive: { items: picked.map((i) => i.key), count: picked.length, requester: requester || null, mode: 'READ_ONLY' } };
    const row = await insertRow(seal.case_id, 'ARCHIVE_PULL', content, identity.display);
    await logActivity(identity.display, 'archive_retrieval', { case_id: seal.case_id, record_id: row.id, count: picked.length, requester: requester || null });
    await notifyRoles(['evidence_manager'], `Archive retrieval on case ${seal.case_id}`, `${picked.length} archived item(s) of case ${seal.case_id} were retrieved (read-only) by the Cloud Custodian. Reason: ${reason.slice(0, 140)}`, { case_id: seal.case_id, record_id: row.id });
    res.json({ success: true, mode: 'READ_ONLY', retrieval_id: row.id, items: picked, bundle_hash: seal.a.bundle_hash, last_check: lastCheck ? lastCheck.a.result : null,
      warning: lastCheck && lastCheck.a.result === 'TAMPERED' ? 'The latest integrity check on this archive found a mismatch. Treat these copies with care.' : null });
  } catch (error) {
    console.error('Archive retrieve error:', error);
    res.status(500).json({ success: false, error: 'Could not retrieve from the archive' });
  }
};

/** POST /api/custodian/retention { caseId, action: HOLD|RELEASE_HOLD|EXTEND, years, reason } */
const setRetention = async (req, res) => {
  try {
    const b = req.body || {};
    const identity = resolveIdentity(req);
    if (!identity) return res.status(401).json({ success: false, error: 'Authentication required' });
    const action = String(b.action || '').toUpperCase();
    if (!['HOLD', 'RELEASE_HOLD', 'EXTEND'].includes(action)) return res.status(400).json({ success: false, error: 'Unknown retention action' });
    const reason = String(b.reason || '').trim();
    if (reason.length < 5) return res.status(400).json({ success: false, error: 'Write the reason (at least 5 characters)' });
    const years = action === 'EXTEND' ? parseInt(b.years, 10) : null;
    if (action === 'EXTEND' && !(years >= 1 && years <= 99)) return res.status(400).json({ success: false, error: 'Retention must be between 1 and 99 years' });
    const rows = await loadArchiveRows(String(b.caseId || ''));
    const seal = rows.find((r) => r.type === 'ARCHIVE_SEAL');
    if (!seal) return res.status(404).json({ success: false, error: 'No sealed archive for this case' });
    const ret = retentionState(seal, rows.filter((r) => r.type === 'ARCHIVE_RETENTION'));
    if (action === 'EXTEND' && years <= ret.years) return res.status(400).json({ success: false, error: `Retention can only be extended, never shortened (now ${ret.years} years)` });
    if (action === 'HOLD' && ret.hold) return res.status(409).json({ success: false, error: 'This archive is already on hold' });
    if (action === 'RELEASE_HOLD' && !ret.hold) return res.status(409).json({ success: false, error: 'This archive is not on hold' });
    const row = await insertRow(seal.case_id, 'ARCHIVE_RETENTION', { v: 1, title: `Retention: ${action.toLowerCase().replace('_', ' ')}`, text: reason, outcome: action, archive: { action, years } }, identity.display);
    await logActivity(identity.display, 'archive_retention_' + action.toLowerCase(), { case_id: seal.case_id, record_id: row.id, years });
    res.json({ success: true, record_id: row.id });
  } catch (error) {
    console.error('Archive retention error:', error);
    res.status(500).json({ success: false, error: 'Could not update retention' });
  }
};

const dayKey = (d) => new Date(d).toISOString().slice(0, 10);

/** GET /api/custodian/overview : everything the Custodian pages draw from */
const getOverview = async (req, res) => {
  try {
    const rows = await loadArchiveRows();
    const seals = rows.filter((r) => r.type === 'ARCHIVE_SEAL').sort((a, b) => b.id - a.id);
    const checks = rows.filter((r) => r.type === 'ARCHIVE_CHECK');
    const pulls = rows.filter((r) => r.type === 'ARCHIVE_PULL');
    const rets = rows.filter((r) => r.type === 'ARCHIVE_RETENTION');
    const lastCheck = latestBy(checks, (r) => r.case_id);
    const pullCount = {}; pulls.forEach((p) => { pullCount[p.case_id] = (pullCount[p.case_id] || 0) + 1; });

    const archives = seals.map((s) => {
      const t = s.a.manifest.totals; const lc = lastCheck.get(s.case_id); const ret = retentionState(s, rets);
      return { case_id: s.case_id, title: s.a.case_title, sealed_at: s.created_at, closed_by: s.a.closed_by, reason: s.c.text, bundle_hash: s.a.bundle_hash, totals: t,
        status: lc ? lc.a.result : 'UNCHECKED', last_check_at: lc ? lc.created_at : null, pulls: pullCount[s.case_id] || 0, retention: ret, record_id: s.id };
    });

    // cases the Court has disposed of (final order or judgment) but not yet closed
    const { data: orderRows } = (await supabase.from('court_orders').select('*').in('order_type', ['FINAL_ORDER', 'JUDGMENT']).order('id', { ascending: false }).limit(500)) || {};
    const sealedKeys = new Set(archives.map((a) => a.case_id));
    const waiting = []; const seenW = new Set();
    (orderRows || []).forEach((r) => { const k = String(r.case_id); if (!sealedKeys.has(k) && !seenW.has(k)) { seenW.add(k); waiting.push({ case_id: k, title: parseRecord(r).title, at: r.created_at }); } });

    const days = []; for (let i = 29; i >= 0; i--) days.push(dayKey(Date.now() - i * DAY));
    const series = (list) => days.map((d) => list.filter((r) => dayKey(r.created_at) === d).length);
    const byType = {}; let bytes = 0; let pinned = 0; let anchored = 0; let evCount = 0;
    seals.forEach((s) => s.a.manifest.items.forEach((i) => {
      if (i.kind === 'EVIDENCE') { evCount++; byType[i.file_type || 'other'] = (byType[i.file_type || 'other'] || 0) + 1; if (i.ipfs_cid) pinned++; if (i.blockchain_tx_hash || i.blockchain_verified) anchored++; }
      bytes += i.size || 0;
    }));
    const statusCount = { INTACT: 0, PARTIAL: 0, TAMPERED: 0, UNCHECKED: 0 }; archives.forEach((a) => { statusCount[a.status] = (statusCount[a.status] || 0) + 1; });
    const checked = archives.length - statusCount.UNCHECKED;
    const health = archives.length ? Math.round(((statusCount.INTACT + statusCount.PARTIAL * 0.5) / archives.length) * 100) : 100;
    const monthAgo = Date.now() - 30 * DAY;

    const feed = rows.filter((r) => r.type !== 'ARCHIVE_RETENTION' || true).slice(0, 14).map((r) => ({ id: r.id, type: r.type, case_id: r.case_id, at: r.created_at, by: r.created_by,
      title: r.c.title, detail: r.type === 'ARCHIVE_PULL' ? r.c.text : r.type === 'ARCHIVE_CHECK' ? r.c.text : r.type === 'ARCHIVE_SEAL' ? r.c.text : r.c.text, outcome: r.c.outcome }));
    const pullLog = pulls.sort((a, b) => b.id - a.id).slice(0, 100).map((p) => ({ id: p.id, case_id: p.case_id, at: p.created_at, by: p.created_by, reason: p.c.text, count: p.a.count, requester: p.a.requester, mode: p.a.mode, keys: p.a.items }));
    const checkLog = checks.sort((a, b) => b.id - a.id).slice(0, 100).map((c) => ({ id: c.id, case_id: c.case_id, at: c.created_at, by: c.created_by, result: c.a.result, source: c.a.source, deep: c.a.deep, matched: c.a.matched, checked: c.a.checked, bad: c.a.bad, unverified: c.a.unverified, problems: c.a.items || [] }));
    const alerts = checkLog.filter((c) => c.result === 'TAMPERED').slice(0, 10);
    const nextRun = new Date(); nextRun.setUTCHours(3, 17, 0, 0); if (nextRun < new Date()) nextRun.setUTCDate(nextRun.getUTCDate() + 1);

    res.json({
      success: true, generated_at: new Date().toISOString(), archives, waiting,
      totals: { archives: archives.length, items: archives.reduce((a, x) => a + x.totals.items, 0), evidence: evCount, reports: archives.reduce((a, x) => a + x.totals.reports, 0), logs: archives.reduce((a, x) => a + x.totals.logs, 0), bytes, pinned, anchored,
        pulls30: pulls.filter((p) => new Date(p.created_at) > monthAgo).length, checks30: checks.filter((p) => new Date(p.created_at) > monthAgo).length, holds: archives.filter((a) => a.retention.hold).length, tampered: statusCount.TAMPERED, checked },
      status: statusCount, health, by_type: byType, storage: archives.map((a) => ({ case_id: a.case_id, title: a.title, items: a.totals.items, bytes: a.totals.bytes })),
      series: { days, sealed: series(seals), pulled: series(pulls), checked: series(checks) }, feed, pulls: pullLog, checks: checkLog, alerts, schedule: { cron: 'Every night at 03:17 UTC', next_run: nextRun.toISOString() },
    });
  } catch (error) {
    console.error('Custodian overview error:', error);
    res.status(500).json({ success: false, error: 'Could not load the archive' });
  }
};

/** GET /api/custodian/archive/:caseId : one sealed bundle with its history */
const getArchive = async (req, res) => {
  try {
    const rows = await loadArchiveRows(String(req.params.caseId || ''));
    const seal = rows.find((r) => r.type === 'ARCHIVE_SEAL');
    if (!seal) return res.status(404).json({ success: false, error: 'No sealed archive for this case' });
    const checks = rows.filter((r) => r.type === 'ARCHIVE_CHECK').slice(0, 20).map((c) => ({ id: c.id, at: c.created_at, by: c.created_by, result: c.a.result, source: c.a.source, deep: c.a.deep, matched: c.a.matched, checked: c.a.checked, problems: c.a.items || [] }));
    const pulls = rows.filter((r) => r.type === 'ARCHIVE_PULL').slice(0, 30).map((p) => ({ id: p.id, at: p.created_at, by: p.created_by, reason: p.c.text, count: p.a.count, requester: p.a.requester }));
    const retention = retentionState(seal, rows.filter((r) => r.type === 'ARCHIVE_RETENTION'));
    const latest = checks[0] || null;
    const bad = {}; if (latest) (latest.problems || []).forEach((p) => { bad[p.key] = p; });
    const man = seal.a.manifest;
    res.json({ success: true, archive: { case_id: seal.case_id, title: seal.a.case_title, sealed_at: seal.created_at, closed_by: seal.a.closed_by, reason: seal.c.text, bundle_hash: seal.a.bundle_hash, totals: man.totals,
      items: man.items.map((i) => Object.assign({}, i, { check: bad[i.key] ? bad[i.key].status : (latest ? 'MATCH' : 'UNCHECKED') })), logs: man.logs, status: latest ? latest.result : 'UNCHECKED', retention, checks, pulls } });
  } catch (error) {
    console.error('Archive detail error:', error);
    res.status(500).json({ success: false, error: 'Could not open the archive' });
  }
};

module.exports = { closePreview, closeCase, closableCases, verifyArchive, retrieve, setRetention, getOverview, getArchive, runDueChecks, buildManifest, gather, sha };
