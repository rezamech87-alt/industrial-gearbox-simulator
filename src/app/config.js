import {
  TYPES, LSS_DESIGNS, typeFamily, typeStages, isDocumentedCode, sizesFor, catalogueSizes, ratiosFor, t2n, lssData, envelope,
  backstopAvailable, lubricationOptions, AUX_DRIVE, NOMINAL_RATIOS, overview, auxMotox,
} from '../data/catalog.js';
import { designGearTrain, rotationSense } from '../sim/geartrain.js';

/** Default configuration = worked example of MD 20.1 3/8–3/9 (inclined belt conveyor, B3SH size 9, iN 56). */
export const DEFAULTS = {
  mode: 'catalogue', // 'catalogue' (verified combinations only) | 'generic' (free engineering mode)
  type: 'B3', size: 9, iN: 56, mount: 'H', lss: 'S',
  inputSide: 1, outputSide: -1, lssRotation: 'CW',
  beta: 12, alphaN: 20, spiral: 35, backlash: 0.25,
  motorP: 75, motorN: 1480, supplyHz: 50, startMode: 'DOL', vfdHz: 50, accTime: 8, decTime: 8, vfdRampStop: true,
  coupling: 'NEUPEX', bellHousing: false, baseFrame: false, swingBase: false, torqueArm: false, showMotor: true, showMachine: true,
  application: 'conveyor', P2: 71, n2Rated: 26, loadFactor: 1, loaded: true, loadInertia: 1,
  ambient: 25, altitude: 0, cooling: 'fan', coolerKW: 30, lube: 'splash', filter: false, heater: false, contamination: 17,
  seal: 'radial', oilType: 'PAO', vg: 320, oilLevel: 100,
  levelGauge: 'sightGlass', drain: 'magnet', breather: 'std', levelSwitch: true, oilHours: 2000,
  backstop: true, backstopType: 'standard', backstopSlip: 1.2, backstopShaft: null, backstopLiftOff: 350,
  auxDrive: 'none', auxP: 4, auxN: 1450, auxRatio: 40, auxEta: 0.9, auxConn: 'ISS1', brake: false,
  condition: true, faults: {},
};

export const APP_OPTIONS = ['conveyor', 'elevator', 'kiln', 'crusher', 'coolingTower', 'rollerTable', 'none'];

