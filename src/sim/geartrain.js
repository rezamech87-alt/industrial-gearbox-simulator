/**
 * Gear train synthesis and kinematics.
 *
 * The catalogue fixes type, size, envelope and nominal ratio. FLENDER does not publish tooth counts,
 * modules or centre distances, so this module SYNTHESISES an illustrative gear set that
 *   - meets the nominal ratio closely (actual ratio is reported),
 *   - uses standard normal modules and integer tooth counts (hunting-tooth preference),
 *   - fits the documented housing envelope,
 *   - has no gear-to-gear interference (checked explicitly).
 * All synthesised geometry is flagged "illustrative" in the UI.
 *
 * Coordinate frame (metres, gearbox local): X along housing length (face 1 → LSS end), Y up, Z across
 * the housing width. Origin at the shaft centre line height, mid length, mid width.
 */

export const STD_MODULES = [1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16, 20, 25, 32]; // DIN 780 series I (mm)
const deg = Math.PI / 180;
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/** Transverse pressure angle from normal pressure angle and helix angle: tan αt = tan αn / cos β */
export function transversePressureAngle(alphaN, beta) {
  return Math.atan(Math.tan(alphaN) / Math.cos(beta));
}

/** Transverse contact ratio εα and overlap ratio εβ for an external helical pair (ISO 21771 relations). */
export function contactRatios({ z1, z2, mn, beta, alphaN, b, x1 = 0, x2 = 0 }) {
  const at = transversePressureAngle(alphaN, beta);
  const mt = mn / Math.cos(beta);
  const d1 = z1 * mt, d2 = z2 * mt;
  const db1 = d1 * Math.cos(at), db2 = d2 * Math.cos(at);
  const da1 = d1 + 2 * mn * (1 + x1), da2 = d2 + 2 * mn * (1 + x2);
  const a = (d1 + d2) / 2;
  const pbt = Math.PI * mt * Math.cos(at);
  const ga = 0.5 * (Math.sqrt(da1 ** 2 - db1 ** 2) + Math.sqrt(da2 ** 2 - db2 ** 2)) - a * Math.sin(at);
  const eAlpha = ga / pbt;
  const eBeta = (b * Math.sin(beta)) / (Math.PI * mn);
  return { eAlpha, eBeta, eGamma: eAlpha + eBeta, at, pbt };
}

/** Split a nominal ratio into stage ratios (first stage slightly higher; bevel stage limited). */
export function splitRatio(family, stages, iN) {
  const u = [];
  if (family === 'B') {
    const helical = stages - 1;
    let ub = Math.min(4.0, Math.max(1.6, iN ** (1 / stages) * 1.05));
    if (helical === 0) ub = iN;
    u.push(ub);
    const rest = iN / ub;
    for (let k = 0; k < helical; k++) u.push(rest ** (1 / helical));
    if (helical >= 2) { u[1] *= 1.08; u[u.length - 1] /= 1.08; }
  } else {
    for (let k = 0; k < stages; k++) u.push(iN ** (1 / stages));
    if (stages >= 2) { u[0] *= 1.12; u[stages - 1] /= 1.12; }
  }
  return u;
}

function chooseHelical(target, u, beta, zMin) {
  let best = null;
  for (const m of STD_MODULES) {
    for (let z1 = zMin; z1 <= zMin + 14; z1++) {
      let z2 = Math.round(z1 * u);
      if (gcd(z1, z2) > 1) { // prefer hunting tooth combination
        const alt = [z2 - 1, z2 + 1].filter((z) => gcd(z1, z) === 1).sort((p, q) => Math.abs(p / z1 - u) - Math.abs(q / z1 - u));
        if (alt.length && Math.abs(alt[0] / z1 - u) / u < 0.03) z2 = alt[0];
      }
      const a = (m * (z1 + z2)) / (2 * Math.cos(beta));
      const cost = Math.abs(a - target) / target + 0.6 * Math.abs(z2 / z1 - u) / u + (gcd(z1, z2) > 1 ? 0.004 : 0);
      if (!best || cost < best.cost) best = { m, z1, z2, a, cost };
    }
  }
  return best;
}

