#!/usr/bin/env node
/**
 * End-to-end smoke test (Playwright, headless Chromium with hardware WebGL where available).
 * Loads the app, exercises every view mode, panel tab, the control desk, backstop/aux scenarios, CSV export,
 * the language switch and the cinematic; fails on any page error or console error. Screenshots → screenshots/.
 *
 *   npm run test:smoke            (uses an in-process Vite server)
 *   npm run test:smoke -- --headed
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launchBrowser, gpuInfo, ROOT } from './lib/server.mjs';

const headed = process.argv.includes('--headed');
const OUT = path.join(ROOT, 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  — ${info}` : ''}`);
  if (!ok) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { server, url } = await startServer();
const browser = await launchBrowser({ headless: !headed });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

try {
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  console.log(`GPU: ${await gpuInfo(page)}`);
  check('App boots (window.__ready)', true);
  check('Disclaimer visible in top bar', /not an official FLENDER/i.test(await page.textContent('#topbar')));
  const desig = await page.evaluate(() => window.__app.d.designation);
  check('Default designation B3SH 09', desig === 'B3SH 09', desig);
  await page.evaluate(() => window.__app.command('startMain', 1));
  await sleep(3500);
  const s = await page.evaluate(() => window.__app.sample);
  check('Main drive runs (DOL)', /MAIN_RUNNING/.test(s.state) && Math.abs(s.nLss - 26) < 1, `${s.state}, n2 ${s.nLss.toFixed(2)} rpm`);
  check('P2 ≈ configured 71 kW', Math.abs(s.Pout - 71) < 4, `${s.Pout.toFixed(1)} kW`);

  // every view mode via the view bar
  const views = await page.evaluate(() => [...document.querySelectorAll('.vbtn')].map((b) => ({ id: b.dataset.view, dis: b.disabled })));
  for (const v of views) {
    if (v.dis) continue;
    await page.click(`.vbtn[data-view="${v.id}"]`);
    await sleep(1500);
    const mode = await page.evaluate(() => window.__app.view.mode);
    check(`View ${v.id}`, mode === v.id);
    await page.screenshot({ path: path.join(OUT, `view-${v.id}.png`) });
  }

  // every panel tab
  const tabs = await page.$$eval('.tabs button', (b) => b.length);
  for (let i = 0; i < tabs; i++) {
    await page.click(`.tabs button >> nth=${i}`);
    await sleep(350);
    const len = await page.evaluate(() => document.querySelector('.panel-b').innerText.length);
    const name = await page.evaluate((k) => document.querySelectorAll('.tabs button')[k].innerText.replace(/\s+/g, ' ').trim(), i);
    check(`Panel tab "${name}" renders`, len > 400, `${len} chars`);
    await page.screenshot({ path: path.join(OUT, `panel-${i + 1}.png`) });
  }

  // backstop: stop the loaded conveyor → backstop locks
  await page.click('.vbtn[data-view="backstop"]');
  await page.evaluate(() => window.__app.command('stopMain'));
  await page.waitForFunction(() => /LOCKED/.test(window.__app.sample.backstop), null, { timeout: 20000 });
  const bs = await page.evaluate(() => window.__app.sample);
  check('Backstop locks after stop with load', /LOCKED/.test(bs.backstop), `Tbs ${(bs.Tbs / 1000).toFixed(2)} kNm`);
  const rev = await page.evaluate(() => window.__app.command('startMain', -1));
  check('Reverse start rejected with backstop', rev === false);

  // auxiliary maintenance drive (no-load) and interlock
  await page.evaluate(() => { const a = window.__app; a.set({ auxDrive: 'maintenance', loaded: false }, { rebuild: true }); a.command('resetSim'); a.setView('aux'); a.command('startAux', 1); });
  await sleep(6000);
  const ax = await page.evaluate(() => window.__app.sample);
  check('Aux drive runs through overrunning clutch', /AUX_RUNNING/.test(ax.state) && ax.nLss > 0.5 && ax.nLss < 5, `${ax.state}, n2 ${ax.nLss.toFixed(3)} rpm, clutch ${ax.clutch}`);
  const il = await page.evaluate(() => window.__app.command('startMain', 1));
  check('Main start interlocked while aux runs', il === false);
  await page.screenshot({ path: path.join(OUT, 'scenario-aux.png') });
  await page.evaluate(() => window.__app.command('stopAux'));

  // fault injection → monitoring spectrum
  await page.evaluate(() => { const a = window.__app; a.set({ auxDrive: 'none', loaded: true, faults: { pitting: true } }, { rebuild: true }); a.command('resetSim'); a.command('startMain', 1); a.setView('external'); });
  await page.click('.tabs button >> nth=4');
  await sleep(4000);
  check('Monitoring canvases present', (await page.$$('.panel-b canvas')).length >= 2);
  await page.screenshot({ path: path.join(OUT, 'monitor-pitting.png') });

  // CSV export
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('text=Export CSV')]);
  const csvPath = path.join(OUT, 'dashboard-export.csv');
  await dl.saveAs(csvPath);
  const csv = fs.readFileSync(csvPath, 'utf8');
  check('CSV export with disclaimer header and rows', /simulat/i.test(csv.split('\n')[0] + csv.split('\n')[1]) && csv.split('\n').length > 10, `${csv.split('\n').length} lines`);

  // selection wizard: catalogue example
  await page.click('.tabs button >> nth=5');
  await page.click('text=Load catalogue example');
  await sleep(200);
  const runBtn = await page.$('.panel-b .btn-accent');
  if (runBtn) await runBtn.click();
  await sleep(300);
  const selTxt = await page.textContent('.panel-b');
  check('Selection wizard returns B3 size 9 candidate', /B3/.test(selTxt) && /\b9\b/.test(selTxt));

  // German
  await page.click('#topbar button >> text="DE"');
  await sleep(300);
  check('Language switch to German', /Konfigur|Betrieb|Lernen/.test(await page.textContent('.tabs')));
  await page.screenshot({ path: path.join(OUT, 'lang-de.png') });
  await page.click('#topbar button >> text="EN"');

  // cinematic: start, advance, caption visible
  await page.evaluate(() => window.__app.cinematic.play());
  await sleep(4500);
  const cap = await page.evaluate(() => ({ on: document.getElementById('caption').classList.contains('on'), txt: document.getElementById('caption').innerText }));
  check('Cinematic caption shown', cap.on && cap.txt.length > 10, cap.txt.split('\n')[1] || '');
  await page.screenshot({ path: path.join(OUT, 'cinematic.png') });
  await page.evaluate(() => window.__app.cinematic.stop());

  check('No page/console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
} catch (e) {
  check('Smoke test ran to completion', false, e.stack);
} finally {
  await browser.close();
  await server.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll smoke checks passed');
process.exit(failures ? 1 : 0);
