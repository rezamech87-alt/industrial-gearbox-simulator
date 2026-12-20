import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { V3, mk, cyl, tube, BoltSet } from './prims.js';

/**
 * Shaft fan with air guide cover and safety grid.
 *
 * From FLENDER documents:
 *  - MD 20.1 10/12: the standard fan is a RADIAL fan on the high-speed shaft; on designs with HSS extensions at
 *    both ends (G, H, I) it sits on side 3 or side 6; an adapted air guide cover guides the air over the housing;
 *    a fan can be fitted later; the input-shaft connection dimensions change when a fan is fitted.
 *  - MD 20.1 4/2, 4/6, 4/18 (dimension drawings "with fan"): fan on the HSS extension between housing and coupling,
 *    air intake around the shaft, "approx. 30°" free intake zone; cover nearly as high as the housing, about 0.1 m
 *    deep, intake opening Ød6 ≈ 0.25–0.47 × cover height. "Remove air guide cover before fitting the foundation bolts."
 *  - MD 20.1 4/34: "extended version of the fan cover up to size 12" when the backstop sits on the free HSS end.
 *  - MD 20.1 2/5: air guides / covers of sheet steel are powder-coated signal yellow RAL 1003.
 *  - BA 5010 §5.10.1 Fig. 26: the fan sucks air through the grid of the air guide cover and blows it along the
 *    housing sides; H: flat cover on the long wall wrapping round the HSS end; B: hood with chamfered top and bottom
 *    on the input end. The fan must not touch the cowl. §10.2.4: remove the cowl, brush fan wheel, cowl and safety
 *    grid, screw the safety grid back onto the cowl; no high-pressure cleaning.
 * All dimensions here are proportions taken from those drawings — APPROXIMATED, not dimension-drawing values.
 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const T = 0.003; // sheet thickness (illustrative)

/** Which HSS end carries the fan: 0 = B-unit input end, ±1 = H-unit long side, null = no fan. */
export function fanSide(cfg, isB) {
  if (cfg.cooling !== 'fan' && cfg.cooling !== 'fanCoil') return null;
  if (isB) return 0;
  const inS = cfg.inputSide ?? 1;
  // drive end between housing and coupling (catalogue drawings "with fan"); a motor bell housing leaves no room there
  // → fan on the second HSS extension (designs with extensions at both ends: side 3 or 6, MD 20.1 10/12)
  return cfg.bellHousing ? -inS : inS;
}

/**
 * Fan and cover dimensions (approximated proportions, see header).
 * @param o { isB, side, L, W, h, xH (HSS x), faceAbs (|shaft-end face| along the HSS axis), dH, topAt(x), footT, footW, endFittings }
 */
