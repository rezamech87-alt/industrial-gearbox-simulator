import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { V3, Z, mk, cyl, tube, BoltSet } from './prims.js';
import { AUX_DRIVE, LUBE } from '../data/catalog.js';
import { isForced } from '../sim/lubrication.js';
import { buildFanSystem } from './fanParts.js';

/**
 * Accessories and the rest of the drive train around the gear unit:
 * main motor, couplings (elastic cam, pin-and-bush, gear, fluid), lantern, fan + cowl, backstop, auxiliary drive,
 * lubrication / cooling equipment, condition-monitoring sensors, base frame / swing base / torque arm and
 * a schematic driven machine. All shapes are ILLUSTRATIVE (visual reference only, no manufacturer dimensions).
 *
 * Rotating objects are registered as rotors with a speed source:
 *   { src: 'shaft', shaft }  | { src: 'motor' } | { src: 'auxMotor' } | { src: 'auxOut' }
 */

const Y = V3(0, 1, 0);
const X = V3(1, 0, 0);

/** IEC frame shaft height (mm) vs rated power (4-pole, typical) — used only for the visual size of the motor. */
const SH_TABLE = [[1.1, 90], [4, 112], [7.5, 132], [15, 160], [22, 180], [30, 200], [45, 225], [55, 250], [90, 280], [160, 315], [250, 355], [400, 400], [630, 450], [1000, 500], [2000, 560]];
export function motorShaftHeight(PkW) {
  const t = SH_TABLE;
  if (PkW <= t[0][0]) return t[0][1] / 1000;
  for (let i = 1; i < t.length; i++) if (PkW <= t[i][0]) {
    const [p0, h0] = t[i - 1], [p1, h1] = t[i];
    const f = Math.log(PkW / p0) / Math.log(p1 / p0);
    return (h0 + (h1 - h0) * f) / 1000;
  }
  return t[t.length - 1][1] / 1000;
}

/** Orient a group so that its local +Z points along `dir`. */
function alongDir(group, dir) {
  group.quaternion.setFromUnitVectors(Z, dir.clone().normalize());
  return group;
}

/** Finned TEFC induction motor, local frame: shaft along +Z (DE at z = 0, body towards −Z), axis at origin. */
function buildMotor(M, { SH, shaftD, feet = true, flange = false, paint }) {
  const g = new THREE.Group();
  const R = SH * 0.92, Lb = SH * 2.9;
  const mat = paint || M.motorPaint;
  // body with cooling fins
  g.add(cyl(R, R, Lb, mat, { pos: V3(0, 0, -SH * 0.25 - Lb / 2), seg: 56 }));
  const finGeo = new THREE.BoxGeometry(SH * 0.07, SH * 0.012, Lb * 0.96);
  const nf = 28;
  const fins = new THREE.InstancedMesh(finGeo, mat, nf);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < nf; i++) {
    const a = (i / nf) * Math.PI * 2;
    if (Math.abs(Math.sin(a) + 1) < 0.12) { m4.makeScale(0, 0, 0); fins.setMatrixAt(i, m4); continue; } // gap at the feet
    m4.compose(V3(Math.cos(a) * (R + SH * 0.03), Math.sin(a) * (R + SH * 0.03), -SH * 0.25 - Lb / 2), new THREE.Quaternion().setFromAxisAngle(Z, a), V3(1, 1, 1));
    fins.setMatrixAt(i, m4);
  }
  fins.castShadow = true;
  g.add(fins);
  // end shields
  g.add(cyl(R * 0.95, R * 1.02, SH * 0.22, mat, { pos: V3(0, 0, -SH * 0.14) }));
  g.add(cyl(R * 1.02, R * 0.95, SH * 0.2, mat, { pos: V3(0, 0, -SH * 0.35 - Lb) }));
  // fan cowl (NDE)
  g.add(cyl(R * 1.04, R * 1.04, SH * 0.55, mat, { pos: V3(0, 0, -SH * 0.35 - Lb - SH * 0.35) }));
  const grille = cyl(R * 0.98, R * 0.98, 0.004, M.blackSteel, { pos: V3(0, 0, -SH * 0.35 - Lb - SH * 0.63) });
  g.add(grille);
  // terminal box
  const tb = mk(new THREE.BoxGeometry(SH * 0.75, SH * 0.45, SH * 0.85), mat);
  tb.position.set(0, R + SH * 0.22, -SH * 0.25 - Lb * 0.45);
  g.add(tb);
  // lifting eye
  const eye = mk(new THREE.TorusGeometry(SH * 0.09, SH * 0.025, 10, 20), M.zinc);
  eye.position.set(0, R + SH * 0.12, -SH * 0.25 - Lb * 0.85);
  g.add(eye);
  if (feet) {
    for (const sx of [-1, 1]) {
      const f = mk(new THREE.BoxGeometry(SH * 0.42, SH * 0.1, Lb * 0.7), mat);
      f.position.set(sx * R * 0.72, -SH + SH * 0.05, -SH * 0.25 - Lb * 0.5);
      g.add(f);
      const leg = mk(new THREE.BoxGeometry(SH * 0.22, SH * 0.35, Lb * 0.55), mat);
      leg.position.set(sx * R * 0.62, -SH + SH * 0.25, -SH * 0.25 - Lb * 0.5);
      g.add(leg);
    }
  }
  if (flange) g.add(cyl(R * 1.25, R * 1.25, SH * 0.06, mat, { pos: V3(0, 0, -SH * 0.02) }));
  // rotor: shaft extension + NDE fan
  const rotor = new THREE.Group();
  rotor.add(cyl(shaftD / 2, shaftD / 2, SH * 0.55, M.shaftSteel, { pos: V3(0, 0, SH * 0.27 - SH * 0.25) }));
  const key = mk(new THREE.BoxGeometry(shaftD * 0.28, shaftD * 0.15, SH * 0.3), M.steel);
  key.position.set(0, shaftD / 2, SH * 0.12);
  rotor.add(key);
  const fan = new THREE.Group();
  fan.position.z = -SH * 0.35 - Lb - SH * 0.3;
  for (let i = 0; i < 9; i++) {
    const b = mk(new THREE.BoxGeometry(R * 0.8, 0.004, SH * 0.25), M.blackSteel);
    b.position.set(R * 0.45, 0, 0);
    const piv = new THREE.Group();
    piv.rotation.z = (i / 9) * Math.PI * 2;
    piv.add(b);
    fan.add(piv);
  }
  rotor.add(fan);
  g.add(rotor);
  g.userData = { length: SH * 0.25 + Lb + SH * 0.9, R };
  return { group: g, rotor };
}

