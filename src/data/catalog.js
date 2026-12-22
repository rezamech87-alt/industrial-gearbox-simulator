/**
 * Verified reference data and catalogue rules.
 *
 * SOURCES (transcribed for education — always check the current catalogue / order documentation):
 *  [MD20.1]  FLENDER Catalog MD 20.1 "Helical and Bevel Helical Gear Units", Edition 2018 (© Flender GmbH 2019)
 *  [BA5010]  FLENDER operating instructions BA 5010 (horizontal), B5010-01en Edition 07/2022
 *  [BA5011]  FLENDER operating instructions BA 5011 (vertical), B5011-01en Edition 07/2022
 *  [BE-WEB]  flender.com product page "Bucket elevators" (read 2026)
 *
 * Every number in this file carries its source. Anything computed elsewhere in the app that is NOT
 * from these sources is labelled "illustrative" or "estimated" in the UI.
 */
import md from './md201.json';

export const SOURCES = {
  MD201: 'FLENDER Catalog MD 20.1 · Edition 2018',
  BA5010: 'FLENDER BA 5010 · Edition 07/2022',
  BA5011: 'FLENDER BA 5011 · Edition 07/2022',
  BEWEB: 'flender.com · Bucket elevator drives',
};

/** Nominal ratio series used in the catalogue tables [MD20.1 3/20 ff.] */
export const NOMINAL_RATIOS = [1.25, 1.4, 1.6, 1.8, 2, 2.24, 2.5, 2.8, 3.15, 3.55, 4, 4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10,
  11.2, 12.5, 14, 16, 18, 20, 22.4, 25, 28, 31.5, 35.5, 40, 45, 50, 56, 63, 71, 80, 90, 100, 112, 125, 140, 160, 180,
  200, 224, 250, 280, 315, 355, 400, 450];

export const TYPES = ['H1', 'H2', 'H3', 'H4', 'B2', 'B3', 'B4'];
export const typeFamily = (t) => t[0];
export const typeStages = (t) => Number(t[1]);

/** Low speed shaft designs [MD20.1 2/2 "Overview of types / gear unit designation"] */
export const LSS_DESIGNS = {
  S: { en: 'Solid shaft with parallel key (DIN 6885/1)', de: 'Vollwelle mit Passfeder (DIN 6885/1)' },
  V: { en: 'Solid shaft with parallel key, reinforced spigot', de: 'Vollwelle mit Passfeder, verstärkter Zapfen' },
  C: { en: 'Solid shaft without parallel key', de: 'Vollwelle ohne Passfeder' },
  H: { en: 'Hollow shaft with keyway (DIN 6885/1)', de: 'Hohlwelle mit Nut (DIN 6885/1)' },
  D: { en: 'Hollow shaft with shrink disk', de: 'Hohlwelle mit Schrumpfscheibe' },
  K: { en: 'Hollow shaft with spline (DIN 5480)', de: 'Hohlwelle mit Keilwellenprofil (DIN 5480)' },
  F: { en: 'Flanged shaft', de: 'Flanschwelle' },
};
/** Mounting position letters [MD20.1 2/2–2/3] */
export const MOUNTING = {
  H: { en: 'Horizontal', de: 'Horizontal' },
  V: { en: 'Vertical', de: 'Vertikal' },
};

/**
 * Type/LSS/mounting combinations that appear as designations in [MD20.1] (string search over the catalogue text).
 * Used to restrict catalogue mode to documented combinations.
 */
const DOCUMENTED_CODES = new Set(('B2DH B2DV B2FH B2FV B2HH B2HV B2KH B2KV B2SH B2SV B2VH B2VV B3CH B3DH B3DV B3FH B3FV ' +
  'B3HH B3HV B3KH B3KV B3SH B3SV B3VH B3VV B4CH B4DH B4DV B4FH B4FV B4HH B4HV B4KH B4KV B4SH B4SV B4VH B4VV H1SH H2CH ' +
  'H2DH H2DV H2FH H2FV H2HH H2HV H2KH H2KV H2SH H2SV H2VH H2VV H3CH H3DH H3DV H3FH H3FV H3HH H3HV H3KH H3KV H3SH H3SV ' +
  'H3VH H3VV H4CH H4DH H4DV H4FH H4FV H4HH H4HV H4KH H4KV H4SH H4SV H4VH H4VV').split(' '));
