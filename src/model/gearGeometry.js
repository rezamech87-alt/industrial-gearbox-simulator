import * as THREE from 'three';

/**
 * Procedural gear geometry.
 *
 * Helical gears: true involute transverse profile (base circle rb = r·cos αt), swept along the face width with a
 * helical twist dφ/dz = ±tan β / r (left / right hand), root fillet approximated by a radial run-out below the
 * base circle. Tooth thickness at the pitch circle is reduced by half the circumferential backlash per gear.
 *
 * Spiral bevel gears (APPROXIMATED): tooth profile from the equivalent (Tredgold back-cone) spur gear,
 * z_v = z / cos δ, wrapped back onto the real gear (φ = θ_v / cos δ). The profile is placed in the back-cone
 * plane (perpendicular to the pitch-cone generatrix) and scaled linearly towards the cone apex (tapered tooth),
 * with a logarithmic tooth trace dφ = tan β_m dR / (R sin δ) passing through β_m at the mean cone distance.
 * Real FLENDER bevel sets are cut/ground on specialised machines with corrected flank topology; this
 * visualisation is a kinematically consistent approximation, not manufacturing geometry.
 */

const inv = (a) => Math.tan(a) - a;

/**
 * One tooth + one space of a profile, in polar coordinates of the (virtual) transverse plane.
 * Returns segments [leftFlank, tip, rightFlank, root] for tooth centred on θ = 0, pitch angle p.
 */
function toothSegments({ z, mt, alpha, rp, ha, hf, backlash = 0, flankPts = 7 }) {
  const rb = rp * Math.cos(alpha);
  const ra = rp + ha;
  const rf = rp - hf;
  const p = (2 * Math.PI) / z;
  const s = (Math.PI * mt) / 2 - backlash / 2; // circular tooth thickness at the pitch circle
  const psi = s / (2 * rp);
  const theta = (R) => {
    if (R <= rb) return psi + inv(alpha); // radial run-out below the base circle
    const aR = Math.acos(rb / R);
    return psi + inv(alpha) - inv(aR);
  };
  const tipHalf = Math.max(theta(ra), 0.18 * psi);
  const rStart = rf;
  const left = [];
  const right = [];
  // radial portion below base circle (fillet approximation), then involute
  const rInv0 = Math.max(rb, rf);
  if (rb > rf) {
    const fr = [rf, rf + (rb - rf) * 0.5];
    for (const R of fr) {
      // small fillet: start slightly wider at the very root
      const k = (R - rf) / (rb - rf);
      const th = theta(rb) + (1 - k) * 0.12 * (p / 2 - theta(rb));
      left.push([R, -th]);
    }
  }
  for (let i = 0; i <= flankPts; i++) {
    const R = rInv0 + (ra - rInv0) * (i / flankPts);
    left.push([R, -Math.max(theta(R), tipHalf)]);
  }
  for (let i = left.length - 1; i >= 0; i--) right.push([left[i][0], -left[i][1]]);
  const tip = [];
  for (let i = 0; i <= 3; i++) tip.push([ra, -tipHalf + (2 * tipHalf * i) / 3]);
  const thRoot = -left[0][1];
  const root = [];
  const nR = 4;
  for (let i = 0; i <= nR; i++) root.push([rStart, thRoot + ((p - 2 * thRoot) * i) / nR]);
  return { left, tip, right, root, p, ra, rf, rb };
}

/**
 * Sweep a toothed profile through `slices` cross-sections using a mapping function.
 * map(s01, rho, phi) → [x, y, z] in the gear's local frame. holeRho = radius of the inner contour (rim / bore).
 */