/** Coupling, local frame: axis +Z, gearbox-side hub at z ∈ [0, Lh], motor-side hub beyond. Returns rotating halves. */
function buildCoupling(M, kind, d, { brake = false, maxDisc = Infinity } = {}) {
  const g = new THREE.Group();
  const gearHalf = new THREE.Group();
  const motorHalf = new THREE.Group();
  g.add(gearHalf, motorHalf);
  const D = d * 2.4 + 0.03;
  const Lh = d * 1.1 + 0.01;
  let length;
  if (kind === 'FLUDEX') {
    // fluid coupling: torus shell (pump/turbine), cooling fins, fusible plugs + elastic coupling on the gear side
    const Df = D * 2.1;
    const prof = [];
    const n = 28;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI;
      prof.push(new THREE.Vector2(Df * 0.2 + Df * 0.3 * Math.sin(t) ** 0.6, -Df * 0.22 * Math.cos(t)));
    }
    const shell = mk(new THREE.LatheGeometry(prof, 64), M.zinc);
    shell.rotation.x = Math.PI / 2;
    shell.position.z = Lh * 1.3 + Df * 0.22;
    motorHalf.add(shell);
    const finG = new THREE.BoxGeometry(0.004, Df * 0.1, Df * 0.3);
    for (let i = 0; i < 24; i++) {
      const piv = new THREE.Group();
      piv.rotation.z = (i / 24) * Math.PI * 2;
      const f = mk(finG, M.zinc);
      f.position.set(0, Df * 0.5, 0);
      piv.add(f);
      piv.position.z = shell.position.z;
      motorHalf.add(piv);
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      motorHalf.add(cyl(Df * 0.025, Df * 0.025, Df * 0.03, M.brass, { pos: V3(Math.cos(a) * Df * 0.47, Math.sin(a) * Df * 0.47, shell.position.z + Df * 0.12) }));
    }
    motorHalf.add(cyl(d * 0.9, d * 0.9, Lh, M.steel, { pos: V3(0, 0, shell.position.z + Df * 0.22 + Lh / 2) }));
    gearHalf.add(cyl(D * 0.5, D * 0.5, Lh, M.steel, { pos: V3(0, 0, Lh / 2) }));
    gearHalf.add(cyl(D * 0.55, D * 0.55, Lh * 0.5, M.elastomerRed, { pos: V3(0, 0, Lh * 1.15) }));
    length = shell.position.z + Df * 0.22 + Lh;
    g.userData.Df = Df;
  } else if (kind === 'ZAPEX') {
    // gear coupling: two toothed hubs inside a flanged sleeve
    gearHalf.add(cyl(D * 0.38, D * 0.38, Lh, M.steel, { pos: V3(0, 0, Lh / 2) }));
    motorHalf.add(cyl(D * 0.38, D * 0.38, Lh, M.steel, { pos: V3(0, 0, Lh * 1.5 + 0.004) }));
    const sleeve = new THREE.Group();
    sleeve.add(tube(D * 0.4, D * 0.5, Lh * 1.6, M.blackSteel, { pos: V3(0, 0, Lh) }));
    sleeve.add(tube(D * 0.4, D * 0.62, Lh * 0.18, M.blackSteel, { pos: V3(0, 0, Lh) }));
    const bs = new BoltSet(M.bolt, D * 0.035);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; bs.add(V3(Math.cos(a) * D * 0.56, Math.sin(a) * D * 0.56, Lh + Lh * 0.09), Z); }
    sleeve.add(bs.build());
    gearHalf.add(sleeve);
    length = Lh * 2 + 0.004;
  } else if (kind === 'RUPEX') {
    // pin-and-bush coupling: flanged hubs, steel pins with rubber buffers
    gearHalf.add(cyl(D * 0.3, D * 0.3, Lh, M.steel, { pos: V3(0, 0, Lh / 2) }));
    gearHalf.add(cyl(D * 0.5, D * 0.5, Lh * 0.25, M.steel, { pos: V3(0, 0, Lh * 0.875) }));
    motorHalf.add(cyl(D * 0.5, D * 0.5, Lh * 0.25, M.steel, { pos: V3(0, 0, Lh * 1.0 + 0.006 + Lh * 0.125) }));
    motorHalf.add(cyl(D * 0.3, D * 0.3, Lh, M.steel, { pos: V3(0, 0, Lh * 1.25 + 0.006 + Lh / 2) }));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      gearHalf.add(cyl(D * 0.05, D * 0.05, Lh * 0.32, M.elastomer, { pos: V3(Math.cos(a) * D * 0.4, Math.sin(a) * D * 0.4, Lh * 1.05) }));
    }
    length = Lh * 2.25 + 0.006;
  } else {
    // N-EUPEX style elastic cam coupling: cams on both hubs with elastomer buffers in between
    gearHalf.add(cyl(D * 0.32, D * 0.32, Lh, M.steel, { pos: V3(0, 0, Lh / 2) }));
    gearHalf.add(cyl(D * 0.5, D * 0.5, Lh * 0.22, M.steel, { pos: V3(0, 0, Lh * 0.89) }));
    motorHalf.add(cyl(D * 0.5, D * 0.5, Lh * 0.22, M.steel, { pos: V3(0, 0, Lh * 1.0 + Lh * 0.5 + 0.004) }));
    motorHalf.add(cyl(D * 0.32, D * 0.32, Lh, M.steel, { pos: V3(0, 0, Lh * 1.61 + 0.004 + Lh / 2) }));
    const camG = new THREE.BoxGeometry(D * 0.13, D * 0.16, Lh * 0.5);
    const bufG = new THREE.BoxGeometry(D * 0.1, D * 0.15, Lh * 0.42);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const c1 = mk(camG, M.steel); c1.position.set(Math.cos(a) * D * 0.38, Math.sin(a) * D * 0.38, Lh * 1.25); c1.rotation.z = a; gearHalf.add(c1);
      const a2 = a + Math.PI / 6;
      const c2 = mk(camG, M.steel); c2.position.set(Math.cos(a2) * D * 0.38, Math.sin(a2) * D * 0.38, Lh * 1.25); c2.rotation.z = a2; motorHalf.add(c2);
      for (const off of [-1, 1]) {
        const a3 = a + off * Math.PI / 12 + (off > 0 ? 0 : 0);
        const b = mk(bufG, M.elastomer); b.position.set(Math.cos(a3) * D * 0.38, Math.sin(a3) * D * 0.38, Lh * 1.25); b.rotation.z = a3; b.scale.set(0.5, 1, 1);
        gearHalf.add(b);
      }
    }
    length = Lh * 2.61 + 0.004;
  }
  if (brake) {
    // brake disc on the gearbox-side hub; the fixed caliper is a separate part (buildBrakeCaliper)
    const Rd = Math.min(D * 0.95, maxDisc);
    const zd = Lh * 0.35, t = Math.max(0.012, D * 0.05);
    gearHalf.add(tube(D * 0.3, Rd, t, M.steel, { pos: V3(0, 0, zd) }));
    const holes = new BoltSet(M.blackSteel, D * 0.03);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; holes.add(V3(Math.cos(a) * Rd * 0.62, Math.sin(a) * Rd * 0.62, zd + t / 2), Z); }
    gearHalf.add(holes.build());
    g.userData.brake = { Rd, zd, t };
  }
  g.userData.length = length;
  g.userData.D = D;
  return { group: g, gearHalf, motorHalf, length };
}

/** Axial fan of the oil–air cooler (electric fan, schematic). */
function buildFan(M, Rf) {
  const g = new THREE.Group();
  g.add(cyl(Rf * 0.25, Rf * 0.25, Rf * 0.22, M.blackSteel));
  for (let i = 0; i < 7; i++) {
    const piv = new THREE.Group();
    piv.rotation.z = (i / 7) * Math.PI * 2;
    const b = mk(new THREE.BoxGeometry(Rf * 0.72, 0.005, Rf * 0.26), M.blackSteel);
    b.position.set(Rf * 0.62, 0, 0);
    b.rotation.x = 0.45; // pitched blades (axial fan)
    piv.add(b);
    g.add(piv);
  }
  return g;
}

/**
 * @param unit result of buildGearUnit
 * @param cfg  simulator configuration
 */
/** Spring-applied disc-brake caliper in the coupling frame: yoke over the disc edge, two pads, thruster, floor bracket. */
function buildBrakeCaliper(M, { Rd, zd, t }, floorY) {
  const g = new THREE.Group();
  const b = Rd * 0.42, w = t + Rd * 0.42;
  const x = Rd * 0.86;
  for (const s of [-1, 1]) {
    const pad = mk(new THREE.BoxGeometry(b * 0.7, b * 0.8, t * 0.7), M.lining);
    pad.position.set(x, 0, zd + s * (t / 2 + t * 0.36));
    const arm = mk(new RoundedBoxGeometry(b * 1.15, b, (w - t) / 2 - t * 0.7, 2, b * 0.06), M.yellow);
    arm.position.set(x + b * 0.15, 0, zd + s * (t / 2 + t * 0.7 + ((w - t) / 2 - t * 0.7) / 2));
    g.add(pad, arm);
  }
  const yoke = mk(new RoundedBoxGeometry(b * 0.5, b, w, 2, b * 0.06), M.yellow);
  yoke.position.set(x + b * 0.85, 0, zd);
  g.add(yoke, cyl(b * 0.3, b * 0.3, b * 0.9, M.blackSteel, { pos: V3(x + b * 0.1, 0, zd + w / 2 + b * 0.4) })); // spring thruster
  if (floorY != null) {
    const H = -floorY - b / 2;
    const post = mk(new THREE.BoxGeometry(b * 0.5, H, w * 0.8), M.frame);
    post.position.set(x + b * 0.85, -b / 2 - H / 2, zd);
    const foot = mk(new THREE.BoxGeometry(b * 1.5, 0.015, w * 1.5), M.frame);
    foot.position.set(x + b * 0.85, floorY + 0.0075, zd);
    g.add(post, foot);
  }
  return g;
}

