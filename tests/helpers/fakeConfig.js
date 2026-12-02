/**
 * In-memory stand-in for the Supabase client, used by tests and by the
 * screenshot harness. Fake data only. Supports the query methods the
 * Administrator console and archive controllers use.
 */
const tables = {};
const builder = (name) => {
  let rows = (tables[name] || []).slice();
  let single = false;
  let op = 'select';
  let patch = null;
  const ref = () => (tables[name] = tables[name] || []);
  const cmp = (c, v, fn) => { rows = rows.filter((r) => r[c] != null && fn(r[c], v)); return b; };
  const b = {
    select() { return b; },
    eq(c, v) { rows = rows.filter((r) => String(r[c]) === String(v)); return b; },
    neq(c, v) { rows = rows.filter((r) => String(r[c]) !== String(v)); return b; },
    in(c, vs) { rows = rows.filter((r) => vs.map(String).includes(String(r[c]))); return b; },
    gte(c, v) { return cmp(c, v, (x, y) => new Date(x) >= new Date(y)); },
    lte(c, v) { return cmp(c, v, (x, y) => new Date(x) <= new Date(y)); },
    like(c, v) { const re = new RegExp('^' + String(v).replace(/%/g, '.*') + '$'); return cmp(c, v, (x) => re.test(String(x))); },
    ilike(c, v) { const re = new RegExp('^' + String(v).replace(/%/g, '.*') + '$', 'i'); return cmp(c, v, (x) => re.test(String(x))); },
    order(col, o) { const asc = o && o.ascending === true; rows.sort((x, y) => (x[col] > y[col] ? 1 : x[col] < y[col] ? -1 : 0) * (asc ? 1 : -1)); return b; },
    limit() { return b; },
    single() { single = true; return b; },
    maybeSingle() { single = true; return b; },
    insert(row) {
      const t = ref();
      const rec = Object.assign({ id: t.length + 1, created_at: new Date().toISOString() }, row);
      t.push(rec); rows = [rec];
      return b;
    },
    update(p) { op = 'update'; patch = p; return b; },
    delete() { op = 'delete'; return b; },
    then(res, rej) {
      let error = null;
      if (op === 'update') rows.forEach((r) => Object.assign(r, patch));
      if (op === 'delete') { const ids = new Set(rows); tables[name] = ref().filter((r) => !ids.has(r)); }
      return Promise.resolve({ data: single ? (rows[0] || null) : rows, error }).then(res, rej);
    },
  };
  return b;
};
module.exports = {
  supabase: { from: builder },
  __tables: tables,
  allowedRoles: ['public_viewer', 'investigator', 'forensic_analyst', 'legal_professional', 'court_official', 'evidence_manager', 'auditor'],
  adminAssignableRoles: ['public_viewer', 'investigator', 'forensic_analyst', 'legal_professional', 'court_official', 'evidence_manager', 'auditor', 'cloud_custodian'],
  rateLimits: { auth: { windowMs: 900000, max: 100 }, admin: { windowMs: 900000, max: 50 }, api: { windowMs: 900000, max: 1000 } },
  connectedUsers: new Map(),
};
