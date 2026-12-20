import * as THREE from 'three';
import { V3, mk, cyl, tube, BoltSet } from './prims.js';
import { dipLevel, LUBE_ASSUME } from '../sim/lubrication.js';
import { fanSide as fanSideOf } from './fanParts.js';

/**
 * Oil system of the gear unit: oil bath, level indicators, dipstick, drain, breather / air filter, oil-filling point,
 * oil-level limit switch, heating elements, Pt 100, oil pockets above the bearings.
 *
 * What the equipment is and its colour codes come from FLENDER documents (MD 20.1 2/9, 10/27; BA 5010 §5.3,
 * §5.11–5.13, §7.1.2). Positions, sizes and shapes are ILLUSTRATIVE approximations (no dimension drawing used).
 */
const X = V3(1, 0, 0), Y = V3(0, 1, 0), Zv = V3(0, 0, 1);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Interior of the housing: x/z limits, floor and the ceiling height yTop(x) (stepped upper housing). */
export function cavityOf(hs, bottom) {
  const { L, W, hLow, hHigh, xStep, wall } = hs;
  const hl = hLow - wall, hr = hHigh - wall, dx = Math.abs(hr - hl);
  const xa = xStep - dx / 2, xb = xStep + dx / 2;
  const yTop = (x) => (dx < 1e-4 ? hr : x <= xa ? hl : x >= xb ? hr : hl + (x - xa));
  return { x0: -L / 2 + wall, x1: L / 2 - wall, z0: -(W / 2 - wall), z1: W / 2 - wall, yb: bottom, yTop };
}

/** Cylinder from point a to point b. */
function rod(a, b, r, mat, seg = 16) {
  const d = b.clone().sub(a);
  const m = cyl(r, r, d.length(), mat, { axis: d.clone().normalize(), pos: a.clone().add(b).multiplyScalar(0.5), seg });
  return m;
}

