import { h, tr, fmt, section, note, TAGS, formula, seg, select } from '../dom.js';
import { FAULTS, synthesize, spectrum, rms, bearingFreqs } from '../../sim/vibration.js';
import { LineChart } from '../chart.js';

/** Faults that also change the physics model (keys used by DriveSim) */
const PHYS = ['wear', 'bearingOuter', 'bearingInner', 'misalign', 'lowOil', 'highOil', 'sealLeak', 'water', 'scuffing', 'backstop', 'clutch'];
const EXTRA = {
  blockedAir: ['Blocked cooling air / dirty housing', 'Blockierte Kühlluft / verschmutztes Gehäuse'],
  coolerFail: ['Cooler / cooling-water failure', 'Ausfall Kühler / Kühlwasser'],
  pumpFail: ['Lubrication pump failure', 'Ausfall Schmierpumpe'],
  speedMon: ['Auxiliary speed monitor failed', 'Drehzahlwächter Hilfsantrieb ausgefallen'],
};

export function monitorPanel(app) {
  const root = h('div', { class: 'pnl' });
  const st = { basis: 'live', range: 1000, shaft: 0 };
  const wave = new LineChart({ unit: 'g (sim.)', xUnit: 'ms', height: 120 });
  const spec = new LineChart({ unit: 'g (sim.)', xUnit: 'Hz', height: 150, yMin: 0 });
  const refs = {};

  function setFault(k, on) {
    const f = { ...app.cfg.faults };
    if (on) f[k] = true; else delete f[k];
    app.set({ faults: f });
  }

  function render() {
    root.innerHTML = '';
    const c = app.cfg;
    const fl = c.faults || {};
    const vibKeys = Object.keys(FAULTS);
    const faultGrid = h('div', { class: 'fault-grid' },
      vibKeys.map((k) => h('label', { class: `fchip ${fl[k] ? 'on' : ''}`, title: FAULTS[k].vib }, h('input', { type: 'checkbox', checked: !!fl[k], onchange: (e) => setFault(k, e.target.checked) }), tr(FAULTS[k].en, FAULTS[k].de), PHYS.includes(k) ? h('sup', { title: tr('also affects the physics model', 'wirkt auch auf das Physikmodell') }, '⚙') : null)),
      Object.entries(EXTRA).map(([k, [en, de]]) => h('label', { class: `fchip ${fl[k] ? 'on' : ''}` }, h('input', { type: 'checkbox', checked: !!fl[k], onchange: (e) => setFault(k, e.target.checked) }), tr(en, de), h('sup', {}, '⚙'))));
    const fSec = section(tr('Fault injection', 'Fehler einbauen'), [
      note(tr('All vibration signals here are SIMULATED from kinematic frequencies for training — they are not measured diagnostic data and must not be used to assess a real machine.', 'Alle Schwingungssignale sind aus kinematischen Frequenzen SIMULIERT — keine Messdaten, nicht zur Beurteilung realer Maschinen verwenden.'), 'warn'),
      faultGrid,
      h('button', { class: 'btn btn-sm btn-ghost', onclick: () => app.set({ faults: {} }) }, tr('Clear all', 'Alle löschen')),
    ], { tag: TAGS.sim() });

    refs.sym = h('div');
    refs.kpi = h('div', { class: 'cm-kpi' });
    refs.bf = h('div');
    const sigSec = section(tr('Vibration analysis', 'Schwingungsanalyse'), [
      h('div', { class: 'row-wrap' },
        seg([['live', tr('Live speed', 'Live-Drehzahl')], ['rated', tr('Rated speed', 'Nenndrehzahl')]], st.basis, (v) => { st.basis = v; render(); }),
        select(tr('Spectrum range', 'Spektrumbereich'), st.range, [[200, '0–200 Hz'], [1000, '0–1 kHz'], [4000, '0–4 kHz']], (v) => { st.range = v; compute(); }),
        select(tr('Damaged gear (sidebands)', 'Geschädigtes Rad (Seitenbänder)'), st.shaft, app.d.train.shafts.slice(0, -1).map((s, i) => [i, `${tr('Stage', 'Stufe')} ${i + 1} ${tr('pinion', 'Ritzel')} (${s.label})`]), (v) => { st.shaft = v; compute(); })),
      refs.kpi,
      h('h4', {}, tr('Time waveform (acceleration, simulated)', 'Zeitsignal (Beschleunigung, simuliert)')), wave.el,
      h('h4', {}, tr('Spectrum (FFT, Hann window)', 'Spektrum (FFT, Hann-Fenster)')), spec.el,
      formula('GMF = z1·f_rot ;  sidebands = GMF ± k·f_rot(damaged gear)', null),
      formula('BPFO = Z/2·fr·(1 − d/D·cos φ) ;  BPFI = Z/2·fr·(1 + d/D·cos φ)', null),
      refs.bf,
    ], { tag: TAGS.sim() });
    const symSec = section(tr('Symptoms of the active faults', 'Symptome der aktiven Fehler'), [refs.sym], { tag: TAGS.illus() });
    root.append(fSec, sigSec, symSec);
    compute();
  }

  let lastT = 0;
  function compute() {
    lastT = performance.now();
    const d = app.d, s = app.sample, c = app.cfg;
    const faults = new Set(Object.keys(c.faults || {}).filter((k) => c.faults[k]));
    const rpm = st.basis === 'rated' ? d.train.omega.map((w) => c.motorN * Math.abs(w)) : (s?.shaftRpm || []).map(Math.abs);
    const load = st.basis === 'rated' ? 1 : Math.min(1.5, Math.abs(s?.Tlss || 0) / d.sim.loadTorqueRated);
    const fs = 8192;
    const sig = synthesize(d.train, rpm, faults, { N: 8192, fs, load, faultShaft: st.shaft });
    const n = 820; // 100 ms
    const xw = [], yw = [];
    for (let i = 0; i < n; i++) { xw.push((i / fs) * 1000); yw.push(sig.x[i]); }
    wave.set({ x: xw, series: [{ name: 'a', y: yw }] });
    const sp = spectrum(sig.x, fs);
    const kmax = Math.min(sp.mag.length, Math.round(st.range / sp.df));
    const xs = [], ys = [];
    for (let k = 1; k < kmax; k++) { xs.push(k * sp.df); ys.push(sp.mag[k]); }
    const lbl = (sig.lines || []).filter((l) => l.label);
    spec.set({ x: xs, xRange: [0, st.range], series: [{ name: 'A', y: ys }], markers: lbl.map((l, i) => ({ x: l.f, label: l.label, row: i % 3 })) });
    const r = rms(sig.x);
    const peak = sig.x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    refs.kpi.innerHTML = `<div><span>RMS</span><b>${fmt(r, 3)}</b></div><div><span>${tr('Peak', 'Spitze')}</span><b>${fmt(peak, 3)}</b></div><div><span>${tr('Crest factor', 'Scheitelfaktor')}</span><b>${fmt(peak / Math.max(r, 1e-9), 2)}</b></div><div><span>f_rot HSS</span><b>${fmt((rpm[0] || 0) / 60, 2)} Hz</b></div>`;
    const fr = (rpm[0] || 0) / 60;
    const bf = bearingFreqs(fr);
    refs.bf.innerHTML = fr > 0.05 ? `<table class="tbl tbl-xs"><thead><tr><th>${tr('HSS bearing (assumed Z = 16, d/D = 0.2, φ = 10°)', 'HSS-Lager (angenommen Z = 16, d/D = 0,2, φ = 10°)')}</th><th>BPFO</th><th>BPFI</th><th>BSF</th><th>FTF</th></tr></thead><tbody><tr><td>Hz</td><td>${fmt(bf.BPFO, 1)}</td><td>${fmt(bf.BPFI, 1)}</td><td>${fmt(bf.BSF, 1)}</td><td>${fmt(bf.FTF, 2)}</td></tr></tbody></table>` + `<table class="tbl tbl-xs"><thead><tr><th>${tr('Stage', 'Stufe')}</th><th>z1</th><th>f_rot pinion [Hz]</th><th>GMF [Hz]</th></tr></thead><tbody>${d.train.stagesOut.map((sg) => `<tr><td>${sg.k + 1}</td><td>${sg.z1}</td><td>${fmt((rpm[sg.k] || 0) / 60, 2)}</td><td>${fmt(sg.z1 * (rpm[sg.k] || 0) / 60, 1)}</td></tr>`).join('')}</tbody></table>` : `<p class="muted small">${tr('Shafts at standstill — start the drive or switch to "Rated speed".', 'Wellen stehen — Antrieb starten oder auf „Nenndrehzahl“ umschalten.')}</p>`;
    const act = [...faults].filter((k) => FAULTS[k]);
    refs.sym.innerHTML = act.length ? `<div class="tbl-wrap"><table class="tbl tbl-xs"><thead><tr><th>${tr('Fault', 'Fehler')}</th><th>${tr('Vibration', 'Schwingung')}</th><th>${tr('Noise', 'Geräusch')}</th><th>${tr('Temp.', 'Temp.')}</th><th>${tr('Oil', 'Öl')}</th><th>η</th><th>${tr('Torque', 'Moment')}</th></tr></thead><tbody>${act.map((k) => { const f = FAULTS[k]; return `<tr><td><b>${tr(f.en, f.de)}</b></td><td>${f.vib}</td><td>${f.noise}</td><td>${f.temp}</td><td>${f.oil}</td><td>${f.eff}</td><td>${f.torque}</td></tr>`; }).join('')}</tbody></table></div>` : `<p class="muted small">${tr('No fault active. Inject one above and compare the spectrum with the healthy unit.', 'Kein Fehler aktiv. Oben einen Fehler einbauen und das Spektrum mit dem intakten Getriebe vergleichen.')}</p>`;
  }
  function tick() { if (st.basis === 'live' && performance.now() - lastT > 1000) compute(); }
  render();
  return { el: root, tick, refresh: render };
}
