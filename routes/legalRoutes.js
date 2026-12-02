const express = require('express');
const router = express.Router();
const { requireRole } = require('../middleware/authorization');
const { issueLegalOpinion, getCaseFile, listOpinions } = require('../controllers/legalController');

router.post('/legal/opinion', requireRole('legal_professional'), issueLegalOpinion);
router.get('/legal/casefile/:evidenceId', requireRole('legal_professional', 'admin'), getCaseFile);
router.get('/legal/opinions', requireRole('legal_professional', 'evidence_manager', 'court_official', 'admin', 'auditor'), listOpinions);

module.exports = router;
