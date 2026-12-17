/* Evidence page handover button - local fixture UI test. Not an authenticated production/live test.
 *
 * Covers the Investigator -> Evidence Manager handover entry point on evidence.html:
 * the button appears for an investigator identity stored the way the app stores it
 * (currentUser holds the wallet/email key, evidUser_<key> holds the role), the dialog
 * opens for titles containing quotes and apostrophes, the handover posts to
 * /api/evidence/:id/transfer, and a non-investigator never sees the button.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '../public');
const screenshotDir = path.resolve(process.env.SCREENSHOT_DIR || 'test-results/test-evidence-handover-ui');
fs.mkdirSync(screenshotDir, { recursive: true });
const csp = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'";
const mime = { '.js': 'application/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon' };

// ---- labelled fixture data (never production records) ----
const QUOTED_TITLE = "Ramesh's laptop image";
const DOUBLE_QUOTE_TITLE = 'Drive "B" snapshot';
const PLAIN_TITLE = 'Hard disk image';
const evidence = [
  { id: 1, title: QUOTED_TITLE, type: 'disk', case_id: 7, status: 'Sealed', hash: 'a'.repeat(64), timestamp: '2026-12-01T09:00:00Z' },
  { id: 2, title: DOUBLE_QUOTE_TITLE, type: 'disk', case_id: 7, status: 'Sealed', hash: 'b'.repeat(64), timestamp: '2026-12-01T09:05:00Z' },
  { id: 3, title: PLAIN_TITLE, type: 'disk', case_id: 7, status: 'Sealed', hash: 'c'.repeat(64), timestamp: '2026-12-01T09:10:00Z' },
];
const managers = [{ user: 'mgr-fixture', name: 'Manager Fixture', role: 'evidence_manager' }];
const transfers = [];

const server = http.createServer((req, res) => {
  res.setHeader('Content-Security-Policy', csp);
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    const apiPath = url.pathname.replace(/^\/api/, '');
    res.setHeader('Content-Type', 'application/json');
    if (apiPath === '/evidence' && req.method === 'GET') {
      return res.end(JSON.stringify({ success: true, data: evidence, pagination: { total: evidence.length, limit: 15, offset: 0 } }));
    }
    if (apiPath === '/tags') return res.end(JSON.stringify({ success: true, tags: [] }));
    if (apiPath === '/transfers/recipients') return res.end(JSON.stringify({ success: true, recipients: managers }));
    const m = apiPath.match(/^\/evidence\/(\d+)\/transfer$/);
    if (m && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        transfers.push({ id: Number(m[1]), body: JSON.parse(body || '{}') });
        res.end(JSON.stringify({ success: true, transfer: { id: 900, evidence_id: Number(m[1]), status: 'pending' } }));
      });
      return;
    }
    res.statusCode = 503;
    return res.end(JSON.stringify({ success: false, error: 'Local fixture: endpoint not stubbed.' }));
  }
  const filename = path.resolve(root, '.' + (url.pathname === '/' ? '/evidence.html' : url.pathname));
  if (!filename.startsWith(root + path.sep) || !fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
    res.statusCode = 404;
    return res.end('Not found');
  }
  res.setHeader('Content-Type', mime[path.extname(filename)] || 'application/octet-stream');
  res.end(fs.readFileSync(filename));
});

async function launch() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The page confirms with alert(); dismiss it so the dialog never blocks the run.
  page.on('dialog', (d) => d.dismiss());
  // Serve config.js with a same-origin API base so the fixture server answers every call.
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (req.url().endsWith('/config.js')) {
      const body = fs.readFileSync(path.join(root, 'config.js'), 'utf8') +
        "\nwindow.config = Object.assign({}, window.config, { API_BASE_URL: '/api' });\n";
      return req.respond({ status: 200, contentType: 'application/javascript', body });
    }
    return req.continue();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  return { browser, page, errors, base };
}

// Local fixture identity only, never an actual account or token.
async function signIn(page, key, user) {
  await page.evaluateOnNewDocument((k, u) => {
    localStorage.setItem('currentUser', k);
    localStorage.setItem('authToken', 'local-fixture-not-a-real-token');
    localStorage.setItem('evidUser_' + k, JSON.stringify(u));
    window.lucide = { createIcons() {}, icons: {} };
  }, key, user);
}

async function openPage(page, base) {
  await page.goto(base + '/evidence.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelectorAll('#evBody tr').length >= 3, { timeout: 20000 });
}

const clickHandover = (page, title) => page.evaluate((t) => {
  const row = [...document.querySelectorAll('#evBody tr')].find((tr) => tr.textContent.includes(t));
  if (!row) throw new Error('row not found: ' + t);
  row.querySelector('.btn-primary').click();
}, title);

const dialogTitle = (page) => page.$eval('#hoWho', () => document.querySelector('#hoWho').closest('div').querySelector('p').textContent);

async function main() {
  const { browser, page, errors, base } = await launch();
  try {
    await signIn(page, 'inv-fixture', { role: 'investigator', full_name: 'Investigator Fixture', walletAddress: 'inv-fixture' });
    await openPage(page, base);

    const rows = await page.$$eval('#evBody tr', (trs) => trs.map((t) => t.textContent.replace(/\s+/g, ' ').trim()));
    assert.equal(rows.length, 3);
    assert.match(rows[0], /Ramesh's laptop image/);

    // 1. The handover button is offered to an investigator whose role is stored under evidUser_<key>.
    const labels = await page.$$eval('#evBody button', (bs) => bs.map((b) => b.textContent.trim()));
    assert.equal(labels.filter((l) => l === 'Hand over').length, 3, 'one Hand over button per evidence row: ' + JSON.stringify(labels));

    // 2. A title with an apostrophe opens the dialog and keeps the exact title.
    await clickHandover(page, QUOTED_TITLE);
    await page.waitForSelector('#hoWho');
    let shown = await dialogTitle(page);
    assert.ok(shown.includes(QUOTED_TITLE), 'dialog names the evidence: ' + shown);
    assert.equal(await page.$eval('#hoWho option', (o) => o.value), 'mgr-fixture');
    await page.screenshot({ path: screenshotDir + '/handover-dialog-quoted-title.png' });
    await page.type('#hoReason', 'Fixture reason: hand over the seized laptop image');
    await page.click('#hoSend');
    await page.waitForFunction(() => !document.querySelector('#hoWho'));
    assert.deepEqual(transfers.map((t) => t.id), [1]);
    assert.equal(transfers[0].body.to_user, 'mgr-fixture');
    assert.match(transfers[0].body.reason, /hand over the seized laptop image/);

    // 3. A title with a double quote opens too, for the right evidence id.
    await page.waitForFunction(() => document.querySelectorAll('#evBody tr').length >= 3);
    await clickHandover(page, DOUBLE_QUOTE_TITLE);
    await page.waitForSelector('#hoWho');
    shown = await dialogTitle(page);
    assert.ok(shown.includes(DOUBLE_QUOTE_TITLE), 'dialog names the evidence: ' + shown);
    await page.click('#hoCancel');
    await page.waitForFunction(() => !document.querySelector('#hoWho'));

    // 4. An empty reason is refused before any request is sent.
    await clickHandover(page, PLAIN_TITLE);
    await page.waitForSelector('#hoWho');
    await page.evaluate(() => { window.__alerts = []; window.alert = (m) => window.__alerts.push(String(m)); });
    await page.click('#hoSend');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(transfers.length, 1, 'no request without a reason');
    assert.match(await page.evaluate(() => window.__alerts.join(' | ')), /why the evidence is being handed over/i);
    await page.click('#hoCancel');
    await page.waitForFunction(() => !document.querySelector('#hoWho'));
    assert.deepEqual(errors, []);

    // 5. A non-investigator never gets the handover entry point.
    await signIn(page, 'mgr-fixture', { role: 'evidence_manager', full_name: 'Manager Fixture', walletAddress: 'mgr-fixture' });
    await openPage(page, base);
    const managerLabels = await page.$$eval('#evBody button', (bs) => bs.map((b) => b.textContent.trim()));
    assert.equal(managerLabels.filter((l) => l === 'Hand over').length, 0, 'manager sees no Hand over button: ' + JSON.stringify(managerLabels));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
}

main().then(() => { console.log('PASS: test-evidence-handover-ui'); process.exit(0); })
  .catch((e) => { console.error('FAIL: test-evidence-handover-ui'); console.error(e && (e.stack || e.message)); process.exit(1); });
