// Screenshot helper for the analyst preview (fake data). node scripts/analyst-shot.cjs <url> <out.png> [w] [h] [js-to-run-before]
const puppeteer = require('puppeteer-core');
(async () => {
  const [url, out, w, h, js] = process.argv.slice(2);
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: +w || 1440, height: +h || 1000 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('currentUser', 'analyst-fixture'); localStorage.setItem('authToken', 'local-fixture-not-a-real-token');
    localStorage.setItem('evidUser_analyst-fixture', JSON.stringify({ role: 'forensic_analyst', full_name: 'Asha Verma' }));
  });
  await p.goto(url, { waitUntil: 'networkidle2' }).catch(() => {});
  await new Promise((r) => setTimeout(r, 1800));
  if (js) { await p.evaluate(js); await new Promise((r) => setTimeout(r, 1500)); }
  await p.screenshot({ path: out, fullPage: !!process.env.FULL });
  console.log('errors:', JSON.stringify(errs.slice(0, 8)));
  await b.close();
})();
