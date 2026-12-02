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
const { setRelease, getReleaseState, publicRegistry, publicCase, redact } = require('../controllers/courtReleaseController');
const { issueCourtRecord } = require('../controllers/courtController');

const call = (fn, req) => new Promise((resolve) => {
  const res = { json: (b) => resolve({ code: 200, body: b }), status(c) { return { json: (b) => resolve({ code: c, body: b }) }; } };
  fn(Object.assign({ query: {}, params: {}, body: {}, headers: {}, user: { id: 5, role: 'court_official', email: 'court@example.test' } }, req), res);
});

beforeEach(() => {
  Object.keys(__tables).forEach((k) => delete __tables[k]);
  Object.assign(__tables, {
    users: [{ id: 5, full_name: 'Fake Court', role: 'court_official' }],
    cases: [{ id: 1, case_number: 'CASE-1', title: 'Fake internal case', status: 'ACTIVE' }, { id: 2, case_number: 'CASE-2', title: 'Other secret case' }],
    evidence: [
      { id: 11, case_id: '1', title: 'Disk image', hash: 'abc123', type: 'image', blockchain_verified: true, blockchain_tx_hash: '0xfake', submitted_by: 'SECRET-WALLET', file_data: 'RAW' },
      { id: 12, case_id: '1', title: 'Private phone dump', hash: 'def456' },
      { id: 21, case_id: '2', title: 'Other case item', hash: 'zzz' },
    ],
    analysis_reports: [{ id: 31, evidence_id: 11, status: 'submitted', title: 'Disk analysis', summary: 'Internal findings mention John Doe.' }],
    court_orders: [], activity_logs: [],
  });
});

describe('court public release', () => {
  test('redact hides phrases and counts them', () => {
    expect(redact('John Doe met john doe', ['John Doe'])).toEqual({ text: '[REDACTED] met [REDACTED]', count: 2 });
  });

  test('nothing is public until the court releases the case', async () => {
    let r = await call(publicRegistry, {});
    expect(r.body.data).toEqual([]);
    r = await call(publicCase, { params: { ref: 'CASE-1' } });
    expect(r.code).toBe(404);
  });

  test('releasing a case needs a title and summary', async () => {
    const r = await call(setRelease, { body: { caseId: 1, kind: 'CASE' } });
    expect(r.code).toBe(400);
  });

  test('public view shows only what was released, with redactions applied', async () => {
    await call(setRelease, { body: { caseId: 1, kind: 'CASE', publicTitle: 'Disk tampering matter', publicSummary: 'A disk was examined.' } });
    await call(setRelease, { body: { caseId: 1, kind: 'EVIDENCE', itemId: 11, publicSummary: 'Seized by John Doe.', redactions: ['John Doe'] } });
    await call(setRelease, { body: { caseId: 1, kind: 'REPORT', itemId: 31, publicSummary: 'The disk matched its recorded hash.' } });
    const r = await call(publicCase, { params: { ref: 'CASE-1' } });
    expect(r.code).toBe(200);
    const d = r.body.data;
    expect(d.title).toBe('Disk tampering matter');
    expect(d.evidence).toHaveLength(1);
    expect(d.evidence[0].hash).toBe('abc123');
    expect(d.evidence[0].note).toBe('Seized by [REDACTED].');
    expect(d.reports[0].summary).toBe('The disk matched its recorded hash.');
    const json = JSON.stringify(r.body);
    expect(json).not.toMatch(/Private phone dump|SECRET-WALLET|RAW|Internal findings|Fake internal case|court@example/);
    const reg = await call(publicRegistry, {});
    expect(reg.body.data).toHaveLength(1);
    expect(reg.body.data[0].counts).toEqual({ reports: 1, evidence: 1, orders: 0 });
  });

  test('items released without a released case stay hidden', async () => {
    await call(setRelease, { body: { caseId: 1, kind: 'EVIDENCE', itemId: 11 } });
    const r = await call(publicCase, { params: { ref: 'CASE-1' } });
    expect(r.code).toBe(404);
  });

  test('withdrawing an item or the whole case hides it again', async () => {
    await call(setRelease, { body: { caseId: 1, kind: 'CASE', publicTitle: 'T', publicSummary: 'S' } });
    await call(setRelease, { body: { caseId: 1, kind: 'EVIDENCE', itemId: 11 } });
    await call(setRelease, { body: { caseId: 1, kind: 'EVIDENCE', itemId: 11, action: 'WITHDRAW', reason: 'Sealed' } });
    let r = await call(publicCase, { params: { ref: 'CASE-1' } });
    expect(r.body.data.evidence).toHaveLength(0);
    await call(setRelease, { body: { caseId: 1, kind: 'CASE', action: 'WITHDRAW' } });
    r = await call(publicCase, { params: { ref: 'CASE-1' } });
    expect(r.code).toBe(404);
    expect(__tables.activity_logs.map((a) => a.action)).toContain('court_public_withdraw');
  });

  test('cannot release evidence or reports from another case', async () => {
    let r = await call(setRelease, { body: { caseId: 1, kind: 'EVIDENCE', itemId: 21 } });
    expect(r.code).toBe(404);
    r = await call(setRelease, { body: { caseId: 2, kind: 'REPORT', itemId: 31, publicSummary: 'x' } });
    expect(r.code).toBe(404);
  });

  test('orders can be released with redacted text', async () => {
    await call(issueCourtRecord, { body: { caseId: 1, type: 'JUDGMENT', title: 'Judgment', text: 'Findings about Jane Roe.', notifyManager: false } });
    const id = __tables.court_orders[0].id;
    await call(setRelease, { body: { caseId: 1, kind: 'CASE', publicTitle: 'T', publicSummary: 'S' } });
    const rs = await call(setRelease, { body: { caseId: 1, kind: 'ORDER', itemId: id, redactions: 'Jane Roe' } });
    expect(rs.body.success).toBe(true);
    const r = await call(publicCase, { params: { ref: 'CASE-1' } });
    expect(r.body.data.orders[0].text).toBe('Findings about [REDACTED].');
    expect(r.body.data.orders[0].redacted).toBe(true);
  });

  test('release records cannot be forged through the generic record endpoint', async () => {
    const r = await call(issueCourtRecord, { body: { caseId: 1, type: 'PUBLIC_RELEASE', text: 'x' } });
    expect(r.code).toBe(400);
  });

  test('court state lists items with their release state', async () => {
    await call(setRelease, { body: { caseId: 1, kind: 'EVIDENCE', itemId: 11 } });
    const r = await call(getReleaseState, { params: { caseId: '1' } });
    expect(r.body.evidence.find((e) => e.id === 11).state).toBe('RELEASED');
    expect(r.body.evidence.find((e) => e.id === 12).state).toBe('NOT_RELEASED');
    expect(r.body.reports).toHaveLength(1);
    expect(r.body.history).toHaveLength(1);
  });
});
