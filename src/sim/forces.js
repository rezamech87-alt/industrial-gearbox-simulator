/**
 * Gear tooth forces, shaft bearing reactions and bearing life (educational).
 *
 * Cylindrical helical pair (CALCULATED):
 *   Ft = 2·T / d          (T in N·mm, d operating pitch diameter in mm)
 *   Fa = Ft · tan β
 *   Fr = Ft · tan αt ,    tan αt = tan αn / cos β
 * Spiral bevel pair (CALCULATED, Gleason-type relations at the mean point, see e.g. ISO 23509 / textbooks):
 *   Ft = 2·T / dm
 *   driving member, thrust away from apex:
 *     Fa = Ft/cos βm · ( tan αn · sin δ + sin βm · cos δ )
 *     Fr = Ft/cos βm · ( tan αn · cos δ − sin βm · sin δ )
 *   (signs swap for the other hand/rotation combination; the UI lets the learner toggle it)
 * Bearing reactions: each shaft modelled as a simply supported beam on two bearings (ILLUSTRATIVE spans).
 */

export function helicalForces(TNm, dMm, betaRad, alphaNRad) {
  const Ft = (2 * TNm * 1000) / dMm;
  const alphaT = Math.atan(Math.tan(alphaNRad) / Math.cos(betaRad));
  return { Ft, Fa: Ft * Math.tan(betaRad), Fr: Ft * Math.tan(alphaT), alphaT, Fn: Ft / (Math.cos(alphaT) * Math.cos(betaRad)) };
}

export function bevelForces(TNm, dmMm, betaM, alphaN, delta, thrustOut = true) {
  const Ft = (2 * TNm * 1000) / dmMm;
  const s = thrustOut ? 1 : -1;
  const Fa = (Ft / Math.cos(betaM)) * (Math.tan(alphaN) * Math.sin(delta) + s * Math.sin(betaM) * Math.cos(delta));
  const Fr = (Ft / Math.cos(betaM)) * (Math.tan(alphaN) * Math.cos(delta) - s * Math.sin(betaM) * Math.sin(delta));
  return { Ft, Fa, Fr };
}

/**
 * Forces in every mesh for an HSS torque. Torques along the train: T_k+1 = T_k · u_k · η_stage.
 * Returns per-stage forces and per-shaft torques (Nm).
 */
export function trainForces(train, Thss, opts = {}) {
  const out = [];
  let T = Thss;
  const shaftT = [Thss];
  for (const s of train.stagesOut) {
    if (s.kind === 'helical') {
      const f = helicalForces(T, s.d1 * 1000, s.beta, s.alphaN);
      out.push({ stage: s.k, kind: 'helical', Tpinion: T, ...f, d1: s.d1, d2: s.d2, b: s.b });
      T = T * s.u * 0.99;
    } else {
      const fp = bevelForces(T, s.dm1 * 1000, s.betaM, s.alphaN, s.delta1, opts.thrustOut ?? true);
      const fw = bevelForces(T * s.u, s.dm2 * 1000, s.betaM, s.alphaN, s.delta2, !(opts.thrustOut ?? true));
      out.push({ stage: s.k, kind: 'bevel', Tpinion: T, pinion: fp, wheel: fw, Ft: fp.Ft, Fa: fp.Fa, Fr: fp.Fr, dm1: s.dm1, dm2: s.dm2 });
      T = T * s.u * 0.985;
    }
    shaftT.push(T);
  }
  return { stages: out, shaftT };
}

/**
 * Bearing reactions of every shaft from the gear forces (two bearings at the housing walls).
 * Forces are applied at the gear's axial position; directions follow the mesh geometry.
 */