export const isDocumentedCode = (type, lss, mount) => DOCUMENTED_CODES.has(`${type}${lss}${mount}`);

/** Overview: nominal torque class and ratio range per type/size [MD20.1 p.16–17] */
export function overview(type, size) {
  return md.overview[type]?.[String(size)] || null;
}
export function sizesFor(type) {
  return Object.keys(md.overview[type] || {}).map(Number).sort((a, b) => a - b);
}
/** Sizes that have both overview data and solid-shaft dimension data in the catalogue */
export function catalogueSizes(type) {
  return sizesFor(type).filter((s) => md.lss_solid[type]?.[s] && md.envelope_mm[type]?.[s]);
}
export function ratiosFor(type, size) {
  const o = overview(type, size);
  if (!o) return [];
  return NOMINAL_RATIOS.filter((r) => r >= o.i[0] - 1e-6 && r <= o.i[1] + 1e-6);
}

/**
 * Nominal output torque T2N in kNm for type/size/iN from the combined rating tables [MD20.1 3/14–3/65].
 * The catalogue prints one combined table per family (H or B); the stage count is implied by the
 * per-size ratio ranges. Where ratio ranges of two types overlap for the same size, the combined
 * table shows a single value, so the result is flagged `ambiguous`.
 */
export function t2n(type, size, iN) {
  const fam = typeFamily(type);
  const tab = md.T2N_kNm_by_family[fam]?.[String(size)];
  const o = overview(type, size);
  if (!tab || !o) return null;
  if (iN < o.i[0] - 1e-6 || iN > o.i[1] + 1e-6) return null;
  const v = tab[String(iN)] ?? tab[String(Number(iN).toFixed(1))];
  if (v == null) return null;
  const others = TYPES.filter((t) => t !== type && typeFamily(t) === fam).filter((t) => {
    const oo = overview(t, size);
    return oo && iN >= oo.i[0] - 1e-6 && iN <= oo.i[1] + 1e-6;
  });
  return { kNm: v, ambiguous: others.length > 0, source: 'MD20.1 rating tables' };
}

/** LSS solid shaft dimensions, oil quantity (radial shaft seals) and weight [MD20.1 chapter 4/6] */
export function lssData(type, size) {
  return md.lss_solid[type]?.[String(size)] || null;
}
/** Housing envelope: length a, width b, height H, shaft height h [MD20.1 chapter 4/6 dimension tables] */
export function envelope(type, size) {
  return md.envelope_mm[type]?.[String(size)] || null;
}

/**
 * Thermal capacity PG [kW] (PGA no auxiliary cooling, PGB fan, PGC15 cooling coil, PGD15 fan + coil) [MD20.1 3/14–3/65].
 * Interpolates linearly in n1 between the printed speeds (1000/1200/1500/1800 rpm); returns null when not printed.
 */
export function thermalCapacity(type, size, iN, n1, kind = 'PGA') {
  const tab = md.thermal_PG_kW[type];
  if (!tab) return null;
  const speeds = Object.keys(tab).map(Number).sort((a, b) => a - b);
  const at = (sp) => {
    const rows = tab[String(sp)];
    if (!rows) return null;
    const key = Object.keys(rows).find((k) => Math.abs(parseFloat(k) - iN) < 1e-6);
    return key ? rows[key]?.[kind]?.[String(size)] ?? null : null;
  };
  const n = Math.min(Math.max(n1, speeds[0]), speeds[speeds.length - 1]);
  let lo = speeds[0], hi = speeds[speeds.length - 1];
  for (const s of speeds) { if (s <= n) lo = s; if (s >= n) { hi = s; break; } }
  const a = at(lo), b = at(hi);
  if (a == null || b == null) return null;
  const v = lo === hi ? a : a + (b - a) * (n - lo) / (hi - lo);
  return { kW: v, interpolated: lo !== hi || n !== n1, source: 'MD20.1 thermal capacity tables' };
}