export function buildDrivetrain(M, unit, cfg) {
  const { root, parts, anchors, train, shaftD, L, W, h } = unit;
  const isB = train.family === 'B';
  const rotors = unit.rotors; // shaft rotors are { pivot, shaft, axis, q0 }
  const extra = []; // rotors with explicit sources
  const extras = { groups: {} };
  const nSh = train.shafts.length;

  function part(id, kind, opts = {}) {
    const g = new THREE.Group();
    g.name = id;
    root.add(g);
    parts[id] = { id, kind, group: g, explode: opts.explode || V3(), data: opts.data || {}, basePos: V3(), view: opts.view };
    return parts[id];
  }
  function rotor(pivot, src, axis, extraProps = {}) {
    const r = { pivot, src, axis: axis.clone(), q0: pivot.quaternion.clone(), ...extraProps };
    extra.push(r);
    return r;
  }

  // ------------------------------------------------------------------ base frame / swing base
  const frameH = cfg.baseFrame || cfg.swingBase ? Math.max(0.12, 0.28 * h) : 0;
  unit.frameH = frameH;

  // ------------------------------------------------------------------ input side: coupling + motor (or lantern)
  const hssEndKey = isB ? '0:0' : `0:${cfg.inputSide ?? 1}`;
  const hssEnd = anchors.extEnds[hssEndKey];
  const inDir = isB ? V3(-1, 0, 0) : V3(0, 0, cfg.inputSide ?? 1);
  let motorRef = null;
  if (cfg.showMotor !== false && hssEnd) {
    const dH = shaftD[0];
    const SHraw = motorShaftHeight(cfg.motorP || 75);
    const SH = Math.min(SHraw, h * 0.97 + frameH * 0);
    const dMot = Math.max(dH, SH * 0.27);
    const lantern = !!cfg.bellHousing && !isB;
    const cp = part('coupling', `coupling_${cfg.startMode === 'FLUDEX' ? 'FLUDEX' : cfg.coupling || 'NEUPEX'}`, { explode: inDir.clone().multiplyScalar(0.35) });
    const cplKind = cfg.startMode === 'FLUDEX' ? 'FLUDEX' : cfg.coupling || 'NEUPEX';
    const cpl = buildCoupling(M, cplKind, Math.max(dH, dMot), { brake: !!cfg.brake, maxDisc: lantern ? Math.min(unit.bossR[0], SH) * 0.8 : Infinity });
    const cg = alongDir(cpl.group, inDir);
    // the coupling hub starts slightly before the shaft end (hub seated on the shaft)
    const hubStart = hssEnd.end.clone().addScaledVector(inDir, -Math.min(0.6 * cpl.length / 2.6, dH * 1.0));
    cg.position.copy(hubStart);
    cp.group.add(cg);
    rotor(cpl.gearHalf, { src: 'shaft', shaft: 0 }, Z);
    rotor(cpl.motorHalf, { src: 'motor' }, Z);
    extras.coupling = cpl;
    if (cpl.group.userData.brake) {
      const brk = part('brake', 'brake', { explode: inDir.clone().multiplyScalar(0.35).add(V3(isB ? 0 : 0.2, 0, isB ? 0.2 : 0)) });
      const cal = buildBrakeCaliper(M, cpl.group.userData.brake, lantern ? null : -h);
      cal.position.copy(hubStart);
      cal.quaternion.copy(cg.quaternion);
      brk.group.add(cal);
      extras.brake = brk;
    }
    const motorStart = hubStart.clone().addScaledVector(inDir, cpl.length + 0.004);
    const mp = part('motor', 'motor', { explode: inDir.clone().multiplyScalar(0.8) });
    const mot = buildMotor(M, { SH, shaftD: dMot, feet: !lantern, flange: lantern });
    const mg = alongDir(mot.group, inDir.clone().negate());
    mg.position.copy(motorStart.clone().addScaledVector(inDir, SH * 0.3));
    mp.group.add(mg);
    // motor rotor rotates about the motor axis; local +Z of mg points back to the gear unit
    rotor(mot.rotor, { src: 'motor' }, Z, { sense: -1 });
    motorRef = { SH, len: mot.group.userData.length, start: motorStart, dir: inDir, R: mot.group.userData.R };
    extras.motor = motorRef;
    // motor pedestal (packing) so that the motor shaft is on the gear-unit axis
    if (!lantern) {
      const ped = h - SH;
      const mid = motorStart.clone().addScaledVector(inDir, SH * 0.3 + mot.group.userData.length * 0.45);
      if (ped > 0.004) {
        const pd = mk(new THREE.BoxGeometry(isB ? motorRef.len * 0.8 : SH * 1.9, ped, isB ? SH * 1.9 : motorRef.len * 0.8), M.frame);
        pd.position.set(mid.x, -h + ped / 2, mid.z);
        mp.group.add(pd);
      }
    } else {
      const lp = part('lantern', 'lantern', { explode: inDir.clone().multiplyScalar(0.55) });
      const r0 = unit.bossR[0] * 1.05, r1 = SH * 1.15;
      const lenL = motorStart.distanceTo(hssEnd.end) + cpl.length * 0.6;
      const lg = new THREE.Group();
      const lat = mk(new THREE.CylinderGeometry(r1, r0, lenL, 48, 1, true), M.housing.clone());
      lat.material.side = THREE.DoubleSide;
      lat.rotation.x = Math.PI / 2;
      lat.position.z = lenL / 2;
      lg.add(lat);
      // inspection windows (dark)
      for (const sx of [-1, 1]) {
        const win = mk(new THREE.PlaneGeometry(r1 * 0.6, lenL * 0.45), M.blackSteel);
        win.position.set(sx * (r0 + r1) / 2 * 1.01, 0, lenL / 2);
        win.rotation.y = sx * Math.PI / 2;
        lg.add(win);
      }
      alongDir(lg, inDir);
      lg.position.copy(anchors.shaftEnds.find((e) => e.shaft === 0 && e.side === (cfg.inputSide ?? 1)).face);
      lp.group.add(lg);
    }
    // frequency converter cabinet (visual reference) when VFD start is selected
    if (cfg.startMode === 'VFD') {
      const vp = part('vfd', 'vfd', { explode: V3(0, 0, 0.4) });
      const cab = mk(new THREE.BoxGeometry(0.42, 0.75, 0.3), M.motorPaint);
      const side = isB ? V3(0, 0, 1) : V3(1, 0, 0);
      const cpos = motorStart.clone().addScaledVector(inDir, motorRef.len * 0.5).addScaledVector(side, SH * 2.4 + 0.25);
      cab.position.set(cpos.x, -h + 0.375, cpos.z);
      vp.group.add(cab);
      const disp = mk(new THREE.PlaneGeometry(0.12, 0.07), M.led);
      disp.position.set(cpos.x + (isB ? 0 : -0.212), -h + 0.55, cpos.z + (isB ? 0.151 : 0));
      if (!isB) disp.rotation.y = -Math.PI / 2;
      vp.group.add(disp);
      extras.vfd = cab;
    }
  }

  // ------------------------------------------------------------------ backstop
  if (cfg.backstop && anchors.sides.bsShaft >= 0) {
    const i = anchors.sides.bsShaft, sz = anchors.sides.bsSide;
    const e = anchors.extEnds[`${i}:${sz}`];
    const face = anchors.shaftEnds.find((q) => q.shaft === i && q.side === sz);
    if (e && face) {
      const bp = part('backstop', 'backstop', { explode: V3(0, 0, sz * 0.45), view: 'backstop' });
      const d = shaftD[i];
      const limited = cfg.backstopType === 'torqueLimiting';
      const rIn = d * 0.62, rOut = d * 1.05, Rh = d * (limited ? 1.75 : 1.45);
      const lenS = d * 0.75 + 0.02; // sprag clutch
      const len = lenS + (limited ? d * 0.62 + 0.012 : 0); // + friction pack
      const grp = new THREE.Group();
      grp.position.copy(face.face);
      alongDir(grp, V3(0, 0, sz));
      bp.group.add(grp);
      const housing = new THREE.Group();
      housing.add(tube(rOut * 1.02, Rh, len, M.accHousing, { pos: V3(0, 0, len / 2) }));
      housing.add(cyl(Rh, Rh, 0.012, M.accHousing, { pos: V3(0, 0, len + 0.006) }));
      const bb = new BoltSet(M.bolt, 0.006 + d * 0.03);
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; bb.add(V3(Math.cos(a) * Rh * 0.85, Math.sin(a) * Rh * 0.85, len + 0.012), Z); }
      housing.add(bb.build());
      grp.add(housing);
      // outer race (stationary) + inner race and sprag cage (rotate with the shaft)
      const outer = tube(rOut, rOut * 1.02 + 0.004, lenS * 0.6, M.bearingRace, { pos: V3(0, 0, lenS * 0.45) });
      grp.add(outer);
      if (limited) {
        // friction pack: the outer race is not bolted to the housing but clamped between friction linings; a ring of
        // springs presses the plates together and so sets the slip torque (illustrative geometry, FLENDER B3.A §3.8)
        const tp = d * 0.05 + 0.002, r0 = rOut * 0.62, r1 = rOut * 1.42;
        let z = lenS * 0.78;
        outer.add(tube(rOut * 0.96, rOut * 1.3, tp, M.bearingRace, { pos: V3(0, 0, lenS * 0.78 - lenS * 0.45 - tp / 2) })); // flange of the race
        for (let k = 0; k < 5; k++) { grp.add(tube(r0, k % 2 ? r1 : r1 * 0.96, tp, k % 2 ? M.steel : M.lining, { pos: V3(0, 0, z + tp / 2) })); z += tp * 1.02; }
        grp.add(tube(r0, r1, tp * 1.6, M.blackSteel, { pos: V3(0, 0, z + tp * 0.8) })); // pressure plate
        z += tp * 1.6;
        const Ls = len - z, rs = d * 0.085, nT = 5;
        const helix = new THREE.CatmullRomCurve3(Array.from({ length: nT * 10 + 1 }, (_, k) => { const a = (k / 10) * Math.PI * 2; return V3(Math.cos(a) * rs, Math.sin(a) * rs, (k / (nT * 10)) * Ls); }));
        const sg = new THREE.TubeGeometry(helix, nT * 14, rs * 0.24, 6);
        for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2, s = mk(sg, M.spring); s.position.set(Math.cos(a) * rOut * 1.05, Math.sin(a) * rOut * 1.05, z); grp.add(s); }
      }
      const inner = new THREE.Group();
      inner.position.z = lenS * 0.45;
      inner.add(tube(d * 0.5, rIn, lenS * 0.6, M.bearingRace));
      const nSp = Math.max(14, Math.round((Math.PI * 2 * (rIn + rOut) / 2) / ((rOut - rIn) * 0.55)));
      const spG = new THREE.BoxGeometry((rOut - rIn) * 0.28, (rOut - rIn) * 0.92, lenS * 0.5);
      const sprags = new THREE.InstancedMesh(spG, M.sprag, nSp);
      sprags.castShadow = true;
      inner.add(sprags);
      inner.add(tube((rIn + rOut) / 2 - (rOut - rIn) * 0.08, (rIn + rOut) / 2 + (rOut - rIn) * 0.08, lenS * 0.55, M.cage, { seg: 48 }));
      grp.add(inner);
      extra.push({ pivot: inner, src: { src: 'shaft', shaft: i }, axis: Z.clone(), q0: new THREE.Quaternion(), sense: sz * Math.sign(train.shafts[i].axis[2] || 1) });
      extras.backstop = { group: bp.group, housing, inner, sprags, nSp, rIn, rOut, len, shaft: i, side: sz };
      setSprags(extras.backstop, 'free', 0);
      anchors.backstop = face.face.clone().add(V3(0, 0, sz * len / 2));
    }
  }

  // ------------------------------------------------------------------ auxiliary drive
  // Arrangement after MD 20.2 (2008) p. 16/17 and BA 5010 §5.16: on the free end of the bevel-wheel shaft a long
  // intermediate housing carries the overrunning clutch and the speed monitor; its end flange holds a MOTOX
  // bevel-helical geared motor (output coaxial with the shaft, motor standing vertically, mounting position B5-02).
  // Proportions follow the L1 / L3 / L4 envelope of MD 20.2 where listed, otherwise they are scaled (illustrative).
  if (cfg.auxDrive && cfg.auxDrive !== 'none' && anchors.sides.auxShaft >= 0) {
    const i = anchors.sides.auxShaft, sz = anchors.sides.auxSide;
    const along = train.shafts[i].axis[2] !== 0;
    const face = along ? anchors.shaftEnds.find((q) => q.shaft === i && q.side === sz) : null;
    const d = shaftD[i];
    const dir = along ? V3(0, 0, sz) : V3(0, 0, 1);
    const origin = face ? face.face.clone() : V3(train.shafts[i].pos[0], 0, W / 2 + 0.05);
    // envelope (m): L1 from the housing centre plane to the outer end of the aux gear unit, L3 below / L4 above the axis
    const envT = AUX_DRIVE.envelope;
    const sizes = Object.keys(envT).map(Number);
    const sRef = envT[cfg.size] ? cfg.size : cfg.size < sizes[0] ? sizes[0] : sizes[sizes.length - 1];
    const [bR, L1R, L3R, L4R] = envT[sRef];
    // outside sizes 4–12: length scales with the housing width, height (motor) more gently — illustrative
    const kL = envT[cfg.size] ? 1 : W / (bR / 1000), kH = Math.pow(kL, 0.6);
    const L1 = (L1R / 1000) * kL, L3 = (L3R / 1000) * kH, L4 = (L4R / 1000) * kH;
    const out = Math.max(0.2, L1 - Math.abs(origin.z)); // protrusion beyond the shaft-end face
    const gD = Math.max(0.12, out * 0.36);              // aux gear unit depth along the shaft
    const flT = Math.max(0.025, out * 0.06);            // end flange thickness
    const tubeL = out - gD - flT;
    const rT = Math.max(d * 1.05, Math.min(W * 0.26, L3 * 1.1)), rFl = Math.max(rT * 1.5, L3 * 1.05);
    const ap = part('auxFlange', 'auxFlange', { explode: dir.clone().multiplyScalar(0.3), view: 'aux' });
    const grp = new THREE.Group();
    grp.position.copy(origin);
    alongDir(grp, dir); // dir = ±Z → rotation about Y, local +Y stays up
    ap.group.add(grp);
    // intermediate housing: mounting flange on the gear unit, tube, end flange (with bolt circles)
    const baseT = Math.max(0.018, flT * 0.7);
    grp.add(tube(d * 0.55, rT * 1.3, baseT, M.accHousing, { pos: V3(0, 0, baseT / 2) }));
    grp.add(tube(rT * 0.82, rT, tubeL, M.accHousing, { pos: V3(0, 0, tubeL / 2) }));
    // cast ribs between tube and end flange
    for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      const rib = mk(new THREE.BoxGeometry(0.012 + rT * 0.06, rFl - rT, tubeL * 0.35), M.accHousing);
      rib.position.set(Math.sin(a) * (rT + (rFl - rT) / 2 - 0.004), Math.cos(a) * (rT + (rFl - rT) / 2 - 0.004), tubeL - tubeL * 0.175);
      rib.rotation.z = -a;
      grp.add(rib);
    }
    grp.add(tube(rT * 0.6, rFl, flT, M.accHousing, { pos: V3(0, 0, tubeL + flT / 2), seg: 64 }));
    const fb = new BoltSet(M.bolt, 0.006 + rFl * 0.03);
    for (let q = 0; q < 8; q++) { const a = (q / 8) * Math.PI * 2 + Math.PI / 8; fb.add(V3(Math.cos(a) * rFl * 0.84, Math.sin(a) * rFl * 0.84, tubeL + flT), Z); }
    for (let q = 0; q < 6; q++) { const a = (q / 6) * Math.PI * 2; fb.add(V3(Math.cos(a) * rT * 1.15, Math.sin(a) * rT * 1.15, baseT), Z); }
    grp.add(fb.build());
    // overrunning clutch near the gear unit (inner ring on the main shaft, outer ring driven by the aux gear unit)
    const cl = Math.min(tubeL * 0.45, d * 1.1 + 0.03), cz = baseT + cl * 0.6;
    const clutchInner = new THREE.Group();
    clutchInner.position.z = cz;
    clutchInner.add(tube(d * 0.48, d * 0.72, cl * 0.55, M.bearingRace));
    clutchInner.add(cyl(d * 0.48, d * 0.48, cl * 0.9, M.shaftSteel));
    grp.add(clutchInner);
    const clutchOuter = new THREE.Group();
    clutchOuter.position.z = cz;
    const rO = Math.min(rT * 0.8, d * 1.12);
    clutchOuter.add(tube(rO * 0.88, rO, cl * 0.6, M.bearingRace));
    // drive shaft from the aux gear unit to the clutch outer ring
    clutchOuter.add(cyl(d * 0.42, d * 0.42, tubeL + flT - cz, M.shaftSteel, { pos: V3(0, 0, (tubeL + flT - cz) / 2 + cl * 0.3) }));
    const nC = 16;
    const cSpr = new THREE.InstancedMesh(new THREE.BoxGeometry(d * 0.07, Math.max(0.004, rO * 0.88 - d * 0.72) * 0.9, cl * 0.45), M.sprag, nC);
    const m4 = new THREE.Matrix4();
    const rm = (rO * 0.88 + d * 0.72) / 2;
    for (let q = 0; q < nC; q++) {
      const a = (q / nC) * Math.PI * 2;
      m4.compose(V3(Math.cos(a) * rm, Math.sin(a) * rm, 0), new THREE.Quaternion().setFromAxisAngle(Z, a - Math.PI / 2 + 0.35), V3(1, 1, 1));
      cSpr.setMatrixAt(q, m4);
    }
    clutchOuter.add(cSpr);
    grp.add(clutchOuter);
    extra.push({ pivot: clutchInner, src: { src: 'shaft', shaft: i }, axis: Z.clone(), q0: new THREE.Quaternion(), sense: along ? sz : 1 });
    extra.push({ pivot: clutchOuter, src: { src: 'auxOut' }, axis: Z.clone(), q0: new THREE.Quaternion(), sense: along ? sz : 1, shaftSign: i });
    const toWorld = (x, y, z) => origin.clone().add(V3(x, y, 0)).add(dir.clone().multiplyScalar(z));
    // speed monitor (pulse generator, M12x1) on top of the tube next to the end flange
    const sp = part('speedSensor', 'speedSensor', { explode: dir.clone().multiplyScalar(0.3).add(V3(0, 0.15, 0)) });
    const sH = Math.max(0.05, rT * 0.45), sR = 0.011 + rT * 0.02;
    const sensor = cyl(sR, sR, sH, M.sensor, { axis: Y, pos: toWorld(0, rT + sH / 2 - 0.004, tubeL - flT * 1.5) });
    sp.group.add(sensor);
    sp.group.add(cyl(sR * 1.5, sR * 1.5, 0.008, M.zinc, { axis: Y, pos: toWorld(0, rT + 0.002, tubeL - flT * 1.5) }));
    const led = cyl(sR * 0.5, sR * 0.5, 0.004, M.led, { axis: Y, pos: toWorld(0, rT + sH, tubeL - flT * 1.5) });
    sp.group.add(led);
    extras.speedLed = led;
    // MOTOX bevel-helical gear unit: output (bevel stage) coaxial with the shaft, helical stage up to the motor adapter
    if (!M.motox) M.motox = M.motorPaint.clone();
    const ag = part('auxGear', 'auxGear', { explode: dir.clone().multiplyScalar(0.55) });
    const gb = new THREE.Group();
    gb.position.copy(origin.clone().add(dir.clone().multiplyScalar(tubeL + flT)));
    alongDir(gb, dir);
    ag.group.add(gb);
    const gW = Math.max(L3 * 1.7, rFl * 1.2), topG = Math.max(L3 * 0.9, (L4 - L3) * 0.22);
    const lowH = L3 + topG * 0.35;
    const lowBox = mk(new RoundedBoxGeometry(gW, lowH, gD, 3, Math.min(gD, lowH) * 0.12), M.motox);
    lowBox.position.set(0, -L3 + lowH / 2, gD / 2);
    gb.add(lowBox);
    const upW = gW * 0.62, upD = gD * 0.78, upH = topG - topG * 0.35 + lowH * 0.1;
    const upBox = mk(new RoundedBoxGeometry(upW, upH, upD, 3, Math.min(upW, upD) * 0.12), M.motox);
    upBox.position.set(0, topG - upH / 2, gD / 2);
    gb.add(upBox);
    // housing flange (type Z) against the end flange, output bearing cap and plugs
    gb.add(cyl(rFl * 0.82, rFl * 0.82, flT * 0.5, M.motox, { pos: V3(0, 0, flT * 0.25) }));
    gb.add(cyl(L3 * 0.55, L3 * 0.6, gD * 0.12, M.motox, { pos: V3(0, 0, gD + gD * 0.06) }));
    gb.add(cyl(L3 * 0.18, L3 * 0.18, 0.006, M.blackSteel, { pos: V3(0, 0, gD + gD * 0.12 + 0.003) }));
    const plate = mk(new THREE.BoxGeometry(gW * 0.38, lowH * 0.22, 0.003), M.zinc);
    plate.position.set(-gW * 0.05, -L3 + lowH * 0.45, gD + 0.0015);
    gb.add(plate);
    for (const yy of [topG * 0.3, -L3 + lowH * 0.12]) gb.add(cyl(0.008 + gW * 0.02, 0.008 + gW * 0.02, 0.01, M.zinc, { axis: X, pos: V3(gW / 2 + 0.005, yy, gD * 0.5) }));
    // motor adapter + vertical motor (B5 flange, shaft down into the gear unit)
    const am = part('auxMotor', 'auxMotor', { explode: dir.clone().multiplyScalar(0.55).add(V3(0, 0.3, 0)) });
    const SHa = Math.max(0.06, Math.min(motorShaftHeight(cfg.auxP || 3), (L4 - topG) / 4.1));
    const adH = SHa * 0.3;
    gb.add(cyl(SHa * 1.15, SHa * 1.0, adH, M.motox, { axis: Y, pos: V3(0, topG + adH / 2, gD / 2) }));
    const mot = buildMotor(M, { SH: SHa, shaftD: SHa * 0.25, feet: false, flange: true, paint: M.motorPaint });
    const mgrp = new THREE.Group();
    mgrp.position.copy(toWorld(0, topG + adH, tubeL + flT + gD / 2));
    mgrp.add(alongDir(mot.group, V3(0, -1, 0)));
    am.group.add(mgrp);
    extra.push({ pivot: mot.rotor, src: { src: 'auxMotor' }, axis: Z.clone(), q0: new THREE.Quaternion() });
    extras.aux = { flange: grp, clutchInner, clutchOuter, sensor, shaft: i, side: sz };
    anchors.aux = toWorld(0, topG + adH + SHa * 2, tubeL + flT + gD / 2);
  }

  // ------------------------------------------------------------------ shaft fan, air guide cover, safety grid (fanParts.js)
  // built after the backstop: the cover is extended round a backstop on the free HSS end (MD 20.1 4/34)
  buildFanSystem({ unit, cfg, M, part, rotor });

  // ------------------------------------------------------------------ lubrication & cooling equipment
  const endX = L / 2;
  if (cfg.cooling === 'coil' || cfg.cooling === 'fanCoil') {
    const cp = part('coolingCoil', 'coolingCoil', { explode: V3(0.5, 0, 0), view: 'lube' });
    const y0 = anchors.oil.bottom + 0.03, y1 = Math.min(anchors.oil.levelY - 0.02, y0 + 0.08);
    const pts = [];
    const nLoops = 4;
    const x0 = endX - unit.housingWall - 0.03, x1 = endX - L * 0.45;
    for (let k = 0; k <= nLoops * 2; k++) {
      const x = x0 + ((x1 - x0) * k) / (nLoops * 2);
      const zz = (k % 2 === 0 ? -1 : 1) * (W / 2 - unit.housingWall - 0.03);
      pts.push(V3(x, y0 + (y1 - y0) * (k % 2) * 0.2, zz));
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1);
    cp.group.add(mk(new THREE.TubeGeometry(curve, 120, 0.008, 10), M.copper));
    for (const zz of [-0.06, 0.06]) cp.group.add(cyl(0.012, 0.012, 0.08, M.copper, { axis: X, pos: V3(endX + 0.02, y0 + 0.02, zz) }));
    anchors.coil = V3(endX + 0.06, y0 + 0.02, 0);
  }
  // ------------------------------------------------------------------ forced lubrication: distributor pipe + spray nozzles inside
  // the housing (pipe route and nozzle positions illustrative); oil jets in viz/oil.js read anchors.flow.nozzles
  if (isForced(cfg)) {
    const dp = part('oilDistributor', 'oilDistributor', { explode: V3(0, 0.25, 0), view: 'lube' });
    const cav = anchors.oil.cavity;
    const yd = (x) => cav.yTop(x) - 0.03;
    const xa = cav.x0 + 0.03, xb = cav.x1 - 0.004;
    const pts = [];
    for (let i = 0; i <= 40; i++) { const x = xb + (xa - xb) * (i / 40); pts.push(V3(x, yd(x), 0)); }
    const dCurve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    dp.group.add(mk(new THREE.TubeGeometry(dCurve, 120, 0.006, 8), M.zinc));
    dp.group.add(cyl(0.006, 0.006, 0.006, M.zinc, { axis: X, pos: V3(xa - 0.003, yd(xa), 0) })); // end cap
    anchors.flow.nozzles = [];
    for (const m of anchors.meshes || []) {
      const x = m.pos.x, top = yd(x);
      const tip = V3(x, Math.max(m.pos.y + 0.05, top - 0.07), m.pos.z);
      // branch from the distributor down to the nozzle, nozzle body aimed at the mesh
      const br = new THREE.CatmullRomCurve3([V3(x, top, 0), V3(x, top - 0.012, m.pos.z * 0.5), V3(x, tip.y + 0.012, m.pos.z)]);
      dp.group.add(mk(new THREE.TubeGeometry(br, 16, 0.0035, 6), M.zinc));
      const dir = m.pos.clone().sub(tip).normalize();
      const nz = cyl(0.0055, 0.0035, 0.016, M.brass || M.zinc, { axis: Y, pos: tip.clone().addScaledVector(dir, 0.004) });
      nz.quaternion.setFromUnitVectors(V3(0, 1, 0), dir.clone().negate());
      dp.group.add(nz);
      anchors.flow.nozzles.push({ pos: tip.clone().addScaledVector(dir, 0.012), dir, target: m.pos.clone() });
    }
    anchors.flow.distribIn = V3(cav.x1 + unit.housingWall, yd(cav.x1), 0);
    anchors.flow.distribY = yd(0);
    // pressure monitor on the pressure line ("0.5 bar falling", BA 5010 §5.5.2; MD 20.1 10/8)
    const pm = part('pressureMonitor', 'pressureMonitor', { explode: V3(0.25, 0.3, 0), view: 'lube' });
    const pmPos = anchors.flow.distribIn.clone().add(V3(0.05, 0.035, 0.05));
    pm.group.add(cyl(0.004, 0.004, 0.035, M.zinc, { axis: Y, pos: pmPos.clone().add(V3(0, -0.0175, 0)) }));
    const pmBody = mk(new THREE.BoxGeometry(0.03, 0.04, 0.026), M.fitBlack);
    pmBody.position.copy(pmPos).add(V3(0, 0.02, 0));
    pm.group.add(pmBody);
    pm.group.add(cyl(0.006, 0.006, 0.014, M.fitBlack, { axis: X, pos: pmPos.clone().add(V3(0.022, 0.028, 0)) })); // cable gland
    anchors.flow.pressureMonitor = pmPos.clone();
  }
  if (cfg.lube === 'motorPump' || cfg.lube === 'external' || cfg.cooling === 'oilAir' || cfg.cooling === 'oilWater') {
    const pp = part('pumpUnit', 'pumpUnit', { explode: V3(0.4, 0, 0.3), view: 'lube' });
    const px = endX + 0.16, pz = W / 2 + 0.05;
    const base = mk(new THREE.BoxGeometry(0.22, 0.02, 0.18), M.frame);
    base.position.set(px, -h + 0.01, pz);
    pp.group.add(base);
    const pm = buildMotor(M, { SH: 0.07, shaftD: 0.02, feet: true });
    const pg = new THREE.Group();
    pg.add(alongDir(pm.group, X));
    pg.position.set(px - 0.02, -h + 0.02 + 0.07, pz);
    pp.group.add(pg);
    extra.push({ pivot: pm.rotor, src: { src: 'pump' }, axis: Z.clone(), q0: new THREE.Quaternion() });
    const pump = cyl(0.04, 0.04, 0.06, M.paintDark, { axis: X, pos: V3(px + 0.09, -h + 0.09, pz) });
    pp.group.add(pump);
    const hasFilter = !!cfg.filter;
    // filter canister
    if (hasFilter) {
    const fp = part('filter', 'filter', { explode: V3(0.5, 0.2, 0.3), view: 'lube' });
    const filt = cyl(0.035, 0.035, 0.14, M.paintDark, { axis: Y, pos: V3(px + 0.09, -h + 0.25, pz + 0.09) });
    fp.group.add(filt);
    fp.group.add(cyl(0.03, 0.03, 0.02, M.zinc, { axis: Y, pos: V3(px + 0.09, -h + 0.33, pz + 0.09) }));
    if ((cfg.size || 9) >= LUBE.doubleFilterFromSize) {
      // double change-over filter, standard from size 13 (MD 20.1 10/8): second housing + change-over valve with lever
      fp.group.add(cyl(0.035, 0.035, 0.14, M.paintDark, { axis: Y, pos: V3(px + 0.17, -h + 0.25, pz + 0.09) }));
      fp.group.add(cyl(0.03, 0.03, 0.02, M.zinc, { axis: Y, pos: V3(px + 0.17, -h + 0.33, pz + 0.09) }));
      fp.group.add(cyl(0.014, 0.014, 0.08, M.zinc, { axis: X, pos: V3(px + 0.13, -h + 0.34, pz + 0.09) }));
      const lever = mk(new THREE.BoxGeometry(0.008, 0.006, 0.07), M.codeRed);
      lever.position.set(px + 0.13, -h + 0.355, pz + 0.12);
      fp.group.add(lever);
    }
    anchors.filter = filt.position.clone();
    }
    // piping: suction from the sump, pressure line to a distributor pipe above the meshes
    const pipeMat = M.zinc;
    const suction = new THREE.CatmullRomCurve3([V3(endX - 0.05, anchors.oil.bottom + 0.03, W / 2 - 0.06), V3(endX + 0.03, anchors.oil.bottom + 0.03, W / 2 - 0.06), V3(endX + 0.06, -h + 0.09, pz), V3(px + 0.06, -h + 0.09, pz)]);
    pp.group.add(mk(new THREE.TubeGeometry(suction, 40, 0.009, 8), pipeMat));
    const topY = (unit.hHigh) * 0.82;
    // pressure line: filter → up the end wall → through the wall into the distributor pipe
    const din = anchors.flow.distribIn || V3(endX, topY, 0);
    const pressure = new THREE.CatmullRomCurve3([V3(px + 0.09, hasFilter ? -h + 0.32 : -h + 0.12, pz + (hasFilter ? 0.09 : 0)), V3(px + 0.09, din.y + 0.05, pz + (hasFilter ? 0.09 : 0)), V3(endX + 0.05, din.y + 0.05, 0.06), V3(endX + 0.05, din.y, 0), din.clone().add(V3(-0.03, 0, 0))], false, 'centripetal');
    pp.group.add(mk(new THREE.TubeGeometry(pressure, 60, 0.008, 8), pipeMat));
    pp.group.add(cyl(0.016, 0.016, 0.012, M.zinc, { axis: X, pos: V3(endX + 0.006, din.y, 0) })); // wall flange
    anchors.flow.suction = suction;
    anchors.flow.pressure = pressure;
    anchors.flow.distribY = anchors.flow.distribY ?? topY;
    anchors.pump = V3(px + 0.09, -h + 0.09, pz);
  } else if (cfg.filter) {
    // splash-lubricated unit: off-line filter with its own small pump, hoses to and from the end wall (illustrative)
    const fp = part('filter', 'filter', { explode: V3(0.45, 0, 0.2), view: 'lube' });
    const px = endX + 0.2, pz = W * 0.2;
    const base = mk(new THREE.BoxGeometry(0.24, 0.02, 0.24), M.frame);
    base.position.set(px, -h + 0.01, pz);
    fp.group.add(base);
    const pm = buildMotor(M, { SH: 0.06, shaftD: 0.018, feet: true });
    const pg = new THREE.Group();
    pg.add(alongDir(pm.group, X));
    pg.position.set(px + 0.02, -h + 0.08, pz + 0.04);
    fp.group.add(pg);
    extra.push({ pivot: pm.rotor, src: { src: 'pump' }, axis: Z.clone(), q0: new THREE.Quaternion() });
    const cx = px - 0.05, cz = pz - 0.06;
    fp.group.add(cyl(0.04, 0.04, 0.2, M.paintDark, { axis: Y, pos: V3(cx, -h + 0.14, cz) }), cyl(0.046, 0.046, 0.035, M.zinc, { axis: Y, pos: V3(cx, -h + 0.255, cz) }));
    fp.group.add(cyl(0.022, 0.022, 0.012, M.gaugeBack, { axis: X, pos: V3(cx + 0.05, -h + 0.255, cz) })); // clogging indicator
    const yLo = anchors.oil.bottom + 0.03, yHi = Math.min(-0.03, anchors.oil.levelY + 0.05);
    for (const [y, z0, y1] of [[yLo, pz + 0.05, -h + 0.08], [yHi, pz - 0.09, -h + 0.255]]) {
      const run = new THREE.CatmullRomCurve3([V3(endX - 0.01, y, z0), V3(endX + 0.05, y, z0), V3(cx - 0.05, y1, z0 > pz ? pz + 0.04 : cz), V3(cx, y1, z0 > pz ? pz + 0.04 : cz)]);
      fp.group.add(mk(new THREE.TubeGeometry(run, 30, 0.009, 8), M.rubber));
      fp.group.add(cyl(0.017, 0.017, 0.014, M.zinc, { axis: X, pos: V3(endX + 0.006, y, z0) }));
    }
    anchors.filter = V3(cx, -h + 0.14, cz);
  }
  if (cfg.lube === 'shaftPump') {
    const sp = part('shaftPump', 'shaftPump', { explode: V3(0, 0, -0.3), view: 'lube' });
    const sz = -(cfg.inputSide ?? 1);
    const f = anchors.shaftEnds.find((e) => e.shaft === 0 && e.side === sz);
    if (f) sp.group.add(cyl(unit.bossR[0] * 0.75, unit.bossR[0] * 0.75, 0.09, M.paintDark, { pos: f.face.clone().add(V3(0, 0, sz * 0.05)) }));
    anchors.pump = f ? f.face.clone() : V3();
  }
  if (cfg.cooling === 'oilAir') {
    const cp = part('cooler', 'coolerOilAir', { explode: V3(0.6, 0, 0), view: 'lube' });
    const cw = 0.12, ch = Math.max(0.4, h * 1.2), cl = Math.max(0.4, W * 1.1);
    const cx = endX + 0.45;
    const core = mk(new THREE.BoxGeometry(cw, ch, cl), M.blackSteel);
    core.position.set(cx, -h + ch / 2 + 0.06, 0);
    cp.group.add(core);
    const frame = mk(new THREE.BoxGeometry(cw * 1.1, ch * 1.04, cl * 1.04), M.paintDark);
    frame.scale.set(1, 1, 1);
    frame.position.copy(core.position);
    frame.material = M.paint;
    cp.group.add(frame);
    core.scale.set(1.05, 0.95, 0.95);
    const cf = buildFan(M, Math.min(ch, cl) * 0.42);
    const fpiv = new THREE.Group();
    fpiv.position.set(cx + cw * 0.7, core.position.y, 0);
    alongDir(fpiv, X);
    fpiv.add(cf);
    cp.group.add(fpiv);
    extra.push({ pivot: cf, src: { src: 'pump' }, axis: Z.clone(), q0: new THREE.Quaternion() });
    anchors.cooler = core.position.clone();
  }
  if (cfg.cooling === 'oilWater') {
    const cp = part('cooler', 'coolerOilWater', { explode: V3(0.6, 0, 0), view: 'lube' });
    const cx = endX + 0.4;
    const shell = cyl(0.07, 0.07, Math.max(0.5, W * 1.2), M.paint, { axis: Z, pos: V3(cx, -h + 0.3, 0) });
    cp.group.add(shell);
    for (const sz of [-1, 1]) cp.group.add(cyl(0.02, 0.02, 0.12, M.water, { axis: Y, pos: V3(cx, -h + 0.3 + 0.1, sz * W * 0.45) }));
    anchors.cooler = shell.position.clone();
  }
  // oil heating, Pt 100, level switch: see model/lubeParts.js

  // ------------------------------------------------------------------ condition monitoring sensors
  if (cfg.condition) {
    const sp = part('cmSensors', 'cmSensors', { explode: V3(0, 0, 0.25), view: 'monitor' });
    const mat = M.sensor;
    const sensors = [];
    for (const e of anchors.shaftEnds) {
      if (e.side !== 1 && e.side !== 0) continue;
      if (![0, Math.floor((nSh - 1) / 2), nSh - 1].includes(e.shaft)) continue;
      const r = unit.bossR[e.shaft];
      let p = e.side === 0 ? e.face.clone().add(V3(0, r * 0.9, 0)) : e.face.clone().add(V3(0, r * 0.95, -0.02));
      const fa = anchors.fan;
      if (fa && e.shaft === 0 && (fa.isB || fa.side === e.side)) {
        // under the air guide cover → on the housing top above the HSS bearing (illustrative position)
        const fd = anchors.fanDims;
        const xs = fa.isB ? -L / 2 + 0.05 : fd.xIn - fd.e * 0.035;
        p = V3(xs, anchors.oil.cavity.yTop(xs) + unit.housingWall, fa.isB ? W * 0.3 : e.side * (W / 2 - 0.035));
      }
      const s = cyl(0.012, 0.012, 0.035, mat, { axis: Y, pos: p.clone().add(V3(0, 0.018, 0)) });
      sp.group.add(s);
      sp.group.add(cyl(0.006, 0.006, 0.006, M.led, { axis: Y, pos: p.clone().add(V3(0, 0.038, 0)) }));
      sensors.push({ shaft: e.shaft, pos: p });
    }
    // oil-condition sensor (illustrative) in the +X end wall, below the oil level
    const cvz = anchors.oil.cavity.z0 * 0.35;
    const oqY = Math.max(anchors.oil.bottom + 0.04, anchors.oil.levelY - 0.035);
    sp.group.add(cyl(0.015, 0.015, 0.04, M.sensor, { axis: X, pos: V3(L / 2 + 0.02, oqY, cvz) }));
    sp.group.add(cyl(0.006, 0.006, 0.02, M.zinc, { axis: X, pos: V3(L / 2 - unit.housingWall - 0.006, oqY, cvz) }));
    anchors.oilSensor = V3(L / 2 + 0.04, oqY, cvz);
    anchors.sensors = sensors;
  }

  // ------------------------------------------------------------------ base frame / swing base / torque arm
  if (frameH > 0) {
    const fp = part(cfg.swingBase ? 'swingBase' : 'baseFrame', cfg.swingBase ? 'swingBase' : 'baseFrame', { explode: V3(0, -0.25, 0) });
    const box = new THREE.Box3();
    for (const id of ['housingLower', 'motor', 'coupling']) if (parts[id]) box.expandByObject(parts[id].group);
    const minX = box.min.x - 0.05, maxX = box.max.x + 0.05, minZ = box.min.z - 0.05, maxZ = box.max.z + 0.05;
    const bH = frameH * 0.85, fl = frameH * 0.5;
    const yTop = -h;
    const beam = (x0, x1, z0, z1) => {
      const lx = Math.abs(x1 - x0) || fl, lz = Math.abs(z1 - z0) || fl;
      const web = mk(new THREE.BoxGeometry(lx, bH, lz), M.frame);
      web.position.set((x0 + x1) / 2, yTop - frameH / 2, (z0 + z1) / 2);
      fp.group.add(web);
    };
    const along = isB ? 'x' : 'z';
    if (isB) {
      beam(minX, maxX, -W / 2 - 0.04, -W / 2 + 0.04);
      beam(minX, maxX, W / 2 - 0.04, W / 2 + 0.04);
      const n = 4;
      for (let k = 0; k < n; k++) { const x = minX + ((maxX - minX) * k) / (n - 1); beam(x - 0.03, x + 0.03, -W / 2, W / 2); }
    } else {
      beam(-L / 2, L / 2, minZ, minZ + 0.08);
      beam(-L / 2, L / 2, maxZ - 0.08, maxZ);
      const n = 4;
      for (let k = 0; k < n; k++) { const z = minZ + ((maxZ - minZ) * k) / (n - 1); beam(-L / 2, L / 2, z - 0.03, z + 0.03); }
    }
    void along;
    if (cfg.swingBase) {
      // support of the swing base: torque arm link at the motor end
      const end = isB ? V3(minX, yTop - frameH, 0) : V3(0, yTop - frameH, maxZ);
      const arm = mk(new THREE.BoxGeometry(0.05, frameH * 1.6, 0.05), M.blackSteel);
      arm.position.copy(end).add(V3(0, -frameH * 0.3, 0));
      fp.group.add(arm);
      const sup = mk(new THREE.BoxGeometry(0.2, 0.06, 0.2), M.concrete);
      sup.position.copy(end).add(V3(0, -frameH * 1.1, 0));
      fp.group.add(sup);
    }
  }
  if (cfg.torqueArm) {
    const tp = part('torqueArm', 'torqueArm', { explode: V3(0.3, -0.1, 0) });
    const x0 = L / 2 - 0.02;
    const len = Math.max(0.35, h * 1.3);
    const arm = mk(new THREE.BoxGeometry(0.05, len, Math.min(0.18, W * 0.4)), M.blackSteel);
    arm.position.set(x0 + 0.06, -h * 0.2 - len / 2 + 0.1, 0);
    tp.group.add(arm);
    const bracket = mk(new THREE.BoxGeometry(0.2, 0.05, 0.25), M.frame);
    bracket.position.set(x0 + 0.06, arm.position.y - len / 2 - 0.02, 0);
    tp.group.add(bracket);
    for (const s of [-1, 1]) tp.group.add(cyl(0.035, 0.035, 0.04, M.rubber, { axis: X, pos: V3(x0 + 0.06 + s * 0.045, arm.position.y - len / 2 + 0.06, 0) }));
    anchors.torqueArm = V3(x0 + 0.06, arm.position.y - len / 2, 0);
  }

  // ------------------------------------------------------------------ driven machine (schematic)
  const lssI = nSh - 1;
  const outSide = cfg.outputSide === 0 ? -1 : cfg.outputSide ?? -1;
  const lssEnd = anchors.extEnds[`${lssI}:${outSide}`] || anchors.extEnds[`${lssI}:1`] || anchors.extEnds[`${lssI}:-1`];
  if (cfg.application && cfg.application !== 'none' && lssEnd && cfg.showMachine !== false) {
    const mp = part('machine', `machine_${cfg.application}`, { explode: V3(0, 0, outSide * 0.6), view: 'drivetrain' });
    const piv = new THREE.Group();
    const dir = V3(0, 0, lssEnd.side || outSide);
    piv.position.copy(lssEnd.end);
    alongDir(piv, dir);
    mp.group.add(piv);
    const d = lssEnd.d;
    const rot = new THREE.Group();
    piv.add(rot);
    const fixed = new THREE.Group();
    piv.add(fixed);
    extra.push({ pivot: rot, src: { src: 'shaft', shaft: lssI }, axis: Z.clone(), q0: new THREE.Quaternion(), sense: dir.z });
    const app = cfg.application;
    // coupling to the driven shaft (rigid flange coupling) unless hollow
    if (!lssEnd.hollow) {
      rot.add(cyl(d * 1.1, d * 1.1, d * 0.9, M.steel, { pos: V3(0, 0, -d * 0.45) }));
      rot.add(cyl(d * 0.5, d * 0.5, d * 1.6, M.shaftSteel, { pos: V3(0, 0, d * 0.8) }));
    } else {
      rot.add(cyl(d * 0.5, d * 0.5, W + d * 2, M.shaftSteel, { pos: V3(0, 0, -(W / 2 + 0.05)) }));
    }
    const z0 = d * 1.6;
    if (app === 'conveyor' || app === 'elevator') {
      const Rd = Math.max(0.25, d * 2.6), Ld = Math.max(0.5, d * 6);
      const drum = cyl(Rd, Rd, Ld, M.belt, { pos: V3(0, 0, z0 + Ld / 2 + 0.05), seg: 64 });
      rot.add(drum);
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const lag = mk(new THREE.BoxGeometry(0.01, Rd * 0.05, Ld * 0.98), M.rubber);
        lag.position.set(Math.cos(a) * Rd, Math.sin(a) * Rd, z0 + Ld / 2 + 0.05);
        lag.rotation.z = a;
        rot.add(lag);
      }
      // bearing blocks (fixed)
      for (const zz of [z0 + 0.02, z0 + Ld + 0.08]) {
        const pb = mk(new THREE.BoxGeometry(d * 2.4, h * 0.95, d * 1.2), M.paintDark);
        pb.position.set(0, -h * 0.5, zz);
        fixed.add(pb);
      }
      if (app === 'conveyor') {
        // inclined belt leaving the drive pulley (local frame: belt runs along −X/+Y)
        const beltL = 3.5;
        const ang = 0.22;
        const belt = mk(new THREE.BoxGeometry(beltL, 0.012, Ld * 0.9), M.belt);
        belt.position.set(-Math.cos(ang) * beltL / 2, Rd + Math.sin(ang) * beltL / 2, z0 + Ld / 2 + 0.05);
        belt.rotation.z = -ang;
        fixed.add(belt);
        const ret = belt.clone();
        ret.position.y -= 2 * Rd;
        fixed.add(ret);
        extras.belt = belt;
      } else {
        // bucket elevator head casing (transparent) with buckets on the belt
        const casing = mk(new THREE.BoxGeometry(Rd * 2.6, Rd * 3.2, Ld * 1.15), M.ghost);
        casing.position.set(0, Rd * 0.4 - h * 0, z0 + Ld / 2 + 0.05);
        fixed.add(casing);
        const bucketG = new THREE.BoxGeometry(Rd * 0.3, Rd * 0.18, Ld * 0.8);
        const buckets = new THREE.Group();
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          const b = mk(bucketG, M.paintDark);
          b.position.set(Math.cos(a) * (Rd + 0.06), Math.sin(a) * (Rd + 0.06), z0 + Ld / 2 + 0.05);
          b.rotation.z = a;
          buckets.add(b);
        }
        rot.add(buckets);
      }
    } else if (app === 'kiln') {
      // pinion on the LSS meshing with a girth gear segment of the kiln shell (schematic)
      const rp = d * 1.4;
      rot.add(cyl(rp, rp, d * 1.4, M.gear, { pos: V3(0, 0, z0 + d * 0.7) }));
      const Rk = 1.6;
      const shell = cyl(Rk, Rk, 1.8, M.frame, { pos: V3(0, rp + Rk + 0.02, z0 + d * 0.7), seg: 96 });
      fixed.add(shell);
      extras.kiln = { shell, Rk, rp };
    } else if (app === 'crusher') {
      const Rf = Math.max(0.35, d * 3);
      rot.add(cyl(Rf, Rf, d * 0.8, M.blackSteel, { pos: V3(0, 0, z0 + d * 0.4), seg: 64 }));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const sp = mk(new THREE.BoxGeometry(Rf * 0.9, d * 0.35, d * 0.5), M.steel);
        sp.position.set(Math.cos(a) * Rf * 0.45, Math.sin(a) * Rf * 0.45, z0 + d * 0.4);
        sp.rotation.z = a;
        rot.add(sp);
      }
      const body = mk(new THREE.BoxGeometry(Rf * 2.2, Rf * 2, Rf * 1.6), M.paint);
      body.position.set(0, 0, z0 + d * 0.8 + Rf * 0.85);
      fixed.add(body);
    } else if (app === 'coolingTower') {
      const Rf = 1.2;
      const hub = new THREE.Group();
      hub.position.z = z0 + 0.6;
      for (let k = 0; k < 6; k++) {
        const bl = mk(new THREE.BoxGeometry(Rf, 0.012, 0.16), M.blackSteel);
        bl.position.x = Rf / 2;
        bl.rotation.x = 0.25;
        const p = new THREE.Group();
        p.rotation.z = (k / 6) * Math.PI * 2;
        p.add(bl);
        hub.add(p);
      }
      hub.add(cyl(0.08, 0.08, 0.12, M.steel));
      rot.add(hub);
      rot.add(cyl(d * 0.4, d * 0.4, 0.6, M.shaftSteel, { pos: V3(0, 0, z0 + 0.3) }));
    } else if (app === 'rollerTable') {
      for (let k = 0; k < 4; k++) {
        const roll = cyl(d * 1.6, d * 1.6, 0.9, M.steel, { pos: V3(0, 0, z0 + 0.45) });
        const holderK = new THREE.Group();
        holderK.position.x = -k * d * 4;
        holderK.add(roll);
        if (k === 0) rot.add(holderK); else { const rk = new THREE.Group(); rk.position.x = -k * d * 4; rk.add(cyl(d * 1.6, d * 1.6, 0.9, M.steel, { pos: V3(0, 0, z0 + 0.45) })); fixed.add(rk); extra.push({ pivot: rk.children[0], src: { src: 'shaft', shaft: lssI }, axis: V3(0, 1, 0), q0: rk.children[0].quaternion.clone() }); }
      }
    }
    anchors.machine = lssEnd.end.clone();
  }

  unit.extraRotors = extra;
  unit.extras = extras;
  return unit;
}

