/** Fake data for the Administrator console. Nothing here is real. */
const DAY = 24 * 3600 * 1000;
function seed(tables, now = Date.now()) {
  let s = 7; const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const ago = (d, h = 0) => new Date(now - d * DAY - h * 3600 * 1000).toISOString();
  const users = [
    ['Asha Verma', 'admin', 'asha.admin@example.test', true], ['Ravi Kumar', 'investigator', 'ravi@example.test', false], ['Meera Nair', 'evidence_manager', 'meera@example.test', true],
    ['Dev Patel', 'forensic_analyst', 'dev@example.test', false], ['Isha Rao', 'legal_professional', 'isha@example.test', false], ['Justice Bose', 'court_official', 'bose@example.test', true],
    ['Kabir Singh', 'auditor', 'kabir@example.test', true], ['Nina Joseph', 'cloud_custodian', 'nina@example.test', false], ['Open Reader', 'public_viewer', 'reader@example.test', false],
    ['Tara Menon', 'investigator', 'tara@example.test', false], ['Omar Khan', 'forensic_analyst', 'omar@example.test', false], ['Leela Iyer', 'legal_professional', 'leela@example.test', true],
    ['DIAGNOSTIC TEST ACCOUNT', 'investigator', 'diag@example.test', false], ['Demo Analyst', 'forensic_analyst', 'demo@example.test', false],
  ].map(([full_name, role, email, mfa], i) => ({
    id: i + 1, full_name, role, email, wallet_address: null, department: 'Fake Dept', jurisdiction: 'Fake', account_type: /TEST|Demo/.test(full_name) ? 'test' : 'real',
    auth_type: 'email', email_verified: true, is_active: full_name !== 'Omar Khan', totp_enabled: mfa, failed_login_attempts: 0, locked_until: null, created_at: ago(60 - i * 3), password_hash: 'x', totp_secret: 'x',
  }));
  users[1].failed_login_attempts = 5; users[1].locked_until = new Date(now + 9 * 60000).toISOString();
  users[3].failed_login_attempts = 3;
  users[0].totp_enabled = false;
  const logs = [];
  const acts = ['email_login', 'evidence_added', 'viewed', 'hash_verified', 'court_order_issued', 'case_created', 'transfer_initiated', 'report_generated', 'legal_opinion_issued', 'evidence_archived', 'email_login_failed', 'permission_denied', 'logout'];
  for (let d = 0; d < 30; d++) {
    const n = 14 + Math.round(rnd() * 22) + (d < 6 ? 8 : 0);
    for (let k = 0; k < n; k++) {
      const a = acts[Math.floor(rnd() * acts.length)];
      logs.push({ id: logs.length + 1, user_id: String(1 + Math.floor(rnd() * 12)), action: a, result: a === 'email_login_failed' ? 'failure' : a === 'permission_denied' ? 'denied' : 'success', ip_address: '10.0.0.' + (1 + Math.floor(rnd() * 8)), details: JSON.stringify({ note: 'fake' }), timestamp: ago(d, rnd() * 20) });
    }
  }
  for (let k = 0; k < 9; k++) logs.push({ id: logs.length + 1, user_id: '2', action: 'email_login_failed', result: 'failure', ip_address: '203.0.113.9', details: null, timestamp: ago(0, k * 0.3) });
  const evidence = [];
  const types = ['image', 'video', 'document', 'mobile', 'audio'];
  for (let i = 0; i < 36; i++) evidence.push({ id: i + 1, case_id: String(1 + (i % 4)), type: types[i % 5], file_size: 150000 + Math.round(rnd() * 9000000), ipfs_cid: i % 6 === 0 ? null : 'QmFake' + i, blockchain_verified: i % 4 !== 0, blockchain_tx_hash: i % 4 !== 0 ? '0xfake' + i : null, created_at: ago(i) });
  const seal = (id, caseId, items, bytes) => ({ id, case_id: caseId, order_type: 'ARCHIVE_SEAL', created_at: ago(5), order_content: JSON.stringify({ v: 1, title: 'Sealed', text: 'sealed', archive: { totals: { items, bytes } } }) });
  const chk = (id, caseId, result) => ({ id, case_id: caseId, order_type: 'ARCHIVE_CHECK', created_at: ago(1), order_content: JSON.stringify({ v: 1, title: 'Check', text: result, archive: { result } }) });
  Object.assign(tables, {
    users, activity_logs: logs, evidence,
    cases: [{ id: 1, case_number: 'CASE-2026-001', title: 'Harbour fraud investigation', status: 'active', created_at: ago(40) }, { id: 2, case_number: 'CASE-2026-002', title: 'Warehouse device seizure', status: 'under_review', created_at: ago(30) },
      { id: 3, case_number: 'CASE-2026-003', title: 'Contract dispute (closed)', status: 'closed', created_at: ago(20) }, { id: 4, case_number: 'CASE-2026-004', title: 'Test case for demo', status: 'open', created_at: ago(10) }, { id: 5, case_number: 'CASE-2026-005', title: 'Insurance claim (closed)', status: 'closed', created_at: ago(15) }],
    court_orders: [seal(1, 'CASE-2026-003', 9, 4200000), chk(2, 'CASE-2026-003', 'INTACT'), seal(3, 'CASE-2026-005', 7, 2600000), chk(4, 'CASE-2026-005', 'TAMPERED')],
    security_alerts: [{ id: 1, severity: 'critical', title: 'Repeated failed sign-ins for one account', status: 'open', alert_type: 'auth', message: 'fake', created_at: ago(0, 2) }, { id: 2, severity: 'warning', title: 'IPFS pin retry limit reached', status: 'open', alert_type: 'ipfs', message: 'fake', created_at: ago(1) }],
    role_change_requests: [{ id: 1, status: 'pending' }, { id: 2, status: 'pending' }],
    admin_actions: [{ id: 1, admin_wallet: 'user_1', action_type: 'role_change', target_wallet: 'user_10', details: {}, timestamp: ago(0, 3) }, { id: 2, admin_wallet: 'user_1', action_type: 'create_user', target_wallet: 'user_14', details: {}, timestamp: ago(1) }, { id: 3, admin_wallet: 'user_1', action_type: 'user_deactivated', target_wallet: 'user_11', details: {}, timestamp: ago(2) }],
    user_sessions: [1, 3, 4, 6, 7, 12].map((u, i) => ({ id: i + 1, user_id: u, ip_address: '10.0.0.' + (i + 2), device: ['Windows laptop', 'MacBook', 'Linux desktop'][i % 3], browser: 'Chrome', created_at: ago(0, 5 + i), last_active: ago(0, i * 0.4), is_active: true })),
    password_resets: [{ id: 1, email: 'ravi@example.test', used: true, expires_at: ago(-1), created_at: ago(2) }, { id: 2, email: 'tara@example.test', used: false, expires_at: new Date(now + 3600000).toISOString(), created_at: ago(0, 0.2) }],
    legal_holds: [{ id: 1, status: 'active' }],
  });
  return tables;
}
module.exports = { seed };