export function fanDims(o) {
  const { isB, side, L, W, h, xH, faceAbs, dH, topAt, footT, footW } = o;
  const bot = -h + footT + 0.014;
  if (!isB) {
    const e = xH < 0 ? -1 : 1; // nearest housing end
    const top = topAt(xH) + 0.012;
    const Hc = top - bot;
    let Rf = clamp(0.33 * Hc, 0.07, 0.45); // BA 5010 Fig. 26: fan Ø ≈ 2/3 of the cover height
    Rf = Math.min(Rf, top - 0.03, -bot - 0.03);
    // overhang of the cover past the housing end (≈ A4 = 30…70 mm in MD 20.1 4/6); the fan must keep clear of the end plate
    const dEnd = L / 2 - Math.abs(xH);
    const lug = 0.055 + 0.07 * W; // cast lifting lugs on the end face (gearUnit) stay inside the cover
    const ov = clamp(Rf + 0.025 - dEnd, Math.max(0.04, lug), 0.1) + (o.endFittings ? 0.02 : 0);
    Rf = Math.min(Rf, dEnd + ov - 0.025);
    const bw = 0.016 + 0.16 * Rf; // axial blade width at the hub
    const fan0 = faceAbs + 0.014; // back plate of the fan wheel (clear of the bearing-cover bolts and the seal)
    const Dc = Math.max(0.08 + 0.06 * W, footW + 0.016, fan0 + bw + 0.016 - W / 2);
    const zFace = W / 2 + Dc;
    const xOut = e * (L / 2 + ov);
    const half = Math.max(Math.abs(xOut - xH), Rf + 0.05); // symmetric about the HSS (≈ A3 / A3)
    const xIn = xH - e * half;
    const Ri = clamp(0.18 * Hc, dH / 2 + 0.03, 0.72 * Rf); // intake grid
    return {
      isB, side, e, top, bot, Rf, bw, fan0, Dc, zFace, ov, xOut, xIn, Ri, wrap: 0.25 * W,
      extExtra: zFace + 0.03 - faceAbs, // HSS extension grows so the coupling sits outside the cover
    };
  }
  const top = topAt(-L / 2) + 0.012;
  const Zc = W / 2 + 0.022;
  const Hc = top - bot;
  let Rf = clamp(0.36 * Hc, 0.07, 0.5);
  Rf = Math.min(Rf, Zc - 0.025, top - 0.025, -bot - 0.025);
  const bw = 0.016 + 0.16 * Rf;
  const fan0 = faceAbs + 0.012;
  const Dc = fan0 + bw + 0.018 - L / 2;
  // chamfers 45° (Fig. 26 B), limited so that the fan wheel keeps clear of the sheet
  const cT = clamp(top - Rf - 0.02, 0, 0.55 * Dc);
  const cB = clamp(-bot - Rf - 0.02, 0, 0.6 * Dc);
  const Ri = clamp(0.18 * Hc, dH / 2 + 0.03, 0.72 * Rf);
  return { isB, side: 0, top, bot, Zc, Rf, bw, fan0, Dc, cT, cB, Ri, xFace: -(L / 2 + Dc), xBack: -(L / 2 + 0.012), extExtra: Dc + 0.03 - (faceAbs - L / 2) };
}

/** Flat sheet from a 2-D outline in the frame (o, u, v); thickness along u×v. */
function sheet(pts, mat, o, u, v, { holes = [], t = T } = {}) {
  const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
  for (const hdef of holes) {
    const p = new THREE.Path();
    p.absarc(hdef.a, hdef.b, hdef.r, 0, Math.PI * 2, true);
    s.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 40 });
  g.translate(0, 0, -t / 2);
  const n = u.clone().cross(v).normalize();
  const m = new THREE.Matrix4().makeBasis(u.clone().normalize(), v.clone().normalize(), n).setPosition(o);
  g.applyMatrix4(m);
  g.computeVertexNormals();
  return mk(g, mat);
}
/** Rolled edge / bend line between two points. */
function bend(a, b, r, mat) {
  const d = b.clone().sub(a);
  return cyl(r, r, d.length(), mat, { axis: d, pos: a.clone().add(b).multiplyScalar(0.5), seg: 10 });
}

/** Radial fan wheel: hub, back plate, straight radial blades (both directions of rotation). Local +Z = towards the intake. */
export function buildRadialFan(M, { Rf, bw, dShaft }) {
  const g = new THREE.Group();
  const rh = Math.max(dShaft * 0.95, 0.022 + 0.05 * Rf);
  const tp = 0.003 + 0.006 * Rf;
  // back plate (slightly dished towards the hub)
  const pts = [new THREE.Vector2(rh * 0.9, -tp - 0.004), new THREE.Vector2(Rf * 0.985, -tp), new THREE.Vector2(Rf * 0.985, 0), new THREE.Vector2(rh * 0.9, -0.004 + tp * 0.2)];
  const bp = new THREE.LatheGeometry(pts.concat([pts[0]]), 64);
  bp.rotateX(Math.PI / 2);
  g.add(mk(bp, M.fanWheel));
  // hub with bore, keyway hint and set screw
  g.add(tube(dShaft / 2, rh, bw + 0.014, M.fanWheel, { pos: V3(0, 0, (bw + 0.014) / 2 - 0.01), seg: 40 }));
  g.add(cyl(0.004 + 0.02 * rh, 0.004 + 0.02 * rh, 0.012, M.bolt, { axis: V3(0, 1, 0), pos: V3(0, rh + 0.002, bw * 0.45) , seg: 6 }));
  // blades: wide at the hub, tapering towards the tip with a rounded corner (BA 5010 Fig. 26)
  const n = Rf < 0.12 ? 8 : Rf < 0.25 ? 10 : 12;
  const tb = 0.0025 + 0.006 * Rf;
  const s = new THREE.Shape();
  const r0 = rh * 0.98, tipH = bw * 0.52, rc = Math.min(0.35 * bw, 0.25 * (Rf - r0));
  s.moveTo(r0, 0); s.lineTo(Rf * 0.98, 0); s.lineTo(Rf * 0.98, tipH - rc);
  s.quadraticCurveTo(Rf * 0.98, tipH, Rf * 0.98 - rc, tipH);
  s.quadraticCurveTo(r0 + (Rf - r0) * 0.45, tipH + (bw - tipH) * 0.35, r0, bw); s.lineTo(r0, 0);
  const bg = new THREE.ExtrudeGeometry(s, { depth: tb, bevelEnabled: false, curveSegments: 8 });
  bg.translate(0, 0, -tb / 2);
  bg.rotateX(Math.PI / 2); // shape y (axial) → +Z, extrusion → tangential
  for (let i = 0; i < n; i++) {
    const b = mk(bg, M.fanWheel);
    b.rotation.z = (i / n) * Math.PI * 2;
    g.add(b);
  }
  // balancing clips (illustrative)
  for (const a of [0.7, 3.4]) g.add(cyl(0.006, 0.006, 0.006, M.bolt, { axis: V3(0, 0, 1), pos: V3(Math.cos(a) * Rf * 0.8, Math.sin(a) * Rf * 0.8, -tp - 0.003), seg: 8 }));
  g.userData = { Rf, bw, n };
  return g;
}

