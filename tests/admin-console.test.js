jest.mock('../config', () => require('./helpers/fakeConfig'));
jest.mock('../lib/audit', () => ({ logAudit: jest.fn(async () => {}), clientIp: () => '127.0.0.1' }));

const { __tables } = require('../config');
const { seed } = require('./helpers/adminSeed');
const C = require('../controllers/adminConsoleController');
const { PROTECTED_PAGES } = require('../middleware/authorization');

const call = (fn, req) => new Promise((resolve) => {
  const res = { json: (b) => resolve({ code: 200, body: b }), status(c) { return { json: (b) => resolve({ code: c, body: b }) }; } };
  fn(Object.assign({ query: {}, params: {}, body: {}, headers: {}, user: { id: 1, role: 'admin' }, admin: { id: 1, role: 'admin' } }, req), res);
});

beforeEach(() => { Object.keys(__tables).forEach((k) => delete __tables[k]); seed(__tables); });

describe('administrator console: overview', () => {
  test('counts accounts, locks, alerts and archive state from the fake data', async () => {
    const { code, body } = await call(C.getOverview);
    expect(code).toBe(200);
    expect(body.totals.users).toBe(14);
    expect(body.totals.locked).toBe(1);
    expect(body.totals.alerts).toBe(2);
    expect(body.totals.role_requests).toBe(2);
    expect(body.totals.archives).toBe(2);
    expect(body.archive.status.TAMPERED).toBe(1);
    expect(body.by_role.investigator).toBe(3);
    expect(body.series.days).toHaveLength(30);
    expect(body.health).toBeGreaterThan(0);
    expect(body.health).toBeLessThan(100);
  });
  test('raises attention cards for tamper, alerts and locks', async () => {
    const { body } = await call(C.getOverview);
    const titles = body.attention.map((a) => a.title).join(' | ');
    expect(titles).toMatch(/sealed bundle/);
    expect(titles).toMatch(/security alert/);
    expect(titles).toMatch(/locked/);
  });
  test('never returns evidence titles, hashes or file contents', async () => {
    __tables.evidence[0].title = 'SECRET-TITLE';
    __tables.evidence[0].hash = 'SECRETHASH';
    const all = JSON.stringify([(await call(C.getOverview)).body, (await call(C.getData)).body, (await call(C.getActivity)).body]);
    expect(all).not.toMatch(/SECRET-TITLE|SECRETHASH/);
  });
  test('health score drops with problems and stays within 0-100', () => {
    const clean = C.healthScore({ locked: 0, tampered: 0, criticalAlerts: 0, noMfaAdmins: 0, failureRate: 0, pinnedRatio: 1, anchoredRatio: 1 });
    const bad = C.healthScore({ locked: 9, tampered: 9, criticalAlerts: 9, noMfaAdmins: 9, failureRate: 1, pinnedRatio: 0, anchoredRatio: 0 });
    expect(clean).toBe(100);
    expect(bad).toBeGreaterThanOrEqual(0);
    expect(bad).toBeLessThan(40);
  });
});

describe('administrator console: users', () => {
  test('lists accounts without any secret fields', async () => {
    const { body } = await call(C.getUsers);
    expect(body.users).toHaveLength(14);
    const raw = JSON.stringify(body);
    expect(raw).not.toMatch(/password_hash|totp_secret/);
    expect(body.assignable_roles).toContain('cloud_custodian');
    expect(body.assignable_roles).not.toContain('admin');
    expect(body.users.find((u) => u.id === 2).locked).toBe(true);
  });
  test('opens one account with its trail', async () => {
    const { code, body } = await call(C.getUser, { params: { id: '3' } });
    expect(code).toBe(200);
    expect(body.user.full_name).toBe('Meera Nair');
    expect(JSON.stringify(body)).not.toMatch(/password_hash/);
    expect((await call(C.getUser, { params: { id: '999' } })).code).toBe(404);
  });
  test('unlock clears the lock and is audited', async () => {
    const { logAudit } = require('../lib/audit');
    const r = await call(C.unlockUser, { params: { id: '2' } });
    expect(r.body.success).toBe(true);
    const u = __tables.users.find((x) => x.id === 2);
    expect(u.failed_login_attempts).toBe(0);
    expect(u.locked_until).toBeNull();
    expect(logAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'admin_user_unlock' }));
  });
  test('an administrator cannot aim account actions at themselves', async () => {
    for (const fn of [C.unlockUser, C.revokeSessions, C.issueResetLink]) {
      const r = await call(fn, { params: { id: '1' } });
      expect(r.code).toBe(400);
    }
  });
  test('sign out everywhere closes every open session for that user', async () => {
    const r = await call(C.revokeSessions, { params: { id: '3' } });
    expect(r.body.revoked).toBe(1);
    expect(__tables.user_sessions.filter((s) => s.user_id === 3 && s.is_active)).toHaveLength(0);
    expect(__tables.user_sessions.filter((s) => s.user_id === 4 && s.is_active)).toHaveLength(1);
  });
  test('reset link is one hour, random, stored and refuses wallet-only accounts', async () => {
    const r = await call(C.issueResetLink, { params: { id: '2' } });
    expect(r.body.expires_in_minutes).toBe(60);
    expect(r.body.link).toMatch(/^\/reset-password\.html\?token=[0-9a-f]{64}&email=/);
    const row = __tables.password_resets.find((p) => r.body.link.includes(p.token));
    expect(row.used).toBe(false);
    __tables.users.find((u) => u.id === 2).email = null;
    expect((await call(C.issueResetLink, { params: { id: '2' } })).code).toBe(400);
  });
});

