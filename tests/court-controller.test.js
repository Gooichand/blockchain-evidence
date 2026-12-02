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
const { issueCourtRecord, complyOrder, getOverview, listRecords, parseRecord, withDocketNumbers } = require('../controllers/courtController');

const call = (fn, req) => new Promise((resolve) => {
  const res = { json: (b) => resolve({ code: 200, body: b }), status(c) { return { json: (b) => resolve({ code: c, body: b }) }; } };
  fn(Object.assign({ query: {}, body: {}, headers: {}, user: { id: 5, role: 'court_official', email: 'court@example.test' } }, req), res);
});

beforeEach(() => {
  Object.keys(__tables).forEach((k) => delete __tables[k]);
  Object.assign(__tables, {
    users: [{ id: 5, full_name: 'Fake Court', role: 'court_official' }, { id: 9, full_name: 'Fake Manager', role: 'evidence_manager' }],
    cases: [{ id: 1, case_number: 'CASE-1', title: 'Fake case', status: 'ACTIVE' }],
    evidence: [{ id: 11, case_id: '1', title: 'Disk', hash: 'h' }],
    evidence_transfers: [
      { id: 1, evidence_id: 11, case_id: 1, from_user: 'user_9', to_user: 'user_5', status: 'accepted' },
      { id: 2, evidence_id: 11, case_id: 1, from_user: 'user_5', to_user: 'user_9', status: 'pending' },
    ],
    court_orders: [], activity_logs: [], legal_opinions: [], analysis_reports: [],
  });
});

