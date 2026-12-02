const crypto = require('crypto');

jest.mock('../config', () => {
  const tables = {};
  const builder = (name) => {
    let rows = (tables[name] || []).slice();
    let from = 0;
    let to = null;
    const b = {
      select() { return b; },
      order(col, o) { const asc = !o || o.ascending !== false; rows.sort((x, y) => (x[col] > y[col] ? 1 : x[col] < y[col] ? -1 : 0) * (asc ? 1 : -1)); return b; },
      gte(c, v) { rows = rows.filter((r) => r[c] >= v); return b; },
      lte(c, v) { rows = rows.filter((r) => r[c] <= v); return b; },
      range(f, t) { from = f; to = t; return b; },
      limit(n) { to = n - 1; return b; },
      then(res, rej) { return Promise.resolve({ data: rows.slice(from, to === null ? undefined : to + 1), error: null }).then(res, rej); },
    };
    return b;
  };
  return { supabase: { from: builder }, __tables: tables };
});

const { __tables } = require('../config');
const { getOverview, listEvents, categoryOf } = require('../controllers/auditorController');

function canonical(o) {
  if (o === null || typeof o !== 'object') return JSON.stringify(o);
  if (Array.isArray(o)) return '[' + o.map(canonical).join(',') + ']';
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
}
function entry(id, evidenceId, action, prev, tamper) {
  const e = { id, evidence_id: evidenceId, case_id: 1, action, actor: 'user_1', actor_name: 'Fake Person', actor_role: 'investigator', details: {}, prev_hash: prev, created_at: new Date().toISOString() };
  e.entry_hash = tamper ? 'f'.repeat(64) : crypto.createHash('sha256').update(canonical({ action, actor: 'user_1', case_id: 1, details: {}, evidence_id: evidenceId, prev_hash: prev })).digest('hex');
  return e;
}
const call = (fn, query) => new Promise((resolve) => fn({ query: query || {}, body: {} }, { json: resolve, status: () => ({ json: resolve }) }));
const now = new Date().toISOString();

beforeEach(() => {
  const good1 = entry(1, 1, 'uploaded', null, false);
  const good2 = entry(2, 1, 'hash_verified', good1.entry_hash, false);
  const bad1 = entry(3, 2, 'uploaded', null, false);
  const bad2 = entry(4, 2, 'transfer_initiated', bad1.entry_hash, true);
  Object.assign(__tables, {
    users: [
      { id: 1, full_name: 'Fake Person', role: 'investigator', is_active: true },
      { id: 2, full_name: 'Fake Lawyer', role: 'legal_professional', is_active: true },
    ],
    evidence: [
      { id: 1, case_id: '1', title: 'A', type: 'image', hash: 'h1', submitted_by: 'user_1', timestamp: now, blockchain_tx_hash: '0x1', ipfs_cid: 'c1', blockchain_verified: true },
      { id: 2, case_id: '1', title: 'B', type: 'image', hash: 'h2', submitted_by: 'user_1', timestamp: now, blockchain_tx_hash: null, ipfs_cid: null, blockchain_verified: false },
    ],
    custody_log: [good1, good2, bad1, bad2],
    activity_logs: [
      { id: 1, user_id: 'user-1', action: 'uploaded', result: 'success', details: '{"evidence_id":1}', timestamp: now },
      { id: 2, user_id: 'user-2', action: 'legal_opinion_issued', result: 'success', details: '{"evidence_id":1}', timestamp: now },
      { id: 3, user_id: 'user-1', action: 'email_login_failed', result: 'failure', details: null, timestamp: now },
    ],
    evidence_transfers: [], legal_opinions: [], analysis_reports: [], integrity_alerts: [],
  });
});

describe('auditor controller', () => {
  test('categoryOf groups actions', () => {
    expect(categoryOf('email_login')).toBe('Sign-in and security');
    expect(categoryOf('transfer_initiated')).toBe('Handover');
    expect(categoryOf('legal_opinion_issued')).toBe('Legal');
    expect(categoryOf('audit_report_issued')).toBe('Audit');
  });

  test('overview detects a tampered custody chain and missing anchors', async () => {
    const out = await call(getOverview);
    expect(out.success).toBe(true);
    expect(out.custody.chains).toBe(2);
    expect(out.custody.broken).toEqual([2]);
    const c5 = out.controls.find((c) => c.id === 'C5');
    expect(c5.status).not.toBe('pass');
    expect(out.controls.find((c) => c.id === 'C2').ok).toBe(1);
    expect(out.anomalies[0].severity).toBe('critical');
    expect(out.evidence.find((e) => e.id === 2).chain).toBe('broken');
    expect(out.evidence.find((e) => e.id === 1).chain).toBe('valid');
    expect(out.score).toBeGreaterThan(0);
    expect(out.score).toBeLessThan(100);
  });

  test('overview counts actions per role', async () => {
    const out = await call(getOverview);
    const inv = out.roles.find((r) => r.role === 'investigator');
    expect(inv.events).toBe(2);
    expect(inv.failed).toBe(1);
    expect(out.roles.find((r) => r.role === 'legal_professional').events).toBe(1);
  });

  test('events merge activity and custody entries and filter by role', async () => {
    const all = await call(listEvents, {});
    expect(all.events.some((e) => e.source === 'custody')).toBe(true);
    const legal = await call(listEvents, { role: 'legal_professional' });
    expect(legal.total).toBe(1);
    const failed = await call(listEvents, { result: 'failure' });
    expect(failed.total).toBe(1);
  });
});
