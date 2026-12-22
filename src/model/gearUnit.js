import * as THREE from 'three';
import { helicalGearGeometry, bevelGearGeometry, bevelBodyGeometry, wheelWebGeometry } from './gearGeometry.js';
import { ratioFromShaft } from '../sim/geartrain.js';

/**
 * Builds the complete 3-D gear unit from a synthesised gear train and the configuration.
 * Units: metres, gear-unit local frame (X along housing length, Y up, Z across width, origin on the shaft
 * centre line at mid length / mid width; the foot base is at y = −h).
 *
 * Main dimensions a, b, H, h, d2, l2 and G2 come from the MD 20.1 dimension tables (catalogue data).
 * Everything else — wall thickness, ribs, boss and cover sizes, bearing sizes, intermediate shaft diameters,
 * accessory shapes — is an ILLUSTRATIVE APPROXIMATION and is labelled as such in the UI.
 */

import { V3, mk, cyl, tube, BoltSet } from './prims.js';
import { buildOilSystem, buildOilPockets } from './lubeParts.js';
import { fanSide as fanSideOf, fanDims } from './fanParts.js';

const Z = V3(0, 0, 1);

/** Remove triangles lying in the plane y = y0 (opens the split joint of a half-shell). */
function openAtY(geo, y0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position.array;
  const keep = [];
  for (let i = 0; i < p.length; i += 9) {
    if (Math.abs(p[i + 1] - y0) < 1e-5 && Math.abs(p[i + 4] - y0) < 1e-5 && Math.abs(p[i + 7] - y0) < 1e-5) continue;
    keep.push(i / 3);
  }
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name];
    const arr = new Float32Array(keep.length * 3 * a.itemSize);
    keep.forEach((v, k) => { for (let t = 0; t < 3; t++) for (let c = 0; c < a.itemSize; c++) arr[(k * 3 + t) * a.itemSize + c] = a.array[(v + t) * a.itemSize + c]; });
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  return out;
}

function roundedRectPath(path, x0, y0, x1, y1, r, rTop = r) {
  path.moveTo(x0 + r, y0);
  path.lineTo(x1 - r, y0);
  path.quadraticCurveTo(x1, y0, x1, y0 + r);
  path.lineTo(x1, y1 - rTop);
  path.quadraticCurveTo(x1, y1, x1 - rTop, y1);
  path.lineTo(x0 + rTop, y1);
  path.quadraticCurveTo(x0, y1, x0, y1 - rTop);
  path.lineTo(x0, y0 + r);
  path.quadraticCurveTo(x0, y0, x0 + r, y0);
}

/** Upper housing outline (XY): steps from a low to a high section with a 45° transition; rounded top corners. */
function upperShape(x0, x1, hLeft, hRight, xStep, r, inset = 0) {
  const s = new THREE.Shape();
  const a = x0 + inset, b = x1 - inset, hl = hLeft - inset, hr = hRight - inset;
  s.moveTo(a, 0);
  s.lineTo(b, 0);
  s.lineTo(b, hr - r);
  s.quadraticCurveTo(b, hr, b - r, hr);
  if (Math.abs(hr - hl) > 1e-4) {
    const dx = Math.abs(hr - hl);
    const xs = hr > hl ? xStep + dx / 2 : xStep - dx / 2;
    const xe = hr > hl ? xStep - dx / 2 : xStep + dx / 2;
    s.lineTo(Math.max(a + r * 2, Math.min(b - r * 2, xs)), hr);
    s.lineTo(Math.max(a + r * 2, Math.min(b - r * 2, xe)), hl);
  }
  s.lineTo(a + r, hl);
  s.quadraticCurveTo(a, hl, a, hl - r);
  s.lineTo(a, 0);
  return s;
}

/**
 * Half of an octagonal bearing pad (flat top/bottom/sides, circumradius R) with a round bore rIn,
 * above (upper) or below y = 0, extruded along Z and centred on z = 0. FLENDER H/B housings use
 * octagonal pads around the bearing bores (catalogue photos, MD 20.1).
 */
function halfOctPad(rIn, R, len, upper) {
  const a = R * Math.cos(Math.PI / 8), t = R * Math.sin(Math.PI / 8), sg = upper ? 1 : -1;
  const sh = new THREE.Shape();
  sh.moveTo(a, 0); sh.lineTo(a, sg * t); sh.lineTo(t, sg * a); sh.lineTo(-t, sg * a); sh.lineTo(-a, sg * t); sh.lineTo(-a, 0); sh.lineTo(-rIn, 0);
  sh.absarc(0, 0, rIn, Math.PI, upper ? 0 : 2 * Math.PI, upper);
  sh.lineTo(a, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false, curveSegments: 20 });
  g.translate(0, 0, -len / 2);
  g.computeVertexNormals();
  return g;
}

