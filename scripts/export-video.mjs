#!/usr/bin/env node
/**
 * Deterministic MP4 export of the cinematic engineering tour (Playwright + FFmpeg).
 *
 * The page runs in capture mode (?capture): no requestAnimationFrame loop. For every output frame the script calls
 * window.__capture.frame(fps), which advances the simulator, camera tween and captions by exactly 1/fps seconds,
 * then takes a screenshot that is piped into FFmpeg (H.264, yuv420p, +faststart). The result is identical on every
 * run regardless of machine speed.
 *
 *   npm run export:video                                   → Full HD, 30 fps, landscape, no UI, English
 *   npm run export:video -- --res 4k --fps 60
 *   npm run export:video -- --orientation portrait --ui
 *   npm run export:video -- --lang de --out exports/tour-de.mp4
 *   npm run export:video -- --seconds 10                   → first 10 s only (quick check)
 *
 * Options
 *   --res fhd|4k               1920×1080 / 3840×2160 (portrait swaps width and height)
 *   --fps 30|60
 *   --orientation landscape|portrait
 *   --ui | --no-ui             include the application UI (panel, view bar, dashboard) or render the 3-D scene,
 *                              captions and labels only (default --no-ui)
 *   --lang en|de
 *   --crf <n>                  x264 quality (default 18; lower = better)
 *   --seconds <n>              limit the duration
 *   --out <file.mp4>
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { startServer, launchBrowser, gpuInfo, ROOT } from './lib/server.mjs';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def; };
const flag = (name) => argv.includes(`--${name}`);

const res = opt('res', 'fhd').toLowerCase();
const fps = Number(opt('fps', '30'));
const orientation = opt('orientation', 'landscape').toLowerCase();
const ui = flag('ui') && !flag('no-ui');
const lang = opt('lang', 'en');
const crf = Number(opt('crf', '18'));
const limit = opt('seconds') ? Number(opt('seconds')) : null;

if (!['fhd', '4k'].includes(res)) throw new Error('--res must be fhd or 4k');
if (![30, 60].includes(fps)) throw new Error('--fps must be 30 or 60');
if (!['landscape', 'portrait'].includes(orientation)) throw new Error('--orientation must be landscape or portrait');

const [W0, H0] = res === '4k' ? [3840, 2160] : [1920, 1080];
const [W, H] = orientation === 'portrait' ? [H0, W0] : [W0, H0];
// render 4K at device scale factor 2 so that HTML captions/labels keep their designed size
const dpr = res === '4k' ? 2 : 1;
const out = path.resolve(ROOT, opt('out', `exports/gearbox-tour-${res}-${fps}fps-${orientation}${ui ? '-ui' : ''}-${lang}.mp4`));
fs.mkdirSync(path.dirname(out), { recursive: true });

console.log(`Export: ${W}×${H} @ ${fps} fps, ${orientation}, UI ${ui ? 'on' : 'off'}, ${lang.toUpperCase()} → ${path.relative(ROOT, out)}`);
if (ui && orientation === 'portrait') console.log('note: the desktop UI is designed for landscape; portrait with UI crops the 3-D view.');

const { server, url } = await startServer();
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: W / dpr, height: H / dpr }, deviceScaleFactor: dpr });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(`${url}?capture${ui ? '' : '&noui'}&lang=${lang}`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
console.log(`GPU: ${await gpuInfo(page)}`);
await page.evaluate(() => document.fonts.ready);
const info = await page.evaluate((o) => window.__capture.setup(o), { ui });
console.log(`canvas ${info.w}×${info.h}, film ${info.duration.toFixed(1)} s`);
if (info.w !== W || info.h !== H) console.log(`warning: canvas size ${info.w}×${info.h} differs from target ${W}×${H}`);

await page.evaluate(() => window.__capture.start());
const total = Math.ceil((limit ? Math.min(limit, info.duration) : info.duration) * fps);

const ff = spawn(ffmpegPath, [
  '-y', '-loglevel', 'error',
  '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
  '-vf', `scale=${W}:${H}:flags=lanczos,format=yuv420p`,
  '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-profile:v', 'high',
  '-r', String(fps), '-movflags', '+faststart',
  '-metadata', 'title=Industrial Gearbox Engineering Simulator — cinematic tour',
  '-metadata', 'comment=Independent educational simulator inspired by FLENDER industrial gear units; not an official FLENDER tool. Simulated values.',
  out,
], { stdio: ['pipe', 'inherit', 'inherit'] });
const ffDone = new Promise((resolve, reject) => { ff.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${c}`)))); ff.on('error', reject); });
const write = (buf) => new Promise((resolve) => { if (!ff.stdin.write(buf)) ff.stdin.once('drain', resolve); else resolve(); });

const t0 = Date.now();
for (let f = 0; f < total; f++) {
  const st = await page.evaluate((r) => window.__capture.frame(r), fps);
  const buf = await page.screenshot({ type: 'jpeg', quality: 95, animations: 'disabled', caret: 'hide' });
  await write(buf);
  if (f % fps === 0 || f === total - 1) {
    const el = (Date.now() - t0) / 1000;
    const eta = (el / (f + 1)) * (total - f - 1);
    process.stdout.write(`\rframe ${f + 1}/${total}  film t=${st.t.toFixed(1)} s  elapsed ${el.toFixed(0)} s  ETA ${eta.toFixed(0)} s   `);
  }
  if (st.done) break;
}
ff.stdin.end();
await ffDone;
console.log(`\nwrote ${path.relative(ROOT, out)} (${(fs.statSync(out).size / 1e6).toFixed(1)} MB)`);
if (errors.length) console.log(`page reported ${errors.length} error(s):\n  ${errors.slice(0, 5).join('\n  ')}`);
await browser.close();
await server.close();
