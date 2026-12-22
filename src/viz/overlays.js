import * as THREE from 'three';
import { h, tr, fmt } from '../ui/dom.js';

/**
 * Screen-space HTML labels anchored to 3-D points (shaft speed labels, force values, callouts).
 */
export class Labels {
  constructor(container, camera, renderer) {
    this.el = container;
    this.camera = camera;
    this.renderer = renderer;
    this.items = [];
    this.v = new THREE.Vector3();
    this.visible = true;
  }
  clear() { this.items.forEach((i) => i.el.remove()); this.items = []; }
  add(getPos, cls = 'lbl') {
    const el = h('div', { class: cls });
    this.el.append(el);
    const it = { el, getPos, text: '' };
    this.items.push(it);
    return it;
  }
  set(it, html) { if (it.text !== html) { it.el.innerHTML = html; it.text = html; it.size = null; } }
  update() {
    const w = this.renderer.domElement.clientWidth, hgt = this.renderer.domElement.clientHeight;
    const placed = []; // labels that would overlap move up above the one already placed
    for (const it of this.items) {
      const p = it.getPos();
      if (!p || !this.visible || it.hidden) { it.el.style.display = 'none'; continue; }
      this.v.copy(p).project(this.camera);
      if (this.v.z > 1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) { it.el.style.display = 'none'; continue; }
      it.el.style.display = '';
      const x = ((this.v.x + 1) / 2) * w;
      let y = ((1 - this.v.y) / 2) * hgt;
      if (!it.size?.[0]) it.size = [it.el.offsetWidth, it.el.offsetHeight]; // 0 while the labels are hidden
      const [bw, bh] = it.size;
      for (let k = 0; k < placed.length; k++) {
        const q = placed[k];
        if (x < q[0] + q[2] + 4 && q[0] < x + bw + 4 && y < q[1] + q[3] + 3 && q[1] < y + bh + 3) { y = q[1] - bh - 4; k = -1; }
      }
      placed.push([x, y, bw, bh]);
      it.el.style.transform = `translate(${x}px, ${y}px)`;
    }
  }
}

/** Force arrows (Ft, Fr, Fa at each mesh; bearing reactions; foot reactions). Lengths scale with log of the force. */
export class ForceViz {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'forces';
    this.arrows = [];
    this.group.visible = false;
  }
  build(unit, holder) {
    this.group.clear();
    this.arrows = [];
    this.unit = unit;
    const mk = (color, kind, meta) => {
      const a = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 0.1, color, 0.03, 0.02);
      a.line.material.linewidth = 2;
      a.cone.material.depthTest = false; a.line.material.depthTest = false;
      a.renderOrder = 10;
      a.userData = { kind, ...meta };
      this.group.add(a);
      this.arrows.push(a);
      return a;
    };
    for (const m of unit.anchors.meshes) {
      mk(0xff5f56, 'Ft', { stage: m.stage, pos: m.pos });
      mk(0x38d39f, 'Fr', { stage: m.stage, pos: m.pos });
      mk(0x3d9bff, 'Fa', { stage: m.stage, pos: m.pos });
    }
    for (const b of unit.anchors.bearings) mk(0xffb547, 'R', { shaft: b.shaft, side: b.side, pos: b.pos });
    // foot reactions (reaction torque into the foundation)
    const { L, W, h } = unit;
    mk(0xc792ff, 'foot', { sign: 1, pos: new THREE.Vector3(L * 0.42, -h, W / 2 + 0.05) });
    mk(0xc792ff, 'foot', { sign: -1, pos: new THREE.Vector3(-L * 0.42, -h, W / 2 + 0.05) });
    holder.add(this.group);
  }
  /** forces: output of trainForces, reactions: shaftReactions, Tlss (Nm) */
  update(forces, reactions, Tlss, scale) {
    if (!this.unit) return;
    const s = scale;
    const len = (F) => (F > 1 ? Math.min(0.45, 0.025 + 0.06 * Math.log10(1 + F / 50)) * s : 0.0001);
    const tr0 = this.unit.train;
    for (const a of this.arrows) {
      const u = a.userData;
      a.position.copy(u.pos);
      let dir = new THREE.Vector3(1, 0, 0), F = 0;
      if (u.kind === 'Ft' || u.kind === 'Fr' || u.kind === 'Fa') {
        const f = forces?.stages[u.stage];
        if (!f) { a.visible = false; continue; }
        a.visible = true;
        if (f.kind === 'bevel') {
          F = u.kind === 'Ft' ? f.pinion.Ft : u.kind === 'Fr' ? f.pinion.Fr : f.pinion.Fa;
          dir = u.kind === 'Ft' ? new THREE.Vector3(0, -1, 0) : u.kind === 'Fr' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(-1, 0, 0);
        } else {
          F = u.kind === 'Ft' ? f.Ft : u.kind === 'Fr' ? f.Fr : f.Fa;
          dir = u.kind === 'Ft' ? new THREE.Vector3(0, Math.sign(tr0.omega[u.stage] || 1), 0) : u.kind === 'Fr' ? new THREE.Vector3(-1, 0, 0) : new THREE.Vector3(0, 0, 1);
        }
        if (F < 0) { dir.negate(); F = -F; }
      } else if (u.kind === 'R') {
        const r = reactions?.find((q) => q.shaft === tr0.shafts[u.shaft].label);
        F = r ? (u.side > 0 ? r.B : r.A) : 0;
        dir = new THREE.Vector3(0, 1, 0);
      } else if (u.kind === 'foot') {
        F = Math.abs(Tlss) / (this.unit.L * 0.84);
        dir = new THREE.Vector3(0, u.sign * Math.sign(Tlss || 1), 0);
      }
      const l = len(Math.abs(F));
      a.setDirection(dir.normalize());
      a.setLength(l, Math.min(l * 0.3, 0.05 * s), Math.min(l * 0.18, 0.03 * s));
      a.visible = F > 1;
      a.userData.F = F;
    }
  }
}