/** Driven machine factor f1 — excerpt [MD20.1 3/10]; columns: ≤0.5 h, >0.5–10 h, >10 h per day. null = '–' */
export const F1_TABLE = [
  { key: 'belt150', en: 'Belt conveyors ≤ 150 kW', de: 'Gurtförderer ≤ 150 kW', f: [1.0, 1.2, 1.3], kth: 0.9 },
  { key: 'beltBig', en: 'Belt conveyors ≥ 150 kW', de: 'Gurtförderer ≥ 150 kW', f: [1.1, 1.3, 1.4], kth: 0.9 },
  { key: 'bucket', en: 'Bucket conveyors (conveyor systems)', de: 'Becherwerke (Fördertechnik)', f: [null, 1.4, 1.5], kth: 0.85 },
  { key: 'apron', en: 'Apron conveyors', de: 'Plattenbänder', f: [null, 1.2, 1.5], kth: 0.85 },
  { key: 'rotaryKiln', en: 'Rotary furnaces (cement industry)', de: 'Drehöfen (Zementindustrie)', f: [null, null, 2.0], kth: 0.85 },
  { key: 'breaker', en: 'Breakers (cement industry) ¹', de: 'Brecher (Zementindustrie) ¹', f: [null, 1.2, 1.4], kth: 0.9 },
  { key: 'rollCrusher', en: 'Roll crushers (cement industry)', de: 'Walzenbrecher (Zementindustrie)', f: [null, null, 2.0], kth: 0.85 },
  { key: 'coolingTower', en: 'Cooling tower fans', de: 'Kühlturmlüfter', f: null, kth: 1, note: 'on request' },
  { key: 'rollerCont', en: 'Roller tables – continuous', de: 'Rollgänge – kontinuierlich', f: [null, 1.5, 1.5], kth: 0.85 },
  { key: 'rollerInt', en: 'Roller tables – intermittent', de: 'Rollgänge – intermittierend', f: [null, 2.0, 2.0], kth: 0.85 },
  { key: 'centrifugalPump', en: 'Centrifugal pumps', de: 'Kreiselpumpen', f: [1.0, 1.2, 1.3], kth: 1 },
  { key: 'mixerUniform', en: 'Mixers – uniform media', de: 'Mischer – gleichmäßige Medien', f: [1.0, 1.3, 1.4], kth: 0.85 },
  { key: 'hoistWinch', en: 'Hauling winches', de: 'Förderhaspeln', f: [1.4, 1.6, 1.6], kth: 0.85 },
  { key: 'blower', en: 'Blowers (axial and radial)', de: 'Gebläse (axial und radial)', f: [null, 1.4, 1.5], kth: 1 },
];
/** Prime mover factor f2 [MD20.1 3/12] */
export const F2_TABLE = [
  { en: 'Electric motors, hydraulic motors, turbines', de: 'Elektromotoren, Hydromotoren, Turbinen', f: 1.0 },
  { en: 'Piston engines 4–6 cylinders', de: 'Kolbenmaschinen 4–6 Zylinder', f: 1.25 },
  { en: 'Piston engines 1–3 cylinders', de: 'Kolbenmaschinen 1–3 Zylinder', f: 1.5 },
];
/** Peak torque factor f3 by load peaks per hour [MD20.1 3/12] */
export const F3 = {
  bands: ['1–5', '6–30', '31–100', '>100'],
  steady: [0.5, 0.65, 0.7, 0.85],
  alternating: [0.7, 0.95, 1.1, 1.25],
};
export function f3For(peaksPerHour, alternating) {
  const idx = peaksPerHour <= 5 ? 0 : peaksPerHour <= 30 ? 1 : peaksPerHour <= 100 ? 2 : 3;
  return (alternating ? F3.alternating : F3.steady)[idx];
}
/** Thermal factors f4 (no aux. cooling / fan) and f5 (coil / fan+coil) vs ambient temperature [MD20.1 3/12] */
export const AMBIENT_T = [10, 15, 20, 25, 30, 35, 40, 45, 50];
export const F4 = { PAO: [1.11, 1.06, 1.0, 0.94, 0.88, 0.82, 0.75, 0.69, 0.63], mineral: [0.78, 0.74, 0.7, 0.66, 0.62, 0.57, 0.53, 0.48, 0.44] };
export const F5 = { PAO: [1.05, 1.03, 1.0, 0.97, 0.93, 0.9, 0.87, 0.84, 0.81], mineral: [0.81, 0.79, 0.77, 0.75, 0.72, 0.69, 0.67, 0.65, 0.62] };
/** Altitude factors f6 (no aux. cooling / fan) and f7 (coil) — up to 1000/2000/3000/4000/5000 m [MD20.1 3/12] */
export const ALTITUDE_M = [1000, 2000, 3000, 4000, 5000];
export const F6 = [1.0, 0.95, 0.9, 0.85, 0.8];
export const F7 = [1.0, 0.98, 0.96, 0.94, 0.92];