function chooseBevel(targetRe, u, zMin) {
  let best = null;
  for (const m of STD_MODULES) {
    for (let z1 = zMin; z1 <= zMin + 10; z1++) {
      let z2 = Math.round(z1 * u);
      if (gcd(z1, z2) > 1 && gcd(z1, z2 + 1) === 1) z2 += 1;
      const Re = (m / 2) * Math.hypot(z1, z2);
      const cost = Math.abs(Re - targetRe) / targetRe + 0.6 * Math.abs(z2 / z1 - u) / u;
      if (!best || cost < best.cost) best = { m, z1, z2, Re, cost };
    }
  }
  return best;
}

/**
 * Build an illustrative gear train for a gear unit.
 * @param {object} p { type:'H2'|'B3'…, env:{a,b,H,h}(mm), iN, beta (deg), alphaN (deg), backlash (mm), faceFactor, lssDia (mm) }
 */
export function designGearTrain(p) {
  const family = p.type[0];
  const stages = Number(p.type[1]);
  const beta = (p.beta ?? 12) * deg;
  const alphaN = (p.alphaN ?? 20) * deg;
  const betaM = (p.spiral ?? 35) * deg; // mean spiral angle of the bevel set
  const env = p.env;
  const L = env.a / 1000, W = env.b / 1000, Hh = env.H / 1000, hc = env.h / 1000;
  const wall = Math.max(0.018, 0.035 * W);
  const u = splitRatio(family, stages, p.iN);

  // torque growth along the train → relative centre distances a_k ∝ (Π u)^(1/3)
  const cum = [];
  let acc = 1;
  for (let k = 0; k < stages; k++) { acc *= u[k]; cum.push(acc); }
  const helIdx = [...Array(stages).keys()].filter((k) => !(family === 'B' && k === 0));
  const rel = cum.map((c) => c ** (1 / 3));

  // Length budget along X
  const usable = L * 0.9 - 2 * wall;
  let scale;
  let bevelLen = 0;
  if (family === 'H') {
    const first = rel[0], last = rel[stages - 1];
    const sumA = helIdx.reduce((s, k) => s + rel[k], 0);
    const lenRel = sumA + first / (1 + u[0]) + (last * u[stages - 1]) / (1 + u[stages - 1]) + 0.12 * last;
    scale = usable / lenRel;
  } else {
    // bevel pinion + input shaft occupy ~0.25 L at the face-1 end
    bevelLen = 0.22 * L;
    const last = rel[stages - 1];
    const sumA = helIdx.reduce((s, k) => s + rel[k], 0);
    const lenRel = sumA + (last * u[stages - 1]) / (1 + u[stages - 1]) + 0.12 * last;
    scale = (usable - bevelLen) / lenRel;
  }
  // limit the largest wheel to the space below the cover / above the sump
  const maxWheelR = Math.min(hc - 0.05 * hc - wall, (Hh - hc) - 0.06 * Hh) * 0.98;
  const lastWheelR = scale * rel[stages - 1] * u[stages - 1] / (1 + u[stages - 1]);
  if (lastWheelR > maxWheelR) scale *= maxWheelR / lastWheelR;

  const gears = [];
  const stagesOut = [];
  const shafts = [];
  const innerW = W - 2 * wall;
  for (let k = 0; k < stages; k++) {
    const isBevel = family === 'B' && k === 0;
    if (isBevel) {
      // bevel set sized to the housing: wheel tip diameter ≈ 0.8–0.9 of the shaft-centre height (illustrative proportion)
      const targetRe = Math.max(0.045, 0.43 * hc, 0.32 * scale * rel[Math.min(1, stages - 1)]);
      const sel = chooseBevel(targetRe * 1000, u[0], 13);
      const z1 = sel.z1, z2 = sel.z2, me = sel.m;
      const d1 = Math.atan2(z1, z2), d2 = Math.PI / 2 - d1;
      const Re = sel.Re / 1000;
      const bFace = Math.min(0.3 * Re, 10 * me / 1000);
      const Rm = Re - bFace / 2;
      stagesOut.push({
        k, kind: 'bevel', z1, z2, u: z2 / z1, me, mn: me * (Rm / Re) * Math.cos(betaM), Re, Rm, b: bFace,
        delta1: d1, delta2: d2, betaM, alphaN,
        de1: me * z1 / 1000, de2: me * z2 / 1000, dm1: 2 * Rm * Math.sin(d1), dm2: 2 * Rm * Math.sin(d2),
        backlash: p.backlash ?? 0.2,
      });
    } else {
      const target = scale * rel[k] * 1000;
      const zMin = k === 0 ? 19 : k === stages - 1 ? 15 : 17;
      const sel = chooseHelical(target, u[k], beta, zMin);
      const mt = sel.m / Math.cos(beta);
      const a = sel.a / 1000;
      const bFace = Math.min((p.faceFactor ?? 0.32) * a, innerW * 0.42);
      const cr = contactRatios({ z1: sel.z1, z2: sel.z2, mn: sel.m, beta, alphaN, b: bFace * 1000 });
      stagesOut.push({
        k, kind: 'helical', z1: sel.z1, z2: sel.z2, u: sel.z2 / sel.z1, mn: sel.m, mt, beta, alphaN,
        alphaT: cr.at, a, b: bFace, d1: (sel.z1 * mt) / 1000, d2: (sel.z2 * mt) / 1000,
        da1: (sel.z1 * mt + 2 * sel.m) / 1000, da2: (sel.z2 * mt + 2 * sel.m) / 1000,
        eAlpha: cr.eAlpha, eBeta: cr.eBeta, backlash: p.backlash ?? 0.2,
      });
    }
  }

  // ---- shaft layout along X ----
  // shaft 0 = HSS, shafts 1..n-1 = ISS, shaft n = LSS
  const nShaft = stages + 1;
  const xs = new Array(nShaft).fill(0);
  if (family === 'H') {
    xs[0] = 0;
    for (let k = 0; k < stages; k++) xs[k + 1] = xs[k] + stagesOut[k].a;
  } else {
    // HSS is along X; its "x" is the bevel pinion axis — ISS1 sits after the bevel set
    xs[1] = 0;
    for (let k = 1; k < stages; k++) xs[k + 1] = xs[k] + stagesOut[k].a;
  }
  // centre the train inside the housing length
  const last = stagesOut[stages - 1];
  const lastR = last.kind === 'helical' ? last.da2 / 2 : last.de2 / 2;
  const first = stagesOut[0];
  let xmin, xmax;
  if (family === 'H') {
    xmin = xs[0] - first.da1 / 2;
    xmax = xs[nShaft - 1] + lastR;
  } else {
    xmin = xs[1] - first.Re * Math.cos(first.delta1) - 0.12 * L; // pinion sits towards face 1
    xmax = xs[nShaft - 1] + lastR;
  }
  const shiftX = -(xmin + xmax) / 2 + (family === 'B' ? 0.02 * L : 0);
  for (let i = 0; i < nShaft; i++) xs[i] += shiftX;

  // ---- axial (Z) lanes: alternate stages, then resolve interference ----
  const zLane = new Array(stages).fill(0);
  const laneStep = (k) => stagesOut[k].b / 2;
  for (let k = 0; k < stages; k++) {
    const sgn = k % 2 === 0 ? -1 : 1;
    zLane[k] = sgn * (Math.max(...stagesOut.map((s) => s.b)) / 2 + 0.012);
  }
  if (family === 'B') zLane[0] = 0; // bevel set: apex on the ISS1 axis at z = 0 (wheel offset handled below)

  // gear records (for rendering, collision checks and forces)
  for (let k = 0; k < stages; k++) {
    const s = stagesOut[k];
    if (s.kind === 'helical') {
      gears.push({ id: `g${k}p`, stage: k, role: 'pinion', shaft: k, kind: 'helical', z: s.z1, r: s.d1 / 2, ra: s.da1 / 2, b: s.b, hand: 'L', pos: [xs[k], 0, zLane[k]] });
      gears.push({ id: `g${k}w`, stage: k, role: 'wheel', shaft: k + 1, kind: 'helical', z: s.z2, r: s.d2 / 2, ra: s.da2 / 2, b: s.b, hand: 'R', pos: [xs[k + 1], 0, zLane[k]] });
    } else {
      // bevel: apex on ISS1 axis; wheel axis +Z through apex; pinion axis −X through apex
      const apex = [xs[1], 0, 0];
      const wheelZ = -(s.Rm * Math.cos(s.delta2)); // mean pitch circle plane of the wheel
      const pinX = apex[0] - s.Rm * Math.cos(s.delta1); // mean pitch circle plane of the pinion
      s.apex = apex;
      s.pinionCenter = [pinX, 0, 0];
      s.wheelCenter = [apex[0], 0, wheelZ];
      gears.push({ id: 'g0p', stage: 0, role: 'pinion', shaft: 0, kind: 'bevel', z: s.z1, r: s.dm1 / 2, ra: s.de1 / 2 + s.me / 1000, b: s.b, hand: 'L', pos: [pinX, 0, 0], axis: [-1, 0, 0] });
      gears.push({ id: 'g0w', stage: 0, role: 'wheel', shaft: 1, kind: 'bevel', z: s.z2, r: s.dm2 / 2, ra: s.de2 / 2 + s.me / 1000, b: s.b, hand: 'R', pos: [apex[0], 0, wheelZ], axis: [0, 0, 1] });
    }
  }
  resolveInterference(gears, stagesOut, family);

  // ---- shafts ----
  for (let i = 0; i < nShaft; i++) {
    const onShaft = gears.filter((g) => g.shaft === i);
    const role = i === 0 ? 'HSS' : i === nShaft - 1 ? 'LSS' : 'ISS';
    const axis = family === 'B' && i === 0 ? [-1, 0, 0] : [0, 0, 1];
    const pos = family === 'B' && i === 0 ? [stagesOut[0].pinionCenter[0], 0, 0] : [xs[i], 0, 0];
    shafts.push({ index: i, role, label: role === 'ISS' ? `ISS${i}` : role, axis, pos, gears: onShaft.map((g) => g.id) });
  }

  // ---- kinematic ratios (signed angular velocity about each shaft axis, per unit HSS ω) ----
  const omega = new Array(nShaft).fill(0);
  omega[0] = 1;
  for (let k = 0; k < stages; k++) {
    const s = stagesOut[k];
    if (s.kind === 'helical') {
      omega[k + 1] = -omega[k] * s.z1 / s.z2; // external parallel-axis mesh reverses the sense of rotation
    } else {
      omega[1] = bevelOmega(s, omega[0], shafts[0].axis, shafts[1].axis);
    }
  }
  const iActual = 1 / Math.abs(omega[nShaft - 1]);

  // housing interior check (fits width?)
  const zExt = gears.reduce((m, g) => Math.max(m, Math.abs(g.pos[2]) + g.b / 2), 0);
  const fitsWidth = zExt <= W / 2 - wall * 0.5;

  return {
    family, stages, type: p.type, u, stagesOut, gears, shafts, omega, iActual, iN: p.iN,
    env: { L, W, H: Hh, h: hc, wall }, fitsWidth, interference: checkInterference(gears, stagesOut),
  };
}

