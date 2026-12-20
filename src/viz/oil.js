import * as THREE from 'three';

/**
 * Animated oil inside the gear unit (gear-unit local frame).
 *
 *  - Bath: level from the drive simulation (fill, thermal expansion, hold-up while running), wave surface with wakes
 *    where wheels dip in and out, impact ripples, foam (water in oil / overfilling), oil colour from ageing and faults.
 *  - Splash: droplets leave the rim of every dipping wheel where the teeth come out of the bath, with the real rim
 *    speed; they fly ballistically (real g) in the visual time base, so trajectories are true to scale in slow motion.
 *    Below Fr = ω²r/g ≈ 1 the oil is carried round and drips off instead of being thrown.
 *  - Droplets hitting the ceiling or the walls form a film that runs down (film speed exaggerated for visibility);
 *    film passing an oil pocket is caught and fed through the bore to the bearing. Oil mist above ~4 m/s rim speed.
 *  - Forced lubrication: jets from the spray nozzles onto the meshes.
 * Droplet counts are representative, not physical. See src/sim/lubrication.js for the oil model.
 */
const FREE = 1, FILM_Z = 2, FILM_X = 3, CEIL = 4, DRIP = 5, JET = 6;
const G = 9.81;

function dotTexture(soft = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  if (soft) { gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); }
  else { gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.75, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); }
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  return t;
}

const C_FRESH = { PAO: new THREE.Color(0xc2780f), mineral: new THREE.Color(0xa45f0c) };
const C_OLD = new THREE.Color(0x4b2a0e);
const C_DIRT = new THREE.Color(0x3a3127);
const C_MILK = new THREE.Color(0xd8c6a6);

export class OilViz {
  constructor(M) {
    this.M = M;
    this.group = new THREE.Group();
    this.group.name = 'oilViz';
    this.N = 3200;
    this.NM = 420;
    this.rnd = mulberry(12345);
    this.col = new THREE.Color();
    this.ripples = [];
    this.t = 0;
    this.dropMat = new THREE.PointsMaterial({ color: 0xffa726, size: 0.011, map: dotTexture(), transparent: true, alphaTest: 0.05, depthWrite: false, sizeAttenuation: true });
    this.mistMat = new THREE.PointsMaterial({ color: 0xffd9a0, size: 0.035, map: dotTexture(true), transparent: true, opacity: 0.0, depthWrite: false, sizeAttenuation: true });
  }

