#!/usr/bin/env node
/**
 * End-to-end smoke test (Playwright, headless Chromium with hardware WebGL where available).
 * Loads the app, exercises every view mode, panel tab, the control desk, backstop/aux scenarios, CSV export,
 * the language switch and the cinematic; fails on any page error or console error. Screenshots → screenshots/.
 *
 *   npm run test:smoke            (uses an in-process Vite server)
 *   npm run test:smoke -- --headed
 *   npm run test:smoke -- --part=views | panels | options   (independent parts, can run at the same time)
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launchBrowser, gpuInfo, ROOT } from './lib/server.mjs';

const headed = process.argv.includes('--headed');
const part = process.argv.find((a) => a.startsWith('--part='))?.slice(7);
const runs = (p) => !part || part === p;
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
const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

/** Advance the simulation by simulated seconds (independent of the drawing speed of the machine); stop early if `until` holds. */
const sim = (sec, until = () => false) => page.evaluate(([n, src]) => {
  const stop = (0, eval)(`(${src})`);
  for (let i = 0; i < n * 20 && !stop(); i++) window.__app.advance(0.05);
}, [sec, until.toString()]);
/** Finish the camera flight and the exploded-view movement, then let one frame draw. */
const settle = async () => {
  await page.evaluate(() => { const v = window.__app.view; for (let i = 0; i < 60; i++) v.update(0.05); });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
};