/** Derive everything that follows from the configuration: catalogue data, gear train, validation messages. */
export function derive(cfg) {
  const msgs = [];
  const fam = typeFamily(cfg.type);
  const stages = typeStages(cfg.type);
  let env = envelope(cfg.type, cfg.size);
  let lss = lssData(cfg.type, cfg.size);
  let catalogue = !!env && !!lss;
  if (!env) {
    // generic mode for a size without dimension data: scale from the nearest documented size (illustrative)
    const sizes = catalogueSizes(cfg.type);
    const near = sizes.reduce((a, s) => (Math.abs(s - cfg.size) < Math.abs(a - cfg.size) ? s : a), sizes[0]);
    const e0 = envelope(cfg.type, near), l0 = lssData(cfg.type, near);
    const k = Math.pow(1.12, cfg.size - near);
    env = { a: e0.a * k, b: e0.b * k, H: e0.H * k, h: e0.h * k };
    lss = { d2: Math.round(l0.d2 * k), l2: Math.round(l0.l2 * k), G2: Math.round(l0.G2 * k), oil_l: l0.oil_l * k ** 3, weight_kg: l0.weight_kg * k ** 3 };
    msgs.push({ level: 'warn', en: `No catalogue dimension data for ${cfg.type} size ${cfg.size}: envelope scaled from size ${near} (illustrative).`, de: `Keine Katalog-Maßdaten für ${cfg.type} Größe ${cfg.size}: Hüllmaße von Größe ${near} skaliert (illustrativ).` });
  }
  const ratios = ratiosFor(cfg.type, cfg.size);
  const rating = t2n(cfg.type, cfg.size, cfg.iN);
  if (cfg.mode === 'catalogue') {
    if (!ratios.includes(cfg.iN)) msgs.push({ level: 'error', en: `iN ${cfg.iN} is not a catalogue ratio for ${cfg.type} size ${cfg.size}.`, de: `iN ${cfg.iN} ist keine Katalogübersetzung für ${cfg.type} Größe ${cfg.size}.` });
    if (!isDocumentedCode(cfg.type, cfg.lss, cfg.mount)) msgs.push({ level: 'error', en: `Designation ${cfg.type}${cfg.lss}${cfg.mount} does not appear in MD 20.1.`, de: `Bezeichnung ${cfg.type}${cfg.lss}${cfg.mount} kommt in MD 20.1 nicht vor.` });
  }
  if (rating?.ambiguous) msgs.push({ level: 'info', en: 'T2N taken from a combined table where the type is resolved by ratio range — verify with the official catalogue.', de: 'T2N aus kombinierter Tabelle (Typ über Übersetzungsbereich zugeordnet) — mit dem offiziellen Katalog prüfen.' });

  const train = designGearTrain({ type: cfg.type, env, iN: cfg.iN, beta: cfg.beta, alphaN: cfg.alphaN, spiral: cfg.spiral, backlash: cfg.backlash });
  if (train.interference.length) msgs.push({ level: 'error', en: `Gear interference detected (${train.interference.length}).`, de: `Zahnradkollision erkannt (${train.interference.length}).` });

  const bs = backstopAvailable(cfg.type, cfg.size, cfg.lss);
  if (cfg.backstop && !bs.ok) msgs.push({ level: cfg.mode === 'catalogue' && !bs.request ? 'error' : 'warn', en: `Backstop: ${bs.why}`, de: `Rücklaufsperre: ${bs.whyDe}` });
  const lubeOpts = lubricationOptions(cfg.type, cfg.mount);
  const lo = lubeOpts.find((o) => o.key === cfg.lube);
  if (lo && !lo.ok) msgs.push({ level: cfg.mode === 'catalogue' ? 'warn' : 'info', en: `Lubrication "${cfg.lube}": ${lo.note}.`, de: `Schmierung "${cfg.lube}": ${lo.noteDe || lo.note}.` });
  if (cfg.auxDrive !== 'none' && cfg.mode === 'catalogue' && !(AUX_DRIVE.documentedTypes.includes(cfg.type) && cfg.mount === 'H'))
    msgs.push({ level: 'info', en: `Auxiliary drive on ${cfg.type} units: on request. BA 5010 and MD 20.2 describe it for B3 units in horizontal position; position and size shown here are illustrative.`, de: `Hilfsantrieb an ${cfg.type}-Getrieben: auf Anfrage. BA 5010 und MD 20.2 beschreiben ihn für B3-Getriebe in horizontaler Einbaulage; Lage und Größe sind hier illustrativ.` });
  if (cfg.auxDrive !== 'none' && fam === 'B' && cfg.outputSide === 0) msgs.push({ level: cfg.mode === 'catalogue' ? 'error' : 'warn', en: 'Output shaft on both sides: the free end of the bevel-wheel shaft is taken — no standard auxiliary drive position (MD 20.2 shows designs B and D only).', de: 'Abtriebswelle beidseitig: kein freies Wellenende für den Hilfsantrieb (MD 20.2 zeigt nur Ausführung B und D).' });
  if (cfg.auxDrive !== 'none' && fam === 'H' && cfg.auxConn === 'HSS' && (cfg.cooling === 'fan' || cfg.cooling === 'fanCoil') && cfg.bellHousing) msgs.push({ level: 'warn', en: 'Motor bell housing on the drive end and auxiliary drive on the free HSS end: no free shaft end left for the fan (MD 20.1 10/12) — fan shown on the free end only for reference.', de: 'Motorlaterne auf der Antriebsseite und Hilfsantrieb am freien Antriebswellenende: kein freies Wellenende für den Lüfter (MD 20.1 10/12) — Lüfter nur zur Orientierung am freien Ende dargestellt.' });
  if ((cfg.cooling === 'fan' || cfg.cooling === 'fanCoil') && fam === 'H' && cfg.bellHousing) msgs.push({ level: 'info', en: 'Fan with motor bell housing: the fan is placed on the second HSS extension (designs with extensions at both ends, side 3 or 6 — MD 20.1 10/12).', de: 'Lüfter mit Motorlaterne: Lüfter auf dem zweiten Antriebswellenende (Ausführungen mit beidseitigem Wellenende, Seite 3 oder 6 — MD 20.1 10/12).' });
  if (cfg.mount === 'V') msgs.push({ level: 'info', en: 'Vertical mounting is shown for reference; the 3-D model and lubrication animation show the horizontal arrangement.', de: 'Vertikale Einbaulage nur als Referenz; 3-D-Modell und Schmieranimation zeigen die horizontale Anordnung.' });

  // rotation: choose the HSS sense so that the LSS turns as configured (viewed on the LSS shaft end face)
  const nSh = train.shafts.length;
  const outSide = cfg.outputSide === 0 ? 1 : cfg.outputSide;
  const extDir = ['H', 'D', 'K'].includes(cfg.lss) ? 1 : outSide;
  const lssPos = rotationSense(train.omega[nSh - 1], extDir);
  const hssSense = lssPos === cfg.lssRotation ? 1 : -1;

  const T2Nnom = (rating?.kNm ?? (overview(cfg.type, cfg.size)?.T2N ?? 30)) * 1000;
  const loadTorqueRated = (9550 * cfg.P2) / cfg.n2Rated;
  // H units: the shaft fan sits on the drive end, so the free HSS end can take the backstop — the fan cover is then
  // extended round it up to size 12 (MD 20.1 4/34); with a motor bell housing the fan needs the free end
  const backstopShaft = cfg.backstopShaft ?? (fam === 'B' ? 1 : ((cfg.cooling === 'fan' || cfg.cooling === 'fanCoil') && cfg.bellHousing ? 1 : 0));
  // MD 20.1 2/4: multi-stage units up to 78 000 Nm have an undivided (monoblock) housing; single-stage
  // horizontal units and larger sizes are divided at the shaft plane
  const monoblock = stages >= 2 && T2Nnom <= 78000;
  // catalogue mode: the auxiliary geared motor follows MD 20.2 for the gear unit size
  const auxM = cfg.auxDrive !== 'none' && fam === 'B' ? auxMotox(cfg.size, cfg.auxDrive) : null;
  const sim = {
    ...cfg, T2Nnom, loadTorqueRated, oilQty: lss.oil_l, weight: lss.weight_kg, backstopShaft, monoblock,
    ...(auxM && cfg.mode === 'catalogue' ? { auxP: auxM.P } : {}),
  };
  return {
    fam, stages, env, lss, catalogue, ratios, rating, train, msgs, hssSense, sim,
    designation: `${cfg.type}${cfg.lss}${cfg.mount} ${String(cfg.size).padStart(2, '0')}`,
    sizes: cfg.mode === 'catalogue' ? catalogueSizes(cfg.type) : sizesFor(cfg.type),
    backstopInfo: bs, lubeOpts, auxMotox: auxM,
  };
}

