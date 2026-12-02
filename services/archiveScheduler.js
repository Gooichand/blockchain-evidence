/**
 * Cloud Custodian: scheduled re-check of sealed archives.
 *
 * Every night (03:17 UTC, after the 02:17 evidence scan) each sealed archive
 * whose last check is older than 24 hours is compared with the live records,
 * and its files are re-hashed when file storage is reachable. A mismatch
 * records a TAMPERED check and notifies the Custodian, Evidence Managers,
 * Auditors and Admins. A startup catch-up covers Render sleeps and deploys.
 */
const cron = require('node-cron');
const { runDueChecks } = require('../controllers/custodianController');

let running = false;
async function run(label) {
  if (running) return null;
  running = true;
  try {
    const r = await runDueChecks(24);
    console.log(`Archive checks (${label}): ${r.checked} checked, ${r.tampered} tampered`);
    return r;
  } catch (e) {
    console.error('Archive check run failed:', e.message);
    return null;
  } finally { running = false; }
}

function startArchiveScheduler() {
  cron.schedule('17 3 * * *', () => run('nightly'), { timezone: 'UTC' });
  setTimeout(() => run('startup catch-up'), 90 * 1000).unref();
  console.log('Archive scheduler started (nightly 03:17 UTC + startup catch-up)');
}

module.exports = { startArchiveScheduler, run };