export function interpTable(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 0; i < xs.length - 1; i++) {
    if (x <= xs[i + 1]) return ys[i] + (ys[i + 1] - ys[i]) * (x - xs[i]) / (xs[i + 1] - xs[i]);
  }
  return ys[ys.length - 1];
}
export function altitudeFactor(alt, coil) {
  const idx = ALTITUDE_M.findIndex((a) => alt <= a);
  const t = coil ? F7 : F6;
  return idx < 0 ? t[t.length - 1] : t[idx];
}

/** Oil temperature limits °C [MD20.1 2/7] — dip lubrication: mineral −10/−6 … 90 (briefly 100); PAO −30/−25 … 100 (briefly 110) */
export const OIL_LIMITS = {
  mineral: { VG220: [-10, 90], VG320: [-10, 90], VG460: [-6, 90], brief: 100 },
  PAO: { VG220: [-30, 100], VG320: [-30, 100], VG460: [-25, 100], brief: 110 },
  minViscosity_cSt: 25, // [MD20.1 2/7] minimum operating viscosity
  maxViscosityCirculation_cSt: 1800, // [MD20.1 2/6] oil circulation lubrication
};

/** Catalogue rating-plate example [MD20.1 2/8] — used as the illustrative nameplate layout reference */
export const RATING_PLATE_EXAMPLE = {
  fields: ['Production no.', 'Total weight (kg)', 'Type, size', 'P2 or T2', 'n1 (rpm)', 'n2 (rpm)', 'Oil grade / viscosity / quantity', 'Operating instructions no.', 'Manufacturer / site', 'Country of origin'],
  example: { type: 'B3SH 11', weight: '1455 kg', n1: 1475, n2: 95.03, P2: '120 kW', oil: 'CLP PAO VG 320 95 l', ba: 'BA 5010, BA 7300' },
};

/** Catalogue selection calculation example [MD20.1 3/8–3/9] — used as the default configuration */
export const CATALOGUE_EXAMPLE = {
  P1: 75, n1: 1500, TA: 720, P2: 71, n2: 26, hoursPerDay: 12, startsPerHour: 7, ambient: 40, altitude: 0,
  type: 'B3', mount: 'H', lss: 'C', size: 9, iN: 56, f1: 1.3, f2: 1.0, f3: 0.65, Kth: 0.85,
  result: { is: 57.7, P2Nreq: 92.3, P2N: 100, PGA: 79.2, PGB: 169, PGC15: 224, PGD15: 303, f4: 0.75, f5: 0.87 },
};