/**
 * Angular velocity of the bevel wheel about its axis, from the no-slip condition at the mean pitch point:
 *   ω_p × (P − O_p) = ω_w × (P − O_w)
 * Works with the real 3-D axis directions rather than assuming a sign.
 */
export function bevelOmega(s, wPin, axisPin, axisWheel) {
  const apex = s.apex;
  // pitch point P: on the common pitch-cone generatrix, on the side of the wheel toward the pinion (−X) and in the shaft plane
  const P = [apex[0] - s.Rm * Math.cos(s.delta1), 0, apex[2] - s.Rm * Math.sin(s.delta1)];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vP = cross(axisPin.map((c) => c * wPin), sub(P, apex)); // pinion axis passes through apex
  const rW = sub(P, apex); // wheel axis also passes through apex
  const basis = cross(axisWheel, rW);
  return dot(vP, basis) / dot(basis, basis);
}

/** Separate non-meshing gears that would intersect, by moving whole stages along Z. */
function resolveInterference(gears, stagesOut, family) {
  for (let iter = 0; iter < 40; iter++) {
    const hits = checkInterference(gears, stagesOut);
    if (!hits.length) return;
    const [a, b] = hits[0].pair.map((id) => gears.find((g) => g.id === id));
    const mover = a.stage > b.stage ? a : b;
    if (family === 'B' && mover.stage === 0) continue;
    const dir = Math.sign(mover.pos[2] - (mover === a ? b : a).pos[2]) || 1;
    for (const g of gears) if (g.stage === mover.stage) g.pos[2] += dir * 0.006;
  }
}

