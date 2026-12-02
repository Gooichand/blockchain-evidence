jest.mock('../config', () => {
  const tables = {};
  const builder = (name) => {
    let rows = (tables[name] || []).slice();
    let single = false;
    let pendingInsert = null;
    const b = {
      select() { return b; },
      eq(c, v) { rows = rows.filter((r) => String(r[c]) === String(v)); return b; },
      neq(c, v) { rows = rows.filter((r) => r[c] !== v); return b; },
      in(c, vs) { rows = rows.filter((r) => vs.includes(r[c])); return b; },
      order(col, o) { const asc = o && o.ascending === true; rows.sort((x, y) => (x[col] > y[col] ? 1 : x[col] < y[col] ? -1 : 0) * (asc ? 1 : -1)); return b; },
      limit() { return b; },
      single() { single = true; return b; },
      maybeSingle() { single = true; return b; },
      insert(row) {
        const t = (tables[name] = tables[name] || []);
        pendingInsert = Object.assign({ id: t.length + 1, created_at: new Date().toISOString() }, row);
        t.push(pendingInsert);
        rows = [pendingInsert];
        return b;
      },
      then(res, rej) { return Promise.resolve({ data: single ? (rows[0] || null) : rows, error: null }).then(res, rej); },
    };
    return b;
  };
  return { supabase: { from: builder }, __tables: tables };
});

const { __tables } = require('../config');
const C = require('../controllers/custodianController');
const { issueCourtRecord } = require('../controllers/courtController');

const call = (fn, req) => new Promise((resolve) => {
  const res = { json: (b) => resolve({ code: 200, body: b }), status(c) { return { json: (b) => resolve({ code: c, body: b }) }; } };
  fn(Object.assign({ query: {}, params: {}, body: {}, headers: {}, user: { id: 5, role: 'court_official', email: 'court@example.test' } }, req), res);
});
const custodian = { id: 9, role: 'cloud_custodian', email: 'custodian@example.test' };

beforeEach(() => {
  Object.keys(__tables).forEach((k) => delete __tables[k]);
  Object.assign(__tables, {
    users: [{ id: 5, role: 'court_official' }, { id: 9, role: 'cloud_custodian' }, { id: 6, role: 'evidence_manager' }],
    cases: [{ id: 1, case_number: 'CASE-1', title: 'Fake closed case' }, { id: 2, case_number: 'CASE-2', title: 'Other case' }, { id: 3, case_number: 'CASE-3', title: 'Empty case' }],
    evidence: [
      { id: 11, case_id: '1', title: 'Disk image', hash: 'abc123', type: 'image', blockchain_verified: true, blockchain_tx_hash: '0xfake', ipfs_cid: 'QmFake', file_size: 2048 },
      { id: 12, case_id: '1', title: 'Phone dump', hash: 'def456', type: 'mobile', file_size: 1024 },
      { id: 21, case_id: '2', title: 'Other case item', hash: 'zzz' },
    ],
    analysis_reports: [{ id: 31, evidence_id: 11, status: 'submitted', title: 'Disk analysis', report_hash: 'rep-hash' }, { id: 32, evidence_id: 12, status: 'draft', title: 'Draft only', report_hash: 'x' }],
    custody_log: [{ id: 1, evidence_id: 11, action: 'intake', actor_name: 'Fake Manager', entry_hash: 'h1', created_at: '2026-01-01T00:00:00Z' }, { id: 2, evidence_id: 11, action: 'transfer', actor_name: 'Fake Manager', entry_hash: 'h2', created_at: '2026-01-02T00:00:00Z' }],
    court_orders: [{ id: 1, case_id: 'CASE-1', order_type: 'FINAL_ORDER', order_content: JSON.stringify({ v: 1, title: 'Final order', text: 'Disposed.' }), created_at: '2026-02-01T00:00:00Z' }],
    activity_logs: [], notifications: [],
  });
});

const close = (extra) => call(C.closeCase, { body: Object.assign({ caseId: 'CASE-1', reason: 'Matter disposed by final order', retentionYears: 7 }, extra || {}) });