export function shaftReactions(train, forces) {
  const W = train.env.W;
  const span = W - 2 * train.env.wall * 0.5;
  const res = [];
  for (const sh of train.shafts) {
    if (train.family === 'B' && sh.index === 0) {
      // HSS of the bevel unit: overhung pinion — bearings on the input side, span illustrative
      const f = forces.stages[0];
      const L1 = 0.09 * train.env.L, L2 = 0.06 * train.env.L; // pinion overhang / bearing spacing
      const Fr = Math.hypot(f.pinion.Ft, f.pinion.Fr);
      const RB = (Fr * (L1 + L2)) / L2; // bearing next to the pinion
      const RA = RB - Fr;
      res.push({ shaft: sh.label, A: Math.abs(RA), B: Math.abs(RB), axial: Math.abs(f.pinion.Fa), note: 'overhung pinion (tapered roller bearings, O-arrangement)' });
      continue;
    }
    const zA = -span / 2, zB = span / 2;
    let MyA = 0, MxA = 0, sumFx = 0, sumFy = 0, axial = 0;
    for (const gid of sh.gears) {
      const g = train.gears.find((q) => q.id === gid);
      const f = forces.stages[g.stage];
      if (!f) continue;
      // mesh direction in XY plane (from this gear towards its partner)
      const partner = train.gears.find((q) => q.stage === g.stage && q.id !== g.id);
      let ux = 1, uy = 0;
      if (partner && g.kind === 'helical') {
        const dx = partner.pos[0] - g.pos[0], dy = partner.pos[1] - g.pos[1];
        const l = Math.hypot(dx, dy) || 1; ux = dx / l; uy = dy / l;
      }
      const Ft = f.kind === 'bevel' ? (g.role === 'wheel' ? f.wheel.Ft : f.pinion.Ft) : f.Ft;
      const Fr = f.kind === 'bevel' ? (g.role === 'wheel' ? f.wheel.Fr : f.pinion.Fr) : f.Fr;
      const Fa = f.kind === 'bevel' ? (g.role === 'wheel' ? f.wheel.Fa : f.pinion.Fa) : f.Fa;
      // radial (separating) force pushes away from partner; tangential acts perpendicular
      const fx = -Fr * ux + Ft * -uy, fy = -Fr * uy + Ft * ux;
      const z = g.pos[2];
      sumFx += fx; sumFy += fy;
      MxA += fx * (z - zA); MyA += fy * (z - zA);
      axial += Fa * (g.hand === 'L' ? 1 : -1) * (g.role === 'pinion' ? 1 : -1);
    }
    const RBx = MxA / (zB - zA), RBy = MyA / (zB - zA);
    const RAx = sumFx - RBx, RAy = sumFy - RBy;
    res.push({ shaft: sh.label, A: Math.hypot(RAx, RAy), B: Math.hypot(RBx, RBy), axial: Math.abs(axial), span });
  }
  return res;
}

/** ISO 281 basic rating life. p = 3 (ball) or 10/3 (roller). */
export function bearingLife({ C, P, n, type = 'roller', reliability = 90 }) {
  const p = type === 'ball' ? 3 : 10 / 3;
  const L10 = (C / P) ** p; // million revolutions
  const L10h = (1e6 / (60 * n)) * (C / P) ** p;
  const a1 = { 90: 1, 95: 0.64, 96: 0.55, 97: 0.47, 98: 0.37, 99: 0.25 }[reliability] ?? 1; // ISO 281:2007 Table 12
  return { p, L10, L10h, a1, Lnh: a1 * L10h };
}

/** Typical bearing arrangement per shaft (educational description, not the FLENDER bill of materials). */
export function bearingArrangement(train, shaftIndex) {
  const sh = train.shafts[shaftIndex];
  if (train.family === 'B' && shaftIndex === 0) return { type: 'Tapered roller bearings (paired, locating)', kind: 'tapered', why: 'Bevel pinion: high combined radial + axial load and precise axial positioning (mounting distance).' };
  if (train.family === 'B' && shaftIndex === 1) return { type: 'Tapered roller bearings (adjusted pair)', kind: 'tapered', why: 'Bevel wheel shaft: axial force of the bevel wheel and the helical pinion; adjustable for the bevel contact pattern.' };
  if (sh.role === 'LSS') return { type: 'Spherical roller bearings (locating) + cylindrical/spherical (non-locating)', kind: 'spherical', why: 'Highest radial load at low speed; tolerant of housing/shaft deflection.' };
  if (sh.role === 'HSS') return { type: 'Cylindrical roller bearing + deep-groove ball / four-point bearing', kind: 'cylindrical', why: 'High speed, moderate load; ball bearing takes axial helix thrust.' };
  return { type: 'Cylindrical roller bearings / tapered roller bearings', kind: 'cylindrical', why: 'Intermediate shaft carries a wheel and a pinion; axial helix thrusts partly cancel when hands are chosen accordingly.' };
}
