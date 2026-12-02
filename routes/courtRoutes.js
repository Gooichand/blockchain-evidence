const express = require('express');
const router = express.Router();
const { requireRole } = require('../middleware/authorization');
const { issueCourtRecord, issueCourtOrder, getOverview, complyOrder, getCaseFile, listRecords } = require('../controllers/courtController');

router.post('/court/order', requireRole('court_official'), issueCourtOrder);
router.post('/court/record', requireRole('court_official'), issueCourtRecord);
router.post('/court/comply', requireRole('evidence_manager', 'admin'), complyOrder);
router.get('/court/overview', requireRole('court_official', 'admin', 'auditor'), getOverview);
router.get('/court/casefile/:evidenceId', requireRole('court_official', 'admin'), getCaseFile);
router.get('/court/orders', requireRole('court_official', 'evidence_manager', 'legal_professional', 'admin', 'auditor'), listRecords);

module.exports = router;