describe('administrator console: roles, activity, security, data, settings', () => {
  test('role matrix comes from the real page guard and lists all nine roles', async () => {
    const { body } = await call(C.getRoles);
    expect(body.roles.map((r) => r.key)).toHaveLength(9);
    const admin = body.roles.find((r) => r.key === 'admin');
    expect(admin.pages).toContain('admin-users.html');
    expect(body.roles.find((r) => r.key === 'cloud_custodian').assignable).toBe(true);
    expect(body.roles.find((r) => r.key === 'cloud_custodian').pages).toContain('custodian-vault.html');
    expect(body.capabilities.length).toBeGreaterThan(8);
  });
  test('every Administrator page is guarded for the admin role only', () => {
    ['admin.html', 'admin-workstation.html', 'admin-users.html', 'admin-roles.html', 'admin-activity.html', 'admin-security.html', 'admin-data.html', 'admin-settings.html'].forEach((p) => expect(PROTECTED_PAGES[p]).toEqual(['admin']));
  });
  test('activity merges the audit trail and admin actions, newest first, with names', async () => {
    const { body } = await call(C.getActivity, { query: { days: '30' } });
    expect(body.events.some((e) => e.source === 'admin')).toBe(true);
    expect(body.events.some((e) => e.name === 'Ravi Kumar')).toBe(true);
    for (let i = 1; i < body.events.length; i++) expect(new Date(body.events[i - 1].at) >= new Date(body.events[i].at)).toBe(true);
    expect(body.by_category['Sign-in and security']).toBeGreaterThan(0);
  });
  test('activity strips password and token fields from details', async () => {
    __tables.activity_logs.push({ id: 9999, user_id: '3', action: 'profile_updated', result: 'success', ip_address: '1.1.1.1', details: JSON.stringify({ password: 'hunter2', token: 'abc', ok: 1 }), timestamp: new Date().toISOString() });
    const { body } = await call(C.getActivity, { query: { days: '7' } });
    const e = body.events.find((x) => x.id === 'a9999');
    expect(JSON.stringify(e.details)).not.toMatch(/hunter2|abc/);
    expect(e.details.ok).toBe(1);
  });
  test('security center reports locks, watch list, 2FA coverage, sessions, bad addresses', async () => {
    const { body } = await call(C.getSecurity);
    expect(body.locked.map((u) => u.id)).toEqual([2]);
    expect(body.watch.map((u) => u.id)).toEqual([4]);
    expect(body.admins_without_mfa).toHaveLength(1);
    expect(body.sessions).toHaveLength(6);
    expect(body.ips.find((x) => x.ip === '203.0.113.9').count).toBeGreaterThanOrEqual(9);
    expect(body.mfa.total).toBe(13);
  });
  test('data management flags test accounts but never admins or the caller', async () => {
    __tables.users[0].full_name = 'Test Admin';
    const { body } = await call(C.getData);
    const ids = body.test_users.map((u) => u.id).sort((a, b) => a - b);
    expect(ids).toEqual([13, 14]);
    expect(body.test_cases.map((c) => c.case_number)).toEqual(['CASE-2026-004']);
    expect(body.archive.status.TAMPERED).toBe(1);
    expect(body.proof.evidence).toBe(36);
  });
  test('cleanup deactivates flagged test accounts and refuses real ones', async () => {
    const r = await call(C.cleanTestUsers, { body: { ids: [13, 3], mode: 'deactivate' } });
    expect(r.body.done).toEqual([13]);
    expect(r.body.refused[0].id).toBe(3);
    expect(__tables.users.find((u) => u.id === 13).is_active).toBe(false);
    expect(__tables.users.find((u) => u.id === 3).is_active).toBe(true);
  });
  test('deleting needs the typed word DELETE', async () => {
    expect((await call(C.cleanTestUsers, { body: { ids: [13], mode: 'delete' } })).code).toBe(400);
    const r = await call(C.cleanTestUsers, { body: { ids: [13], mode: 'delete', confirm: 'DELETE' } });
    expect(r.body.done).toEqual([13]);
    expect(__tables.users.find((u) => u.id === 13)).toBeUndefined();
    expect((await call(C.cleanTestUsers, { body: { ids: [], mode: 'delete', confirm: 'DELETE' } })).code).toBe(400);
  });
  test('settings show whether things are set, never their values', async () => {
    process.env.PINATA_JWT = 'super-secret-value';
    const { body } = await call(C.getSettings);
    expect(body.integrations.find((i) => i.key === 'ipfs').on).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/super-secret-value/);
    expect(body.migrations.some((m) => m.name === 'add-cloud-custodian-role.sql')).toBe(true);
    delete process.env.PINATA_JWT;
  });
});