/** Returns list of non-meshing gear pairs whose tip cylinders overlap in space. */
export function checkInterference(gears) {
  const hits = [];
  for (let i = 0; i < gears.length; i++) {
    for (let j = i + 1; j < gears.length; j++) {
      const a = gears[i], b = gears[j];
      if (a.stage === b.stage) continue; // meshing partners
      if (a.shaft === b.shaft) {
        // same shaft: must not overlap axially
        const sameAxisZ = a.kind === 'helical' && b.kind === 'helical';
        if (sameAxisZ && Math.abs(a.pos[2] - b.pos[2]) < (a.b + b.b) / 2 + 0.004) hits.push({ pair: [a.id, b.id], kind: 'axial' });
        continue;
      }
      if (a.kind === 'bevel' || b.kind === 'bevel') {
        // coarse check with spheres for bevel gears
        const d = Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
        const zOverlap = Math.abs(a.pos[2] - b.pos[2]) < (a.b + b.b) / 2 + 0.01;
        if (zOverlap && d < a.ra + b.ra - 0.002) hits.push({ pair: [a.id, b.id], kind: 'radial' });
        continue;
      }
      const dz = Math.abs(a.pos[2] - b.pos[2]);
      const dxy = Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1]);
      if (dz < (a.b + b.b) / 2 + 0.003 && dxy < a.ra + b.ra + 0.003) hits.push({ pair: [a.id, b.id], kind: 'radial' });
    }
  }
  return hits;
}

/** Shaft speeds in rpm (signed about each shaft axis) for an HSS speed n1 */
export function shaftSpeeds(train, n1) {
  return train.omega.map((w) => w * n1);
}

/** Direction label for a shaft as seen looking at the shaft end face (MD 20.1 10/23 convention for the LSS). */
export function rotationSense(omegaSigned, extensionDir) {
  // ω vector = ω·axis; viewed from the extension end, positive projection appears counter-clockwise
  const proj = omegaSigned * extensionDir;
  if (Math.abs(proj) < 1e-9) return '—';
  return proj > 0 ? 'CCW' : 'CW';
}

/** Ratio from shaft `from` to the LSS (product of the remaining stage ratios) */
export function ratioFromShaft(train, from) {
  return Math.abs(train.omega[from] / train.omega[train.omega.length - 1]);
}
