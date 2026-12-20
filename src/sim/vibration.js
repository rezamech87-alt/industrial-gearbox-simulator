/**
 * SIMULATED vibration signals and FFT spectra for condition-monitoring training.
 * These are synthetic signals built from kinematic frequencies — NOT measured diagnostic data.
 *
 *   f_rot = n / 60                       (CALCULATED)
 *   GMF   = z · f_rot                     (CALCULATED, per stage, using the illustrative tooth counts)
 *   Bearing defect frequencies (ASSUMED geometry: Z rollers, d/D, contact angle φ):
 *   BPFO = Z/2 · f_r · (1 − d/D·cos φ)   BPFI = Z/2 · f_r · (1 + d/D·cos φ)
 *   BSF  = D/(2d) · f_r · (1 − (d/D·cos φ)²)   FTF = f_r/2 · (1 − d/D·cos φ)
 */

export const FAULTS = {
  wear: { en: 'Gear tooth wear', de: 'Zahnflankenverschleiß', vib: 'GMF and 2×/3× GMF harmonics rise; broadband noise', noise: '+', temp: '+', oil: 'Fe particles ↑', eff: '−', torque: 'unchanged' },
  pitting: { en: 'Pitting', de: 'Grübchenbildung (Pitting)', vib: 'GMF sidebands at ± f_rot of the damaged gear', noise: '+', temp: '0', oil: 'large Fe particles', eff: '−', torque: 'unchanged' },
  micropitting: { en: 'Micropitting', de: 'Graufleckigkeit', vib: 'slight rise of GMF harmonics; profile deviation', noise: '+', temp: '0', oil: 'fine particles', eff: '−', torque: 'unchanged' },
  scuffing: { en: 'Scuffing', de: 'Fressen', vib: 'GMF + broadband; rapid temperature rise', noise: '++', temp: '++', oil: 'darkening, wear metals', eff: '−−', torque: 'unchanged' },
  rootCrack: { en: 'Tooth root crack', de: 'Zahnfußriss', vib: 'once-per-revolution modulation; sidebands', noise: '+', temp: '0', oil: '—', eff: '0', torque: 'risk of tooth fracture' },
  brokenTooth: { en: 'Broken gear tooth', de: 'Zahnbruch', vib: 'strong impulse once per revolution; many sidebands', noise: '+++', temp: '+', oil: 'fragments', eff: '−', torque: 'torque pulsation, shock' },
  bearingOuter: { en: 'Bearing outer-race damage', de: 'Außenringschaden', vib: 'impacts at BPFO + harmonics; envelope peak', noise: '+', temp: '+', oil: 'Fe/Cr particles', eff: '0', torque: 'unchanged' },
  bearingInner: { en: 'Bearing inner-race damage', de: 'Innenringschaden', vib: 'BPFI with ± f_rot sidebands', noise: '+', temp: '+', oil: 'particles', eff: '0', torque: 'unchanged' },
  rollingElement: { en: 'Rolling-element damage', de: 'Wälzkörperschaden', vib: '2×BSF with FTF sidebands', noise: '+', temp: '+', oil: 'particles', eff: '0', torque: 'unchanged' },
  misalign: { en: 'Shaft misalignment', de: 'Wellenversatz', vib: '1× and 2× f_rot (axial 1× high)', noise: '+', temp: '+', oil: '—', eff: '−', torque: 'coupling loads ↑' },
  looseness: { en: 'Mechanical looseness', de: 'Mechanische Lose', vib: 'many harmonics of f_rot, ½× sub-harmonics', noise: '+', temp: '0', oil: '—', eff: '0', torque: '—' },
  unbalance: { en: 'Unbalance', de: 'Unwucht', vib: '1× f_rot radial, sinusoidal', noise: '0', temp: '0', oil: '—', eff: '0', torque: '—' },
  contamination: { en: 'Oil contamination', de: 'Ölverschmutzung', vib: 'gradual broadband rise (abrasive wear)', noise: '0', temp: '+', oil: 'ISO 4406 code ↑, water ↑', eff: '−', torque: '—' },
  lowOil: { en: 'Insufficient lubrication', de: 'Mangelschmierung', vib: 'GMF harmonics + broadband', noise: '++', temp: '++', oil: 'oxidation', eff: '−−', torque: '—' },
  highOil: { en: 'Excessive oil level', de: 'Zu hoher Ölstand', vib: '—', noise: '0', temp: '+ (churning)', oil: 'foaming, leakage', eff: '−', torque: '—' },
  sealLeak: { en: 'Seal leakage', de: 'Dichtungsleckage', vib: '—', noise: '0', temp: '0', oil: 'level falls; contamination ingress', eff: '0', torque: '—' },
  water: { en: 'Water in oil (cooler leak / condensation)', de: 'Wasser im Öl (Kühlerleck / Kondensat)', vib: '—', noise: '0', temp: '+', oil: 'milky oil, foaming, corrosion; check water content (BA 5010)', eff: '−', torque: '—' },
  overheating: { en: 'Overheating', de: 'Überhitzung', vib: '—', noise: '0', temp: '+++', oil: 'oxidation, viscosity ↓', eff: '−', torque: '—' },
  backstop: { en: 'Backstop failure', de: 'Rücklaufsperre defekt', vib: '—', noise: 'clicking', temp: '0', oil: '—', eff: '0', torque: 'cannot hold reverse load' },
  clutch: { en: 'Auxiliary clutch failure (seized)', de: 'Freilauf des Hilfsantriebs blockiert', vib: '—', noise: '+', temp: '+', oil: '—', eff: '−', torque: 'aux drive back-driven' },
};

