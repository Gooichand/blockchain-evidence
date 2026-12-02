const express = require('express');
const router = express.Router();
const { requireRole } = require('../middleware/authorization');
const { getOverview, getArchive, verifyArchive, retrieve, setRetention } = require('../controllers/custodianController');

// Cloud Custodian owns the archive. Auditors may read it, never change it.
router.get('/custodian/overview', requireRole('cloud_custodian', 'admin', 'auditor'), getOverview);
router.get('/custodian/archive/:caseId', requireRole('cloud_custodian', 'admin', 'auditor'), getArchive);
router.post('/custodian/verify', requireRole('cloud_custodian', 'admin'), verifyArchive);
router.post('/custodian/retrieve', requireRole('cloud_custodian', 'admin'), retrieve);
router.post('/custodian/retention', requireRole('cloud_custodian', 'admin'), setRetention);

module.exports = router;