/** Backstop catalogue facts [MD20.1 10/23–10/25] */
export const BACKSTOP_RULES = {
  maxSize: 22, // backstop size assignments listed up to gear unit size 22 [MD20.1 10/23]
  notPossible: [ // [MD20.1 10/24 note 2]
    { type: 'B2', lss: 'S', sizes: [4, 12] }, { type: 'B2', lss: 'F', sizes: [4, 12] },
    { type: 'B2', lss: 'S', sizes: [13, 14] }, { type: 'B2', lss: 'S', sizes: [15, 18] },
  ],
};
export function backstopAvailable(type, size, lss) {
  if (size > BACKSTOP_RULES.maxSize) return { ok: false, request: true, why: 'size > 22: on request (not listed in MD 20.1 10/23)', whyDe: 'Größe > 22: auf Anfrage (in MD 20.1 10/23 nicht aufgeführt)' };
  if (type === 'H1') return { ok: false, request: true, why: 'H1: not shown in the MD 20.1 10/23 drawings — on request', whyDe: 'H1: in den Zeichnungen MD 20.1 10/23 nicht gezeigt — auf Anfrage' };
  const hit = BACKSTOP_RULES.notPossible.find((r) => r.type === type && r.lss === lss && size >= r.sizes[0] && size <= r.sizes[1]);
  if (hit) return { ok: false, why: `MD 20.1 10/24: backstop not possible for ${type}${lss}H sizes ${hit.sizes[0]}–${hit.sizes[1]} (some versions)`, whyDe: `MD 20.1 10/24: Rücklaufsperre bei ${type}${lss}H Größe ${hit.sizes[0]}–${hit.sizes[1]} nicht möglich (einige Ausführungen)` };
  return { ok: true, why: 'MD 20.1 10/23: backstop attached at the highest possible speed position', whyDe: 'MD 20.1 10/23: Rücklaufsperre an möglichst schnelllaufender Position' };
}

/**
 * Torque-limiting backstop (special version): facts from the FLENDER operating instructions for belt-conveyor gear units,
 * series B3.A, §3.8. No slip torque values are printed there — the slip setting in the simulator is illustrative.
 */
export const TORQUE_LIMITING_BACKSTOP = {
  source: 'FLENDER operating instructions B3.A §3.8; BA 5010 Table 8-1',
  facts: [
    { en: 'Combination of a backstop with centrifugally operated sprags and a friction brake; springs set the sliding torque.', de: 'Kombination aus Rücklaufsperre mit fliehkraftabhebenden Klemmkörpern und Reibungsbremse; Federn stellen das Rutschmoment ein.' },
    { en: 'Slipping protects the gear unit and the sprags against inadmissibly high loads when the drive turns backwards.', de: 'Das Durchrutschen schützt Getriebe und Klemmkörper vor unzulässig hoher Belastung beim Rückdrehen.' },
    { en: 'On twin drives the reverse load is shared equally between both gear units.', de: 'Bei Doppelantrieben verteilt sich die Rücklast gleichmäßig auf beide Getriebe.' },
    { en: 'Check the friction linings every 12 months.', de: 'Reibbeläge alle 12 Monate prüfen.' },
  ],
};

/** Lubrication options in the catalogue [MD20.1 3/3, 2/6, 10/8–10/9, 10/17] */
export function lubricationOptions(type, mount) {
  const opts = [{ key: 'splash', ok: true, note: mount === 'V' ? 'dip lubrication with oil expansion tank' : 'dip / splash lubrication', noteDe: mount === 'V' ? 'Tauchschmierung mit Ölausdehnungsgefäß' : 'Tauch-/Spritzschmierung' }];
  const flangeDoc = mount === 'H' && ['H1', 'H2', 'B2'].includes(type);
  opts.push({
    key: 'shaftPump', ok: flangeDoc,
    note: type === 'H1' ? 'oil circulation by flange-mounted pump — selection without consulting for type H1 (MD 20.1 3/3, 10/8)' : flangeDoc ? `forced lubrication with flange-mounted pump drawn for ${type}.H in MD 20.1 10/8–10/9 (pump size depends on n1)` : 'flange-mounted pump drawn only for H1.H, H2.H and B2.H (MD 20.1 10/8–10/9) — on request',
    noteDe: type === 'H1' ? 'Ölumlauf mit Flanschpumpe — für Typ H1 ohne Rückfrage wählbar (MD 20.1 3/3, 10/8)' : flangeDoc ? `Druckschmierung mit Flanschpumpe für ${type}.H in MD 20.1 10/8–10/9 gezeichnet (Pumpengröße abhängig von n1)` : 'Flanschpumpe nur für H1.H, H2.H und B2.H gezeichnet (MD 20.1 10/8–10/9) — auf Anfrage',
  });
  opts.push({ key: 'motorPump', ok: false, note: 'forced lubrication: on request (MD 20.1 3/3)', noteDe: 'Druckschmierung: auf Anfrage (MD 20.1 3/3)' });
  opts.push({ key: 'external', ok: false, note: 'oil supply system OL../OW..: laid out on request (MD 20.1 10/17)', noteDe: 'Ölversorgungsanlage OL../OW..: Auslegung auf Anfrage (MD 20.1 10/17)' });
  return opts;
}