export function bearingFreqs(fr, g = { Z: 16, dD: 0.2, phi: 10 * Math.PI / 180 }) {
  const c = g.dD * Math.cos(g.phi);
  return { BPFO: (g.Z / 2) * fr * (1 - c), BPFI: (g.Z / 2) * fr * (1 + c), BSF: (1 / (2 * g.dD)) * fr * (1 - c * c), FTF: (fr / 2) * (1 - c) };
}

function lcg(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/**
 * Synthesize an acceleration-like signal (arbitrary units, labelled "simulated") for the given shaft speeds.
 * @param train gear train; shaftRpm array; faults set; N samples; fs Hz; load factor 0..1.5
 */
export function synthesize(train, shaftRpm, faults, { N = 8192, fs = 8192, load = 1, seed = 7, faultShaft = 0 } = {}) {
  const x = new Float32Array(N);
  const rnd = lcg(seed);
  const f = shaftRpm.map((n) => Math.abs(n) / 60);
  if (f[0] < 0.05) { for (let i = 0; i < N; i++) x[i] = (rnd() - 0.5) * 0.004; return { x, fs, lines: [] }; }
  const lines = [];
  const has = (k) => faults.has(k);
  const tones = [];
  const L = 0.4 + 0.6 * Math.min(1.5, load);
  train.stagesOut.forEach((s, k) => {
    const fp = f[k];
    const gmf = s.z1 * fp;
    lines.push({ f: gmf, label: `GMF${k + 1}` });
    let a1 = 1.0 * L * (k === 0 ? 1 : 0.7), a2 = 0.35 * L, a3 = 0.15 * L;
    if (has('wear') || has('micropitting')) { a2 *= 2.6; a3 *= 3; a1 *= 1.4; }
    if (has('lowOil') || has('scuffing')) { a1 *= 1.8; a2 *= 2.2; a3 *= 2.5; }
    tones.push([gmf, a1, 0], [2 * gmf, a2, 1.1], [3 * gmf, a3, 2.3]);
    // sidebands for gear damage on the faulty shaft (default: stage pinion)
    const mod = k === faultShaft ? fp : f[k + 1];
    if ((has('pitting') || has('rootCrack') || has('brokenTooth')) && k === Math.min(faultShaft, train.stagesOut.length - 1)) {
      const sb = has('brokenTooth') ? 0.45 : has('rootCrack') ? 0.25 : 0.18;
      for (let m = 1; m <= (has('brokenTooth') ? 6 : 3); m++) {
        tones.push([gmf + m * mod, a1 * sb / m, m], [gmf - m * mod, a1 * sb / m, m + 0.5]);
        lines.push({ f: gmf + m * mod, label: m === 1 ? 'SB+' : '' }, { f: gmf - m * mod, label: m === 1 ? 'SB−' : '' });
      }
    }
  });
  // shaft components
  const fr = f[0];
  tones.push([fr, 0.12 * (has('unbalance') ? 6 : 1), 0.3]);
  if (has('misalign')) { tones.push([fr, 0.5, 0.7], [2 * fr, 0.7, 0.1], [3 * fr, 0.2, 0.5]); lines.push({ f: 2 * fr, label: '2×' }); }
  if (has('looseness')) for (let m = 1; m <= 10; m++) tones.push([m * fr, 0.18 / Math.sqrt(m), m], [(m - 0.5) * fr, 0.08, m * 0.3]);
  lines.push({ f: fr, label: '1×' });
  // bearing defect impulses (on the HSS bearing, assumed geometry)
  const bf = bearingFreqs(fr);
  const impulses = [];
  if (has('bearingOuter')) { impulses.push({ rate: bf.BPFO, amp: 1.4, mod: 0 }); lines.push({ f: bf.BPFO, label: 'BPFO' }); }
  if (has('bearingInner')) { impulses.push({ rate: bf.BPFI, amp: 1.1, mod: fr }); lines.push({ f: bf.BPFI, label: 'BPFI' }); }
  if (has('rollingElement')) { impulses.push({ rate: 2 * bf.BSF, amp: 0.9, mod: bf.FTF }); lines.push({ f: 2 * bf.BSF, label: '2×BSF' }); }
  if (has('brokenTooth')) impulses.push({ rate: f[Math.min(faultShaft, f.length - 1)], amp: 3.0, mod: 0 });
  const noiseAmp = 0.05 + (has('contamination') ? 0.08 : 0) + (has('lowOil') ? 0.15 : 0) + (has('scuffing') ? 0.2 : 0) + (has('wear') ? 0.06 : 0);
  const resonance = 2900; // structural resonance excited by impacts (illustrative)
  for (let i = 0; i < N; i++) {
    const t = i / fs;
    let v = 0;
    for (const [fq, a, ph] of tones) if (fq < fs / 2) v += a * Math.sin(2 * Math.PI * fq * t + ph);
    for (const im of impulses) {
      const T = 1 / im.rate;
      const tau = t % T;
      const env = im.mod ? 0.6 + 0.4 * Math.cos(2 * Math.PI * im.mod * t) : 1;
      v += im.amp * env * Math.exp(-tau * 900) * Math.sin(2 * Math.PI * resonance * tau);
    }
    v += (rnd() - 0.5) * 2 * noiseAmp;
    x[i] = v;
  }
  return { x, fs, lines, bf };
}

/** In-place radix-2 FFT magnitude spectrum with Hann window. Returns amplitude spectrum (single-sided). */
export function spectrum(x, fs) {
  const N = x.length;
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
  const half = N / 2;
  const mag = new Float32Array(half);
  for (let k = 0; k < half; k++) mag[k] = (4 / N) * Math.hypot(re[k], im[k]); // ×2 single-sided, ×2 Hann gain
  return { mag, df: fs / N };
}

export function rms(x) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / x.length); }
