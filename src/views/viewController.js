import * as THREE from 'three';
import { setOpacity } from '../model/materials.js';
import { tr } from '../ui/dom.js';

/**
 * The 11 view modes. Each mode sets: housing visibility/opacity/clipping, exploded factor, visible accessories,
 * overlay toggles and a camera preset. Camera moves are tweened (smoothstep) and are deterministic for video export.
 */
export const VIEWS = [
  { id: 'external', key: '1', en: 'External', de: 'Außen' },
  { id: 'cutaway', key: '2', en: 'Cutaway', de: 'Schnitt' },
  { id: 'transparent', key: '3', en: 'Transparent', de: 'Transparent' },
  { id: 'exploded', key: '4', en: 'Exploded', de: 'Explosion' },
  { id: 'mesh', key: '5', en: 'Gear mesh', de: 'Zahneingriff' },
  { id: 'bearing', key: '6', en: 'Bearings', de: 'Lager' },
  { id: 'loadpath', key: '7', en: 'Shaft & load path', de: 'Wellen & Kraftfluss' },
  { id: 'lube', key: '8', en: 'Lubrication flow', de: 'Ölfluss' },
  { id: 'backstop', key: '9', en: 'Backstop', de: 'Rücklaufsperre' },
  { id: 'aux', key: '0', en: 'Auxiliary drive', de: 'Hilfsantrieb' },
  { id: 'drivetrain', key: 'D', en: 'Complete drivetrain', de: 'Antriebsstrang' },
];

const smooth = (t) => t * t * (3 - 2 * t);

export class ViewController {
  constructor({ stage, M, flow, forces, labels, oil, air }) {
    this.stage = stage;
    this.air = air;
    this.M = M;
    this.flow = flow;
    this.oil = oil;
    this.forces = forces;
    this.labels = labels;
    this.mode = 'external';
    this.explode = 0;
    this.explodeTarget = 0;
    this.cam = null;
    this.meshStage = 0;
    this.bearingIdx = 0;
    this.overlay = { labels: true, forces: false, flow: false, air: true };
    this.planes = { cut: [], bs: [], aux: [], brg: [] };
  }

  attach(unit, holder) {
    this.unit = unit;
    this.holder = holder;
    for (const p of Object.values(unit.parts)) p.basePos = p.group.position.clone();
    this.apply(this.mode, { instant: true });
  }

  /** Selectable bearings (front side first, then by shaft) — shared with the view-bar selector. */
  bearingList() { return this.unit.anchors.bearings.filter((b) => b.side !== 0).sort((p, q) => q.side - p.side || p.shaft - q.shaft); }

  worldPoint(v) { return this.holder.localToWorld(v.clone()); }

  /** Clipping planes in world space from gear-unit local definitions. */
  localPlane(normal, point) {
    const m = this.holder.matrixWorld;
    const n = normal.clone().transformDirection(m);
    const p = point.clone().applyMatrix4(m);
    return new THREE.Plane().setFromNormalAndCoplanarPoint(n, p);
  }