/** Bubble texture for the foam layer. */
let foamTex = null;
function foamTexture() {
  if (foamTex) return foamTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * 256, y = rnd() * 256, r = 1 + rnd() ** 3 * 7;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.5})`; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 0.8; g.stroke();
  }
  foamTex = new THREE.CanvasTexture(c);
  foamTex.wrapS = foamTex.wrapT = THREE.RepeatWrapping;
  return foamTex;
}

/**
 * Oil bath and the oil equipment on the housing walls. Call after the housing (needs anchors.housing,
 * anchors.oil.bottom, anchors.inspection).
 */
export function buildOilSystem(ctx) {
  const { part, anchors, train, cfg, M, L, W, h, wall, size } = ctx;
  const bottom = anchors.oil.bottom;
  const dl = dipLevel(train);
  const level = clamp(dl.level, bottom + 0.04, -0.012);
  const depth = level - bottom;
  const minY = bottom + (depth * LUBE_ASSUME.minMarkPct) / 100;
  const cav = cavityOf(anchors.housing, bottom);
  Object.assign(anchors.oil, { levelY: level, minY, maxY: level, depth, cavity: cav, largest: dl.largest });
  const ft = 0.035 + 0.02 * h; // split flange band height (lower housing), see gearUnit
  const front = W / 2;

  // ---------------------------------------------------------------- oil bath (body + live surface + foam)
  const oil = part('oil', 'oil', { view: ['lube', 'cutaway', 'transparent'] });
  {
    const Lc = cav.x1 - cav.x0 - 0.004, Wc = cav.z1 - cav.z0 - 0.004;
    const bg = new THREE.BoxGeometry(Lc, 1, Wc);
    bg.translate(0, 0.5, 0);
    bg.groups = bg.groups.filter((g, i) => i !== 2); // open top: the surface mesh closes it
    bg.groups.forEach((g) => { g.materialIndex = 0; });
    const body = mk(bg, [M.oil], { cast: false, receive: false });
    body.position.set((cav.x0 + cav.x1) / 2, bottom + 0.001, 0);
    body.scale.y = depth;
    body.renderOrder = 2;
    const nx = Math.max(24, Math.round(Lc / 0.012)), nz = Math.max(10, Math.round(Wc / 0.014));
    const sg = new THREE.PlaneGeometry(Lc, Wc, Math.min(110, nx), Math.min(44, nz));
    sg.rotateX(-Math.PI / 2);
    const surface = mk(sg, M.oilSurface, { cast: false, receive: false });
    surface.position.set((cav.x0 + cav.x1) / 2, level, 0);
    surface.renderOrder = 3;
    M.foam.alphaMap = foamTexture();
    const foam = mk(new THREE.PlaneGeometry(Lc, Wc), M.foam, { cast: false, receive: false });
    foam.rotation.x = -Math.PI / 2;
    foam.position.set((cav.x0 + cav.x1) / 2, level + 0.002, 0);
    foam.renderOrder = 4;
    foam.visible = false;
    oil.group.add(body, surface, foam);
    Object.assign(oil, { mesh: body, body, surface, foam, base: sg.attributes.position.array.slice() });
    oil.group.visible = false;
  }

  // ---------------------------------------------------------------- service zone on the front wall (−X end)
  // the lubrication view cuts a window into the front wall beside it; the fittings stay on the wall.
  // H units with the shaft fan on the front wall: the air guide cover covers the HSS end → zone at the +X (LSS) end.
  const zoneSx = !ctx.isB && fanSideOf(cfg, false) === 1 ? 1 : -1;
  const mx = (x) => (zoneSx < 0 ? x : -x);
  const zoneW = clamp(0.085 + 0.09 * W, 0.1, Math.max(0.1, 0.2 * L));
  anchors.oil.window = zoneSx < 0 ? [-L / 2 + wall + zoneW, L / 2 - wall - 0.002] : [-L / 2 + wall + 0.002, L / 2 - wall - zoneW];
  anchors.oil.windowX0 = anchors.oil.window[0];
  anchors.oil.zoneSx = zoneSx;
  let colA = -L / 2 + wall + zoneW * 0.3;
  let colB = -L / 2 + wall + zoneW * 0.72;
  // foot gussets (gearUnit, symmetric about x = 0): keep the drain clear of the first one
  const footR = 0.012 + 0.01 * W;
  const gx0 = -L * 0.44 + footR * 2.6;
  const rD = 0.011 + 0.007 * W;
  if (Math.abs(colA - gx0) < rD * 2 + 0.02) colA = Math.max(cav.x0 + rD + 0.006, gx0 - rD * 2 - 0.02);
  colA = mx(colA);
  colB = mx(colB);

  // dipstick — standard on FLENDER H/B units (MD 20.1 10/27); oil level measurement colour code red (MD 20.1 2/9)
  const dip = part('dipstick', 'dipstick', { explode: V3(0, 0.1, 0.22) });
  {
    const yE = Math.max(level + 0.025, -ft - 0.022);
    const yTip = minY - 0.014;
    const zAvail = 0.42 * (W - 2 * wall);
    const th = Math.max(Math.PI / 4, Math.atan2(yE - yTip, zAvail));
    const dirIn = V3(0, -Math.sin(th), -Math.cos(th));
    const up = dirIn.clone().negate();
    const E = V3(colA, yE, front);
    const pad = cyl(0.02, 0.02, 0.012, M.housing, { axis: dirIn, pos: E.clone().addScaledVector(up, 0.002) });
    dip.group.add(pad);
    const tubeOut = E.clone().addScaledVector(up, 0.03);
    const inner = E.clone().addScaledVector(dirIn, wall / Math.cos(th) + 0.004);
    dip.group.add(rod(inner, tubeOut, 0.0085, M.fitZinc, 18));
    dip.group.add(cyl(0.0125, 0.0125, 0.012, M.codeRed, { axis: up, pos: tubeOut.clone().addScaledVector(up, 0.006) }));
    const knob = tubeOut.clone().addScaledVector(up, 0.016);
    dip.group.add(cyl(0.0095, 0.011, 0.012, M.fitBlack, { axis: up, pos: knob, seg: 12 }));
    // T-handle across the knob
    const tdir = V3(1, 0, 0);
    dip.group.add(cyl(0.004, 0.004, 0.034, M.fitBlack, { axis: tdir, pos: knob.clone().addScaledVector(up, 0.008) }));
    // rod inside the housing down to just below the MIN mark
    const s = (yE - yTip) / Math.sin(th);
    const tip = E.clone().addScaledVector(dirIn, s);
    dip.group.add(rod(inner, tip, 0.0035, M.fitZinc, 10));
    // MIN / MAX grooves
    const at = (y) => E.clone().addScaledVector(dirIn, (yE - y) / Math.sin(th));
    for (const y of [minY, level]) dip.group.add(cyl(0.0052, 0.0052, 0.003, M.fitBlack, { axis: up, pos: at(y), seg: 12 }));
    // oil film on the rod: up to the current oil level (updated by the oil visual)
    const wg = new THREE.CylinderGeometry(0.0046, 0.0046, 1, 10);
    wg.translate(0, 0.5, 0);
    const wet = mk(wg, M.oilFilm, { cast: false, receive: false });
    wet.quaternion.setFromUnitVectors(Y, up);
    wet.position.copy(tip);
    wet.scale.y = (level - yTip) / Math.sin(th);
    dip.group.add(wet);
    dip.dipInfo = { tip, sin: Math.sin(th), yTip, wet };
    anchors.oil.dipstick = tubeOut.clone().addScaledVector(up, 0.02);
  }

  // level indicator: oil sight glass (BA 5010 §5.3) or FSA / FSA-T oil level indicator (MD 20.1 10/27, option)
  const gaugeKind = cfg.levelGauge || 'sightGlass';
  if (gaugeKind !== 'none') {
    const g = part('levelGauge', gaugeKind.startsWith('FSA') ? 'levelFSA' : 'sightGlass', { explode: V3(0, 0, 0.2) });
    if (gaugeKind === 'sightGlass') {
      const r = 0.015 + 0.01 * W;
      const c = V3(colB, level, front);
      g.group.add(cyl(r * 1.75, r * 1.75, 0.012, M.housing, { pos: c.clone().setZ(front + 0.005) }));
      const z0 = front + 0.011;
      g.group.add(tube(r * 0.98, r * 1.38, 0.008, M.fitZinc, { pos: c.clone().setZ(z0 + 0.004), seg: 40 }));
      g.group.add(tube(r * 1.4, r * 1.62, 0.004, M.codeRed, { pos: c.clone().setZ(z0 + 0.002), seg: 40 }));
      const back = mk(new THREE.CircleGeometry(r, 36), M.gaugeBack, { cast: false });
      back.position.copy(c).setZ(z0 + 0.0005);
      const fg = new THREE.CircleGeometry(r * 0.97, 48);
      const fill = mk(fg, M.oilFill, { cast: false });
      fill.position.copy(c).setZ(z0 + 0.0011);
      const mark = mk(new THREE.BoxGeometry(r * 2.1, 0.0014, 0.0008), M.fitBlack, { cast: false });
      mark.position.copy(c).setZ(z0 + 0.0016);
      const glass = cyl(r, r, 0.003, M.glass, { pos: c.clone().setZ(z0 + 0.0035) });
      g.group.add(back, fill, mark, glass);
      const bolts = new BoltSet(M.fitBlack, 0.0032);
      for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; bolts.add(V3(c.x + Math.cos(a) * r * 1.2, c.y + Math.sin(a) * r * 1.2, z0 + 0.008), Zv); }
      g.group.add(bolts.build());
      g.gauge = { kind: 'sight', fill, base: fg.attributes.position.array.slice(), cy: level, r: r * 0.97 };
      anchors.oil.sight = c.clone().setZ(z0 + 0.006);
    } else {
      const Lf = (+gaugeKind.replace(/\D/g, '') || 127) / 1000;
      let yT = Math.min(-ft - 0.018, level + 0.42 * Lf);
      let yB = yT - Lf;
      if (yB < bottom + 0.01) { yB = bottom + 0.01; yT = yB + Lf; }
      const fits = yT <= -ft - 0.008;
      const zt = front + 0.032;
      for (const y of [yB, yT]) {
        g.group.add(cyl(0.012, 0.012, 0.01, M.housing, { pos: V3(colB, y, front + 0.004) }));
        g.group.add(cyl(0.0085, 0.0085, 0.02, M.fitZinc, { pos: V3(colB, y, front + 0.017), seg: 6 }));
        const blk = mk(new THREE.BoxGeometry(0.026, 0.02, 0.022), M.fitBlack);
        blk.position.set(colB, y, zt);
        g.group.add(blk);
      }
      // aluminium frame with white scale and red MIN / MAX marks, glass tube, oil column
      const frame = mk(new THREE.BoxGeometry(0.024, Lf - 0.02, 0.004), M.fitZinc);
      frame.position.set(colB, (yB + yT) / 2, zt - 0.009);
      const scale = mk(new THREE.PlaneGeometry(0.016, Lf - 0.024), M.gaugeBack, { cast: false });
      scale.position.set(colB, (yB + yT) / 2, zt - 0.0069);
      g.group.add(frame, scale);
      for (const y of [minY, level]) {
        const mk1 = mk(new THREE.BoxGeometry(0.02, 0.0022, 0.001), M.codeRed, { cast: false });
        mk1.position.set(colB, y, zt - 0.0063);
        g.group.add(mk1);
      }
      g.group.add(cyl(0.0068, 0.0068, Lf - 0.02, M.glass, { axis: Y, pos: V3(colB, (yB + yT) / 2, zt) }));
      const cg = new THREE.CylinderGeometry(0.0056, 0.0056, 1, 14);
      cg.translate(0, 0.5, 0);
      const col = mk(cg, M.oilFill, { cast: false });
      col.position.set(colB, yB + 0.01, zt);
      g.group.add(col);
      let dial = null;
      if (gaugeKind.startsWith('FSAT')) {
        // integrated dial thermometer at the top connection
        const dc = V3(colB, yT + 0.03, zt);
        g.group.add(cyl(0.004, 0.004, 0.03, M.fitZinc, { axis: Y, pos: V3(colB, yT + 0.012, zt) }));
        g.group.add(tube(0.018, 0.022, 0.012, M.fitZinc, { pos: dc }));
        const face = mk(new THREE.CircleGeometry(0.018, 32), M.gaugeBack, { cast: false });
        face.position.copy(dc).setZ(zt + 0.004);
        const needle = new THREE.Group();
        const nd = mk(new THREE.BoxGeometry(0.0015, 0.015, 0.0008), M.codeRed, { cast: false });
        nd.position.y = 0.0065;
        needle.add(nd);
        needle.position.copy(dc).setZ(zt + 0.0048);
        g.group.add(face, needle);
        dial = needle;
        anchors.oil.dial = dc;
      }
      g.gauge = { kind: 'fsa', col, y0: yB + 0.01, y1: yT - 0.01, dial, fits, len: Lf };
      anchors.oil.sight = V3(colB, (yB + yT) / 2, zt + 0.01);
    }
  }

  // oil drain: screw plug with permanent magnet (standard) or drain valve (option) — MD 20.1 10/27; colour code white
  const drn = part('drain', cfg.drain === 'valve' ? 'drainValve' : 'drain', { explode: V3(0, -0.04, 0.2) });
  {
    const c = V3(colA, bottom + rD * 1.05, front);
    drn.group.add(cyl(rD * 1.7, rD * 1.7, 0.01, M.housing, { pos: c.clone().setZ(front + 0.004) }));
    drn.group.add(tube(rD * 1.72, rD * 2.05, 0.003, M.codeWhite, { pos: c.clone().setZ(front + 0.0075), seg: 32 }));
    // permanent magnet of the screw plug, reaching into the sump
    drn.group.add(cyl(rD * 0.45, rD * 0.45, wall * 0.5 + 0.012, M.fitBlack, { pos: c.clone().setZ(front - wall - 0.006 + wall * 0.25), seg: 14 }));
    if (cfg.drain === 'valve') {
      drn.group.add(cyl(rD * 0.75, rD * 0.75, 0.02, M.fitZinc, { pos: c.clone().setZ(front + 0.019), seg: 6 }));
      const body = mk(new THREE.BoxGeometry(rD * 2.6, rD * 2.4, 0.03), M.brass);
      body.position.copy(c).setZ(front + 0.044);
      drn.group.add(body);
      const lever = mk(new THREE.BoxGeometry(0.07, 0.006, 0.012), M.codeRed);
      lever.position.set(c.x + 0.03, c.y + rD * 1.2 + 0.004, front + 0.044);
      drn.group.add(lever);
      // outlet with hook-type quick coupling (DIN 3489, option) and protective cap
      drn.group.add(cyl(rD * 0.6, rD * 0.6, 0.025, M.brass, { pos: c.clone().setZ(front + 0.072), seg: 16 }));
      drn.group.add(cyl(rD * 0.85, rD * 0.85, 0.012, M.fitBlack, { pos: c.clone().setZ(front + 0.09), seg: 16 }));
    } else {
      drn.group.add(tube(rD * 0.9, rD * 1.3, 0.003, M.fitSeal, { pos: c.clone().setZ(front + 0.0105), seg: 24 }));
      drn.group.add(cyl(rD, rD, 0.014, M.fitZinc, { pos: c.clone().setZ(front + 0.019), seg: 6 }));
    }
    anchors.oil.drain = c.clone().setZ(front + 0.02);
  }

  // ---------------------------------------------------------------- top: breather / air filter, oil filling point
  const brt = part('breather', cfg.breather === 'wet3' ? 'breatherWet' : cfg.breather === 'mann40' ? 'breatherMann' : 'breather', { explode: V3(0, 0.5 + ctx.hHigh * 2.2, 0) });
  {
    const p = anchors.inspection.clone();
    const r = 0.02 + 0.012 * W;
    const base = p.clone().add(V3(r * 1.6, 0, 0));
    brt.group.add(tube(r * 0.55, r * 0.95, 0.004, M.codeYellowT, { axis: Y, pos: base.clone().add(V3(0, 0.002, 0)), seg: 28 }));
    brt.group.add(cyl(r * 0.36, r * 0.36, 0.03, M.zinc, { axis: Y, pos: base.clone().add(V3(0, 0.015, 0)), seg: 6 }));
    if (cfg.breather === 'wet3') {
      // wet air filter (desiccant cartridge, 3 µm): clear housing with drying agent, black caps
      const hh = r * 3.2;
      brt.group.add(cyl(r * 1.15, r * 1.15, 0.012, M.blackSteel, { axis: Y, pos: base.clone().add(V3(0, 0.036, 0)) }));
      brt.group.add(cyl(r * 1.05, r * 1.05, hh, M.glass, { axis: Y, pos: base.clone().add(V3(0, 0.042 + hh / 2, 0)) }));
      brt.group.add(cyl(r * 0.92, r * 0.92, hh * 0.86, M.desiccant, { axis: Y, pos: base.clone().add(V3(0, 0.042 + hh / 2, 0)) }));
      brt.group.add(cyl(r * 1.15, r * 1.1, 0.014, M.blackSteel, { axis: Y, pos: base.clone().add(V3(0, 0.049 + hh, 0)) }));
      anchors.breather = base.clone().add(V3(0, 0.05 + hh, 0));
    } else if (cfg.breather === 'mann40') {
      // MANN air filter 40 µm with filling sieve
      brt.group.add(cyl(r * 1.45, r * 1.45, r * 0.5, M.blackSteel, { axis: Y, pos: base.clone().add(V3(0, 0.03 + r * 0.25, 0)) }));
      brt.group.add(cyl(r * 1.35, r * 1.3, r * 1.4, M.fitBlack, { axis: Y, pos: base.clone().add(V3(0, 0.03 + r * 1.2, 0)), seg: 24 }));
      for (let k = 0; k < 4; k++) brt.group.add(tube(r * 1.36, r * 1.42, 0.003, M.zinc, { axis: Y, pos: base.clone().add(V3(0, 0.03 + r * (0.75 + k * 0.28), 0)), seg: 24 }));
      anchors.breather = base.clone().add(V3(0, 0.03 + r * 2, 0));
    } else {
      // standard air filter (splash water and dust)
      brt.group.add(cyl(r, r * 0.9, r * 1.3, M.blackSteel, { axis: Y, pos: base.clone().add(V3(0, 0.03 + r * 0.6, 0)), seg: 20 }));
      brt.group.add(cyl(r * 0.55, r * 0.55, r * 0.25, M.blackSteel, { axis: Y, pos: base.clone().add(V3(0, 0.03 + r * 1.35, 0)), seg: 20 }));
      anchors.breather = base.clone().add(V3(0, 0.03 + r * 1.4, 0));
    }
  }
  const fill = part('oilFill', 'oilFill', { explode: V3(0, ctx.hHigh * 2.6 + 0.48, 0) });
  {
    // oil filling point: through the inspection cover (BA 5010 §7.1.2), colour code yellow
    const p = anchors.inspection.clone().add(V3(-0.04 - 0.05 * W, 0.0, W * 0.2));
    fill.group.add(cyl(0.013, 0.013, 0.003, M.codeYellowT, { axis: Y, pos: p.clone().add(V3(0, 0.0015, 0)), seg: 3 }));
    anchors.oil.fill = p.clone().add(V3(0, 0.004, 0));
  }

  // ---------------------------------------------------------------- oil-level limit switch (option, BA 5010 §5.13)
  if (cfg.levelSwitch) {
    const ls = part('levelSwitch', 'levelSwitch', { explode: V3(0.25, 0, 0) });
    const zS = cav.z0 * 0.72;
    const xo = L / 2;
    ls.group.add(cyl(0.024, 0.024, 0.01, M.housing, { axis: X, pos: V3(xo + 0.004, minY, zS) }));
    ls.group.add(cyl(0.02, 0.02, 0.05, M.fitBlack, { axis: X, pos: V3(xo + 0.034, minY, zS), seg: 20 }));
    ls.group.add(cyl(0.007, 0.007, 0.02, M.fitZinc, { axis: Y, pos: V3(xo + 0.04, minY + 0.028, zS), seg: 6 }));
    ls.group.add(cyl(0.004, 0.004, wall + 0.03, M.fitZinc, { axis: X, pos: V3(cav.x1 - 0.012, minY, zS) }));
    const float = cyl(0.011, 0.011, 0.024, M.fitZinc, { axis: Y, pos: V3(cav.x1 - 0.032, minY, zS), seg: 18 });
    ls.group.add(float);
    ls.float = float;
    anchors.oil.levelSwitch = V3(xo + 0.06, minY, zS);
  }

  // ---------------------------------------------------------------- heating elements in protective tubes (BA 5010 §5.11)
  if (cfg.heater) {
    const hp = part('heater', 'heater', { explode: V3(-0.4, 0, 0) });
    const n = size >= 13 ? 2 : 1; // BA 5010 Fig. 32: one element up to size 12, several from size 13
    const lenH = Math.min(0.42 * (cav.x1 - cav.x0), 0.5);
    const y = bottom + 0.028;
    const els = [];
    for (let k = 0; k < n; k++) {
      const z = cav.z0 * (n === 1 ? 0.5 : 0.62 - 0.36 * k);
      const el = cyl(0.0095, 0.0095, lenH, M.heaterGlow, { axis: X, pos: V3(cav.x0 + lenH / 2, y, z), seg: 16 });
      hp.group.add(el);
      hp.group.add(cyl(0.012, 0.012, wall + 0.02, M.fitZinc, { axis: X, pos: V3(-L / 2 + wall / 2, y, z) }));
      const tb = mk(new THREE.BoxGeometry(0.05, 0.06, 0.06), M.fitBlack);
      tb.position.set(-L / 2 - 0.028, y + 0.01, z);
      hp.group.add(tb);
      els.push(el);
    }
    // temperature monitor of the heating (switches it on/off; BA 5010 §5.11)
    hp.group.add(cyl(0.01, 0.01, 0.035, M.sensor, { axis: Y, pos: V3(-L / 2 - 0.028, y + 0.058, cav.z0 * 0.5) }));
    hp.elements = els;
    anchors.heater = V3(-L / 2 - 0.05, y + 0.02, cav.z0 * 0.5);
  }

  // ---------------------------------------------------------------- Pt 100 in the oil sump (BA 5010 §5.12)
  if (cfg.condition) {
    const pt = part('pt100', 'pt100', { explode: V3(-0.3, 0, 0) });
    const y = Math.max(bottom + 0.06, level - 0.045), z = cav.z0 * 0.25;
    pt.group.add(rod(V3(-L / 2 - 0.005, y, z), V3(cav.x0 + 0.04, y, z), 0.006, M.fitZinc, 12));
    pt.group.add(cyl(0.011, 0.011, 0.02, M.fitZinc, { axis: X, pos: V3(-L / 2 - 0.01, y, z), seg: 6 }));
    pt.group.add(cyl(0.019, 0.019, 0.026, M.fitBlack, { axis: X, pos: V3(-L / 2 - 0.033, y, z), seg: 20 }));
    pt.group.add(cyl(0.02, 0.02, 0.006, M.zinc, { axis: X, pos: V3(-L / 2 - 0.049, y, z), seg: 20 }));
    anchors.pt100 = V3(-L / 2 - 0.05, y, z);
  }
}

/**
 * Oil collecting pockets cast into the housing walls above the bearings ("fill the oil pockets above the bearings
 * and, with bevel-gear units, at the input shaft on the inside" — BA 5010 §7.1.2). Shapes illustrative.
 */
export function buildOilPockets(ctx) {
  const { part, anchors, train, M, W, parts } = ctx;
  const cav = anchors.oil.cavity;
  // back wall / end wall pockets and front wall pockets in separate parts (the lubrication view removes the front wall)
  const pkB = part('oilPockets', 'oilPocket', { explode: parts.housingUpper.explode.clone() });
  const pkF = part('oilPocketsF', 'oilPocket', { explode: parts.housingUpper.explode.clone() });
  let pk = pkB;
  anchors.pockets = [];
  const t = 0.004, ht = 0.016 + 0.01 * W;
  const gearsZ = train.gears.filter((g) => g.kind === 'helical' || g.role === 'wheel');
  const bevPin = train.gears.find((g) => g.kind === 'bevel' && g.role === 'pinion');
  const addFill = (w, d, pos) => {
    const g = new THREE.BoxGeometry(w, 1, d);
    g.translate(0, 0.5, 0);
    const m = mk(g, M.oilFill, { cast: false, receive: false });
    m.position.copy(pos);
    m.scale.y = 0.001;
    pk.group.add(m);
    return m;
  };
  for (const b of anchors.bearings) {
    if (b.side === 0) continue;
    const side = b.side;
    pk = side > 0 ? pkF : pkB;
    const zW = side * cav.z1;
    const x = b.pos.x;
    // keep clear of the neighbouring pockets
    let lx = b.r * 2.3;
    for (const o of anchors.bearings) if (o !== b && o.side === side) lx = Math.min(lx, Math.abs(o.pos.x - x) * 0.9 - 0.01);
    lx = Math.max(0.03, lx);
    const y0 = b.r + 0.01;
    // depth limited by the gear faces next to the wall
    let gap = 0.034;
    for (const g of gearsZ) {
      const dx = Math.max(0, Math.abs(g.pos[0] - x) - lx / 2), dy = Math.max(0, Math.max(y0 - g.pos[1], g.pos[1] - (y0 + ht)), 0);
      if (Math.hypot(dx, dy) > g.ra + 0.004) continue;
      const half = g.kind === 'bevel' ? g.b * 0.8 : g.b / 2;
      gap = Math.min(gap, side * (zW - (g.pos[2] + side * half)));
    }
    const pd = clamp(gap - 0.005, 0, 0.032);
    const p = { x, y: y0, top: y0 + ht, side, zW, lx, pd, wall: 'z', bearing: V3(x, b.r * 0.9, b.pos.z), fill: null };
    if (pd >= 0.008) {
      const zc = zW - side * pd / 2;
      const floor = mk(new THREE.BoxGeometry(lx, t, pd), M.pocket);
      floor.position.set(x, y0 + t / 2, zc);
      const lip = mk(new THREE.BoxGeometry(lx, ht, t), M.pocket);
      lip.position.set(x, y0 + ht / 2, zW - side * (pd - t / 2));
      pk.group.add(floor, lip);
      for (const sx of [-1, 1]) {
        const e = mk(new THREE.BoxGeometry(t, ht, pd), M.pocket);
        e.position.set(x + sx * (lx / 2 - t / 2), y0 + ht / 2, zc);
        pk.group.add(e);
      }
      p.fill = addFill(lx - 2 * t - 0.002, pd - t - 0.002, V3(x, y0 + t, zc - side * (t / 2)));
      p.fillH = ht - t - 0.002;
    } else p.pd = 0;
    // feed bore from the pocket floor to the bearing seat
    pk.group.add(tube(0.0035, 0.0055, y0 - b.r * 0.92, M.pocket, { axis: Y, pos: V3(x, (y0 + b.r * 0.92) / 2, zW - side * 0.0065), seg: 12 }));
    anchors.pockets.push(p);
  }
  // bevel-helical units: pocket at the input shaft on the inside of the end wall
  pk = pkB;
  if (bevPin) {
    const b = anchors.bearings.find((q) => q.side === 0);
    if (b) {
      const lz = b.r * 2.3, y0 = b.r + 0.012;
      const s0 = train.stagesOut[0];
      const xHeel = s0.apex[0] - s0.Re * Math.cos(s0.delta1);
      let gap = Math.min(0.034, xHeel - 0.01 - cav.x0);
      for (const g of gearsZ) {
        if (Math.abs(g.pos[2]) - g.b > lz / 2) continue;
        const dy = Math.max(0, y0 - g.pos[1]);
        if (dy > g.ra) continue;
        gap = Math.min(gap, g.pos[0] - Math.sqrt(Math.max(0, g.ra * g.ra - dy * dy)) - cav.x0);
      }
      const pd = clamp(gap - 0.006, 0, 0.032);
      const p = { x: cav.x0, y: y0, top: y0 + ht, side: 0, zW: 0, lz, pd, wall: 'x', bearing: V3(cav.x0 + 0.01, b.r * 0.9, 0), fill: null };
      if (pd >= 0.008) {
        const xc = cav.x0 + pd / 2;
        const floor = mk(new THREE.BoxGeometry(pd, t, lz), M.pocket);
        floor.position.set(xc, y0 + t / 2, 0);
        const lip = mk(new THREE.BoxGeometry(t, ht, lz), M.pocket);
        lip.position.set(cav.x0 + pd - t / 2, y0 + ht / 2, 0);
        pk.group.add(floor, lip);
        for (const sz of [-1, 1]) {
          const e = mk(new THREE.BoxGeometry(pd, ht, t), M.pocket);
          e.position.set(xc, y0 + ht / 2, sz * (lz / 2 - t / 2));
          pk.group.add(e);
        }
        p.fill = addFill(pd - t - 0.002, lz - 2 * t - 0.002, V3(xc - t / 2, y0 + t, 0));
        p.fillH = ht - t - 0.002;
      } else p.pd = 0;
      anchors.pockets.push(p);
    }
  }
}