/**
 * Lubrication facts used by the oil model and the 3-D equipment. Every value cites its source; anything not listed
 * here (immersion depths, hold-up, expansion coefficient, water ingress, …) is an illustrative assumption in
 * src/sim/lubrication.js and is labelled as such in the UI.
 */
export const LUBE = {
  // MD 20.1 2/9 and BA 5010 (06/2010) §5.3: colour codes of the service points on the housing
  colours: { airRelief: 'yellow', oilFill: 'yellow', oilLevel: 'red', oilDrain: 'white', greasePoint: 'red' },
  // BA 5010 §5.3: equipment every housing has
  housingEquipment: ['lifting eyes', 'inspection / assembly cover (oil filling)', 'oil sight glass or oil dipstick', 'oil drain plug', 'air filter or venting screw'],
  // MD 20.1 10/27: dipstick is standard; FSA 127/176/254 (FSA-T with dial thermometer) are options
  levelGauges: ['FSA 127', 'FSA 176', 'FSA 254'],
  // MD 20.1 10/27: drain screw with permanent magnet is standard; drain valve is an option
  drainStd: 'oil drain screw with permanent magnet',
  // MD 20.1 10/27: air filters
  airFilters: { std: 'air filter suitable for splash water and dust', mann40: 'MANN air filter 40 µm with filling sieve (oil 530 µm)', wet3: 'wet air filter 3 µm — intermittent operation, extremely humid environments' },
  // BA 5010 §7.1.2: fill through a filter of max. 25 µm mesh; backstop ≈ 0.5 l through its own plug
  fillFilter_um: 25, backstopFill_l: 0.5,
  // BA 5010 §5.5.2 / MD 20.1 10/8: pressure monitor "0.5 bar falling"; double change-over filter standard from size 13
  pressureMonitor_bar: 0.5, doubleFilterFromSize: 13,
  // BA 5010 §5.10.2: cooling-water pressure max. 8 bar, either flow direction through the coil
  coolingWater_bar: 8,
  // BA 5010 §5.11 Table 14: max. specific heating output of retro-fitted heating elements [ambient from, to, W/cm²]
  heaterLoad: [[10, 0, 0.9], [0, -25, 0.8], [-25, -50, 0.7]],
  // BA 5010 §10.1.1: expected oil service life at 80 °C average oil temperature; +10 K halves, −10 K ≈ doubles it
  oilLife: { mineral: { h: 10000, years: 2 }, PAO: { h: 20000, years: 4 }, Tref: 80, halvingK: 10 },
  firstOilChange_h: 400, // BA 5010 Table 30: first oil change approx. 400 operating hours after start-up
  // MD 20.1 2/7: oil circulation lubrication — minimum / maximum oil temperature °C (VG 460 not listed → on request)
  circulation: { mineral: { VG220: [10, 90], VG320: [15, 90] }, PAO: { VG220: [0, 100], VG320: [10, 100] } },
};

