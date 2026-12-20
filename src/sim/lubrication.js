/**
 * Oil / lubrication model: oil level geometry, gear immersion, thermal expansion, oil hold-up while running,
 * oil service life, supply path of every gear mesh and bearing.
 *
 * CATALOGUE facts come from data/catalog.js (LUBE, OIL_LIMITS). Everything in LUBE_ASSUME is an
 * ILLUSTRATIVE teaching assumption (typical engineering values, not FLENDER data) and is labelled as such in the UI.
 */
import { LUBE, OIL_LIMITS } from '../data/catalog.js';

export const LUBE_ASSUME = {
  beta: 7.0e-4, // 1/K — volumetric thermal expansion of a gear oil (typical value)
  Tref: 20, // °C — the level marks apply to cool oil (BA 5010 §7.2.1); reference temperature of the fill
  minMarkPct: 80, // MIN mark = 80 % of the nominal fill (simulator convention; real marks: see dipstick of the unit)
  holdUpSplash: 0.07, // share of the fill held on walls, in pockets and as mist at high peripheral speed
  holdUpCircuit: 0.04, // share held in pump, filter and pipework (forced lubrication)
  holdUpCooler: 0.05, // additional share held in an oil cooler
  immSlowMax: 0.38, // largest wheel: immersion ≤ ~0.38 of its tip radius (churning-loss limit)
  immLargest: 3.2, // largest wheel: immersion ≈ 3.2 · module
  immOther: 2.25, // other wheels: about one tooth depth (2.25 · module) where reachable
  vSplashFull: 6, // m/s — peripheral speed at which the splash hold-up is fully developed
  thermostat: [10, 15], // °C heater on below / off above (illustrative setpoints of the temperature monitor)
  leakRate: 2.0, // % of the fill per operating hour lost with the "seal leakage" fault (accelerated time)
};

const moduleOf = (train, g) => {
  const s = train.stagesOut[g.stage];
  return ((s.kind === 'bevel' ? s.me : s.mn) || 6) / 1000;
};

/**
 * Nominal dip-lubrication level (gear-unit local y, shaft centre line = 0): the largest wheel dips ~3.2·m; other
 * wheels are brought to about one tooth depth where this keeps the largest wheel within 1/3 of its tip radius.
 * Wheels that cannot be reached are splash-lubricated (oil thrown off by the dipping wheels, oil mist).
 */
export function dipLevel(train) {
  const gears = train.gears.filter((g) => g.kind === 'helical' || g.role === 'wheel');
  const big = gears.reduce((a, g) => (g.ra > a.ra ? g : a), gears[0]);
  let level = -big.ra + LUBE_ASSUME.immLargest * moduleOf(train, big);
  const limit = -big.ra * (1 - LUBE_ASSUME.immSlowMax);
  for (const g of gears) {
    if (g === big || g.role !== 'wheel') continue;
    const need = -g.ra + LUBE_ASSUME.immOther * moduleOf(train, g);
    if (need <= limit) level = Math.max(level, need);
  }
  return { level, limit, largest: big.id };
}

/** Immersion of every gear at the oil surface height `y` (local, shaft centre line = 0). */
export function immersion(train, y) {
  return train.gears.map((g) => {
    const m = moduleOf(train, g);
    const depth = y - (g.pos[1] - g.ra);
    return { id: g.id, stage: g.stage, role: g.role, kind: g.kind, shaft: g.shaft, ra: g.ra, b: g.b, m, depth, dips: depth > 0.0005, teeth: depth / (2.25 * m), rel: depth / g.ra };
  });
}

/** Oil level in % of the nominal (cold) fill: thermal expansion, hold-up while running. */
export function levelPct(fillPct, T, holdUp = 0) {
  return fillPct * (1 + LUBE_ASSUME.beta * (T - LUBE_ASSUME.Tref)) - holdUp * 100;
}

/** Oil hold-up (fraction of the fill) at the given largest dipping-wheel peripheral speed. */
export function holdUp(vRim, cfg, pumping) {
  const splash = LUBE_ASSUME.holdUpSplash * Math.min(1, Math.abs(vRim) / LUBE_ASSUME.vSplashFull) ** 0.7;
  const forced = isForced(cfg);
  const circ = forced && pumping ? LUBE_ASSUME.holdUpCircuit + (cfg.cooling === 'oilAir' || cfg.cooling === 'oilWater' ? LUBE_ASSUME.holdUpCooler : 0) : 0;
  return splash + circ;
}

/** Surface height for a level in %: prismatic sump between the floor and the nominal level (approximation). */
export function levelToY(pct, bottom, nominalY) { return bottom + (nominalY - bottom) * pct / 100; }

export const isForced = (c) => c.lube === 'shaftPump' || c.lube === 'motorPump' || c.lube === 'external' || c.cooling === 'oilAir' || c.cooling === 'oilWater';
export const oilKey = (c) => (c.oilType === 'PAO' ? 'PAO' : 'mineral');

/** Expected oil service life (h) at oil temperature T — BA 5010 §10.1.1: L(80 °C), halved per +10 K. */
export function oilLifeHours(oilType, T) {
  const L = LUBE.oilLife[oilType === 'PAO' ? 'PAO' : 'mineral'].h;
  return L * 2 ** ((LUBE.oilLife.Tref - T) / LUBE.oilLife.halvingK);
}

/** Minimum oil temperature for the lubrication method [MD 20.1 2/7]; null if not listed (on request). */
export function minOilTemp(c) {
  const k = oilKey(c), vg = `VG${c.vg}`;
  if (isForced(c)) { const r = LUBE.circulation[k][vg]; return r ? r[0] : null; }
  return OIL_LIMITS[k][vg]?.[0] ?? null;
}
export function maxOilTemp(c) { return c.oilType === 'PAO' ? 100 : 90; }

/**
 * Supply path of every mesh and bearing — the "lubrication points" table.
 * @param train gear train, @param y oil surface (local), @param cfg configuration, @param bearings anchors.bearings
 */
export function lubePoints(train, y, cfg, bearings = []) {
  const imm = immersion(train, y);
  const forced = isForced(cfg);
  const meshes = train.stagesOut.map((s, k) => {
    const g = imm.filter((q) => q.stage === k);
    const dip = g.find((q) => q.dips);
    return { stage: k, kind: s.kind, mode: dip ? 'dip' : 'splash', dipGear: dip?.role, nozzle: forced };
  });
  const brgs = bearings.map((b) => {
    const sh = train.shafts[b.shaft];
    const inBath = b.pos.y - b.r < y;
    const mode = inBath ? 'bath' : b.side === 0 ? 'pocketInput' : 'pocket';
    return { shaft: b.shaft, label: sh.label, side: b.side, mode, pressure: forced };
  });
  return { imm, meshes, bearings: brgs, forced };
}