  setClipping(mode) {
    const M = this.M, u = this.unit;
    this.holder.updateMatrixWorld(true);
    const housingMats = [M.housing, M.housingInner, M.boltH, M.sealFKM, M.glass, M.plate, M.fitZinc, M.fitBlack, M.fitSeal, M.codeRed, M.codeWhite, M.gaugeBack, M.oilFill, M.oilFilm, M.pocket];
    const accMats = [M.accHousing];
    let cut = null;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    if (['cutaway', 'mesh', 'loadpath'].includes(mode)) {
      // remove the front (+Z) half of the housing above the lower sump wall
      cut = [this.localPlane(V(0, 0, -1), V(0, 0, 0)), this.localPlane(V(0, -1, 0), V(0, -u.h * 0.55, 0))];
    }
    if (mode === 'lube') {
      // window in the front wall (inner face to outside, floor to cover); the oil fittings left of it stay on the wall
      const o = u.anchors.oil, c = o.cavity;
      cut = [
        this.localPlane(V(0, 0, -1), V(0, 0, c.z1 - 0.003)),
        this.localPlane(V(0, -1, 0), V(0, c.yb + 0.003, 0)),
        this.localPlane(V(-1, 0, 0), V((o.window ?? [c.x0])[0], 0, 0)),
        this.localPlane(V(1, 0, 0), V((o.window ?? [0, c.x1 - 0.002])[1], 0, 0)),
      ];
    }
    if (mode === 'bearing') cut = [this.localPlane(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0.0, 0))];
    for (const m of housingMats) { m.clippingPlanes = cut; m.clipIntersection = mode !== 'bearing'; m.needsUpdate = true; }
    // bearings: in bearing view cut the rings through the axis plane to reveal the rolling elements
    for (const m of [M.bearingRace, M.cage, M.roller]) {
      if (mode === 'bearing') { m.clippingPlanes = [this.localPlane(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 0))]; m.clipIntersection = false; }
      else { m.clippingPlanes = cut; m.clipIntersection = true; }
      m.needsUpdate = true;
    }
    for (const m of [M.yellow, M.yellowDS, M.cowl, M.cowlEdge, M.grid].filter(Boolean)) { m.clippingPlanes = cut; m.clipIntersection = true; m.needsUpdate = true; }
    // accessory housings (backstop / intermediate flange): local cut in their own views
    let acc = null;
    if (mode === 'backstop' && u.anchors.backstop) acc = [this.localPlane(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 0))];
    if (mode === 'aux' && u.anchors.aux) acc = [this.localPlane(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 0))];
    for (const m of accMats) { m.clippingPlanes = acc || cut; m.clipIntersection = !acc && !!cut; m.needsUpdate = true; }
  }

  apply(mode, { instant = false, keepCam = false } = {}) {
    this.mode = mode;
    const u = this.unit;
    if (!u) return;
    const P = u.parts;
    const M = this.M;
    this.setClipping(mode);
    const transparent = ['transparent', 'loadpath'].includes(mode) || (mode === 'bearing');
    const op = mode === 'transparent' ? 0.16 : mode === 'loadpath' ? 0.12 : mode === 'bearing' ? 0.22 : 1;
    setOpacity(M.housing, op);
    M.housing.userData.capEnabled.value = op < 1 ? 0 : 1;
    // inner cavity shell only where the wall section is shown
    P.housingLower.group.children.forEach((c) => { if (c.material === M.housingInner) c.visible = op >= 1; });
    P.housingUpper.group.children.forEach((c) => { if (c.material === M.housingInner) c.visible = op >= 1; });
    // oil pockets are cast in the housing: shown with the opaque housing only; the front ones not in the lube window
    if (P.oilPockets) P.oilPockets.group.visible = op >= 1;
    if (P.oilPocketsF) P.oilPocketsF.group.visible = op >= 1 && mode !== 'lube';
    const oilShown = ['cutaway', 'transparent', 'lube', 'mesh'].includes(mode);
    if (P.oil) P.oil.group.visible = oilShown;
    if (this.oil) { this.oil.group.visible = oilShown; this.oil.hideFront = mode === 'lube'; }
    // lubrication view: hide the drive train in front of the window
    for (const p of Object.values(P)) if (['motor', 'coupling', 'lantern', 'vfd', 'fan', 'fanCowl', 'fanGrid'].includes(p.kind) || p.kind.startsWith('coupling')) p.group.visible = mode !== 'lube';
    setOpacity(M.cowl, transparent ? 0.28 : 1);
    this.explodeTarget = mode === 'exploded' ? 1 : 0;
    const showMachine = ['drivetrain', 'loadpath'].includes(mode);
    // close-up bearing view: hide accessories that sit in front of the bearing seats
    for (const id of ['fanCowl', 'fanGrid', 'auxMotor', 'auxGear', 'speedSensor']) if (P[id]) P[id].group.visible = mode !== 'bearing' && mode !== 'lube';
    // backstop on the input shaft of H units sits under the air guide cover: take the cover off in the backstop view
    if (mode === 'backstop' && u.extras?.backstop?.shaft === 0) for (const id of ['fanCowl', 'fanGrid', 'fan']) if (P[id]) P[id].group.visible = false;
    else if (P.fan && mode !== 'lube') P.fan.group.visible = true;
    for (const p of Object.values(P)) {
      if (p.kind.startsWith('machine_')) p.group.visible = showMachine;
    }
    // overlays per mode
    this.forces.group.visible = mode === 'loadpath' || this.overlay.forces;
    this.flow.group.visible = mode === 'lube' || this.overlay.flow;
    // cooling air of the shaft fan (illustrative)
    if (this.air) this.air.group.visible = this.overlay.air && ['external', 'cutaway', 'transparent', 'drivetrain'].includes(mode);
    if (instant) this.explode = this.explodeTarget;
    if (!keepCam) this.cameraFor(mode, instant);
  }

  /** Camera presets (gear-unit local coordinates, converted to world). */
  cameraFor(mode, instant) {
    const u = this.unit;
    const { L, W, h } = u;
    const R = this.stage.frame.radius;
    const C = (x, y, z) => this.worldPoint(new THREE.Vector3(x, y, z));
    let pos, tgt;
    const hh = u.hHigh;
    // whole-unit presets: distance from the bounding sphere of the gear unit and the vertical FOV
    const box = new THREE.Box3();
    for (const p of Object.values(u.parts)) if (!p.kind.startsWith('machine_') && !['motor', 'coupling', 'vfd', 'lantern', 'baseFrame', 'swingBase'].includes(p.kind) && !p.kind.startsWith('coupling')) box.expandByObject(p.group);
    const sph = box.getBoundingSphere(new THREE.Sphere());
    const cam = this.stage.camera;
    const vfov = (cam.fov * Math.PI) / 180;
    const fitD = (k) => (sph.radius / Math.sin(Math.min(vfov, vfov * (cam.userData.freeAspect ?? cam.aspect)) / 2)) * k;
    const around = (dir, k, dy = 0) => { tgt = sph.center.clone().add(new THREE.Vector3(0, dy, 0)); pos = tgt.clone().add(dir.clone().normalize().multiplyScalar(fitD(k))); };
    switch (mode) {
      case 'cutaway': case 'transparent':
        around(new THREE.Vector3(0.35, 0.55, 1), 1.0); break;
      case 'lube': {
        // look into the sump through the window in the front wall
        const o = u.anchors.oil;
        const wdw = o.window ?? [-L / 2, L / 2];
        tgt = C((wdw[0] + wdw[1]) / 2, (o.levelY + hh * 0.35) / 2, 0);
        pos = tgt.clone().add(new THREE.Vector3(0.22, 0.38, 1).normalize().multiplyScalar(fitD(0.86)));
        break;
      }
      case 'exploded':
        around(new THREE.Vector3(0.9, 0.75, 1.3), 1.75, sph.radius * 0.4); break;
      case 'mesh': {
        const m = u.anchors.meshes[this.meshStage % u.anchors.meshes.length];
        tgt = C(m.pos.x, m.pos.y, m.pos.z);
        const sg = u.train.stagesOut[m.stage];
        const size = sg.kind === 'bevel' ? sg.Re : sg.a;
        const d = Math.max(0.3, size * (sg.kind === 'bevel' ? 3.0 : 2.3) + (m.b || 0.05) * 2);
        pos = C(m.pos.x + d * 0.25, m.pos.y + d * 0.75, m.pos.z + d * 1.0);
        break;
      }
      case 'bearing': {
        const list = this.bearingList();
        const b = list[this.bearingIdx % list.length] || u.anchors.bearings[0];
        tgt = C(b.pos.x, b.pos.y, b.pos.z);
        const d = b.r * 6 + 0.16;
        pos = C(b.pos.x + d * 0.35, b.pos.y + d * 1.05, b.pos.z + Math.sign(b.pos.z || 1) * d * 1.1);
        break;
      }
      case 'loadpath':
        around(new THREE.Vector3(0.45, 0.9, 1), 1.05); break;
      case 'backstop': case 'aux': {
        // frame the accessory parts from the side they are mounted on
        const ids = mode === 'backstop' ? ['backstop'] : ['auxFlange', 'auxGear', 'auxMotor', 'speedSensor'];
        const bx = new THREE.Box3();
        for (const id of ids) if (u.parts[id]) bx.expandByObject(u.parts[id].group);
        const anc = mode === 'backstop' ? u.anchors.backstop : u.anchors.aux;
        if (bx.isEmpty() || !anc) { around(new THREE.Vector3(0.85, 0.6, 1.25), 1.08); break; }
        const s = bx.getBoundingSphere(new THREE.Sphere());
        const side = Math.sign(anc.z) || 1;
        // world direction of the local side normal (+/−Z of the gear unit)
        const n = new THREE.Vector3(0, 0, side).transformDirection(this.holder.matrixWorld);
        const dir = n.multiplyScalar(1).add(new THREE.Vector3(0.45, 0.55, 0)).normalize();
        const r = Math.max(s.radius, mode === 'backstop' ? 0.16 : 0.2);
        tgt = s.center.clone();
        pos = s.center.clone().add(dir.multiplyScalar((r / Math.sin(Math.min(vfov, vfov * (cam.userData.freeAspect ?? cam.aspect)) / 2)) * (mode === 'backstop' ? 1.5 : 1.15)));
        break;
      }
      case 'drivetrain': {
        // drive components (motor → coupling → gear unit → accessories); the driven machine is shown but not framed
        const dbox = new THREE.Box3();
        for (const p of Object.values(u.parts)) if (!p.kind.startsWith('machine_')) dbox.expandByObject(p.group);
        const s = dbox.getBoundingSphere(new THREE.Sphere());
        tgt = s.center.clone();
        pos = s.center.clone().add(new THREE.Vector3(0.55, 0.5, 1).normalize().multiplyScalar(s.radius / Math.sin(Math.min(vfov, vfov * (cam.userData.freeAspect ?? cam.aspect)) / 2) * 1.02));
        break;
      }
      default:
        around(new THREE.Vector3(0.85, 0.6, 1.25), 1.08);
    }
    void R;
    this.flyTo(pos, tgt, instant ? 0 : 1.2);
  }

  /** Fly the camera to a part, looking from the side of the gear unit it is mounted on. */
  showPart(id) {
    const p = this.unit?.parts[id];
    if (!p) return;
    const box = new THREE.Box3().setFromObject(p.group);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const l = this.holder.worldToLocal(c.clone()), u = this.unit;
    // outward direction: the housing face(s) the part lies beyond; parts inside the housing are seen from the front
    const out = [l.x / (u.L / 2), l.y / (l.y > 0 ? u.hHigh : u.h), l.z / (u.W / 2)];
    const n = new THREE.Vector3(Math.abs(out[0]) > 0.92 ? Math.sign(l.x) : 0, l.y > 0 && out[1] > 0.92 ? 1 : 0, Math.abs(out[2]) > 0.92 ? Math.sign(l.z) : 0);
    if (n.lengthSq() === 0) n.set(0, 0, 1);
    if (n.x === 0) n.x = 0.45; else if (n.z === 0) n.z = 0.7; // three-quarter view
    if (n.y === 0) n.y = 0.45;
    n.normalize().transformDirection(this.holder.matrixWorld);
    const cam = this.stage.camera, vf = (cam.fov * Math.PI) / 180;
    const r = Math.max(0.12, u.L * 0.16, box.getBoundingSphere(new THREE.Sphere()).radius);
    const d = (r / Math.sin(Math.min(vf, vf * (cam.userData.freeAspect ?? 1)) / 2)) * 1.6;
    this.flyTo(c.clone().addScaledVector(n, d), c);
  }

  flyTo(pos, tgt, dur = 1.2) {
    const c = this.stage.camera, ctl = this.stage.controls;
    if (dur <= 0) { c.position.copy(pos); ctl.target.copy(tgt); ctl.update(); this.cam = null; return; }
    this.cam = { p0: c.position.clone(), t0: ctl.target.clone(), p1: pos.clone(), t1: tgt.clone(), t: 0, dur };
  }

  update(dt) {
    // camera tween
    if (this.cam) {
      const k = this.cam;
      k.t = Math.min(1, k.t + dt / k.dur);
      const s = smooth(k.t);
      this.stage.camera.position.lerpVectors(k.p0, k.p1, s);
      this.stage.controls.target.lerpVectors(k.t0, k.t1, s);
      if (k.t >= 1) this.cam = null;
    }
    // exploded view interpolation
    const target = this.explodeTarget;
    if (Math.abs(this.explode - target) > 1e-4) {
      this.explode += (target - this.explode) * Math.min(1, dt * 3.2);
      if (Math.abs(this.explode - target) < 1e-3) this.explode = target;
    }
    const e = smooth(Math.max(0, Math.min(1, this.explode)));
    for (const p of Object.values(this.unit.parts)) {
      p.group.position.copy(p.basePos).addScaledVector(p.explode, e);
    }
  }

  label(mode) { const v = VIEWS.find((x) => x.id === mode); return v ? tr(v.en, v.de) : mode; }
}