/** Welded-wire safety grid in the local XY plane (normal +Z), screwed on with a frame ring. */
export function buildSafetyGrid(M, { Ri, r0 }) {
  const g = new THREE.Group();
  const pitch = clamp(Ri / 7.5, 0.008, 0.02);
  const w = 0.002 + 0.005 * Ri;
  const geos = [];
  const bar = (x0, y0, x1, y1, z) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 0.002) return;
    const b = new THREE.BoxGeometry(len, w, w);
    b.rotateZ(Math.atan2(y1 - y0, x1 - x0));
    b.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
    geos.push(b);
  };
  for (let c = -Ri + pitch / 2; c < Ri; c += pitch) {
    const a = Math.sqrt(Math.max(0, Ri * Ri - c * c));
    for (const horiz of [true, false]) {
      const z = horiz ? w / 2 : -w / 2;
      const seg = (p, q) => (horiz ? bar(p, c, q, c, z) : bar(c, p, c, q, z));
      if (Math.abs(c) < r0) { const b0 = Math.sqrt(r0 * r0 - c * c); seg(-a, -b0); seg(b0, a); } else seg(-a, a);
    }
  }
  const mesh = mk(mergeGeometries(geos), M.grid);
  mesh.castShadow = false;
  g.add(mesh);
  // inner ring round the shaft, frame ring with screws
  g.add(tube(r0, r0 + w * 1.6, w * 2, M.grid, { seg: 40 }));
  const fr = Ri + 0.012 + 0.03 * Ri;
  g.add(tube(Ri - w, fr, w * 1.6, M.grid, { pos: V3(0, 0, -w * 0.2), seg: 64 }));
  const nS = Ri > 0.12 ? 8 : 6;
  const bs = new BoltSet(M.zinc, 0.004 + 0.008 * Ri);
  for (let k = 0; k < nS; k++) { const a = (k / nS) * Math.PI * 2 + Math.PI / nS; bs.add(V3(Math.cos(a) * (Ri + fr) / 2, Math.sin(a) * (Ri + fr) / 2, w * 0.6), V3(0, 0, 1)); }
  g.add(bs.build());
  return g;
}

/**
 * Build fan, air guide cover and safety grid. ctx = { unit, cfg, M, part, extra }
 * Returns anchors.fan (also stored on unit.anchors.fan) for labels and the cooling-air visual.
 */