/** Auxiliary drive: documented for B3.H (and T3.H) [BA5010 Fig. 3-9/3-10, §3.18]; bucket-elevator range [BE-WEB] */
export const AUX_DRIVE = {
  documentedTypes: ['B3'],
  mount: 'H',
  bucketElevator: { sizes: [4, 18], stages: 3, power_kW: [10, 1850], auxPower_kW: [0.75, 37], ratio: [25, 71], torque_kNm: [6.7, 240], mounting: 'horizontal' },
  facts: [
    { en: 'Two auxiliary drives with two different ratings are available for each gear unit size (BA 5010 §3.18).', de: 'Je Getriebegröße gibt es zwei Hilfsantriebe mit unterschiedlicher Leistung (BA 5010 §3.18).' },
    { en: 'Maintenance drive: dimensioned to run the conveyor under no-load conditions at low speed, same direction (BA 5010 §3.18.1).', de: 'Wartungsantrieb: ausgelegt, um den Förderer unbeladen und langsam in gleicher Drehrichtung zu bewegen (BA 5010 §3.18.1).' },
    { en: 'Load drive: dimensioned to run a correctly loaded conveyor at low speed, same direction (BA 5010 §3.18.2).', de: 'Lastantrieb: ausgelegt, um den ordnungsgemäß beladenen Förderer langsam in gleicher Drehrichtung zu bewegen (BA 5010 §3.18.2).' },
    { en: 'Coupled through an overrunning clutch in an intermediate flange; the clutch is supplied with oil from the main unit; the auxiliary gear unit has its own oil (BA 5010 §3.18).', de: 'Verbindung über einen Freilauf im Zwischenflansch; der Freilauf wird mit Öl aus dem Hauptgetriebe versorgt; das Hilfsgetriebe hat eine eigene Ölfüllung (BA 5010 §3.18).' },
    { en: 'Speed monitoring (pulse encoder in the intermediate flange) is mandatory: for speed > 0 at the auxiliary output the main drive must be switched off automatically; test at least four times a year (BA 5010 §3.18.1).', de: 'Eine Drehzahlüberwachung (Impulsgeber im Zwischenflansch) ist Pflicht: Bei Drehzahl > 0 am Hilfsabtrieb muss der Hauptantrieb automatisch abschalten; mindestens viermal im Jahr prüfen (BA 5010 §3.18.1).' },
    { en: 'Electrically interlock main and auxiliary motors so that only one can be switched on (BA 5010 §3.18.3).', de: 'Haupt- und Hilfsmotor elektrisch so verriegeln, dass nur einer eingeschaltet werden kann (BA 5010 §3.18.3).' },
    { en: 'When driven by the auxiliary drive, the main input shaft and motor also rotate slowly; a brake on the main drive side must be opened (BA 5010 §3.18.3).', de: 'Treibt der Hilfsantrieb, drehen Antriebswelle und Hauptmotor langsam mit; eine Bremse auf der Hauptantriebsseite muss geöffnet sein (BA 5010 §3.18.3).' },
    { en: 'Standard arrangement (MD 20.2 p. 32): the auxiliary drive sits on the free end of the bevel-wheel shaft, opposite the backstop; the backstop is on the output side. The exact position is given in the order dimension drawing.', de: 'Standardanordnung (MD 20.2 S. 32): Der Hilfsantrieb sitzt am freien Ende der Kegelradwelle, gegenüber der Rücklaufsperre; diese liegt auf der Abtriebsseite. Die genaue Lage steht im Auftragsmaßbild.' },
  ],
  // MD 20.2 (2008) p. 15: MOTOX bevel-helical geared motor per main gear unit size (B3.H / T3.H)
  // size: [maintenance drive, P_M kW, load drive, P_M kW]
  motox: {
    4: ['KZ48-LA80M4-W', 0.75, 'KZ48-LA90S4-IW', 1.1], 5: ['KZ48-LA90L4-W', 1.5, 'KZ68-LA100L4-IW', 2.2], 6: ['KZ48-LA90L4-W', 1.5, 'KZ68-LA100L4-IW', 2.2],
    7: ['KF68-LA100L4-W', 2.2, 'KF88-LA112MB4-IW', 4], 8: ['KF68-LA100L4-W', 2.2, 'KF88-LA112MB4-IW', 4], 9: ['KZ68-LA100LB4-W', 3, 'KZ88-LA132SB4-IW', 5.5],
    10: ['KZ68-LA100LB4-W', 3, 'KZ88-LA132SB4-IW', 5.5], 11: ['KZ88-LA100LB4-W', 3, 'KZ108-LA132ZMP4-IW', 9.2], 12: ['KZ88-LA100LB4-W', 3, 'KZ108-LA132ZMP4-IW', 9.2],
    13: ['KF88-LA112MB4-W', 4, 'KF128-LG180ZMB4E-W', 18.5], 14: ['KF88-LA112MB4-W', 4, 'KF128-LG180ZMB4E-W', 18.5], 15: ['KF88-LA112MB4-W', 4, 'KF168-LG200LB4E-W', 30],
    16: ['KF88-LA112MB4-W', 4, 'KF168-LG200LB4E-W', 30], 17: ['KF88-LA112MB4-W', 4, 'KF168-LG225S4E-W', 37], 18: ['KF88-LA112MB4-W', 4, 'KF168-LG225S4E-W', 37],
  },
  // MD 20.2 (2008) p. 17, T3.H maintenance drive: housing width b, L1 (centre plane → outer end of the auxiliary gear unit),
  // L3 (below the shaft axis), L4 (motor top above the shaft axis), in mm. Used only to proportion the 3-D model.
  envelope: {
    4: [230, 470, 125, 508], 5: [270, 475, 125, 529], 6: [270, 475, 125, 529], 7: [320, 570, 150, 603], 8: [320, 570, 150, 603],
    9: [395, 650, 175, 603], 10: [395, 650, 175, 603], 11: [450, 760, 225, 639], 12: [450, 760, 225, 639],
  },
};

