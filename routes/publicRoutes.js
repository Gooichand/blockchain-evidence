const express = require('express');
const router = express.Router();
const { verificationLimiter } = require('../middleware/rateLimiters');
const {
  getStatistics,
  getPublicCases,
  getPublicCaseById,
  getPublicCaseEvidence,
  getPublicEvidence,
  verifyEvidence,
} = require('../controllers/publicController');
const { publicRegistry, publicCase } = require('../controllers/courtReleaseController');

// Court-released cases (only what the Court chose to publish)
router.get('/public/court/cases', publicRegistry);
router.get('/public/court/cases/:ref', publicCase);

// Public Viewer transparency endpoints (read-only, anonymous-safe)
router.get('/public/statistics', getStatistics);
router.get('/public/cases', getPublicCases);
router.get('/public/cases/:id', getPublicCaseById);
router.get('/public/cases/:id/evidence', getPublicCaseEvidence);
router.get('/public/evidence', getPublicEvidence);
router.post('/public/verify', verificationLimiter, verifyEvidence);

module.exports = router;