export function buildFanSystem({ unit, cfg, M, part, rotor }) {
  const { anchors, train, L, W, h, shaftD } = unit;
  const fd = anchors.fanDims;
  if (!fd) return null;
  const isB = fd.isB;
  const sh0 = train.shafts[0];
  const xH = sh0.pos[0];
  const s = fd.side;
  const fanOut = isB ? V3(-1, 0, 0) : V3(0, 0, s); // fan axis, pointing to the intake
  // ---------------------------------------------------------------- fan wheel (rotates with the HSS)
  const fp = part('fan', 'fan', { explode: fanOut.clone().multiplyScalar(0.28) });
  const piv = new THREE.Group();
  piv.position.copy(isB ? V3(-fd.fan0, 0, 0) : V3(xH, 0, s * fd.fan0));
  piv.quaternion.setFromUnitVectors(V3(0, 0, 1), fanOut);
  const fan = buildRadialFan(M, { Rf: fd.Rf, bw: fd.bw, dShaft: shaftD[0] });
  piv.add(fan);
  fp.group.add(piv);
  rotor(fan, { src: 'shaft', shaft: 0 }, V3(0, 0, 1));

  // ---------------------------------------------------------------- air guide cover (sheet steel, RAL 1003)
  const cw = part('fanCowl', 'fanCowl', { explode: fanOut.clone().multiplyScalar(0.5).add(V3(0, 0.06, 0)) });
  const gp = part('fanGrid', 'fanGrid', { explode: fanOut.clone().multiplyScalar(0.62).add(V3(0, 0.06, 0)) });
  const C = M.cowl, CE = M.cowlEdge;
  const rb = 0.0045; // bend radius look
  const bolts = new BoltSet(M.boltH, 0.0055);
  const out = { isB, side: s, Rf: fd.Rf, Ri: fd.Ri, axis: fanOut.clone(), exits: [] };
  if (!isB) {
    const { e, top, bot, zFace, xOut, xIn, wrap } = fd;
    const zW = s * (W / 2);
    const zF = s * zFace;
    const zWrap = s * (W / 2 - wrap);
    const xEnd = e * (L / 2);
    // face plate (parallel to the long wall) with the intake opening round the HSS
    const xa = Math.min(xIn, xOut), xb = Math.max(xIn, xOut);
    const face = sheet([[xa, bot], [xb, bot], [xb, top], [xa, top]], C, V3(0, 0, zF), V3(1, 0, 0), V3(0, 1, 0), { holes: [{ a: xH, b: 0, r: fd.Ri + 0.004 }] });
    cw.group.add(face);
    // extended version round a backstop on the free HSS end (MD 20.1 4/34: up to size 12)
    const bsP = unit.parts.backstop;
    const extended = !!(bsP && anchors.sides.bsShaft === 0 && anchors.sides.bsSide === -s && (cfg.size || 9) <= 12);
    let zB = null;
    if (extended) {
      const bb = new THREE.Box3().setFromObject(bsP.group);
      zB = -s * Math.max(W / 2 + 0.06, (s > 0 ? -bb.min.z : bb.max.z) + 0.025);
      const xBi = xH - e * Math.max(Math.abs(xH - (e > 0 ? bb.min.x : bb.max.x)) + 0.03, 0.08);
      const yB0 = Math.max(bot, Math.min(-0.03, bb.min.y - 0.03));
      const xa2 = Math.min(xBi, xOut), xb2 = Math.max(xBi, xOut);
      cw.group.add(sheet([[xa2, yB0], [xb2, yB0], [xb2, top], [xa2, top]], C, V3(0, 0, zB), V3(1, 0, 0), V3(0, 1, 0)));
      cw.group.add(sheet([[xBi, 0], [xBi, zB], [xOut, zB], [xOut, 0]], C, V3(0, top, 0), V3(1, 0, 0), V3(0, 0, 1)));
      cw.group.add(bend(V3(xOut, top, zB), V3(xOut, yB0, zB), rb, CE));
      cw.group.add(bend(V3(xBi, top, zB), V3(xOut, top, zB), rb, CE));
      cw.group.add(bend(V3(xOut, top, zB), V3(xOut, top, 0), rb, CE));
      cw.group.add(sheet([[0, yB0], [0.018, yB0], [0.018, top], [0, top]], C, V3(xBi, 0, zB), V3(0, 0, s), V3(0, 1, 0)));
      out.extended = true;
    }
    // end plate: wraps round the HSS end of the housing (Fig. 26 H), across the whole end in the extended version
    const zEndIn = extended ? zB : zWrap;
    const za = Math.min(zF, zEndIn), zb = Math.max(zF, zEndIn);
    cw.group.add(sheet([[za, bot], [zb, bot], [zb, top], [za, top]], C, V3(xOut, 0, 0), V3(0, 0, 1), V3(0, 1, 0)));
    // top: L-shaped plate over the long-wall part and the wrap
    // top plate closes the cover over the housing corner (Fig. 26 H: the cover stands above the housing top)
    const zTopIn = extended ? 0 : zWrap;
    const topPts = [[xIn, zF], [xOut, zF], [xOut, zTopIn], [xIn, zTopIn]];
    cw.group.add(sheet(topPts, C, V3(0, top, 0), V3(1, 0, 0), V3(0, 0, 1)));
    // bends and rolled edges
    cw.group.add(bend(V3(xOut, top, zF), V3(xOut, bot, zF), rb, CE));
    cw.group.add(bend(V3(xIn, top, zF), V3(xOut, top, zF), rb, CE));
    cw.group.add(bend(V3(xOut, top, zF), V3(xOut, top, zTopIn), rb, CE));
    cw.group.add(bend(V3(xIn, bot, zF), V3(xOut, bot, zF), rb * 0.8, CE));
    cw.group.add(bend(V3(xOut, bot, zF), V3(xOut, bot, zEndIn), rb * 0.8, CE));
    cw.group.add(bend(V3(xIn, top, zF), V3(xIn, bot, zF), rb * 0.8, CE));
    if (!extended) cw.group.add(bend(V3(xOut, top, zWrap), V3(xOut, bot, zWrap), rb * 0.8, CE));
    // return flange along the open inner edge (stiffening)
    cw.group.add(sheet([[0, bot], [0.018, bot], [0.018, top], [0, top]], C, V3(xIn, 0, zF), V3(0, 0, -s), V3(0, 1, 0)));
    // mounting brackets to the housing wall (open inner edge) and the end wall (open wrap edge)
    const ft = 0.035 + 0.02 * h, fl = 0.022 + 0.01 * L;
    for (const y of [top - 0.05, Math.min(-ft - 0.035, bot + 0.05)]) {
      const br = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.006, Math.abs(zF - zW) + 0.002), CE);
      br.position.set(xIn + e * 0.02, y, (zF + zW) / 2);
      cw.group.add(br);
      const ft2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.006), CE);
      ft2.position.set(xIn + e * 0.02, y - 0.012, zW + s * (0.004 + (Math.abs(y) < ft + 0.01 ? fl : 0)));
      cw.group.add(ft2);
      bolts.add(V3(xIn + e * 0.02, y - 0.016, zW + s * 0.007), V3(0, 0, s));
      if (extended) continue;
      const br2 = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(xOut - xEnd) + 0.002, 0.006, 0.03), CE);
      br2.position.set((xOut + xEnd) / 2, y, zWrap + s * 0.02);
      cw.group.add(br2);
      bolts.add(V3(xEnd + e * 0.007, y - 0.016, zWrap + s * 0.02), V3(e, 0, 0));
      const ft3 = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.03, 0.03), CE);
      ft3.position.set(xEnd + e * 0.004, y - 0.012, zWrap + s * 0.02);
      cw.group.add(ft3);
    }
    cw.group.add(bolts.build());
    // safety grid in the intake opening
    const grid = buildSafetyGrid(M, { Ri: fd.Ri, r0: shaftD[0] / 2 + 0.008 });
    grid.position.set(xH, 0, zF + s * (T / 2 + 0.003));
    grid.quaternion.setFromUnitVectors(V3(0, 0, 1), fanOut);
    gp.group.add(grid);
    // air leaves at the open bottom and along the long wall towards the low-speed end (air ducts on the housing side)
    Object.assign(out, {
      intake: V3(xH, 0, zF), face: zF, top, bot, xIn, xOut, zWall: zW, e,
      exits: [
        { from: V3(xIn, 0, (zF + zW) / 2), dir: V3(-e, 0, 0), span: [bot + 0.03, top - 0.03], spanAxis: 'y', run: Math.max(0.25, L * 0.6), wallZ: zW + s * 0.03 },
        { from: V3((xIn + xOut) / 2, bot, (zF + zW) / 2), dir: V3(0, -1, 0), span: [xa + 0.02, xb - 0.02], spanAxis: 'x', run: 0.12, wallZ: zW + s * 0.03 },
      ],
    });
  } else {
    const { top, bot, Zc, cT, cB, xFace, xBack, Ri } = fd;
    // hood profile in x–y (Fig. 26 B): top, chamfer, face, chamfer, bottom; side plates; open towards the housing
    const prof = [[xBack, top], [xFace + cT, top], [xFace, top - cT], [xFace, bot + cB], [xFace + cB, bot], [xBack, bot]];
    for (const zs of [-1, 1]) cw.group.add(sheet(prof, C, V3(0, 0, zs * Zc), V3(1, 0, 0), V3(0, 1, 0)));
    const strip = (a, b, holes) => {
      // plate between profile points a and b, across the width
      const u = V3(b[0] - a[0], b[1] - a[1], 0);
      const len = u.length();
      return sheet([[0, -Zc], [len, -Zc], [len, Zc], [0, Zc]], C, V3(a[0], a[1], 0), u, V3(0, 0, 1), { holes });
    };
    cw.group.add(strip(prof[0], prof[1]));
    if (cT > 0.002) cw.group.add(strip(prof[1], prof[2]));
    // face: frame u along −y from the upper end; the hole sits at the shaft (y = 0, z = 0)
    cw.group.add(strip(prof[2], prof[3], [{ a: (top - cT) - 0, b: 0, r: Ri + 0.004 }]));
    if (cB > 0.002) cw.group.add(strip(prof[3], prof[4]));
    cw.group.add(strip(prof[4], prof[5]));
    for (let i = 0; i < prof.length - 1; i++) for (const zs of [-1, 1]) cw.group.add(bend(V3(prof[i][0], prof[i][1], zs * Zc), V3(prof[i + 1][0], prof[i + 1][1], zs * Zc), rb * 0.8, CE));
    for (let i = 1; i < prof.length - 1; i++) cw.group.add(bend(V3(prof[i][0], prof[i][1], -Zc), V3(prof[i][0], prof[i][1], Zc), rb, CE));
    // brackets to the end wall (four corners) with bolts
    // brackets: angle plates from the hood side sheets to the end wall, bolted (four corners)
    const x0 = -L / 2 - 0.004, x1 = xBack - 0.03, zi = W / 2 - 0.045;
    for (const zs of [-1, 1]) for (const y of [top - 0.045, bot + 0.045]) {
      const br = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), 0.006, Zc - zi), CE);
      br.position.set((x0 + x1) / 2, y, zs * (Zc + zi) / 2);
      cw.group.add(br);
      const tab = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.032, 0.03), CE);
      tab.position.set(-L / 2 - 0.004, y - 0.016, zs * (zi + 0.016));
      cw.group.add(tab);
      bolts.add(V3(-L / 2 - 0.007, y - 0.02, zs * (zi + 0.016)), V3(-1, 0, 0));
    }
    cw.group.add(bolts.build());
    const grid = buildSafetyGrid(M, { Ri, r0: shaftD[0] / 2 + 0.008 });
    grid.position.set(xFace - T / 2 - 0.003, 0, 0);
    grid.quaternion.setFromUnitVectors(V3(0, 0, 1), fanOut);
    gp.group.add(grid);
    // air leaves through the gap between the hood and the housing and flows along both long sides and the top
    Object.assign(out, {
      intake: V3(xFace, 0, 0), face: xFace, top, bot, Zc,
      exits: [
        { from: V3(xBack, 0, W / 2 + 0.012), dir: V3(1, 0, 0), span: [bot + 0.03, top - 0.03], spanAxis: 'y', run: L * 0.7, wallZ: W / 2 + 0.03 },
        { from: V3(xBack, 0, -W / 2 - 0.012), dir: V3(1, 0, 0), span: [bot + 0.03, top - 0.03], spanAxis: 'y', run: L * 0.7, wallZ: -W / 2 - 0.03 },
        { from: V3(xBack, top - 0.01, 0), dir: V3(1, 0, 0), span: [-W / 2 + 0.02, W / 2 - 0.02], spanAxis: 'z', run: L * 0.35, wallY: top + 0.01 },
      ],
    });
  }
  out.fanCenter = piv.position.clone();
  anchors.fan = out;
  return out;
}