describe('cloud custodian archive', () => {
  test('closing a case seals a bundle with hashes, reports, orders and logs', async () => {
    const r = await close();
    expect(r.code).toBe(200);
    expect(r.body.archive.totals).toMatchObject({ evidence: 2, reports: 1, orders: 1, logs: 2 });
    expect(r.body.archive.bundle_hash).toMatch(/^[a-f0-9]{64}$/);
    const o = await call(C.getOverview, { user: custodian });
    expect(o.body.archives).toHaveLength(1);
    expect(o.body.archives[0].status).toBe('UNCHECKED');
    expect(o.body.totals.bytes).toBe(3072);
    expect(o.body.waiting).toHaveLength(0);
  });

  test('draft reports and other cases never enter the bundle', async () => {
    await close();
    const a = await call(C.getArchive, { params: { caseId: 'CASE-1' }, user: custodian });
    const keys = a.body.archive.items.map((i) => i.key);
    expect(keys).not.toContain('REPORT:32');
    expect(keys).not.toContain('EVIDENCE:21');
    expect(keys).toEqual(expect.arrayContaining(['EVIDENCE:11', 'EVIDENCE:12', 'REPORT:31']));
  });

  test('a case can be closed once, needs a reason and some evidence', async () => {
    expect((await close({ reason: 'x' })).code).toBe(400);
    expect((await close({ caseId: 'CASE-3' })).code).toBe(400);
    expect((await close({ retentionYears: 0 })).code).toBe(400);
    expect((await close()).code).toBe(200);
    expect((await close()).code).toBe(409);
    expect((await close({ caseId: 'NOPE' })).code).toBe(404);
  });

  test('notifies the Custodian and the Evidence Manager', async () => {
    await close();
    const who = __tables.notifications.map((n) => n.user_wallet).sort();
    expect(who).toEqual(['user_6', 'user_9']);
  });

  test('archive rows stay out of the court registers (reserved types)', async () => {
    await close();
    const r = await call(issueCourtRecord, { body: { caseId: 'CASE-1', type: 'ARCHIVE_SEAL', title: 'forge', text: 'x' } });
    expect(r.code).toBe(400);
  });

  test('verify: intact, then tampered after a hash changes', async () => {
    await close();
    let v = await call(C.verifyArchive, { body: { caseId: 'CASE-1' }, user: custodian });
    expect(v.body.check.result).toBe('INTACT');
    expect(v.body.check.matched).toBe(v.body.check.checked);
    __tables.evidence.find((e) => e.id === 12).hash = 'changed';
    v = await call(C.verifyArchive, { body: { caseId: 'CASE-1' }, user: custodian });
    expect(v.body.check.result).toBe('TAMPERED');
    expect(v.body.check.items.find((i) => i.key === 'EVIDENCE:12').status).toBe('MISMATCH');
    expect(__tables.activity_logs.some((a) => a.action === 'archive_tamper_alert')).toBe(true);
    const o = await call(C.getOverview, { user: custodian });
    expect(o.body.status.TAMPERED).toBe(1);
    expect(o.body.alerts).toHaveLength(1);
  });

  test('verify flags a deleted item and an edited court record', async () => {
    await close();
    __tables.evidence = __tables.evidence.filter((e) => e.id !== 11);
    __tables.court_orders[0].order_content = JSON.stringify({ v: 1, title: 'Final order', text: 'Edited.' });
    const v = await call(C.verifyArchive, { body: { caseId: 'CASE-1' }, user: custodian });
    expect(v.body.check.result).toBe('TAMPERED');
    expect(v.body.check.items.find((i) => i.key === 'EVIDENCE:11').status).toBe('MISSING');
    expect(v.body.check.items.find((i) => i.key === 'ORDER:1').status).toBe('MISMATCH');
  });

  test('retrieval needs a reason, is read-only, and is logged', async () => {
    await close();
    expect((await call(C.retrieve, { body: { caseId: 'CASE-1', keys: ['EVIDENCE:11'], reason: 'short' }, user: custodian })).code).toBe(400);
    expect((await call(C.retrieve, { body: { caseId: 'CASE-1', keys: ['EVIDENCE:21'], reason: 'Court asked for a certified copy' }, user: custodian })).code).toBe(404);
    const r = await call(C.retrieve, { body: { caseId: 'CASE-1', keys: ['EVIDENCE:11'], reason: 'Court asked for a certified copy', requester: 'Registrar' }, user: custodian });
    expect(r.body.mode).toBe('READ_ONLY');
    expect(r.body.items).toHaveLength(1);
    const o = await call(C.getOverview, { user: custodian });
    expect(o.body.pulls).toHaveLength(1);
    expect(o.body.pulls[0]).toMatchObject({ requester: 'Registrar', count: 1 });
    expect(o.body.pulls[0].reason).toMatch(/certified copy/);
  });

  test('retention: hold, release, extend but never shorten', async () => {
    await close();
    const h = (b) => call(C.setRetention, { body: Object.assign({ caseId: 'CASE-1', reason: 'Appeal is pending' }, b), user: custodian });
    expect((await h({ action: 'EXTEND', years: 5 })).code).toBe(400);
    expect((await h({ action: 'EXTEND', years: 10 })).code).toBe(200);
    expect((await h({ action: 'RELEASE_HOLD' })).code).toBe(409);
    expect((await h({ action: 'HOLD' })).code).toBe(200);
    expect((await h({ action: 'HOLD' })).code).toBe(409);
    const a = await call(C.getArchive, { params: { caseId: 'CASE-1' }, user: custodian });
    expect(a.body.archive.retention).toMatchObject({ years: 10, hold: true });
  });

  test('cases with a final order but no seal show as waiting', async () => {
    const o = await call(C.getOverview, { user: custodian });
    expect(o.body.waiting.map((w) => w.case_id)).toEqual(['CASE-1']);
  });

  test('scheduled run checks due archives only', async () => {
    await close();
    expect(await C.runDueChecks(24)).toEqual({ checked: 1, tampered: 0 });
    expect(await C.runDueChecks(24)).toEqual({ checked: 0, tampered: 0 });
  });
});