function sweep({ z, prof, angScale = 1, slices, map, holeRho, holeSeg = 96 }) {
  const pos = [];
  const idx = [];
  const segs = ['left', 'tip', 'right', 'root'];
  // side surfaces: one indexed strip per segment per tooth (sharp edges between segments)
  for (let k = 0; k < z; k++) {
    const off = k * prof.p;
    for (const name of segs) {
      const pts = prof[name];
      const base = pos.length / 3;
      for (let si = 0; si <= slices; si++) {
        const s = si / slices;
        for (const [rho, th] of pts) pos.push(...map(s, rho, (th + off) * angScale));
      }
      const n = pts.length;
      for (let si = 0; si < slices; si++) {
        for (let j = 0; j < n - 1; j++) {
          const a = base + si * n + j, b = a + 1, c = a + n, d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
    }
  }
  // caps (annulus between tooth outline and hole circle), triangulated in the developed plane
  const outline = [];
  for (let k = 0; k < z; k++) {
    const off = k * prof.p;
    for (const name of segs) {
      const pts = prof[name];
      for (let j = 0; j < pts.length - 1; j++) outline.push([pts[j][0], (pts[j][1] + off) * angScale]);
    }
  }
  const hole = [];
  for (let i = 0; i < holeSeg; i++) hole.push([holeRho, (-i / holeSeg) * Math.PI * 2]);
  const v2 = (arr) => arr.map(([r, ph]) => new THREE.Vector2(r * Math.cos(ph), r * Math.sin(ph)));
  const tris = THREE.ShapeUtils.triangulateShape(v2(outline), [v2(hole)]);
  const all = outline.concat(hole);
  for (const s of [0, 1]) {
    const base = pos.length / 3;
    for (const [rho, ph] of all) pos.push(...map(s, rho, ph));
    for (const t of tris) {
      if (s === 0) idx.push(base + t[0], base + t[2], base + t[1]);
      else idx.push(base + t[0], base + t[1], base + t[2]);
    }
  }
  // inner (hole) surface, facing inward
  {
    const base = pos.length / 3;
    const n = holeSeg + 1;
    for (let si = 0; si <= 1; si++) for (let i = 0; i <= holeSeg; i++) pos.push(...map(si, holeRho, (i / holeSeg) * Math.PI * 2));
    for (let i = 0; i < holeSeg; i++) {
      const a = base + i, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  fixWinding(g, map);
  g.computeVertexNormals();
  return g;
}

/** Ensure outward-facing triangles: test a tip triangle against the radial direction and flip all if needed. */
function fixWinding(g, map) {
  const p = g.attributes.position;
  const ix = g.index.array;
  // first tooth 'left' strip is the first strip; its first triangle lies on a flank whose normal must point away from the tooth centre (−φ side)
  const a = new THREE.Vector3().fromBufferAttribute(p, ix[0]);
  const b = new THREE.Vector3().fromBufferAttribute(p, ix[1]);
  const c = new THREE.Vector3().fromBufferAttribute(p, ix[2]);
  const nrm = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  // reference: direction of decreasing φ at that point ≈ map(s, rho, φ-ε) − map(s, rho, φ)
  const ctr = new THREE.Vector3().addVectors(a, b).add(c).multiplyScalar(1 / 3);
  const rho = Math.hypot(ctr.x, ctr.y) || 1;
  const phi = Math.atan2(ctr.y, ctr.x);
  const P0 = new THREE.Vector3(...map(0.5, rho, phi));
  const P1 = new THREE.Vector3(...map(0.5, rho, phi - 0.01));
  const ref = P1.sub(P0);
  if (nrm.dot(ref) < 0) {
    for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  }
}

/**
 * Helical gear, local frame: axis +Z, face centred on z = 0, tooth 0 centred on +X.
 * hand: +1 right hand, −1 left hand. holeRho: inner contour (rim inside diameter or bore).
 */
export function helicalGearGeometry({ z, mn, beta, alphaN, b, hand = 1, backlash = 0.0002, holeRho, slices }) {
  const mt = mn / Math.cos(beta);
  const alpha = Math.atan(Math.tan(alphaN) / Math.cos(beta));
  const r = (z * mt) / 2;
  const prof = toothSegments({ z, mt, alpha, rp: r, ha: mn, hf: 1.25 * mn, backlash });
  const twist = (hand * Math.tan(beta)) / r; // rad per metre along the axis
  const totalTwist = Math.abs(twist * b);
  const S = slices ?? Math.max(3, Math.min(16, Math.ceil(totalTwist / (prof.p * 0.12)) + 2));
  const map = (s, rho, phi) => {
    const zc = -b / 2 + b * s;
    const ph = phi + twist * zc;
    return [rho * Math.cos(ph), rho * Math.sin(ph), zc];
  };
  const g = sweep({ z, prof, slices: S, map, holeRho: holeRho ?? Math.max(prof.rf * 0.35, prof.rf - 3 * mn) });
  g.userData = { r, ra: prof.ra, rf: prof.rf, rb: prof.rb, mt, alpha, pitch: prof.p };
  return g;
}

/**
 * Spiral bevel gear (approximated), local frame: axis +Z, cone APEX at the origin, gear body along +Z
 * (toe nearer the apex, heel farther). Tooth 0 centred on +X at the mean cone distance.
 */
export function bevelGearGeometry({ z, me, delta, Re, b, betaM, alphaN, hand = 1, backlash = 0.0002, slices = 18, rimDepth = 2.6 }) {
  const Rt = Re - b;
  const Rm = Re - b / 2;
  const cd = Math.cos(delta), sd = Math.sin(delta);
  const alpha = Math.atan(Math.tan(alphaN) / Math.cos(betaM));
  const rv = Re * Math.tan(delta); // virtual (back-cone) pitch radius at the heel
  const zv = z / cd;
  const prof = toothSegments({ z: zv, mt: me, alpha, rp: rv, ha: me, hf: 1.2 * me, backlash });
  const k = (hand * Math.tan(betaM)) / sd;
  const map = (s, rho, phi) => {
    const R = Rt + (Re - Rt) * s;
    const f = R / Re;
    const h = (rho - rv) * f;
    const ph = phi + k * Math.log(R / Rm);
    const c = Math.cos(ph), sn = Math.sin(ph);
    // g = cosδ·Z + sinδ·e_r ; n = −sinδ·Z + cosδ·e_r
    const rr = R * sd + h * cd;
    const zz = R * cd - h * sd;
    return [rr * c, rr * sn, zz];
  };
  const holeRho = rv - rimDepth * me;
  // the profile was built for z_v teeth; only z real teeth are swept, each spanning p·(1/cosδ) in real angle
  const g = sweep({ z, prof, angScale: 1 / cd, slices, map, holeRho });
  const rootMap = (R) => map((R - Rt) / (Re - Rt), holeRho, 0);
  g.userData = { Rt, Rm, Re, rm: Rm * sd, re: Re * sd, rootToe: rootMap(Rt), rootHeel: rootMap(Re), map, holeRho };
  return g;
}

/** Bevel blank body (hub / web) as a lathe in the same local frame as bevelGearGeometry. */
export function bevelBodyGeometry(geo, { hubR, hubBack, hubFront = 0 }) {
  const { rootToe, rootHeel } = geo.userData;
  const rT = Math.hypot(rootToe[0], rootToe[1]), zT = rootToe[2];
  const rH = Math.hypot(rootHeel[0], rootHeel[1]), zH = rootHeel[2];
  // profile in (radius, axial) — lathe around local Z
  const pts = [
    [hubR, Math.min(zT, zH) - hubFront],
    [Math.max(hubR, rT * 0.98), zT],
    [rT, zT],
    [rH, zH],
    [rH * 0.98, zH + 0.002],
    [Math.max(hubR * 1.25, rH * 0.55), zH + 0.004],
    [hubR * 1.25, hubBack],
    [hubR, hubBack],
  ];
  const v = pts.map(([r, zz]) => new THREE.Vector2(r, zz));
  const lathe = new THREE.LatheGeometry(v, 96);
  lathe.rotateX(Math.PI / 2); // lathe axis Y → Z
  lathe.computeVertexNormals();
  return lathe;
}

/** Disc wheel body (web + hub) for large helical wheels: annulus with lightening holes, extruded. */
export function wheelWebGeometry({ rimR, hubR, thickness, holes = 6 }) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, rimR, 0, Math.PI * 2, false);
  const inner = new THREE.Path();
  inner.absarc(0, 0, hubR, 0, Math.PI * 2, true);
  shape.holes.push(inner);
  const span = rimR - hubR;
  if (holes > 0 && span > 0.05) {
    const rc = hubR + span * 0.5;
    const rh = Math.min(span * 0.28, (Math.PI * rc) / holes * 0.36);
    for (let i = 0; i < holes; i++) {
      const a = (i / holes) * Math.PI * 2 + Math.PI / holes;
      const h = new THREE.Path();
      h.absarc(rc * Math.cos(a), rc * Math.sin(a), rh, 0, Math.PI * 2, true);
      shape.holes.push(h);
    }
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: true, bevelThickness: thickness * 0.08, bevelSize: thickness * 0.08, bevelSegments: 2, curveSegments: 64 });
  g.translate(0, 0, -thickness / 2);
  return g;
}