/**
 * Oil-flow particles along curves. Splash: particles thrown off the wheels, along the walls into the bearing troughs.
 * Forced lubrication: suction → pump → filter → (cooler) → distributor → nozzles → sump.
 */
export class FlowViz {
  constructor(M) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.M = M;
    this.paths = [];
    this.t = 0;
  }
  build(unit, cfg) {
    this.group.clear();
    this.paths = [];
    const A = unit.anchors;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const oilY = A.oil.levelY;
    const W = unit.W, L = unit.L;
    const add = (pts, n, color, kind, closed = false) => {
      const c = new THREE.CatmullRomCurve3(pts, closed, 'catmullrom', 0.3);
      const geo = new THREE.SphereGeometry(Math.max(0.0035, L * 0.004), 6, 4);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: true });
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.frustumCulled = false;
      this.group.add(im);
      // faint path line
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.getPoints(60)), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.25 }));
      this.group.add(line);
      this.paths.push({ curve: c, im, n, kind, len: c.getLength() });
    };
    const amber = 0xffb02e;
    const forced = cfg.lube === 'motorPump' || cfg.lube === 'external' || cfg.cooling === 'oilAir' || cfg.cooling === 'oilWater';
    // splash, wall film, pockets and spray jets: see viz/oil.js (OilViz)
    if (forced) {
      const pr = A.flow.pressure, su = A.flow.suction;
      if (su) add(su.getPoints(12), 18, amber, 'suction');
      if (pr) add(pr.getPoints(16), 22, 0xff8a1f, 'pressure');
      if (A.cooler) add([V(L / 2 + 0.1, -unit.h + 0.2, W / 2), A.cooler.clone().add(V(0, -0.1, 0.2)), A.cooler.clone().add(V(0, 0.15, 0.1)), V(L / 2 + 0.1, unit.hHigh * 0.7, W / 2)], 14, 0xff6a3d, 'cooler');
    }
    if (cfg.cooling === 'coil' || cfg.cooling === 'fanCoil' || cfg.cooling === 'oilWater') {
      const base = A.coil || (A.cooler ? A.cooler.clone() : V(L / 2, -unit.h * 0.6, 0));
      add([base.clone().add(V(0.2, 0, -0.08)), base.clone().add(V(0.05, 0, -0.06)), V(L / 2 - 0.1, A.oil.bottom + 0.04, -W * 0.3), V(0, A.oil.bottom + 0.04, 0), V(L / 2 - 0.1, A.oil.bottom + 0.04, W * 0.3), base.clone().add(V(0.05, 0, 0.06)), base.clone().add(V(0.2, 0, 0.08))], 16, 0x3fa9ff, 'water');
    }
  }
  update(dt, { splashSpeed = 0, pumpFlow = 0, water = 0, lubeOK = true }) {
    if (!this.group.visible) return;
    this.t += dt;
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    for (const path of this.paths) {
      const sp = path.kind === 'splash' || path.kind === 'trough' ? splashSpeed : path.kind === 'water' ? water : pumpFlow;
      const vel = sp * 0.25 / Math.max(0.2, path.len);
      path.phase = ((path.phase || 0) + vel * dt) % 1;
      for (let i = 0; i < path.n; i++) {
        const u = ((i / path.n) + path.phase) % 1;
        path.curve.getPointAt(u, p);
        const s = sp > 0.02 && lubeOK ? 1 : 0.001;
        m.makeScale(s, s, s).setPosition(p);
        path.im.setMatrixAt(i, m);
      }
      path.im.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Utility: format a shaft speed label */
export function speedLabel(label, n, sense, T) {
  const dir = Math.abs(n) < 0.05 ? '' : ` <span class="dir">${sense === 'CW' ? '↻ CW' : '↺ CCW'}</span>`;
  return `<b>${label}</b> ${fmt(Math.abs(n), Math.abs(n) < 10 ? 2 : 0)} ${tr('rpm', '1/min')}${dir}${T != null ? `<br><span class="sub">${fmt(Math.abs(T) / (Math.abs(T) > 2000 ? 1000 : 1), Math.abs(T) > 2000 ? 1 : 0)} ${Math.abs(T) > 2000 ? 'kNm' : 'Nm'}</span>` : ''}`;
}
