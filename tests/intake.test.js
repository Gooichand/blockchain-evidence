jest.mock('../config', () => {
  const tables = {};
  const builder = (name) => {
    let rows = (tables[name] || []).slice();
    let single = false;
    const b = {
      select() {
        return b;
      },
      eq(c, v) {
        rows = rows.filter((r) => String(r[c]) === String(v));
        return b;
      },
      neq(c, v) {
        rows = rows.filter((r) => r[c] !== v);
        return b;
      },
      in(c, vs) {
        rows = rows.filter((r) => vs.includes(r[c]));
        return b;
      },
      order(col, o) {
        const asc = o && o.ascending === true;
        rows.sort((x, y) => (x[col] > y[col] ? 1 : x[col] < y[col] ? -1 : 0) * (asc ? 1 : -1));
        return b;
      },
      limit(n) {
        if (typeof n === 'number') rows = rows.slice(0, n);
        return b;
      },
      single() {
        single = true;
        return b;
      },
      maybeSingle() {
        single = true;
        return b;
      },
      insert(row) {
        const t = (tables[name] = tables[name] || []);
        const list = Array.isArray(row) ? row : [row];
        const inserted = list.map((r, i) => Object.assign({ id: t.length + i + 1 }, r));
        t.push(...inserted);
        rows = inserted;
        return b;
      },
      then(res, rej) {
        return Promise.resolve({ data: single ? rows[0] || null : rows, error: null }).then(
          res,
          rej,
        );
      },
    };
    return b;
  };
  return { supabase: { from: builder }, connectedUsers: new Set(), __tables: tables };
});

const { __tables } = require('../config');
const { intakeQueue, acceptIntake } = require('../controllers/intakeController');

const call = (fn, req) =>
  new Promise((resolve) => {
    const res = {
      json: (b) => resolve({ code: 200, body: b }),
      status(c) {
        return { json: (b) => resolve({ code: c, body: b }) };
      },
    };
    fn(
      Object.assign(
        {
          query: {},
          body: {},
          params: {},
          headers: {},
          user: {
            id: 7,
            role: 'evidence_manager',
            email: 'manager@example.test',
            full_name: 'Fake Manager',
          },
        },
        req,
      ),
      res,
    );
  });

beforeEach(() => {
  Object.keys(__tables).forEach((k) => delete __tables[k]);
  Object.assign(__tables, {
    users: [
      {
        id: 3,
        full_name: 'Fake Investigator',
        email: 'inv@example.test',
        role: 'investigator',
        wallet_address: null,
      },
      {
        id: 7,
        full_name: 'Fake Manager',
        email: 'manager@example.test',
        role: 'evidence_manager',
        wallet_address: null,
      },
    ],
    cases: [{ id: 9, case_number: 'CASE-2026-000101', title: 'Cyber Fraud: UPI Phishing Ring' }],
    evidence: [
      {
        id: 59,
        case_id: '9',
        title: 'Demo sample',
        type: 'Document',
        hash: 'abc123',
        submitted_by: 'user_3',
        timestamp: '2026-12-12T07:13:00.000Z',
        status: 'pending',
      },
      {
        id: 58,
        case_id: '9',
        title: 'Already received',
        type: 'Document',
        hash: 'def456',
        submitted_by: 'user_3',
        timestamp: '2026-12-02T17:16:00.000Z',
        status: 'pending',
      },
    ],
    evidence_transfers: [
      {
        id: 1,
        evidence_id: 58,
        from_user: 'user_3',
        to_user: 'user_7',
        status: 'accepted',
        to_name: 'Fake Manager',
      },
    ],
    custody_log: [],
    notifications: [],
  });
});

describe('intake queue', () => {
  test('lists evidence no manager has received yet', async () => {
    const r = await call(intakeQueue);
    expect(r.code).toBe(200);
    expect(r.body.success).toBe(true);
    expect(r.body.items.map((i) => i.id)).toEqual([59]);
    const item = r.body.items[0];
    expect(item.uploader_name).toBe('Fake Investigator');
    expect(item.case_number).toBe('CASE-2026-000101');
    expect(item.case_title).toBe('Cyber Fraud: UPI Phishing Ring');
    expect(item.anchored).toBe(false);
  });

  test('an item with a pending handover is not in the queue', async () => {
    __tables.evidence_transfers.push({
      id: 2,
      evidence_id: 59,
      from_user: 'user_3',
      to_user: 'user_7',
      status: 'pending',
      to_name: 'Fake Manager',
    });
    const r = await call(intakeQueue);
    expect(r.body.items).toEqual([]);
  });

  test('only the Evidence Manager can read the queue', async () => {
    const r = await call(intakeQueue, { user: { id: 3, role: 'investigator' } });
    expect(r.code).toBe(403);
  });
});

describe('intake accept', () => {
  test('receives the item, records custody and notifies the investigator', async () => {
    const r = await call(acceptIntake, { params: { id: '59' } });
    expect(r.code).toBe(200);
    expect(r.body.success).toBe(true);
    const transfer = __tables.evidence_transfers.find((t) => t.evidence_id === 59);
    expect(transfer.status).toBe('accepted');
    expect(transfer.to_user).toBe('user_7');
    expect(transfer.from_user).toBe('user_3');
    expect(transfer.responded_at).toBeTruthy();
    const entry = __tables.custody_log.find((c) => c.evidence_id === 59);
    expect(entry.action).toBe('transfer_accepted');
    expect(entry.details.via).toBe('intake');
    expect(entry.entry_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(__tables.notifications[0].user_wallet).toBe('user_3');
    expect(__tables.notifications[0].type).toBe('evidence_transfer');
  });

  test('the queue drops the item once it is received', async () => {
    await call(acceptIntake, { params: { id: '59' } });
    const q = await call(intakeQueue);
    expect(q.body.items).toEqual([]);
  });

  test('refuses a second receipt', async () => {
    const first = await call(acceptIntake, { params: { id: '59' } });
    expect(first.code).toBe(200);
    const second = await call(acceptIntake, { params: { id: '59' } });
    expect(second.code).toBe(409);
    expect(second.body.error).toMatch(/already received/i);
  });

  test('refuses an item already pending with a manager', async () => {
    __tables.evidence_transfers.push({
      id: 3,
      evidence_id: 59,
      from_user: 'user_3',
      to_user: 'user_7',
      status: 'pending',
      to_name: 'Fake Manager',
    });
    const r = await call(acceptIntake, { params: { id: '59' } });
    expect(r.code).toBe(409);
    expect(r.body.error).toMatch(/pending with/i);
  });

  test('investigators cannot receive evidence', async () => {
    const r = await call(acceptIntake, {
      params: { id: '59' },
      user: { id: 3, role: 'investigator' },
    });
    expect(r.code).toBe(403);
  });

  test('unknown evidence is a 404', async () => {
    const r = await call(acceptIntake, { params: { id: '9999' } });
    expect(r.code).toBe(404);
  });
});