const nearestOf = (list, v, dist = (a, b) => Math.abs(a - b)) => (list.includes(v) ? v : list.reduce((a, x) => (dist(x, v) < dist(a, v) ? x : a), list[0]));

/**
 * Patch that changes type and/or size and keeps the rest of the configuration valid: nearest available size and ratio,
 * a documented shaft design, no motor lantern on B units, no backstop where the catalogue excludes it.
 */
export function unitPatch(cfg, { type = cfg.type, size = cfg.size, iN = cfg.iN } = {}) {
  const cat = cfg.mode === 'catalogue';
  const patch = { type, size: nearestOf(cat ? catalogueSizes(type) : sizesFor(type), size) };
  const ratios = ratiosFor(type, patch.size);
  patch.iN = nearestOf(ratios, iN, (a, b) => Math.abs(Math.log(a / b)));
  patch.lss = isDocumentedCode(type, cfg.lss, cfg.mount) ? cfg.lss : Object.keys(LSS_DESIGNS).find((k) => isDocumentedCode(type, k, cfg.mount));
  if (!patch.lss) { patch.lss = 'S'; patch.mount = 'H'; }
  if (typeFamily(type) === 'B') {
    patch.bellHousing = false;
    if (cfg.auxDrive !== 'none' && cfg.outputSide === 0) patch.outputSide = -1;
  }
  if (type === 'H1' && cfg.auxDrive !== 'none') patch.auxConn = 'HSS'; // single stage: no intermediate shaft
  const bs = backstopAvailable(type, patch.size, patch.lss);
  if (cfg.backstop && !bs.ok && !bs.request) patch.backstop = false;
  patch.backstopShaft = null; // back to the standard position of the new unit
  return patch;
}

/** IEC 60072 / 60034 preferred rated powers (kW) */
const IEC_KW = [0.37, 0.55, 0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250, 315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1120, 1250, 1400, 1600, 1800, 2000, 2240, 2500, 2800, 3150, 3550, 4000, 4500, 5000, 5600, 6300, 7100, 8000];

/** Load and motor that suit the chosen unit: P2 = P2N / f1, next IEC motor above it, n2 from the ratio. */
export function matchDrive(cfg, f1 = 1.4) {
  const T2N = t2n(cfg.type, cfg.size, cfg.iN)?.kNm ?? overview(cfg.type, cfg.size)?.T2N;
  if (!T2N) return {};
  const n2 = cfg.motorN / cfg.iN;
  const P2 = (T2N * 1000 * n2) / 9550 / f1;
  const motorP = IEC_KW.find((p) => p >= P2 / 0.95) ?? Math.ceil(P2 / 0.95);
  const r = (v) => Number(v.toPrecision(3));
  return { P2: r(P2), n2Rated: r(n2), motorP };
}

export function ratiosForMode(cfg) {
  return cfg.mode === 'catalogue' ? ratiosFor(cfg.type, cfg.size) : NOMINAL_RATIOS.filter((r) => r >= 1.25 && r <= 500);
}

export { TYPES };
