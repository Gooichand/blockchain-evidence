const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/requireAuth');
const { intakeQueue, acceptIntake } = require('../controllers/intakeController');

// Investigator -> Evidence Manager intake (handover). The queue is computed
// from custody state, so an upload lands here without a separate send step.
router.get('/intake/queue', requireAuth, intakeQueue);
router.post('/intake/:id/accept', requireAuth, acceptIntake);

module.exports = router;
