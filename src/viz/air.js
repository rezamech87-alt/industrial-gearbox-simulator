/**
 * Cooling air of the shaft fan — an illustrative visual, not a flow calculation.
 * BA 5010 §5.10.1: "The fan sucks air through the grid of the air guide cover and blows it along the
 * air ducts on the side of the gear housing." Streaks enter through the safety grid, turn outwards at the
 * fan wheel (radial fan) and leave the cover along the housing walls (exits from fanParts.js → anchors.fan).
 * Speed and density follow the HSS speed; a "blocked cooling air" fault thins and slows them.
 */
import * as THREE from 'three';

const N = 240;
const rnd = (a, b) => a + Math.random() * (b - a);

export class AirViz {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'coolingAir';
    this.group.visible = false;
    this.pos = new Float32Array(N * 6);
    this.col = new Float32Array(N * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 5;
    this.group.add(this.lines);
    this.p = [];
    this.fan = null;
    this.level = 0; // smoothed visual intensity 0…1
  }

  build(unit) {
    this.fan = unit.anchors.fan || null;
    this.p.length = 0;
    this.pos.fill(0);
    this.col.fill(0);
    this.level = 0;
    if (!this.fan) return;
    for (let i = 0; i < N; i++) this.p.push(this.spawn(true));
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }

  /** One streamline: outside the grid → through the grid → radially out at the fan → out of the cover → along the wall. */
  spawn(scatter) {
    const f = this.fan;
    const ax = f.axis.clone().normalize();
    const u = new THREE.Vector3().crossVectors(ax, Math.abs(ax.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const v = new THREE.Vector3().crossVectors(ax, u);
    const fc = f.fanCenter;
    const gridC = fc.clone().addScaledVector(ax, ax.dot(f.intake.clone().sub(fc)) + 0.004);
    const phi = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random());
    const radial = u.clone().multiplyScalar(Math.cos(phi)).addScaledVector(v, Math.sin(phi));
    const pts = [];
    // approach: a wide funnel in front of the intake
    pts.push(gridC.clone().addScaledVector(ax, rnd(0.18, 0.32)).addScaledVector(radial, f.Ri * rnd(1.2, 2.4)));
    pts.push(gridC.clone().addScaledVector(ax, 0.05).addScaledVector(radial, f.Ri * (0.35 + 0.6 * rr)));
    pts.push(gridC.clone().addScaledVector(radial, f.Ri * (0.25 + 0.65 * rr)));
    // radial fan: thrown outwards at the blade tips
    pts.push(fc.clone().addScaledVector(radial, f.Rf * 1.04));
    // pick an exit (weights: long-wall stream dominates)
    const ex = f.exits;
    const w = ex.map((e, i) => (f.isB ? (e.spanAxis === 'z' ? 0.24 : 0.38) : i === 0 ? 0.74 : 0.26));
    let r = Math.random() * w.reduce((a, b) => a + b, 0), k = 0;
    while (k < ex.length - 1 && (r -= w[k]) > 0) k++;
    const e = ex[k];
    const a = e.from.clone();
    const sv = rnd(e.span[0], e.span[1]);
    a[e.spanAxis] = sv;
    pts.push(a);
    const hug = a.clone().addScaledVector(e.dir, 0.05);
    if (e.wallZ != null) hug.z = e.wallZ;
    if (e.wallY != null) hug.y = e.wallY;
    pts.push(hug);
    const end = hug.clone().addScaledVector(e.dir, e.run * rnd(0.55, 1));
    // the stream spreads away from the wall as it slows down
    if (e.wallZ != null) end.z += Math.sign(e.wallZ || 1) * rnd(0.01, 0.06);
    if (e.wallY != null) end.y += rnd(0.01, 0.05);
    if (e.dir.y < -0.5) { end.x += rnd(-0.05, 0.05); end.z += rnd(-0.03, 0.03); }
    pts.push(end);
    // cumulative lengths
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const len = cum[cum.length - 1];
    return { pts, cum, len, s: scatter ? Math.random() * len : 0, vRel: rnd(0.8, 1.25), seg: rnd(0.035, 0.07) };
  }

  at(p, s, out) {
    const { pts, cum } = p;
    if (s <= 0) return out.copy(pts[0]);
    for (let i = 1; i < pts.length; i++) {
      if (s <= cum[i]) {
        const t = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
        return out.copy(pts[i - 1]).lerp(pts[i], t);
      }
    }
    return out.copy(pts[pts.length - 1]);
  }

  /** @param o {scale, nHss, blocked} */
  update(dt, o) {
    if (!this.fan || !this.p.length) return;
    const rate = Math.min(1.3, Math.abs(o.nHss || 0) / 1500);
    const target = rate < 0.02 ? 0 : Math.min(1, 0.35 + 0.65 * rate) * (o.blocked ? 0.35 : 1);
    this.level += (target - this.level) * Math.min(1, dt * 3);
    this.lines.visible = this.level > 0.01;
    if (!this.lines.visible) return;
    const tv = Math.min(0.05, dt) * Math.pow(Math.max(1e-3, (o.scale ?? 1) * 20), 0.35);
    const speed = (0.25 + 1.6 * rate) * (o.blocked ? 0.35 : 1); // visual m/s
    const A = new THREE.Vector3(), B = new THREE.Vector3();
    const nVis = Math.round(N * (o.blocked ? 0.35 : 0.45 + 0.55 * Math.min(1, rate)));
    for (let i = 0; i < N; i++) {
      const p = this.p[i];
      p.s += speed * p.vRel * tv;
      if (p.s > p.len) { this.p[i] = this.spawn(false); continue; }
      const segL = p.seg * (0.6 + 0.8 * rate);
      this.at(p, p.s, A);
      this.at(p, Math.max(0, p.s - segL), B);
      const j = i * 6;
      this.pos[j] = B.x; this.pos[j + 1] = B.y; this.pos[j + 2] = B.z;
      this.pos[j + 3] = A.x; this.pos[j + 4] = A.y; this.pos[j + 5] = A.z;
      // fade in at the start, out at the end; cool white-blue, dimmer while blocked
      const t = p.s / p.len;
      const fade = i < nVis ? Math.min(1, t * 6, (1 - t) * 4) * this.level : 0;
      const c0 = 0.25 * fade, c1 = 0.42 * fade, c2 = 0.55 * fade;
      this.col[j] = c0 * 0.3; this.col[j + 1] = c1 * 0.3; this.col[j + 2] = c2 * 0.3;
      this.col[j + 3] = c0; this.col[j + 4] = c1; this.col[j + 5] = c2;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }
}