export function buildGearUnit(M, train, cfg) {
  const root = new THREE.Group();
  root.name = 'gearUnit';
  const env = train.env;
  const L = env.L, W = env.W, h = env.h, Htot = env.H;
  const wall = env.wall;
  const isB = train.family === 'B';
  const nSh = train.shafts.length;
  const lss = cfg.lssData || { d2: 140, l2: 250, G2: 235 };
  const d2 = lss.d2 / 1000, l2 = lss.l2 / 1000, G2 = Math.max(W / 2 + 0.04, lss.G2 / 1000);
  const parts = {};
  const rotors = []; // { pivot, shaft, axis, q0 }
  const anchors = { shaftEnds: [], bearings: [], meshes: [], oil: {}, flow: {} };

  function part(id, kind, opts = {}) {
    const g = new THREE.Group();
    g.name = id;
    root.add(g);
    parts[id] = { id, kind, group: g, explode: opts.explode || V3(), label: opts.label, data: opts.data || {}, basePos: V3(), cuttable: !!opts.cuttable, view: opts.view };
    g.userData.partId = id;
    return parts[id];
  }
  const tag = (obj, id) => { obj.traverse((o) => { o.userData.partId = id; }); return obj; };

  // ------------------------------------------------------------------ shaft sizing (approximate)
  const shaftD = train.shafts.map((sh, i) => {
    const iTo = ratioFromShaft(train, i);
    let d = d2 * Math.pow(iTo, -1 / 3);
    return Math.max(0.025, d);
  });
  const journal = shaftD.map((d) => d * 1.12);
  const brg = journal.map((d) => ({ bore: d, od: d * 1.8 + 0.012, w: d * 0.42 + 0.01 }));
  const bossR = brg.map((b) => b.od / 2 * 1.32 + 0.012);

  // ------------------------------------------------------------------ housing outline
  const c = 0.025 + 0.015 * L;
  let needed = (x) => 0;
  const gearsXY = train.gears.map((g) => {
    if (g.kind === 'bevel' && g.role === 'pinion') {
      const s = train.stagesOut[0];
      return { type: 'bar', x0: s.apex[0] - s.Re * Math.cos(s.delta1) - 0.02, x1: s.apex[0] - (s.Re - s.b) * Math.cos(s.delta1) + 0.01, r: g.ra };
    }
    return { type: 'circ', x: g.pos[0], r: g.ra };
  });
  needed = (x) => {
    let m = 0;
    for (const g of gearsXY) {
      if (g.type === 'circ') { const R = g.r + c; const dx = x - g.x; if (Math.abs(dx) < R) m = Math.max(m, Math.sqrt(R * R - dx * dx)); }
      else if (x >= g.x0 - c && x <= g.x1 + c) m = Math.max(m, g.r + c);
    }
    train.shafts.forEach((sh, i) => { if (sh.axis[2] !== 0 && Math.abs(x - sh.pos[0]) < bossR[i]) m = Math.max(m, bossR[i] + 0.012); });
    return m;
  };
  const hHigh = Math.max((Htot - h) * 0.96, needed(train.shafts[nSh - 1].pos[0]) + 0.01);
  // flat housing top over the full length (no stepped upper housing); xStep only places the inspection cover
  const hLow = hHigh;
  const xStep = -L / 2 + 0.45 * L;
  anchors.housing = { L, W, h, hLow, hHigh, xStep, wall };

  /** Rib below bearing seat i on wall sz? Not where the shaft fan, or the oil fittings of the front wall, need the space. */
  const fanSd = fanSideOf(cfg, isB);
  const ribAtSeat = (i, sz) => {
    if (train.shafts[i].axis[2] === 0) return false;
    if (i === 0 && fanSd != null) return false;
    return sz < 0 || i === nSh - 1 || (i > 0 && nSh > 3);
  };

  // ------------------------------------------------------------------ lower housing
  const monoblock = !!cfg.monoblock;
  const lower = part('housingLower', monoblock ? 'housingMono' : 'housingLower', { explode: V3(0, 0, 0), cuttable: true });
  const bs = 0.012, bt = 0.012;
  {
    const s = new THREE.Shape();
    roundedRectPath(s, -L / 2 + bs, -h + bs, L / 2 - bs, -bs, 0.03, 0.001);
    let g = new THREE.ExtrudeGeometry(s, { depth: W - 2 * bt, bevelEnabled: true, bevelSize: bs, bevelThickness: bt, bevelSegments: 3, curveSegments: 6 });
    g.translate(0, 0, -(W - 2 * bt) / 2);
    g = openAtY(g, 0);
    g.computeVertexNormals();
    lower.group.add(mk(g, M.housing));
    // cavity
    const si = new THREE.Shape();
    const wb = Math.max(wall * 1.6, 0.03);
    roundedRectPath(si, -L / 2 + wall, -h + wb, L / 2 - wall, 0, 0.02, 0.0005);
    let gi = new THREE.ExtrudeGeometry(si, { depth: W - 2 * wall, bevelEnabled: false, curveSegments: 6 });
    gi.translate(0, 0, -(W - 2 * wall) / 2);
    gi = openAtY(gi, 0);
    gi.computeVertexNormals();
    lower.group.add(mk(gi, M.housingInner, { cast: false }));
    anchors.oil.bottom = -h + wb;
    // split-joint ring
    const ring = new THREE.Shape();
    ring.moveTo(-L / 2, -(W / 2 - bt)); ring.lineTo(L / 2, -(W / 2 - bt)); ring.lineTo(L / 2, W / 2 - bt); ring.lineTo(-L / 2, W / 2 - bt); ring.lineTo(-L / 2, -(W / 2 - bt));
    const hole = new THREE.Path();
    hole.moveTo(-L / 2 + wall, -(W / 2 - wall)); hole.lineTo(-L / 2 + wall, W / 2 - wall); hole.lineTo(L / 2 - wall, W / 2 - wall); hole.lineTo(L / 2 - wall, -(W / 2 - wall)); hole.lineTo(-L / 2 + wall, -(W / 2 - wall));
    ring.holes.push(hole);
    const rg = new THREE.ShapeGeometry(ring);
    rg.rotateX(Math.PI / 2);
    lower.group.add(mk(rg, M.housing, { cast: false }));
    // split flange bands along the long sides (lower half) — divided housings only
    const fl = 0.022 + 0.01 * L, ft = 0.035 + 0.02 * h;
    for (const sz of monoblock ? [] : [-1, 1]) {
      const band = mk(new THREE.BoxGeometry(L - 0.02, ft, fl), M.housing);
      band.position.set(0, -ft / 2, sz * (W / 2 + fl / 2 - 0.002));
      lower.group.add(band);
    }
    // feet along the long sides
    const footT = Math.max(0.03, 0.09 * h), footW = 0.07 + 0.08 * W;
    const footBolts = new BoltSet(M.boltH, 0.012 + 0.01 * W);
    for (const sz of [-1, 1]) {
      const foot = mk(new THREE.BoxGeometry(L * 0.98, footT, footW), M.housing);
      foot.position.set(0, -h + footT / 2, sz * (W / 2 + footW / 2 - 0.01));
      lower.group.add(foot);
      const nb = Math.max(2, Math.round(L / 0.35) + 1);
      for (let i = 0; i < nb; i++) {
        const x = -L * 0.44 + (L * 0.88 * i) / (nb - 1);
        footBolts.add(V3(x, -h + footT, sz * (W / 2 + footW * 0.55)), V3(0, 1, 0));
        // foot ribs
        // triangular foot gusset
        const gs = new THREE.Shape();
        gs.moveTo(0, 0); gs.lineTo(footW * 0.78, 0); gs.lineTo(0, h * 0.22); gs.lineTo(0, 0);
        const gg = new THREE.ExtrudeGeometry(gs, { depth: 0.01 + 0.008 * W, bevelEnabled: false });
        gg.translate(0, 0, -(0.01 + 0.008 * W) / 2);
        const rib = mk(gg, M.housing);
        rib.rotation.y = sz > 0 ? -Math.PI / 2 : Math.PI / 2;
        rib.position.set(x + (footBolts.r * 2.6) * (i === nb - 1 ? -1 : 1), -h + footT - 0.001, sz * (W / 2 - 0.004));
        lower.group.add(rib);
      }
    }
    lower.group.add(footBolts.build());
    anchors.footY = -h;
    anchors.footW = footW;
    // vertical ribs on the long side walls (between bosses)
    const ribT = 0.012 + 0.008 * W;
    for (const sz of [-1, 1]) {
      for (let i = 0; i < nSh - 1; i++) {
        const sa = train.shafts[i], sb = train.shafts[i + 1];
        if (sa.axis[2] === 0) continue;
        const x = (sa.pos[0] + sb.pos[0]) / 2;
        const rib = mk(new THREE.BoxGeometry(ribT, h * 0.8, 0.03), M.housing);
        rib.position.set(x, -h * 0.45, sz * (W / 2 + 0.012));
        lower.group.add(rib);
      }
      // ribs that carry the bearing forces from the seats into the feet (the fan cover hides the one at the HSS)
      for (let i = 0; i < nSh; i++) {
        const x = train.shafts[i].pos[0], y1 = -bossR[i] * 0.96, y0 = -h + footT * 0.9;
        if (!ribAtSeat(i, sz) || y1 - y0 < 0.05) continue;
        const web = new THREE.Shape();
        web.moveTo(0, y0); web.lineTo(footW * 0.5, y0); web.lineTo(0.03 + 0.03 * W, y0 + (y1 - y0) * 0.45); web.lineTo(0.03 + 0.03 * W, y1); web.lineTo(0, y1);
        const wg = new THREE.ExtrudeGeometry(web, { depth: ribT, bevelEnabled: false });
        wg.translate(0, 0, -ribT / 2);
        const seat = mk(wg, M.housing);
        seat.rotation.y = sz > 0 ? -Math.PI / 2 : Math.PI / 2;
        seat.position.set(x, 0, sz * (W / 2 - 0.003));
        lower.group.add(seat);
      }
    }
  }

  // ------------------------------------------------------------------ upper housing
  const upper = part('housingUpper', monoblock ? 'housingMonoTop' : 'housingUpper', { explode: V3(0, hHigh * 1.6 + 0.25, 0), cuttable: true });
  {
    const rr = 0.04;
    const sh = upperShape(-L / 2 + bs, L / 2 - bs, hLow - bs, hHigh - bs, xStep, rr);
    let g = new THREE.ExtrudeGeometry(sh, { depth: W - 2 * bt, bevelEnabled: true, bevelSize: bs, bevelThickness: bt, bevelSegments: 3, curveSegments: 6 });
    g.translate(0, 0, -(W - 2 * bt) / 2);
    g = openAtY(g, -bs);
    // the bevelled shape's split edge sits at y = −bs + bs = 0 after expansion; move the open edge down to the joint
    const p = g.attributes.position.array;
    for (let i = 1; i < p.length; i += 3) if (p[i] < 0) p[i] = 0;
    g.computeVertexNormals();
    upper.group.add(mk(g, M.housing));
    const si = upperShape(-L / 2, L / 2, hLow, hHigh, xStep, rr * 0.6, wall);
    let gi = new THREE.ExtrudeGeometry(si, { depth: W - 2 * wall, bevelEnabled: false, curveSegments: 6 });
    gi.translate(0, 0, -(W - 2 * wall) / 2);
    gi = openAtY(gi, 0);
    gi.computeVertexNormals();
    upper.group.add(mk(gi, M.housingInner, { cast: false }));
    const ring = new THREE.Shape();
    ring.moveTo(-L / 2, -(W / 2 - bt)); ring.lineTo(L / 2, -(W / 2 - bt)); ring.lineTo(L / 2, W / 2 - bt); ring.lineTo(-L / 2, W / 2 - bt); ring.lineTo(-L / 2, -(W / 2 - bt));
    const hole = new THREE.Path();
    hole.moveTo(-L / 2 + wall, -(W / 2 - wall)); hole.lineTo(-L / 2 + wall, W / 2 - wall); hole.lineTo(L / 2 - wall, W / 2 - wall); hole.lineTo(L / 2 - wall, -(W / 2 - wall)); hole.lineTo(-L / 2 + wall, -(W / 2 - wall));
    ring.holes.push(hole);
    const rg = new THREE.ShapeGeometry(ring);
    rg.rotateX(-Math.PI / 2);
    upper.group.add(mk(rg, M.housing, { cast: false }));
    const fl = 0.022 + 0.01 * L, ft = 0.035 + 0.02 * h;
    const bolts = new BoltSet(M.boltH, 0.008 + 0.012 * W);
    for (const sz of monoblock ? [] : [-1, 1]) {
      const band = mk(new THREE.BoxGeometry(L - 0.02, ft, fl), M.housing);
      band.position.set(0, ft / 2, sz * (W / 2 + fl / 2 - 0.002));
      upper.group.add(band);
      const nb = Math.max(4, Math.round(L / 0.12));
      for (let i = 0; i < nb; i++) {
        const x = -L / 2 + 0.04 + ((L - 0.08) * i) / (nb - 1);
        if (train.shafts.some((s, k) => s.axis[2] !== 0 && Math.abs(x - s.pos[0]) < bossR[k] + 0.012)) continue;
        bolts.add(V3(x, ft, sz * (W / 2 + fl * 0.55)), V3(0, 1, 0));
      }
    }
    upper.group.add(bolts.build());
    // cast ribs of the upper half: they continue the lower ribs up to the top edge
    {
      const ribT = 0.012 + 0.008 * W, y0 = monoblock ? 0 : ft;
      for (const sz of [-1, 1]) for (let i = 0; i < nSh - 1; i++) {
        const sa = train.shafts[i], sb = train.shafts[i + 1];
        if (sa.axis[2] === 0) continue;
        const rib = mk(new THREE.BoxGeometry(ribT, hHigh - 0.03 - y0, 0.03), M.housing);
        rib.position.set((sa.pos[0] + sb.pos[0]) / 2, y0 + (hHigh - 0.03 - y0) / 2, sz * (W / 2 + 0.012));
        upper.group.add(rib);
      }
    }
    if (monoblock) {
      // undivided housing: close the shell joint with a flush belt (no split line, no flange)
      const bh = bs * 3, e = 0.0006;
      const fr = new THREE.Shape();
      roundedRectPath(fr, -L / 2 - e, -W / 2 - e, L / 2 + e, W / 2 + e, bs, bs);
      const hole = new THREE.Path();
      roundedRectPath(hole, -L / 2 + wall, -W / 2 + wall, L / 2 - wall, W / 2 - wall, 0.002, 0.002);
      fr.holes.push(hole);
      const bg = new THREE.ExtrudeGeometry(fr, { depth: bh, bevelEnabled: false, curveSegments: 4 });
      bg.rotateX(Math.PI / 2);
      bg.translate(0, bh / 2, 0);
      upper.group.add(mk(bg, M.housing));
    }
    // cast lifting lugs at the top corners of the end faces (horizontal tab with a shackle hole)
    {
      const lw = 0.045 + 0.07 * W, lh = 0.05 + 0.07 * W, tt = 0.018 + 0.03 * W;
      const shp = new THREE.Shape();
      shp.moveTo(-0.012, -lh / 2); shp.lineTo(lw - lh / 2, -lh / 2);
      shp.absarc(lw - lh / 2, 0, lh / 2, -Math.PI / 2, Math.PI / 2, false);
      shp.lineTo(-0.012, lh / 2); shp.lineTo(-0.012, -lh / 2);
      const hole = new THREE.Path(); hole.absarc(lw - lh / 2, 0, lh * 0.26, 0, Math.PI * 2, true); shp.holes.push(hole);
      const lg = new THREE.ExtrudeGeometry(shp, { depth: tt, bevelEnabled: true, bevelSize: tt * 0.12, bevelThickness: tt * 0.12, bevelSegments: 2, curveSegments: 18 });
      lg.rotateX(Math.PI / 2); // plate in the XZ plane, thickness downwards
      // lugs under the air guide cover of the shaft fan would be unusable: move them clear of the cover or leave them out
      const fsL = fanSideOf(cfg, isB);
      const eH = Math.sign(train.shafts[0].pos[0]) || -1; // HSS end of H units
      const bsL = cfg.backstop ? (cfg.backstopShaft ?? (isB ? 1 : 0)) : -1;
      const extCover = !isB && fsL != null && bsL === 0 && (cfg.size || 9) <= 12;
      for (const sx of [-1, 1]) {
        const top = sx < 0 ? hLow : hHigh;
        for (const sz of [-1, 1]) {
          let zL = sz * W * 0.3;
          if (fsL != null && isB && sx < 0) continue; // B: the hood covers the whole input end face
          if (fsL != null && !isB && sx === eH) {
            if (extCover) continue;
            if (sz === fsL) {
              const zc = 0.25 * W - lh / 2 - 0.012; // wrap of the cover reaches 0.25·W round the end
              if (zc < 0.02) continue;
              zL = sz * zc;
            }
          }
          const lug = mk(lg, M.housing);
          lug.position.set(sx * (L / 2 - 0.002), top - tt * 0.6, zL);
          lug.rotation.y = sx > 0 ? 0 : Math.PI;
          upper.group.add(lug);
          // web under the tab
          const web = mk(new THREE.BoxGeometry(lw * 0.55, lh * 0.9, tt * 0.8), M.housing);
          web.position.set(sx * (L / 2 + lw * 0.25), top - tt - lh * 0.45, zL);
          upper.group.add(web);
        }
      }
    }
    anchors.lift = [V3(-L / 2, hLow * 0.55, 0), V3(L / 2, hHigh * 0.55, 0)];
  }

  // ------------------------------------------------------------------ inspection cover + breather (top)
  const insp = part('inspection', 'inspection', { explode: V3(0, hHigh * 2.6 + 0.45, 0) });
  {
    // long bolted cover over most of the top (as on the catalogue photos)
    const xc = (xStep + L / 2) / 2;
    const cw = Math.max(0.2, 0.8 * (L / 2 - xStep) - 0.03), cd = W * 0.7, t = 0.012 + 0.01 * W;
    const pad = mk(new THREE.BoxGeometry(cw + 0.024, t * 0.6, cd + 0.024), M.housing); // machined seat
    pad.position.set(xc, hHigh + t * 0.3, 0);
    insp.group.add(pad);
    const plate = mk(new THREE.BoxGeometry(cw, t, cd), M.housing);
    plate.position.set(xc, hHigh + t * 0.6 + t / 2, 0);
    insp.group.add(plate);
    const bolts = new BoltSet(M.boltH, 0.006 + 0.006 * W);
    const nx = Math.max(3, Math.round(cw / 0.1)), nz = Math.max(2, Math.round(cd / 0.12));
    for (let k = 0; k <= nx; k++) for (const v of [-1, 1]) bolts.add(V3(xc - cw * 0.44 + (cw * 0.88 * k) / nx, hHigh + t * 1.6, v * cd * 0.42), V3(0, 1, 0));
    for (let k = 1; k < nz; k++) for (const u of [-1, 1]) bolts.add(V3(xc + u * cw * 0.44, hHigh + t * 1.6, -cd * 0.42 + (cd * 0.84 * k) / nz), V3(0, 1, 0));
    insp.group.add(bolts.build());
    anchors.inspection = V3(xc, hHigh + t * 1.6, 0);
  }
  // ------------------------------------------------------------------ oil bath and oil equipment (lubeParts.js)
  const lubeCtx = { part, anchors, train, cfg, M, L, W, h, hHigh, hLow, wall, isB, size: cfg.size || 9, parts };
  buildOilSystem(lubeCtx);

  // ------------------------------------------------------------------ shafts, gears, bearings, bosses, covers, seals
  const inputSide = cfg.inputSide ?? 1; // +1: HSS extension towards +Z (H units)
  const outputSide = cfg.outputSide ?? -1; // ±1, or 0 for both sides
  const lssHollow = ['H', 'D', 'K'].includes(cfg.lss);
  const bsShaft = cfg.backstop ? (cfg.backstopShaft ?? (isB ? 1 : 0)) : -1;
  let bsSide = cfg.backstopSide ?? (isB ? -(outputSide || -1) : -inputSide);
  const auxShaft = cfg.auxDrive && cfg.auxDrive !== 'none' ? (cfg.auxConn === 'ISS1' ? 1 : 0) : -1;
  let auxSide;
  if (auxShaft >= 0 && train.shafts[auxShaft].axis[2] !== 0 && auxShaft === 0) {
    // H units, HSS: auxiliary drive on the free HSS end, together with the backstop (BA 5010 Fig. 38, right)
    auxSide = cfg.auxSide ?? -inputSide;
    if (bsShaft === 0 && cfg.backstopSide == null) bsSide = auxSide;
  } else if (auxShaft >= 0) {
    // B units: auxiliary drive on the free end of the bevel-wheel shaft, opposite the output; backstop on the
    // output side of the same shaft (MD 20.2 p. 32, designs B and D; BA 5010 Fig. 39)
    auxSide = cfg.auxSide ?? (isB ? -(outputSide || -1) : (auxShaft === bsShaft ? -bsSide : bsSide));
    if (bsShaft === auxShaft && cfg.backstopSide == null) bsSide = -auxSide;
  } else auxSide = 1;
  const fanSide = fanSideOf(cfg, isB); // null: no shaft fan
  anchors.sides = { inputSide, outputSide, bsSide, auxSide, bsShaft, auxShaft };

  const shaftParts = [];
  train.shafts.forEach((sh, i) => {
    const role = sh.role;
    const along = sh.axis[2] !== 0; // axis along Z
    const p = part(`shaft${i}`, role === 'HSS' ? 'shaftHSS' : role === 'LSS' ? 'shaftLSS' : 'shaftISS', {
      explode: along ? V3(0, hHigh * (0.55 + 0.32 * i) + 0.12, 0) : V3(-0.35 - L * 0.2, hHigh * 0.3, 0), label: sh.label,
    });
    shaftParts.push(p);
    const pivot = new THREE.Group();
    pivot.position.set(...sh.pos);
    p.group.add(pivot);
    const axis = V3(...sh.axis);
    rotors.push({ pivot, shaft: i, axis, q0: new THREE.Quaternion() });
    // shaft local frame: axis = local Z after q0 (Z-axis shafts: identity; B HSS: −X)
    const qAxis = new THREE.Quaternion().setFromUnitVectors(Z, axis);
    const body = new THREE.Group();
    body.quaternion.copy(qAxis);
    pivot.add(body);
    p.body = body;
    const d = shaftD[i], dj = journal[i];
    // gears of this shaft constrain the body diameter
    const myGears = train.gears.filter((g) => g.shaft === i);
    const pinion = myGears.find((g) => g.role === 'pinion' && g.kind === 'helical');
    let dBody = dj * 1.15;
    if (pinion) dBody = Math.min(dBody, (pinion.r - 1.25 * (train.stagesOut[pinion.stage].mn / 1000)) * 2 * 0.92);
    dBody = Math.max(dBody, dj * 0.9);
    if (along) {
      const zIn = W / 2 - wall / 2;
      // main body between the bearings
      body.add(cyl(dBody / 2, dBody / 2, W - wall * 2, M.shaftSteel, { pos: V3(0, 0, 0) }));
      // journals into the bosses
      const protB = Math.max(0.03, Math.min(G2 - W / 2 - 0.03, 0.06 + 0.02 * W));
      const bz = Math.min(W / 2 + 0.012, W / 2 + protB - brg[i].w / 2 - 0.004); // bearing centre (inside the boss, behind the cover)
      for (const sz of [-1, 1]) body.add(cyl(dj / 2, dj / 2, (bz - zIn) * 2 + brg[i].w, M.shaftSteel, { pos: V3(0, 0, sz * bz) }));
      anchors.bearings.push({ shaft: i, side: -1, pos: V3(sh.pos[0], 0, -bz), r: brg[i].od / 2 }, { shaft: i, side: 1, pos: V3(sh.pos[0], 0, bz), r: brg[i].od / 2 });
    } else {
      // B-unit HSS along −X: overhung bevel pinion + two tapered roller bearings in a cartridge at the −X end wall
      const s0 = train.stagesOut[0];
      const xHeel = s0.apex[0] - s0.Re * Math.cos(s0.delta1);
      const xOut = -L / 2 - 0.07 - 0.04 * L; // cartridge outer face
      const len = xHeel - xOut;
      // in body-local coords +Z = world −X ; pivot at sh.pos (pinion mean point)
      const zHeelLocal = sh.pos[0] - xHeel; // distance from pivot to heel along −X
      body.add(cyl(dj / 2, dj / 2, len, M.shaftSteel, { pos: V3(0, 0, zHeelLocal + len / 2) }));
      anchors.bearings.push({ shaft: i, side: 0, pos: V3(xHeel - 0.04 - L * 0.04, 0, 0), r: brg[i].od / 2 }, { shaft: i, side: 0, pos: V3(-L / 2 + 0.01, 0, 0), r: brg[i].od / 2 });
    }
  });

  // --- gears
  const gearParts = [];
  for (const g of train.gears) {
    const s = train.stagesOut[g.stage];
    const shp = shaftParts[g.shaft];
    const p = part(`gear_${g.id}`, g.kind === 'bevel' ? (g.role === 'pinion' ? 'bevelPinion' : 'bevelWheel') : g.role === 'pinion' ? 'helicalPinion' : 'helicalWheel', {
      explode: shp.explode.clone(), data: { stage: g.stage, z: g.z, role: g.role },
    });
    gearParts.push(p);
    const pivot = new THREE.Group();
    p.group.add(pivot);
    const mat = g.kind === 'bevel' ? M.bevel : g.role === 'pinion' ? M.gearCase : M.gear;
    if (g.kind === 'helical') {
      const isWheel = g.role === 'wheel';
      const rf = g.r - 1.25 * s.mn / 1000;
      const dSh = shaftD[g.shaft] * 1.15;
      const big = isWheel && rf > dSh * 1.6;
      const hole = Math.min(rf * 0.85, isWheel ? (big ? rf - Math.max(2.5 * s.mn / 1000, rf * 0.14) : dSh / 2) : dSh / 2 * 0.98);
      const geo = helicalGearGeometry({ z: g.z, mn: s.mn / 1000, beta: s.beta, alphaN: s.alphaN, b: g.b, hand: g.hand === 'R' ? 1 : -1, backlash: (s.backlash || 0.2) / 1000, holeRho: hole });
      const mesh = mk(geo, mat);
      pivot.add(mesh);
      if (big) {
        const web = mk(wheelWebGeometry({ rimR: hole + 0.002, hubR: dSh * 0.95, thickness: g.b * 0.32, holes: rf > 0.18 ? 6 : 0 }), mat);
        pivot.add(web);
        const hub = tube(dSh / 2, dSh * 0.95, g.b * 1.05, mat);
        pivot.add(hub);
      }
      pivot.position.set(...g.pos);
      const partner = train.gears.find((q) => q.stage === g.stage && q.id !== g.id);
      const gamma = Math.atan2(partner.pos[1] - g.pos[1], partner.pos[0] - g.pos[0]);
      const phase = isWheel ? gamma + Math.PI / g.z : gamma; // wheel: tooth space faces the pinion tooth
      const q0 = new THREE.Quaternion().setFromAxisAngle(Z, phase);
      rotors.push({ pivot, shaft: g.shaft, axis: Z.clone(), q0 });
      if (!isWheel || g.stage >= 0) {
        // mesh anchor at pitch point
        if (g.role === 'pinion') anchors.meshes.push({ stage: g.stage, pos: V3(g.pos[0] + Math.cos(gamma) * g.r, g.pos[1] + Math.sin(gamma) * g.r, g.pos[2]), kind: 'helical', b: g.b });
      }
    } else {
      const isPin = g.role === 'pinion';
      const z = isPin ? s.z1 : s.z2;
      const delta = isPin ? s.delta1 : s.delta2;
      const hand = isPin ? 1 : -1;
      const geo = bevelGearGeometry({ z, me: s.me / 1000, delta, Re: s.Re, b: s.b, betaM: s.betaM, alphaN: s.alphaN, hand, backlash: (s.backlash || 0.2) / 1000 });
      const mesh = mk(geo, mat);
      const holder = new THREE.Group();
      holder.add(mesh);
      const hubR = (isPin ? journal[0] : shaftD[1] * 1.15) / 2;
      if (!M.bevelBody) { M.bevelBody = M.bevel.clone(); M.bevelBody.side = THREE.DoubleSide; }
      const body = mk(bevelBodyGeometry(geo, { hubR, hubBack: geo.userData.rootHeel[2] + (isPin ? 0.01 : s.b * 0.9), hubFront: isPin ? 0 : s.b * 0.2 }), M.bevelBody);
      holder.add(body);
      pivot.add(holder);
      pivot.position.set(...s.apex);
      // local frame: Z = direction apex→gear body, X = direction from the gear axis to the mean contact point
      const lz = isPin ? V3(-1, 0, 0) : V3(0, 0, -1);
      const lx = isPin ? V3(0, 0, -1) : V3(-1, 0, 0);
      const ly = new THREE.Vector3().crossVectors(lz, lx);
      const basis = new THREE.Matrix4().makeBasis(lx, ly, lz);
      const qB = new THREE.Quaternion().setFromRotationMatrix(basis);
      const q0 = qB.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Z, isPin ? 0 : Math.PI / z));
      rotors.push({ pivot, shaft: g.shaft, axis: V3(...train.shafts[g.shaft].axis), q0 });
      if (isPin) anchors.meshes.push({ stage: 0, pos: V3(s.apex[0] - s.Rm * Math.cos(s.delta1), 0, s.apex[2] - s.Rm * Math.sin(s.delta1)), kind: 'bevel', b: s.b });
    }
  }

  // --- bearings (outer ring, inner ring, instanced rollers, cage)
  const rollerGeo = new THREE.CylinderGeometry(1, 1, 1, 14);
  rollerGeo.rotateX(Math.PI / 2);
  const bearingParts = [];
  anchors.bearings.forEach((b, k) => {
    const i = b.shaft;
    const sh = train.shafts[i];
    const along = sh.axis[2] !== 0;
    const bb = brg[i];
    const p = part(`bearing${i}_${k}`, along ? (sh.role === 'LSS' ? 'bearingSpherical' : isB && i === 1 ? 'bearingTapered' : 'bearingCylindrical') : 'bearingTapered', {
      explode: shaftParts[i].explode.clone().add(along ? V3(0, 0, b.side * (0.18 + 0.12 * W)) : V3(-0.15, 0, 0)), data: { shaft: i },
    });
    bearingParts.push(p);
    const axis = V3(...sh.axis);
    const grp = new THREE.Group();
    grp.position.copy(b.pos);
    grp.quaternion.setFromUnitVectors(Z, axis);
    p.group.add(grp);
    const rIn = bb.bore / 2, rOut = bb.od / 2, w = bb.w;
    const t = (rOut - rIn) * 0.22;
    grp.add(tube(rOut - t, rOut, w, M.bearingRace));
    const inner = new THREE.Group();
    inner.add(tube(rIn, rIn + t, w, M.bearingRace));
    const nR = Math.max(12, Math.round(((rIn + rOut) * Math.PI) / ((rOut - rIn) * 0.62)));
    const rr = (rOut - rIn - 2 * t) * 0.46;
    const rm = (rIn + rOut) / 2;
    const rollers = new THREE.InstancedMesh(rollerGeo, M.roller, nR);
    const mtx = new THREE.Matrix4();
    for (let j = 0; j < nR; j++) {
      const a = (j / nR) * Math.PI * 2;
      mtx.compose(V3(rm * Math.cos(a), rm * Math.sin(a), 0), new THREE.Quaternion(), V3(rr, rr, w * 0.72));
      rollers.setMatrixAt(j, mtx);
    }
    rollers.castShadow = true;
    const cageRot = new THREE.Group();
    cageRot.add(rollers);
    cageRot.add(tube(rm - rr * 0.25, rm + rr * 0.25, w * 0.82, M.cage, { seg: 48 }));
    grp.add(inner, cageRot);
    // inner ring turns with the shaft, cage at ~0.4 of shaft speed (epicyclic roller set)
    rotors.push({ pivot: inner, shaft: i, axis: Z.clone(), q0: new THREE.Quaternion(), local: true });
    rotors.push({ pivot: cageRot, shaft: i, axis: Z.clone(), q0: new THREE.Quaternion(), local: true, factor: 0.4 });
    p.rollers = rollers;
    p.ring = grp;
  });

  // --- oil pockets above the bearings (need the bearing positions)
  buildOilPockets(lubeCtx);

  // --- bosses & covers & seals
  const bossParts = [];
  const sealKind = cfg.seal || 'radial';
  const extSides = (i) => {
    const sh = train.shafts[i];
    const s = new Set();
    if (sh.role === 'HSS' && !isB) { s.add(inputSide); if (fanSide) s.add(fanSide); }
    if (sh.role === 'LSS') { if (lssHollow) { s.add(1); s.add(-1); } else if (outputSide === 0) { s.add(1); s.add(-1); } else s.add(outputSide); }
    if (i === bsShaft) s.add(bsSide);
    if (i === auxShaft && sh.axis[2] !== 0) s.add(auxSide);
    if (cfg.lube === 'shaftPump' && i === 0 && !isB) s.add(-inputSide);
    return s;
  };
  train.shafts.forEach((sh, i) => {
    const along = sh.axis[2] !== 0;
    const R = bossR[i];
    const ext = extSides(i);
    if (along) {
      const prot = Math.max(0.03, Math.min(G2 - W / 2 - 0.03, 0.06 + 0.02 * W));
      for (const sz of [-1, 1]) {
        // bosses (upper/lower halves) — part of the housing castings
        const zc = sz * (W / 2 - wall * 0.7 + (wall * 0.7 + prot) / 2); // starts inside the wall (no z-fighting with the cavity)
        const len = wall * 0.7 + prot;
        const up = mk(halfOctPad(brg[i].od / 2, R, len, true), M.housing);
        const lo = mk(halfOctPad(brg[i].od / 2, R, len, false), M.housing);
        up.position.set(sh.pos[0], 0, zc);
        lo.position.set(sh.pos[0], 0, zc);
        upper.group.add(up);
        lower.group.add(lo);
        // covers
        const through = ext.has(sz);
        const coverId = `cover${i}_${sz > 0 ? 'f' : 'r'}`;
        const cp = part(coverId, through ? 'coverThrough' : 'coverBlind', { explode: V3(0, 0, sz * (0.22 + 0.25 * W)), data: { shaft: i } });
        const ct = 0.012 + 0.012 * W;
        const zCov = sz * (W / 2 + prot + ct / 2);
        const coverR = Math.min(R * 0.9, Math.max(R * 0.86, brg[i].od / 2 + 0.014)); // round cover inside the octagonal pad, covering the bearing bore
        if (through) cp.group.add(tube(journal[i] / 2 * 1.02, coverR, ct, M.housing, { pos: V3(sh.pos[0], 0, zCov) }));
        else cp.group.add(cyl(coverR, coverR, ct, M.housing, { pos: V3(sh.pos[0], 0, zCov) }));
        const bolts = new BoltSet(M.boltH, 0.006 + 0.008 * W);
        const nb = R > 0.12 ? 8 : 6;
        for (let k = 0; k < nb; k++) {
          const a = (k / nb) * Math.PI * 2 + Math.PI / nb;
          bolts.add(V3(sh.pos[0] + Math.cos(a) * coverR * 0.82, Math.sin(a) * coverR * 0.82, sz * (W / 2 + prot + ct)), V3(0, 0, sz));
        }
        cp.group.add(bolts.build());
        bossParts.push(cp);
        if (through) {
          const sp = part(`seal${i}_${sz > 0 ? 'f' : 'r'}`, sealKind === 'taconite' ? 'sealTaconite' : sealKind === 'labyrinth' ? 'sealLabyrinth' : 'sealRadial', { explode: V3(0, 0, sz * (0.3 + 0.3 * W)), data: { shaft: i } });
          const rs = journal[i] / 2;
          const zs = sz * (W / 2 + prot + ct + 0.004);
          sp.group.add(tube(rs * 1.01, rs * 1.28, 0.012, M.sealFKM, { pos: V3(sh.pos[0], 0, zs) }));
          if (sealKind === 'taconite') {
            sp.group.add(tube(rs * 1.02, rs * 1.6, 0.03, M.housing, { pos: V3(sh.pos[0], 0, zs + sz * 0.018) }));
            sp.group.add(cyl(0.005, 0.005, 0.02, M.brass, { axis: V3(0, 1, 0), pos: V3(sh.pos[0], rs * 1.6 + 0.008, zs + sz * 0.018) }));
          } else if (sealKind === 'labyrinth') {
            for (let k = 0; k < 3; k++) sp.group.add(tube(rs * 1.01, rs * 1.38, 0.004, M.steel, { pos: V3(sh.pos[0], 0, zs + sz * (0.006 + k * 0.007)) }));
          }
        }
        anchors.shaftEnds.push({ shaft: i, side: sz, face: V3(sh.pos[0], 0, sz * (W / 2 + prot + ct)), through });
      }
    } else {
      // B-unit pinion cartridge at the −X wall
      const xo = -L / 2 - 0.07 - 0.04 * L;
      const len = (-L / 2 + wall) - xo;
      // axis X: lathe point → (y, −r·sinφ, r·cosφ): φ∈[π,2π] is the upper half
      upper.group.add(tube(brg[i].od / 2, R, len, M.housing, { axis: V3(1, 0, 0), pos: V3(xo + len / 2, 0, 0), phiStart: Math.PI, phiLength: Math.PI }));
      lower.group.add(tube(brg[i].od / 2, R, len, M.housing, { axis: V3(1, 0, 0), pos: V3(xo + len / 2, 0, 0), phiStart: 0, phiLength: Math.PI }));
      const flange = tube(brg[i].od / 2, R * 1.35, 0.02, M.housing, { axis: V3(1, 0, 0), pos: V3(-L / 2 - 0.01, 0, 0) });
      lower.group.add(flange);
      const cp = part('cover0_x', 'coverThrough', { explode: V3(-0.3, 0, 0), data: { shaft: 0 } });
      const ct = 0.016;
      cp.group.add(tube(journal[0] / 2 * 1.02, R, ct, M.housing, { axis: V3(1, 0, 0), pos: V3(xo - ct / 2, 0, 0) }));
      const bolts = new BoltSet(M.boltH, 0.007);
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; bolts.add(V3(xo - ct, Math.cos(a) * R * 0.8, Math.sin(a) * R * 0.8), V3(-1, 0, 0)); }
      cp.group.add(bolts.build());
      const sp = part('seal0_x', sealKind === 'taconite' ? 'sealTaconite' : 'sealRadial', { explode: V3(-0.42, 0, 0), data: { shaft: 0 } });
      sp.group.add(tube(journal[0] / 2 * 1.01, journal[0] / 2 * 1.28, 0.012, M.sealFKM, { axis: V3(1, 0, 0), pos: V3(xo - ct - 0.006, 0, 0) }));
      anchors.shaftEnds.push({ shaft: 0, side: 0, face: V3(xo - ct, 0, 0), through: true });
    }
  });


  // --- shaft extensions (HSS input, LSS output, other ends for backstop/aux/fan)
  const extParts = [];
  anchors.extEnds = {};
  train.shafts.forEach((sh, i) => {
    const along = sh.axis[2] !== 0;
    const ext = along ? extSides(i) : new Set([0]);
    for (const sz of ext) {
      const shaftEnd = anchors.shaftEnds.find((e) => e.shaft === i && e.side === sz);
      if (!shaftEnd) continue;
      const pivot = shaftParts[i].body; // rotates with the shaft
      const isLss = sh.role === 'LSS';
      let d, len;
      if (isLss) { d = d2; len = lssHollow ? 0.03 : l2; }
      else if (sh.role === 'HSS') {
        d = shaftD[i];
        len = Math.max(0.08, d * 1.9 + 0.03);
        const fanHere = fanSide != null && (isB || sz === fanSide);
        if (!isB && sz !== inputSide) len = Math.max(0.05, d * 1.1);
        if (fanHere) {
          // fan between housing and coupling: the input connection dimensions change (MD 20.1 10/12)
          anchors.fanDims = fanDims({
            isB, side: isB ? 0 : sz, L, W, h, xH: sh.pos[0], faceAbs: isB ? Math.abs(shaftEnd.face.x) : Math.abs(shaftEnd.face.z), dH: d,
            topAt: (x) => anchors.oil.cavity.yTop(x) + wall, footT: Math.max(0.03, 0.09 * h), footW: anchors.footW ?? 0.07 + 0.08 * W,
            endFittings: !!(cfg.heater || cfg.condition), size: cfg.size,
          });
          len += anchors.fanDims.extExtra;
        }
        if (cfg.bellHousing && !isB && sz === inputSide) len = Math.max(len, d * 2.2);
      }
      else { d = shaftD[i] * 0.9; len = 0.04; }
      const startOut = along ? Math.abs(shaftEnd.face.z) : Math.abs(shaftEnd.face.x - sh.pos[0]);
      // shoulder → extension; body-local +Z points along the shaft axis
      const dirLocal = along ? sz * Math.sign(sh.axis[2]) : 1;
      const zStart = startOut - (along ? 0 : 0);
      if (isLss && lssHollow) {
        // hollow shaft hub protruding both sides
        pivot.add(tube(d / 2, d / 2 + 0.02 + d * 0.15, len * 2 + 0.01, M.shaftSteel, { pos: V3(0, 0, dirLocal * (zStart + len / 2)) }));
        if (cfg.lss === 'D' && sz === (outputSide || 1)) {
          const sdR = d / 2 + 0.02 + d * 0.55;
          const sd = part('shrinkDisk', 'shrinkDisk', { explode: V3(0, 0, sz * 0.35) });
          const sdPivot = new THREE.Group();
          sdPivot.position.set(sh.pos[0], 0, 0);
          sd.group.add(sdPivot);
          sdPivot.add(tube(d / 2 + 0.02 + d * 0.15, sdR, d * 0.45, M.blackSteel, { pos: V3(0, 0, sz * (zStart + len + d * 0.25)) }));
          const bb = new BoltSet(M.boltH, 0.006 + d * 0.03);
          for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; bb.add(V3(Math.cos(a) * (sdR * 0.85), Math.sin(a) * sdR * 0.85, sz * (zStart + len + d * 0.48)), V3(0, 0, sz)); }
          sdPivot.add(bb.build());
          rotors.push({ pivot: sdPivot, shaft: i, axis: Z.clone(), q0: new THREE.Quaternion() });
        }
        anchors.extEnds[`${i}:${sz}`] = { shaft: i, side: sz, end: V3(sh.pos[0], 0, sz * (zStart + len)), d, hollow: true };
        continue;
      }
      const ex = cyl(d / 2, d / 2, len, M.shaftSteel, { pos: V3(0, 0, dirLocal * (zStart + len / 2)) });
      pivot.add(ex);
      // parallel key (S/V designs, and all HSS)
      if ((isLss && ['S', 'V'].includes(cfg.lss)) || sh.role === 'HSS') {
        const key = mk(new THREE.BoxGeometry(d * 0.28, d * 0.16, len * 0.75), M.keySteel || M.steel);
        key.position.set(0, d / 2 + d * 0.03, dirLocal * (zStart + len * 0.5));
        pivot.add(key);
      }
      if (isLss && cfg.lss === 'F') {
        pivot.add(cyl(d * 1.15, d * 1.15, d * 0.22, M.shaftSteel, { pos: V3(0, 0, dirLocal * (zStart + len - d * 0.11)) }));
      }
      const endW = along ? V3(sh.pos[0], 0, sz * (zStart + len)) : V3(sh.pos[0] - (zStart + len), 0, 0);
      anchors.extEnds[`${i}:${sz}`] = { shaft: i, side: sz, end: endW, d };
    }
  });

  // ------------------------------------------------------------------ nameplate (rating plate)
  // on the long wall opposite the shaft fan (H units; B units and units without a shaft fan: back wall z = −W/2),
  // placed by a small search for a free rectangle: clear of the bearing bosses,
  // the vertical ribs, the foot gussets, the split flange, a backstop / auxiliary drive / fan cover on that side
  const sP = fanSide != null && !isB ? -fanSide : -1; // wall side of the plate
  const plate = part('nameplate', 'nameplate', { explode: V3(0, 0, sP * 0.1) });
  {
    const pw0 = Math.min(0.2, L * 0.22);
    const footTp = Math.max(0.03, 0.09 * h), ftp = 0.035 + 0.02 * h;
    // two bands: lower housing (foot → split flange) and upper housing (split flange → flat top)
    const bands = [[-h + footTp + 0.012, -ftp - 0.012], [ftp + 0.012, hHigh - 0.035]];
    const circles = [];
    train.shafts.forEach((sh, i) => {
      if (sh.axis[2] === 0) return; // B input shaft runs along X: no boss on the long wall
      let r = bossR[i] * 1.05 + 0.012;
      if (anchors.sides.bsShaft === i && anchors.sides.bsSide === sP) r = Math.max(r, bossR[i] + 0.07);
      if (cfg.auxDrive && cfg.auxDrive !== 'none' && anchors.sides.auxShaft === i && anchors.sides.auxSide === sP) r = Math.max(r, bossR[i] + 0.1);
      circles.push([sh.pos[0], 0, r]);
    });
    const rects = []; // [x0, x1, y0, y1]
    const ribT = 0.012 + 0.008 * W;
    for (let i = 0; i < nSh - 1; i++) {
      const sa = train.shafts[i], sb = train.shafts[i + 1];
      if (sa.axis[2] === 0) continue;
      const x = (sa.pos[0] + sb.pos[0]) / 2;
      rects.push([x - ribT / 2 - 0.008, x + ribT / 2 + 0.008, -h * 0.85, hHigh]);
    }
    train.shafts.forEach((sh, i) => { if (ribAtSeat(i, sP)) rects.push([sh.pos[0] - ribT / 2 - 0.008, sh.pos[0] + ribT / 2 + 0.008, -h, 0]); });
    const nb = Math.max(2, Math.round(L / 0.35) + 1), fR = 0.012 + 0.01 * W, gT = 0.01 + 0.008 * W;
    for (let i = 0; i < nb; i++) {
      const xg = -L * 0.44 + (L * 0.88 * i) / (nb - 1) + fR * 2.6 * (i === nb - 1 ? -1 : 1);
      rects.push([xg - gT / 2 - 0.008, xg + gT / 2 + 0.008, -h, -h + footTp + 0.22 * h + 0.008]);
    }
    const fdP = anchors.fanDims;
    if (fdP && !fdP.isB && fdP.side === sP) rects.push([Math.min(fdP.xIn, fdP.xOut) - 0.025, Math.max(fdP.xIn, fdP.xOut) + 0.025, -h, h]);
    // front wall: oil service zone (dipstick, sight glass / FSA, drain — lubeParts.js) stays free
    if (sP > 0 && anchors.oil?.window) {
      const w = anchors.oil.window;
      rects.push(anchors.oil.zoneSx < 0 ? [-L / 2, w[0] + 0.02, -h, h] : [w[1] - 0.02, L / 2, -h, h]);
    }
    // extended fan cover round a backstop on this wall (fanParts.js, MD 20.1 4/34)
    if (fdP && !fdP.isB && fdP.side === -sP && anchors.sides.bsShaft === 0 && anchors.sides.bsSide === sP && (cfg.size || 9) <= 12) {
      const xH = train.shafts[0].pos[0], xBi = xH - fdP.e * (bossR[0] + 0.12);
      rects.push([Math.min(xBi, fdP.xOut) - 0.025, Math.max(xBi, fdP.xOut) + 0.025, -h, h]);
    }
    const free = (cx, cy, hw, hh) => {
      if (cx - hw < -L / 2 + 0.035 || cx + hw > L / 2 - 0.035) return false;
      if (!bands.some(([a, b]) => cy - hh >= a && cy + hh <= b)) return false;
      for (const [x, y, r] of circles) {
        const qx = Math.max(cx - hw, Math.min(x, cx + hw)), qy = Math.max(cy - hh, Math.min(y, cy + hh));
        if ((qx - x) ** 2 + (qy - y) ** 2 < r * r) return false;
      }
      for (const [x0, x1, y0, y1] of rects) if (cx + hw > x0 && cx - hw < x1 && cy + hh > y0 && cy - hh < y1) return false;
      return true;
    };
    // away from the fan: the HSS (fan) end is at −X for H and B units → prefer the LSS end of the wall
    const eF = Math.sign(train.shafts[0].pos[0]) || -1;
    const xPref = fanSide != null ? -eF * 0.3 * L : 0;
    let best = null;
    for (const sc of [1, 0.9, 0.8, 0.7, 0.6, 0.5]) {
      const pw = pw0 * sc, ph = pw * 0.625;
      for (const [bi, [yLo, yHi]] of bands.entries()) {
       const yMid = (yLo + yHi) / 2;
       for (let x = -L / 2; x <= L / 2; x += 0.004) {
        for (let y = yLo; y <= yHi; y += 0.004) {
          if (!free(x, y, pw / 2, ph / 2)) continue;
          const cost = Math.abs(x - xPref) + 0.5 * Math.abs(y - yMid) + bi * 0.08; // lower housing preferred
          if (!best || cost < best.cost) best = { x, y, pw, ph, cost };
        }
       }
      }
      if (best) break;
    }
    if (!best) best = { x: isB ? L * 0.05 : -L * 0.12, y: -h * 0.42, pw: pw0 * 0.6, ph: pw0 * 0.375 };
    const zB = sP * (W / 2);
    const m = mk(new THREE.PlaneGeometry(best.pw, best.ph), M.plate, { cast: false });
    m.position.set(best.x, best.y, zB + sP * 0.0035);
    if (sP < 0) m.rotation.y = Math.PI; // faces the outside of its wall, text reads left-to-right
    plate.group.add(m);
    const back = mk(new THREE.BoxGeometry(best.pw * 1.04, best.ph * 1.04, 0.003), M.boltH, { cast: false });
    back.position.set(best.x, best.y, zB + sP * 0.0015);
    plate.group.add(back);
    // four drive screws / rivets in the corners
    const rv = new BoltSet(M.fitZinc, 0.0022);
    for (const u of [-1, 1]) for (const v of [-1, 1]) rv.add(V3(best.x + u * best.pw * 0.46, best.y + v * best.ph * 0.42, zB + sP * 0.004), V3(0, 0, sP));
    plate.group.add(rv.build());
    anchors.nameplate = m.position.clone();
  }

  return { root, parts, rotors, anchors, shaftD, journal, brg, bossR, train, cfg, L, W, h, hHigh, hLow, housingWall: wall };
}