/** Five-sided box (open towards −sz along Z) for fan cowls. */
function openBoxGeometry(w, hgt, d, sz) {
  const g = new THREE.BoxGeometry(w, hgt, d);
  // BoxGeometry groups: +x, −x, +y, −y, +z, −z → drop the face that points towards the housing
  const drop = sz > 0 ? 5 : 4;
  const idx = g.index.array;
  const grp = g.groups[drop];
  const keep = [];
  for (let i = 0; i < idx.length; i++) if (i < grp.start || i >= grp.start + grp.count) keep.push(idx[i]);
  g.setIndex(keep);
  g.clearGroups();
  return g;
}

/** Sprag poses: 'free' (lifted off above lift-off speed), 'contact' (low speed / standstill), 'locked' (wedged). */
export function setSprags(bs, mode, tFrac = 0) {
  if (!bs) return;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const rm = (bs.rIn + bs.rOut) / 2;
  const tilt = mode === 'free' ? 0.62 : mode === 'locked' ? 0.18 : 0.32;
  for (let k = 0; k < bs.nSp; k++) {
    const a = (k / bs.nSp) * Math.PI * 2;
    q.setFromAxisAngle(Z, a + tilt);
    m4.compose(V3(Math.cos(a) * rm, Math.sin(a) * rm, 0), q, V3(1, mode === 'free' ? 0.86 : 1, 1));
    bs.sprags.setMatrixAt(k, m4);
  }
  bs.sprags.instanceMatrix.needsUpdate = true;
  bs.mode = mode;
  void tFrac;
}
