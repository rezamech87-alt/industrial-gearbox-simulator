import { h, tr, fmt, seg, select, toggle, button, TAGS } from './dom.js';
import { DEFAULTS, unitPatch, matchDrive, ratiosForMode, APP_OPTIONS } from '../app/config.js';
import { TYPES, typeFamily } from '../data/catalog.js';
import { APP_LABEL } from './panels/configure.js';

/**
 * Start screen: choose family → stages → size → ratio next to the live 3-D model. Every choice is applied at once, so
 * the model on the right always shows the chosen unit. Skipped for deep links, capture mode and the film (see main.js).
 */
const TEXT = {
  H: {
    name: ['Helical gear unit', 'Stirnradgetriebe'],
    use: ['Input and output shafts are parallel. The motor stands beside the machine.', 'Antriebs- und Abtriebswelle liegen parallel. Der Motor steht neben der Maschine.'],
  },
  B: {
    name: ['Bevel-helical gear unit', 'Kegelstirnradgetriebe'],
    use: ['The input shaft is at 90° to the output. The motor lies along the conveyor and saves width.', 'Die Antriebswelle steht im 90°-Winkel zum Abtrieb. Der Motor liegt längs am Förderer und spart Breite.'],
  },
};
const SVG = 'http://www.w3.org/2000/svg';

/** Schematic plan view of the gear train: shafts as lines, wheels as bars seen from above. */
function schematic(type) {
  const s = document.createElementNS(SVG, 'svg');
  const n = Number(type[1]), B = type[0] === 'B';
  const pairs = B ? n - 1 : n; // helical pairs
  const x0 = B ? 62 : 34, x1 = 142, step = (x1 - x0) / pairs;
  let g = `<rect x="20" y="14" width="150" height="52" rx="3" class="sc-h"/>`;
  const xs = Array.from({ length: pairs + 1 }, (_, i) => x0 + i * step);
  if (B) g += `<path d="M2 40H46" class="sc-in"/><path d="M42 34L50 28V52L42 46Z M${x0 - 10} 26L${x0 + 6} 20V25L${x0 - 6} 30Z" class="sc-g"/>`;
  xs.forEach((x, i) => {
    const input = !B && i === 0, output = i === pairs;
    g += `<path d="M${x} ${output ? 2 : 18}V${input ? 78 : 62}" class="${input ? 'sc-in' : output ? 'sc-out' : 'sc-s'}"/>`;
    if (i < pairs) {
      const y = B ? 44 - (i % 2) * 12 : 26 + (i % 3) * 13, rp = step * 0.24, rw = step * 0.72;
      g += `<rect x="${x - rp}" y="${y}" width="${2 * rp}" height="7" class="sc-g"/><rect x="${x + step - rw}" y="${y}" width="${2 * rw}" height="7" class="sc-g"/>`;
    }
  });
  s.setAttribute('viewBox', '0 0 176 80');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = g;
  return s;
}

