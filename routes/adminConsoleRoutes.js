const express = require('express');
const router = express.Router();
const { adminLimiter, adminConsoleLimiter } = require('../middleware/rateLimiters');
const { requireAuth } = require('../middleware/requireAuth');
const { verifyAdmin } = require('../middleware/verifyAdmin');
const C = require('../controllers/adminConsoleController');

// Administrator console. Every route needs a signed-in, active administrator
// (checked against the database, not just the token).
const read = [adminConsoleLimiter, requireAuth, verifyAdmin];
const write = [adminLimiter, requireAuth, verifyAdmin];

router.get('/admin-console/overview', ...read, C.getOverview);
router.get('/admin-console/users', ...read, C.getUsers);
router.get('/admin-console/users/:id', ...read, C.getUser);
router.post('/admin-console/users/:id/unlock', ...write, C.unlockUser);
router.post('/admin-console/users/:id/revoke-sessions', ...write, C.revokeSessions);
router.post('/admin-console/users/:id/reset-link', ...write, C.issueResetLink);
router.get('/admin-console/roles', ...read, C.getRoles);
router.get('/admin-console/activity', ...read, C.getActivity);
router.get('/admin-console/security', ...read, C.getSecurity);
router.get('/admin-console/data', ...read, C.getData);
router.post('/admin-console/data/test-users', ...write, C.cleanTestUsers);
router.get('/admin-console/settings', ...read, C.getSettings);

module.exports = router;