  build(unit) {
    this.group.clear();
    this.unit = unit;
    const A = unit.anchors;
    this.cav = A.oil.cavity;
    this.part = unit.parts.oil;
    this.pockets = (A.pockets || []).map((p) => ({ ...p, level: p.fill ? 0.6 : 0, dripAcc: 0 }));
    this.nozzles = A.flow.nozzles || [];
    this.wheels = unit.train.gears.filter((g) => g.kind === 'helical' || g.role === 'wheel').map((g) => ({ g, acc: 0, depth: 0, v: 0, w: 0 }));
    const N = this.N;
    this.p = new Float32Array(N * 3);
    this.v = new Float32Array(N * 3);
    this.st = new Uint8Array(N);
    this.aux = new Float32Array(N); // target y (drips / jets) or wall side
    this.free = [];
    for (let i = N - 1; i >= 0; i--) { this.free.push(i); this.p[i * 3 + 1] = -100; }
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.p, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    this.points = new THREE.Points(g, this.dropMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    // mist
    this.mp = new Float32Array(this.NM * 3);
    this.mv = new Float32Array(this.NM * 3);
    const cav = this.cav;
    for (let i = 0; i < this.NM; i++) this.resetMist(i, true);
    const gm = new THREE.BufferGeometry();
    this.mistAttr = new THREE.BufferAttribute(this.mp, 3);
    this.mistAttr.setUsage(THREE.DynamicDrawUsage);
    gm.setAttribute('position', this.mistAttr);
    this.mist = new THREE.Points(gm, this.mistMat);
    this.mist.frustumCulled = false;
    this.mist.renderOrder = 6;
    this.group.add(this.points, this.mist);
    this.ys = A.oil.levelY;
    this.cavW = cav.z1 - cav.z0;
    this.ripples = [];
    // surface grid helpers
    const surf = this.part?.surface;
    if (surf) {
      this.sBase = this.part.base;
      this.sx0 = surf.position.x;
    }
  }

  resetMist(i, anywhere = false) {
    const c = this.cav, r = this.rnd;
    const x = c.x0 + r() * (c.x1 - c.x0);
    const yT = c.yTop(x);
    const y0 = anywhere ? this.unit.anchors.oil.levelY : this.ys;
    this.mp[i * 3] = x;
    this.mp[i * 3 + 1] = y0 + r() * (yT - y0);
    this.mp[i * 3 + 2] = c.z0 + r() * (c.z1 - c.z0);
    this.mv[i * 3] = (r() - 0.5) * 0.01; this.mv[i * 3 + 1] = (r() - 0.5) * 0.006; this.mv[i * 3 + 2] = (r() - 0.5) * 0.01;
  }

  spawn(x, y, z, vx, vy, vz, st = FREE, aux = 0) {
    const i = this.free.pop();
    if (i === undefined) return;
    const k = i * 3;
    this.p[k] = x; this.p[k + 1] = y; this.p[k + 2] = z;
    this.v[k] = vx; this.v[k + 1] = vy; this.v[k + 2] = vz;
    this.st[i] = st; this.aux[i] = aux;
  }

  kill(i) { this.st[i] = 0; this.p[i * 3 + 1] = -100; this.free.push(i); }

  /** Oil surface height for a level in % of the nominal fill. */
  levelY(pct) { const o = this.unit.anchors.oil; return o.bottom + (o.levelY - o.bottom) * Math.max(0, pct) / 100; }

  /**
   * @param dt   real frame time (s)
   * @param o    { scale (visual time factor), shaftW (real rad/s per shaft, signed about the gear axis), level (%),
   *               pump (0..1 jet strength), oilT, oilType, life (fraction of service life used), faults, heaterOn }
   */
  update(dt, o) {
    if (!this.unit) return;
    const M = this.M, part = this.part, cav = this.cav, r = this.rnd;
    const dtv = Math.min(0.05, dt) * o.scale; // visual time step for physics
    const filmV = 0.045; // visual film speed (m per second of tv, exaggerated)
    const tv = o.scale > 0 ? Math.min(0.05, dt) * Math.pow(o.scale * 20, 0.35) : 0; // time base of film, drips, waves
    this.t += tv;
    // ---- colour of the oil
    const f = o.faults || {};
    const fresh = C_FRESH[o.oilType === 'PAO' ? 'PAO' : 'mineral'];
    this.col.copy(fresh).lerp(C_OLD, Math.min(1, Math.max(0, o.life ?? 0) / 1.3));
    if (f.contamination) this.col.lerp(C_DIRT, 0.35);
    if (f.water) this.col.lerp(C_MILK, 0.6);
    for (const m of [M.oil, M.oilSurface, M.oilFill, M.oilFilm]) m.color.copy(this.col);
    this.dropMat.color.copy(this.col).offsetHSL(0, 0.05, 0.12);
    M.oil.opacity = f.water ? 0.92 : 0.8;
    // ---- level
    const ys = this.levelY(o.level);
    this.ys += (ys - this.ys) * Math.min(1, dt * 3);
    const yS = this.ys;
    const bottom = this.unit.anchors.oil.bottom;
    if (part) {
      part.body.scale.y = Math.max(0.002, yS - bottom - 0.001);
      part.surface.position.y = yS;
      part.foam.position.y = yS + 0.0025;
    }
    // ---- wheels: immersion and rim speed
    let vMax = 0;
    for (const w of this.wheels) {
      const g = w.g;
      w.w = o.shaftW[g.shaft] || 0;
      w.v = Math.abs(w.w) * g.ra;
      w.depth = yS - (g.pos[1] - g.ra);
      if (w.depth > 0) vMax = Math.max(vMax, w.v);
    }
    this.vMax = vMax;
    // ---- splash emission
    const running = vMax > 0.02;
    if (running && dtv > 0) {
      for (const w of this.wheels) {
        if (w.depth <= 0.0005 || w.v < 0.02) continue;
        const g = w.g;
        const Fr = (w.w * w.w * g.ra) / G;
        const rate = 1400 * Math.min(1.6, w.v / 2.5) * Math.sqrt(g.b / 0.08) * Math.min(1, w.depth / 0.01 + 0.3); // per real second
        w.acc += rate * dtv;
        const sgn = Math.sign(w.w);
        const s = Math.max(-1, Math.min(1, (yS - g.pos[1]) / g.ra));
        const phiExit = sgn > 0 ? Math.asin(s) : Math.PI - Math.asin(s);
        let n = Math.floor(w.acc);
        w.acc -= n;
        n = Math.min(n, 40);
        for (let k = 0; k < n; k++) {
          const carry = Fr < 1 ? 0.3 + r() * 2.6 : 0.04 + (r() * 0.9) / Math.sqrt(Fr);
          const phi = phiExit + sgn * carry;
          const c = Math.cos(phi), sn = Math.sin(phi);
          const rr = g.ra * (1 + r() * 0.02);
          const x = g.pos[0] + c * rr, y = g.pos[1] + sn * rr;
          if (y < yS + 0.001) continue;
          const vt = w.w * g.ra * (0.82 + r() * 0.3);
          const vr = w.v * (Fr < 1 ? 0.02 : 0.12) * r();
          const vz = w.v * (r() - 0.5) * 0.7;
          this.spawn(x, y, g.pos[2] + (r() - 0.5) * g.b, -sn * vt + c * vr, c * vt + sn * vr, vz);
        }
      }
    }
    // ---- forced lubrication: jets from the spray nozzles onto the meshes
    if (o.pump > 0.02 && this.nozzles.length) {
      for (const nz of this.nozzles) {
        nz.acc = (nz.acc || 0) + 900 * o.pump * dtv;
        let n = Math.min(30, Math.floor(nz.acc));
        nz.acc -= n;
        const v0 = 14 * Math.sqrt(o.pump);
        while (n-- > 0) {
          const d = nz.dir;
          this.spawn(nz.pos.x, nz.pos.y, nz.pos.z, (d.x + (r() - 0.5) * 0.12) * v0, (d.y + (r() - 0.5) * 0.12) * v0, (d.z + (r() - 0.5) * 0.25) * v0, JET, nz.target.y);
        }
      }
    }
    // ---- pockets: feed the bearings (drips through the bore), keep a residual fill
    for (const p of this.pockets) {
      const flow = Math.max(0, p.level - 0.3) * 0.8 * (running ? 1 : 0.15);
      p.level = Math.max(0, p.level - flow * tv * 0.5);
      p.dripAcc += flow * tv * 26;
      let n = Math.floor(p.dripAcc);
      p.dripAcc -= n;
      while (n-- > 0) {
        if (p.side > 0 && this.hideFront) continue;
        if (p.wall === 'z') this.spawn(p.x + (r() - 0.5) * 0.004, p.y - 0.002, p.zW - p.side * 0.0065, 0, -0.03, 0, DRIP, p.bearing.y);
        else this.spawn(p.x + 0.0065, p.y - 0.002, (r() - 0.5) * 0.004, 0, -0.03, 0, DRIP, p.bearing.y);
      }
      if (p.fill) p.fill.scale.y = Math.max(0.0006, Math.min(1, p.level) * p.fillH);
    }
    // ---- integrate particles
    const P = this.p, Vv = this.v, S = this.st;
    const zW = cav.z1 - 0.0015;
    const g2 = G * dtv;
    for (let i = 0; i < this.N; i++) {
      const s = S[i];
      if (!s) continue;
      const k = i * 3;
      if (s === FREE || s === JET) {
        const ox = P[k], oy = P[k + 1], oz = P[k + 2];
        Vv[k + 1] -= g2;
        P[k] += Vv[k] * dtv; P[k + 1] += Vv[k + 1] * dtv; P[k + 2] += Vv[k + 2] * dtv;
        const x = P[k], y = P[k + 1], z = P[k + 2];
        if (s === JET && y < this.aux[i]) { S[i] = FREE; Vv[k] *= 0.15; Vv[k + 1] *= 0.1; Vv[k + 2] *= 0.15; }
        if (this.catchPocket(i, x, y, z, oy)) continue;
        if (y <= yS && Vv[k + 1] < 0) { if (this.ripples.length < 18 && r() < 0.04) this.ripples.push({ x, z, t: 0, a: Math.min(0.0025, 0.00025 * Math.abs(Vv[k + 1]) / Math.max(o.scale, 0.02)) }); this.kill(i); continue; }
        const yT = cav.yTop(x) - 0.002;
        if (y >= yT) {
          P[k + 1] = yT;
          if (r() < 0.35) { Vv[k] = 0; Vv[k + 1] = 0; Vv[k + 2] = 0; S[i] = FREE; } else { S[i] = CEIL; this.aux[i] = z >= 0 ? 1 : -1; }
          continue;
        }
        if (z >= zW || z <= -zW) {
          // lubrication view: the front wall is cut away — oil reaching it leaves the picture (fills the front pockets)
          if (z > 0 && this.hideFront) { this.feedFront(); this.kill(i); continue; }
          P[k + 2] = Math.sign(z) * zW; S[i] = FILM_Z; this.aux[i] = Math.sign(z); continue;
        }
        if (x <= cav.x0 + 0.0015) { P[k] = cav.x0 + 0.0015; S[i] = FILM_X; this.aux[i] = -1; continue; }
        if (x >= cav.x1 - 0.0015) { P[k] = cav.x1 - 0.0015; S[i] = FILM_X; this.aux[i] = 1; continue; }
        if (y < bottom) { this.kill(i); continue; }
      } else if (s === CEIL) {
        // film creeping along the cover towards the side walls
        const side = this.aux[i];
        P[k + 2] += side * filmV * 2.2 * tv;
        P[k + 1] = cav.yTop(P[k]) - 0.002;
        if (Math.abs(P[k + 2]) >= zW) { if (side > 0 && this.hideFront) { this.feedFront(); this.kill(i); continue; } P[k + 2] = side * zW; S[i] = FILM_Z; }
        else if (r() < 0.25 * tv) { S[i] = FREE; Vv[k] = Vv[k + 1] = Vv[k + 2] = 0; }
      } else if (s === FILM_Z || s === FILM_X) {
        const oy = P[k + 1];
        P[k + 1] -= filmV * tv * (0.7 + 0.6 * ((i * 0.618) % 1));
        if (this.catchPocket(i, P[k], P[k + 1], P[k + 2], oy, s)) continue;
        if (P[k + 1] <= yS) this.kill(i);
      } else if (s === DRIP) {
        P[k + 1] -= filmV * 1.6 * tv;
        if (P[k + 1] <= this.aux[i]) this.kill(i);
      }
    }
    this.posAttr.needsUpdate = true;
    // ---- oil mist (rim speed above ~4 m/s)
    const mist = Math.max(0, Math.min(1, (vMax - 4) / 8));
    this.mistMat.opacity += ((mist > 0 ? 0.05 + 0.13 * mist : 0) - this.mistMat.opacity) * Math.min(1, dt * 2);
    this.mist.visible = this.mistMat.opacity > 0.004;
    if (this.mist.visible) {
      for (let i = 0; i < this.NM; i++) {
        const k = i * 3;
        this.mp[k] += this.mv[k] * tv; this.mp[k + 1] += this.mv[k + 1] * tv; this.mp[k + 2] += this.mv[k + 2] * tv;
        const x = this.mp[k];
        if (x < cav.x0 || x > cav.x1 || this.mp[k + 1] < yS || this.mp[k + 1] > cav.yTop(x) || Math.abs(this.mp[k + 2]) > cav.z1) this.resetMist(i);
      }
      this.mistAttr.needsUpdate = true;
    }
    // ---- surface waves, wakes and ripples
    this.waves(tv, o, yS, running);
    // ---- foam: water in oil, overfilling at speed
    if (part) {
      const foam = (f.water ? 0.75 : 0) + (f.highOil ? 0.6 * Math.min(1, vMax / 2) : 0) + (o.level > 112 ? 0.3 * Math.min(1, vMax / 2) : 0);
      M.foam.opacity += (Math.min(0.85, foam) - M.foam.opacity) * Math.min(1, dt * 1.5);
      part.foam.visible = M.foam.opacity > 0.01;
      if (M.foam.alphaMap) { M.foam.alphaMap.offset.x = (this.t * 0.004) % 1; M.foam.alphaMap.repeat.set(3, 1.2); }
    }
    // ---- heater glow
    M.heaterGlow.emissiveIntensity += ((o.heaterOn ? 0.9 : 0) - M.heaterGlow.emissiveIntensity) * Math.min(1, dt * 2);
    // ---- gauges: sight glass / FSA, dipstick film, float of the level switch
    const P0 = this.unit.parts;
    const gauge = P0.levelGauge?.gauge;
    if (gauge?.kind === 'sight') {
      const pos = gauge.fill.geometry.attributes.position;
      const a = pos.array, b = gauge.base;
      const yr = Math.max(-gauge.r, Math.min(gauge.r, yS - gauge.cy));
      for (let j = 0; j < a.length; j += 3) a[j + 1] = Math.min(b[j + 1], yr);
      pos.needsUpdate = true;
      gauge.fill.visible = yr > -gauge.r + 0.0005;
    } else if (gauge?.kind === 'fsa') {
      gauge.col.scale.y = Math.max(0.0005, Math.min(gauge.y1 - gauge.y0, yS - gauge.y0));
      if (gauge.dial) gauge.dial.rotation.z = THREE.MathUtils.degToRad(135 - Math.max(0, Math.min(120, o.oilT ?? 20)) * 2.25);
    }
    const dip = P0.dipstick?.dipInfo;
    if (dip) dip.wet.scale.y = Math.max(0.0005, (yS - dip.yTip) / dip.sin);
    const ls = P0.levelSwitch?.float;
    if (ls) { const mY = this.unit.anchors.oil.minY; ls.position.y = Math.max(mY - 0.016, Math.min(mY + 0.012, yS - 0.008)); }
  }

  feedFront() { for (const p of this.pockets) if (p.side > 0) p.level = Math.min(1.15, p.level + 0.0015); }

  /** Oil caught by a pocket (film running down the wall through the pocket, or a drop falling into it). */
  catchPocket(i, x, y, z, oy, st = FREE) {
    for (const p of this.pockets) {
      if (p.wall === 'z') {
        if (Math.abs(x - p.x) > p.lx / 2) continue;
        if (st === FILM_Z || st === FILM_X) {
          if (st !== FILM_Z || Math.sign(z) !== p.side) continue;
          if (oy >= p.top && y < p.top) { p.level = Math.min(1.15, p.level + 0.004); this.kill(i); return true; }
        } else if (y < p.top && y > p.y && p.side * (p.zW - z) >= 0 && p.side * (p.zW - z) < Math.max(p.pd, 0.006)) { p.level = Math.min(1.15, p.level + 0.004); this.kill(i); return true; }
      } else {
        if (Math.abs(z) > p.lz / 2) continue;
        if (st === FILM_X) {
          if (this.aux[i] > 0) continue;
          if (oy >= p.top && y < p.top) { p.level = Math.min(1.15, p.level + 0.004); this.kill(i); return true; }
        } else if (st === FREE && y < p.top && y > p.y && x - p.x < Math.max(p.pd, 0.006)) { p.level = Math.min(1.15, p.level + 0.004); this.kill(i); return true; }
      }
    }
    return false;
  }

  waves(dt, o, yS, running) {
    const part = this.part;
    if (!part) return;
    const surf = part.surface;
    const pos = surf.geometry.attributes.position;
    const a = pos.array, b = this.sBase;
    const x0 = surf.position.x;
    this.ripples = this.ripples.filter((rp) => (rp.t += dt) < 2.2);
    const amp = Math.min(1, this.vMax / 3);
    const tt = this.t * (0.6 + 2.4 * amp);
    const wakes = this.wheels.filter((w) => w.depth > 0 && w.v > 0.01).map((w) => {
      const g = w.g;
      const half = Math.sqrt(Math.max(0, g.ra * g.ra - (yS - g.pos[1]) ** 2));
      const sgn = Math.sign(w.w);
      return { xOut: g.pos[0] + sgn * half, xIn: g.pos[0] - sgn * half, z: g.pos[2], bz: g.b * 0.6 + 0.01, A: Math.min(0.007, 0.0012 + 0.0011 * w.v) * Math.min(1, w.depth / 0.01 + 0.2), sgn };
    });
    for (let j = 0; j < a.length; j += 3) {
      const x = b[j] + x0, z = b[j + 2];
      let y = 0;
      if (amp > 0) y += amp * (0.0009 * Math.sin(x * 38 + tt * 2.1) * Math.cos(z * 31 - tt * 1.3) + 0.0006 * Math.sin((x + z) * 57 - tt * 3.3));
      for (const w of wakes) {
        const gz = Math.exp(-(((z - w.z) / w.bz) ** 2));
        if (gz < 0.02) continue;
        const dOut = (x - w.xOut) / 0.025, dIn = (x - w.xIn) / 0.03;
        y += w.A * gz * (Math.exp(-dOut * dOut) * (1 + 0.25 * Math.sin(tt * 9 + x * 80)) - 0.7 * Math.exp(-dIn * dIn));
      }
      for (const rp of this.ripples) {
        const d = Math.hypot(x - rp.x, z - rp.z), rad = rp.t * 0.06;
        const e = d - rad;
        if (Math.abs(e) > 0.02) continue;
        y += rp.a * Math.cos(e * 300) * Math.exp(-((e / 0.008) ** 2)) * (1 - rp.t / 2.2);
      }
      a[j + 1] = y;
    }
    pos.needsUpdate = true;
    surf.geometry.computeVertexNormals();
  }
}

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