export function createStartScreen(app, ui) {
  const el = document.getElementById('start');
  const S = { open: false, match: true };

  function choose(patch) {
    const next = { ...unitPatch(app.cfg, patch) };
    if (S.match) Object.assign(next, matchDrive({ ...app.cfg, ...next }));
    app.set(next); // the 'build' event renders this screen again
  }

  function render() {
    if (!S.open) return;
    const c = app.cfg, d = app.d, fam = typeFamily(c.type);
    const keep = el.scrollTop;
    const focus = document.activeElement?.dataset?.k;
    el.innerHTML = '';
    const types = TYPES.filter((t) => typeFamily(t) === fam);
    const famCard = (f) => h('button', {
      class: `fam ${fam === f ? 'on' : ''}`, 'data-k': `fam${f}`, 'aria-pressed': String(fam === f),
      onclick: () => { if (fam !== f) choose({ type: TYPES.find((t) => typeFamily(t) === f && t[1] === c.type[1]) ?? `${f}3` }); },
    }, schematic(fam === f ? c.type : `${f}3`), h('b', {}, tr(...TEXT[f].name)), h('span', {}, tr(...TEXT[f].use)));
    const pick = (key, list, cur, on) => h('div', { class: 'picks' }, list.map((v) => h('button', { class: v === cur ? 'on' : '', 'data-k': `${key}${v}`, 'aria-pressed': String(v === cur), onclick: () => on(v) }, String(v))));
    const step = (label, body, hint, cls = '') => h('section', { class: `st-step ${cls}` }, h('h2', {}, label), body, hint ? h('p', { class: 'muted small' }, hint) : null);
    const T2N = d.rating?.kNm;
    el.append(h('div', { class: 'st-in' },
      h('div', { class: 'st-top' },
        h('h1', {}, tr('Choose a gear unit', 'Getriebe wählen')),
        seg([['en', 'EN'], ['de', 'DE']], document.documentElement.lang || 'en', (l) => ui.setLang(l))),
      h('div', { class: 'fams' }, famCard('H'), famCard('B')),
      step(tr('Gear stages', 'Getriebestufen'), seg(types.map((t) => [t, `${t[1]}`]), c.type, (t) => choose({ type: t }), { cls: 'seg-lg' }), null, 'inline'),
      step(tr('Size', 'Größe'), pick('size', d.sizes, c.size, (size) => choose({ size })), c.mode === 'catalogue' ? null : tr('Generic mode: dimensions without catalogue data are scaled.', 'Generischer Modus: Maße ohne Katalogdaten sind skaliert.')),
      step(tr('Nominal ratio iN', 'Nennübersetzung iN'), pick('i', ratiosForMode(c), c.iN, (iN) => choose({ iN }))),
      step(tr('Driven machine', 'Arbeitsmaschine'), h('div', { class: 'st-drive' },
        select(tr('Application', 'Anwendung'), c.application, APP_OPTIONS.map((k) => [k, tr(...APP_LABEL[k])]), (v) => app.set({ application: v })),
        toggle(tr('Fit load and motor to the unit', 'Last und Motor an das Getriebe anpassen'), S.match, (v) => { S.match = v; if (v) choose({}); }))),
      h('div', { class: 'st-foot' },
        h('div', { class: 'st-sum' },
          h('strong', {}, d.designation),
          h('span', {}, T2N ? `T2N ${fmt(T2N, 1)} kNm` : tr('no printed torque', 'kein gedrucktes Moment'), ' ', T2N ? TAGS.cat() : null),
          h('span', {}, tr(`Machine ${fmt(c.P2, c.P2 < 10 ? 1 : 0)} kW at ${fmt(c.n2Rated, 1)} rpm, motor ${fmt(c.motorP, c.motorP < 10 ? 1 : 0)} kW`, `Maschine ${fmt(c.P2, c.P2 < 10 ? 1 : 0)} kW bei ${fmt(c.n2Rated, 1)} 1/min, Motor ${fmt(c.motorP, c.motorP < 10 ? 1 : 0)} kW`))),
        h('div', { class: 'st-go' },
          button(tr('Continue to options', 'Weiter zu den Optionen'), close, { cls: 'btn-accent btn-lg' }),
          button(tr('Catalogue example B3SH 09', 'Katalogbeispiel B3SH 09'), () => { app.set(structuredClone(DEFAULTS)); close(); }, { cls: 'btn-ghost' }))),
      h('p', { class: 'muted small' }, tr('Independent educational simulator, not an official FLENDER tool.', 'Unabhängiger Lernsimulator, kein offizielles FLENDER-Werkzeug.'))));
    el.scrollTop = keep;
    if (focus) el.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
  }

  function open() {
    S.open = true;
    document.body.classList.add('starting');
    app.select(null);
    app.setView('external');
    render();
    ui.layout();
    app.view.cameraFor('external', true);
  }
  function close() {
    if (!S.open) return;
    S.open = false;
    document.body.classList.remove('starting');
    el.innerHTML = '';
    ui.tab = 'configure';
    ui.renderAll();
    ui.layout();
    app.view.cameraFor('external');
  }
  return { open, close, render, get isOpen() { return S.open; } };
}