describe('court records', () => {
  test('issues a structured order and logs it', async () => {
    const r = await call(issueCourtRecord, { body: { caseId: 1, type: 'PRODUCTION_ORDER', title: 'Produce disk', text: 'Produce it.', evidenceId: 11 } });
    expect(r.body.success).toBe(true);
    expect(r.body.record.ref_no).toMatch(/^ORD\/\d{4}\/0001$/);
    expect(r.body.record.title).toBe('Produce disk');
    expect(__tables.court_orders[0].case_id).toBe('CASE-1');
    expect(__tables.court_orders[0].order_type).toBe('PRODUCTION_ORDER');
    expect(__tables.activity_logs[0].action).toBe('court_order_issued');
  });

  test('keeps the older plain-text contract working', async () => {
    const r = await call(issueCourtRecord, { body: { caseId: 'CASE-1', order: 'Listed for mention.' } });
    expect(r.body.success).toBe(true);
    expect(r.body.record.text).toBe('Listed for mention.');
  });

  test('rejects bad input', async () => {
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'NOPE', text: 'x' } })).code).toBe(400);
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'SUMMONS', text: '' } })).code).toBe(400);
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'HEARING', hearingAt: 'not a date' } })).code).toBe(400);
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'HEARING_OUTCOME', text: 'x', refId: 1, outcome: 'WON' } })).code).toBe(400);
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'EXHIBIT' } })).code).toBe(400);
    expect((await call(issueCourtRecord, { body: { caseId: 99, type: 'ORDER', text: 'x' } })).code).toBe(404);
    expect((await call(issueCourtRecord, { body: { type: 'ORDER', text: 'x' } })).code).toBe(400);
  });

  test('docket number comes from the first docket entry of the case', async () => {
    await call(issueCourtRecord, { body: { caseId: 1, type: 'DOCKET_ENTRY', text: 'Docketed' } });
    await call(issueCourtRecord, { body: { caseId: 1, type: 'DOCKET_ENTRY', text: 'More' } });
    const recs = withDocketNumbers(__tables.court_orders.map(parseRecord));
    expect(new Set(recs.map((r) => r.docket_no)).size).toBe(1);
    expect(recs[0].docket_no).toMatch(/^DKT\/\d{4}\/0001$/);
  });

  test('overview returns filings in both directions with case ids on records', async () => {
    await call(issueCourtRecord, { body: { caseId: 1, type: 'HEARING', title: 'First', hearingAt: new Date(Date.now() + 864e5).toISOString(), courtRoom: 'Court 2' } });
    const r = await call(getOverview, {});
    expect(r.body.success).toBe(true);
    expect(r.body.transfers.map((t) => t.dir).sort()).toEqual(['in', 'out']);
    expect(r.body.records[0].kind).toBe('hearing');
    expect(r.body.records[0].case_pk).toBe(1);
    expect(r.body.evidence[0].id).toBe(11);
  });

  test('list filters by case', async () => {
    await call(issueCourtRecord, { body: { caseId: 1, type: 'ORDER', text: 'a' } });
    const r = await call(listRecords, { query: { case_id: 'CASE-1' } });
    expect(r.body.records).toHaveLength(1);
    expect((await call(listRecords, { query: { case_id: 'OTHER' } })).body.records).toHaveLength(0);
  });

  test('service returns need a summons and a known status', async () => {
    const sm = await call(issueCourtRecord, { body: { caseId: 1, type: 'SUMMONS', text: 'Appear.' } });
    const id = sm.body.record.id;
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'SERVICE_RETURN', text: 'x', outcome: 'SERVED' } })).code).toBe(400);
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'SERVICE_RETURN', text: 'x', refId: id, outcome: 'LOST' } })).code).toBe(400);
    const ok = await call(issueCourtRecord, { body: { caseId: 1, type: 'SERVICE_RETURN', text: 'Served in person', refId: id, outcome: 'SERVED', notifyManager: false } });
    expect(ok.body.record.kind).toBe('service');
    expect(ok.body.record.outcome).toBe('SERVED');
    expect(__tables.activity_logs.some((l) => l.action === 'court_service_recorded')).toBe(true);
  });

  test('register entries need a known register and a subject', async () => {
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'REGISTER_ENTRY', title: 'x', text: 'y', outcome: 'NOPE' } })).code).toBe(400);
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'REGISTER_ENTRY', text: 'y', outcome: 'BAIL' } })).code).toBe(400);
    const ok = await call(issueCourtRecord, { body: { caseId: 1, type: 'REGISTER_ENTRY', title: 'Fake Accused', text: 'Bond', outcome: 'BAIL', amount: 'Rs. 50,000', nextAt: new Date(Date.now() + 864e5).toISOString() } });
    expect(ok.body.record.kind).toBe('register');
    expect(ok.body.record.amount).toBe('Rs. 50,000');
  });

  test('compliance is written only through the comply endpoint', async () => {
    expect((await call(issueCourtRecord, { body: { caseId: 1, type: 'COMPLIANCE', text: 'x' } })).code).toBe(400);
    const o = await call(issueCourtRecord, { body: { caseId: 1, type: 'PRODUCTION_ORDER', text: 'Produce.' } });
    const mgr = { user: { id: 9, role: 'evidence_manager', email: 'mgr@example.test' } };
    expect((await call(complyOrder, Object.assign({ body: { refId: o.body.record.id, status: 'BAD', text: 'x' } }, mgr))).code).toBe(400);
    expect((await call(complyOrder, Object.assign({ body: { refId: o.body.record.id, status: 'COMPLIED', text: '' } }, mgr))).code).toBe(400);
    expect((await call(complyOrder, Object.assign({ body: { refId: 999, status: 'COMPLIED', text: 'done' } }, mgr))).code).toBe(404);
    const ok = await call(complyOrder, Object.assign({ body: { refId: o.body.record.id, status: 'COMPLIED', text: 'Produced sealed.' } }, mgr));
    expect(ok.body.record.kind).toBe('compliance');
    expect(ok.body.record.ref_id).toBe(o.body.record.id);
    expect(__tables.activity_logs.some((l) => l.action === 'court_order_complied')).toBe(true);
  });

  test('judgment and bail order are order records with order numbers', async () => {
    const j = await call(issueCourtRecord, { body: { caseId: 1, type: 'JUDGMENT', text: 'Judgment text.' } });
    const b = await call(issueCourtRecord, { body: { caseId: 1, type: 'BAIL_ORDER', text: 'Bail on bond.' } });
    expect(j.body.record.ref_no).toMatch(/^ORD\//);
    expect(b.body.record.kind).toBe('order');
  });
});
