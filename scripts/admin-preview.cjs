// Local preview of the Administrator pages on FAKE data only.
// Serves /public and the Administrator console API from an in-memory fake
// database. No Supabase, no network access to live data.
//   node scripts/admin-preview.cjs [port]
const path = require('path');
const Module = require('module');
const express = require('express');
const fake = require('../tests/helpers/fakeConfig');
const { seed } = require('../tests/helpers/adminSeed');
const load = Module._load;
Module._load = function (name, parent, ...rest) {
  if (/(^|\/)config$/.test(name) && !name.includes('node_modules')) return fake;
  return load.call(this, name, parent, ...rest);
};
seed(fake.__tables);
const C = require('../controllers/adminConsoleController');
const app = express();
app.use(express.json());
const as = (fn) => (req, res) => { req.user = { id: 1, role: 'admin' }; req.admin = { id: 1, role: 'admin' }; return fn(req, res); };
const r = express.Router();
r.get('/admin-console/overview', as(C.getOverview)); r.get('/admin-console/users', as(C.getUsers)); r.get('/admin-console/users/:id', as(C.getUser));
r.post('/admin-console/users/:id/unlock', as(C.unlockUser)); r.post('/admin-console/users/:id/revoke-sessions', as(C.revokeSessions)); r.post('/admin-console/users/:id/reset-link', as(C.issueResetLink));
r.get('/admin-console/roles', as(C.getRoles)); r.get('/admin-console/activity', as(C.getActivity)); r.get('/admin-console/security', as(C.getSecurity)); r.get('/admin-console/data', as(C.getData));
r.post('/admin-console/data/test-users', as(C.cleanTestUsers)); r.get('/admin-console/settings', as(C.getSettings));
r.put('/admin/users/:id/role', (req, res) => { const u = fake.__tables.users.find((x) => String(x.id) === req.params.id); if (u) u.role = req.body.newRole; res.json({ success: true }); });
r.put('/admin/users/:id/status', (req, res) => { const u = fake.__tables.users.find((x) => String(x.id) === req.params.id); if (u) u.is_active = req.body.isActive; res.json({ success: true }); });
r.post('/admin/create-user', (req, res) => { const d = req.body.userData; fake.__tables.users.push({ id: fake.__tables.users.length + 1, full_name: d.fullName, email: d.email, role: d.role, is_active: true, account_type: 'real', created_at: new Date().toISOString() }); res.json({ success: true }); });
app.use('/api', r);
app.use('/api', (req, res) => res.json({ success: true, data: [] }));
app.use(express.static(path.join(__dirname, '..', 'public')));
const port = Number(process.argv[2]) || 4173;
app.listen(port, '127.0.0.1', () => console.log('Admin preview (fake data) on http://127.0.0.1:' + port));
