const express = require('express');
const router = express.Router();
const { requireRole } = require('../middleware/authorization');
const { getOverview, listEvents, issueAuditReport } = require('../controllers/auditorController');

router.get('/auditor/overview', requireRole('auditor', 'admin'), getOverview);
router.get('/auditor/events', requireRole('auditor', 'admin'), listEvents);
router.post('/auditor/report', requireRole('auditor'), issueAuditReport);

module.exports = router;