/** Auxiliary geared motor assigned in MD 20.2 to a main gear unit size (null outside sizes 4–18). */
export function auxMotox(size, kind = 'maintenance') {
  const r = AUX_DRIVE.motox[size];
  if (!r) return null;
  return kind === 'load' ? { type: r[2], P: r[3] } : { type: r[0], P: r[1] };
}

/** Maintenance schedule [BA5010 Table 8-1] (abridged, wording condensed) */
export const MAINTENANCE = [
  ['Daily', 'Check oil temperature; oil pressure (if pressure lubrication); changes in gear unit noise; water pressure'],
  ['Monthly and prior to every start-up', 'Check for leaks; check the oil level'],
  ['400 operating hours after commissioning', 'Check water content of the oil; change the oil (or per oil-sample result); check fastening bolts'],
  ['Every 3 months', 'Check speed monitoring of the auxiliary drive; check the auxiliary drive; clean oil filter, air filter, venting screw'],
  ['Every 3 000 h', 'Measure vibration levels of the rolling-contact bearings'],
  ['Every 3 000 h, at least every 6 months', 'Regrease Taconite / TacoLab seals'],
  ['Every 12 months', 'Check friction linings of torque-limiting backstop; inspect hoses; inspect shrink disk; check water content of oil'],
  ['Every 10 000 h, at least every 2 years', 'Change mineral oil (API Group I/II) or saturated synthetic esters — or per oil-sample result; check air-oil / water-oil cooler'],
  ['Every 2 years', 'General inspection; check cooling coil; check fastening bolts; clean fan and gear unit'],
  ['Every 20 000 h, at least every 4 years', 'Change semi-synthetic (API III), PAO or PG oil — or per oil-sample result'],
  ['6 years after date of manufacture', 'Change the hoses'],
];

/** Shaft seals [MD20.1 10/2–10/5] */
export const SEALS = {
  radial: 'Radial shaft seal (FKM; NBR for very low ambient temperatures). One per sealing point; a second (back-up) seal at the hollow-shaft driven-machine side and at the bottom LSS in vertical position.',
  taconite: 'Taconite seal: grease-filled labyrinth protecting the radial shaft seal against dust and solar radiation. No Taconite seal for H units with motor lanterns (quasi dust-proof).',
  labyrinth: 'Labyrinth seal (non-contact); with V-ring the interior preservation period is halved.',
};

export const COLOR = { housing: 'RAL 5015 (Flender standard colour, silk-matt) [MD20.1 2/5]', addOn: 'RAL 1003 signal yellow powder coat for air guides / covers [MD20.1 2/5]' };