try {
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  const gpu = await gpuInfo(page);
  console.log(`GPU: ${gpu}`);
  // without a graphics card: draw the 3-D canvas at a lower resolution (the checks do not depend on it)
  if (/SwiftShader|llvmpipe/i.test(gpu)) await page.evaluate(() => { const { stage } = window.__app; stage.renderer.setPixelRatio(0.4); stage.resize(); stage.lights.key.shadow.mapSize.set(512, 512); stage.lights.key.shadow.map?.dispose(); stage.lights.key.shadow.map = null; });
  check('App boots (window.__ready)', true);

  // start screen
  const starting = () => page.evaluate(() => document.body.classList.contains('starting'));
  check('Start screen opens on a plain visit', await starting());
  if (runs('options')) {
    await page.click('[data-k="famH"]');
    let c = await page.evaluate(() => ({ t: window.__app.cfg.type, d: window.__app.d.designation }));
    check('Start screen: helical family chosen', c.t === 'H3', c.d);
    await page.click('.st-step .seg button >> text="2"');
    await page.click('.picks [data-k="size12"]');
    c = await page.evaluate(() => { const a = window.__app; return { d: a.d.designation, err: a.d.msgs.filter((m) => m.level === 'error').length, P2: a.cfg.P2, P: a.cfg.motorP }; });
    check('Start screen: stages and size applied, no configuration error', /^H2.* 12$/.test(c.d) && c.err === 0 && c.P >= c.P2, `${c.d}, P2 ${c.P2} kW, motor ${c.P} kW`);
    await page.screenshot({ path: path.join(OUT, 'start.png') });
  }
  await page.click('.start .btn-ghost'); // catalogue example
  check('Start screen closes with the catalogue example', !(await starting()));
  check('Disclaimer visible in top bar', /not an official FLENDER/i.test(await page.textContent('#topbar')));
  const desig = await page.evaluate(() => window.__app.d.designation);
  check('Default designation B3SH 09', desig === 'B3SH 09', desig);
  await page.evaluate(() => window.__app.command('startMain', 1));
  await sim(6);
  const s = await page.evaluate(() => window.__app.sample);
  check('Main drive runs (DOL)', /MAIN_RUNNING/.test(s.state) && Math.abs(s.nLss - 26) < 1, `${s.state}, n2 ${s.nLss.toFixed(2)} rpm`);
  check('P2 ≈ configured 71 kW', Math.abs(s.Pout - 71) < 4, `${s.Pout.toFixed(1)} kW`);

  if (runs('views')) {
  // every view mode via the view column
  const views = await page.evaluate(() => [...document.querySelectorAll('.vbtn')].map((b) => ({ id: b.dataset.view, dis: b.disabled })));
  for (const v of views) {
    if (v.dis) continue;
    await page.click(`.vbtn[data-view="${v.id}"]`);
    await settle();
    const mode = await page.evaluate(() => window.__app.view.mode);
    check(`View ${v.id}`, mode === v.id);
    await page.screenshot({ path: path.join(OUT, `view-${v.id}.png`) });
  }

  }

  if (runs('panels')) {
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
  await sim(20, () => /LOCKED/.test(window.__app.sample.backstop));
  const bs = await page.evaluate(() => window.__app.sample);
  check('Backstop locks after stop with load', /LOCKED/.test(bs.backstop), `Tbs ${(bs.Tbs / 1000).toFixed(2)} kNm`);
  const rev = await page.evaluate(() => window.__app.command('startMain', -1));
  check('Reverse start rejected with backstop', rev === false);

  // auxiliary maintenance drive (no-load) and interlock
  await page.evaluate(() => { const a = window.__app; a.set({ auxDrive: 'maintenance', loaded: false }, { rebuild: true }); a.command('resetSim'); a.setView('aux'); a.command('startAux', 1); });
  await sim(8);
  const ax = await page.evaluate(() => window.__app.sample);
  check('Aux drive runs through overrunning clutch', /AUX_RUNNING/.test(ax.state) && ax.nLss > 0.5 && ax.nLss < 5, `${ax.state}, n2 ${ax.nLss.toFixed(3)} rpm, clutch ${ax.clutch}`);
  const il = await page.evaluate(() => window.__app.command('startMain', 1));
  check('Main start interlocked while aux runs', il === false);
  await page.screenshot({ path: path.join(OUT, 'scenario-aux.png') });
  await page.evaluate(() => window.__app.command('stopAux'));

  // fault injection → monitoring spectrum
  await page.evaluate(() => { const a = window.__app; a.set({ auxDrive: 'none', loaded: true, faults: { pitting: true } }, { rebuild: true }); a.command('resetSim'); a.command('startMain', 1); a.setView('external'); });
  await page.click('.tabs button >> nth=4');
  await sim(4);
  check('Monitoring canvases present', (await page.$$('.panel-b canvas')).length >= 2);
  await page.screenshot({ path: path.join(OUT, 'monitor-pitting.png') });

  // CSV export (chart area open)
  await page.click('.dash-tg');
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

  }

  if (runs('options')) {
    // option cards: choose a variant in the UI → configuration, 3-D part and status follow
    await page.click('.tabs button >> nth=0');
    await page.click('[data-opt="backstop"] [data-choice="torqueLimiting"]');
    let o = await page.evaluate(() => ({ t: window.__app.cfg.backstopType, v: window.__app.view.mode, p: !!window.__app.unit.parts.backstop }));
    check('Option card: torque-limiting backstop fitted and shown', o.t === 'torqueLimiting' && o.v === 'backstop' && o.p);
    await page.screenshot({ path: path.join(OUT, 'option-backstop.png') });
    await page.click('[data-opt="aux"] .opt-h');
    await page.click('[data-opt="aux"] [data-choice="maintenance"]');
    o = await page.evaluate(() => ({ a: window.__app.cfg.auxDrive, v: window.__app.view.mode, p: !!window.__app.unit.parts.auxMotor }));
    check('Option card: auxiliary drive fitted and shown', o.a === 'maintenance' && o.v === 'aux' && o.p);
    await page.screenshot({ path: path.join(OUT, 'option-aux.png') });

    // expert check: remove the backstop → problem with a fix button → fixed
    await page.click('[data-opt="backstop"] .opt-h');
    await page.click('[data-opt="backstop"] [data-choice="none"]');
    check('Removing the backstop leaves the backstop view', await page.evaluate(() => window.__app.view.mode === 'external'));
    check('Expert check reports the missing backstop', (await page.textContent('#btnCheck')).includes('problem'));
    await page.click('[data-find="runback"] .btn-fix');
    check('Expert check: the fix fits a backstop', await page.evaluate(() => window.__app.cfg.backstop && !document.querySelector('[data-find="runback"]')));

    // every type × every selectable variant builds, and a fitted option has its part in the model
    const m = await page.evaluate(async () => {
      const { optionBoard } = await import('/src/app/options.js');
      const { unitPatch, DEFAULTS } = await import('/src/app/config.js');
      const a = window.__app, bad = [];
      let n = 0;
      for (const type of ['H1', 'H2', 'H3', 'H4', 'B2', 'B3', 'B4']) {
        a.set(structuredClone(DEFAULTS));
        a.set(unitPatch(a.cfg, { type }));
        const base = structuredClone(a.cfg);
        for (const o of optionBoard(a.cfg, a.d)) for (const c of o.choices) {
          if (c.status === 'blocked') continue;
          try {
            Object.assign(a.cfg, structuredClone(base));
            a.set({ ...c.patch }, { rebuild: true });
            n++;
            const now = optionBoard(a.cfg, a.d).find((x) => x.id === o.id);
            const id = now.choices.find((x) => x.active)?.id;
            if (id !== c.id) bad.push(`${type} ${o.id}: ${c.id} → ${id}`);
            if (now.part && !['none', 'off', 'splash'].includes(c.id) && !a.unit.parts[now.part]) bad.push(`${type} ${o.id}=${c.id}: no 3-D part ${now.part}`);
          } catch (e) { bad.push(`${type} ${o.id}=${c.id}: ${e.message}`); }
        }
        await new Promise((r) => setTimeout(r, 0));
      }
      return { n, bad };
    });
    check(`Every type × option variant builds with its part (${m.n} models)`, m.bad.length === 0, m.bad.slice(0, 12).join(' | '));

    // the start screen never covers a deep link
    const p2 = await ctx.newPage();
    p2.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await p2.goto(`${url}${url.includes('?') ? '&' : '?'}type=H3&lang=de`);
    await p2.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
    check('Deep link opens without the start screen', await p2.evaluate(() => !document.body.classList.contains('starting') && window.__app.cfg.type === 'H3'));
    await p2.close();
  }

  if (runs('views')) {
  // cinematic: start, advance, caption visible
  await page.evaluate(() => window.__app.cinematic.play());
  await page.waitForFunction(() => document.getElementById('caption').classList.contains('on'), null, { timeout: 20000 });
  await sleep(800);
  const cap = await page.evaluate(() => ({ on: document.getElementById('caption').classList.contains('on'), txt: document.getElementById('caption').innerText }));
  check('Cinematic caption shown', cap.on && cap.txt.length > 10, cap.txt.split('\n')[1] || '');
  await page.screenshot({ path: path.join(OUT, 'cinematic.png') });
  await page.evaluate(() => window.__app.cinematic.stop());

  }

  check('No page/console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
} catch (e) {
  check('Smoke test ran to completion', false, e.stack);
} finally {
  await browser.close();
  await server.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll smoke checks passed');
process.exit(failures ? 1 : 0);
