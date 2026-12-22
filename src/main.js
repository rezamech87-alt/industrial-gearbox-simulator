import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import './styles.css';

import * as THREE from 'three';
import { createStage, setCaptureSize } from './scene/stage.js';
import { createMaterials } from './model/materials.js';
import { buildGearUnit } from './model/gearUnit.js';
import { buildDrivetrain, setSprags } from './model/drivetrain.js';
import { DEFAULTS, derive } from './app/config.js';
import { optionBoard } from './app/options.js';
import { DriveSim, rpmToRad } from './sim/physics.js';
import { trainForces, shaftReactions } from './sim/forces.js';
import { rotationSense } from './sim/geartrain.js';
import { ViewController } from './views/viewController.js';
import { Labels, ForceViz, FlowViz, speedLabel } from './viz/overlays.js';
import { OilViz } from './viz/oil.js';
import { AirViz } from './viz/air.js';
import { lang, tr, trState, fmt } from './ui/dom.js';
import { createUI } from './ui/ui.js';
import { drawPlate } from './ui/nameplate.js';
import { Cinematic } from './cinematic/cinematic.js';

const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
if (CAPTURE) document.body.classList.add('capture');
if (params.has('noui')) document.body.classList.add('noui');
if (params.get('lang') === 'de') lang.cur = 'de';

const canvas = document.getElementById('viewport');
const stage = createStage(canvas, { capture: CAPTURE });
const M = createMaterials(stage.renderer);
const labels = new Labels(document.getElementById('labels'), stage.camera, stage.renderer);
const forces = new ForceViz();
const flow = new FlowViz(M);
const oilViz = new OilViz(M);
const airViz = new AirViz();
const view = new ViewController({ stage, M, flow, forces, labels, oil: oilViz, air: airViz });
const holder = new THREE.Group();
holder.name = 'holder';
stage.scene.add(holder);

// ------------------------------------------------------------------ application state
const cfg = structuredClone(DEFAULTS);
for (const [k, v] of params) if (k in DEFAULTS && typeof DEFAULTS[k] !== 'object') cfg[k] = typeof DEFAULTS[k] === 'number' ? Number(v) : typeof DEFAULTS[k] === 'boolean' ? v === 'true' || v === '1' : v;

const app = {
  cfg, d: null, unit: null, sim: new DriveSim(), view, stage, M, labels, forces, flow, oilViz, airViz,
  level: params.get('level') || 'intermediate',
  anim: { scale: 1 / 20, label: '1/20' }, // visual slow motion (does not change displayed speeds)
  simScale: 1, thermalScale: 60, // thermal model accelerated (displayed)
  theta: { hss: 0, motor: 0, auxMotor: 0, auxOut: 0, pump: 0 },
  history: [], sample: null, forcesNow: null, reactionsNow: null, selected: null,
  listeners: new Set(),
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit(ev, data) { this.listeners.forEach((fn) => fn(ev, data)); },
};
window.__app = app;

/** Apply a configuration patch; rebuilds the 3-D model when geometry-relevant keys change. */
const NO_REBUILD = new Set(['vfdHz', 'accTime', 'decTime', 'vfdRampStop', 'loadFactor', 'loaded', 'loadInertia', 'ambient', 'altitude', 'oilLevel', 'contamination', 'faults', 'backstopLiftOff', 'auxEta', 'coolerKW', 'P2', 'n2Rated', 'lssRotation', 'mode', 'supplyHz', 'vg', 'backstopSlip', 'oilType', 'motorN', 'auxRatio', 'auxN', 'oilHours']);
app.set = function set(patch, { rebuild } = {}) {
  Object.assign(cfg, patch);
  const keys = Object.keys(patch);
  const need = rebuild ?? keys.some((k) => !NO_REBUILD.has(k));
  if (need) build({ keepSim: false });
  else {
    app.d = derive(cfg);
    app.sim.cfg = { ...app.d.sim };
    app.sim.calibrateThermal();
    if (keys.includes('lssRotation')) { /* visual sense only */ }
    app.emit('config');
  }
};

function build({ keepSim = false } = {}) {
  const t0 = performance.now();
  app.d = derive(cfg);
  const d = app.d;
  if (app.selected) app.select?.(null);
  holder.clear();
  const unit = buildGearUnit(M, d.train, { ...d.sim, lssData: d.lss });
  buildDrivetrain(M, unit, d.sim);
  app.unit = unit;
  holder.add(unit.root);
  holder.position.set(0, unit.h + (unit.frameH || 0), 0);
  holder.updateMatrixWorld(true);
  // per-rotor sign: rotation about a pivot's local Z vs. the reference axis of its speed source
  const qTmp = new THREE.Quaternion();
  const zW = new THREE.Vector3();
  for (const r of unit.extraRotors) {
    r.pivot.parent.getWorldQuaternion(qTmp);
    zW.set(0, 0, 1).applyQuaternion(qTmp);
    let ref;
    if (r.src.src === 'shaft') ref = new THREE.Vector3(...d.train.shafts[r.src.shaft].axis);
    else if (r.src.src === 'motor') ref = new THREE.Vector3(...d.train.shafts[0].axis);
    else if (r.src.src === 'auxOut') ref = new THREE.Vector3(...d.train.shafts[cfg.auxConn === 'ISS1' ? 1 : 0].axis);
    else ref = zW.clone();
    r.sign = Math.sign(zW.dot(ref)) || 1;
  }
  forces.build(unit, unit.root);
  flow.build(unit, d.sim);
  unit.root.add(flow.group);
  oilViz.build(unit);
  unit.root.add(oilViz.group);
  airViz.build(unit);
  unit.root.add(airViz.group);
  buildLabels();
  drawPlate(M.plate.map, plateData());
  const box = new THREE.Box3();
  for (const p of Object.values(unit.parts)) if (!p.kind.startsWith('machine_')) box.expandByObject(p.group);
  stage.fitTo(box, 0);
  if ((view.mode === 'backstop' && !unit.parts.backstop) || (view.mode === 'aux' && !unit.parts.auxMotor)) view.mode = 'external'; // its option was removed
  view.attach(unit, holder);
  app.sim.configure(d.train, { ...d.sim });
  if (!keepSim) app.sim.reset();
  app.sim.calibrateThermal();
  app.history.length = 0;
  app.theta = { hss: 0, motor: 0, auxMotor: 0, auxOut: 0, pump: 0 };
  app.buildMs = performance.now() - t0;
  app.emit('build');
}

function plateData() {
  const d = app.d, c = cfg;
  return {
    type: d.designation, size: c.size, weight: d.lss.weight_kg, n1: c.motorN, n2: c.motorN / d.train.iActual,
    P2: c.P2, iN: c.iN, i: d.train.iActual, oil: `CLP ${c.oilType === 'PAO' ? 'PAO ' : ''}VG ${c.vg}`, oilQty: d.lss.oil_l,
    ba: 'BA 5010', catalogue: d.catalogue,
  };
}
app.plateData = plateData;

// ------------------------------------------------------------------ speed labels
function buildLabels() {
  labels.clear();
  const u = app.unit;
  const tmp = new THREE.Vector3();
  u.train.shafts.forEach((sh, i) => {
    const ends = Object.values(u.anchors.extEnds).filter((e) => e.shaft === i);
    const face = u.anchors.shaftEnds.find((e) => e.shaft === i && (e.side === 1 || e.side === 0));
    const local = (ends[0]?.end || face?.face || new THREE.Vector3(...sh.pos)).clone();
    const it = labels.add(() => holder.localToWorld(tmp.copy(local).add(new THREE.Vector3(0, u.bossR[i] * 0.6 + 0.03, 0))), 'lbl lbl-speed');
    it.shaft = i;
    it.extDir = ends[0] ? ends[0].side : 1;
  });
  if (u.extras.motor) {
    const m = u.extras.motor;
    const p = m.start.clone().addScaledVector(m.dir, m.len * 0.5).add(new THREE.Vector3(0, m.SH * 1.25, 0));
    const it = labels.add(() => holder.localToWorld(tmp.copy(p)), 'lbl lbl-speed lbl-motor');
    it.motor = true;
  }
  if (u.anchors.aux) {
    const it = labels.add(() => holder.localToWorld(tmp.copy(u.anchors.aux).add(new THREE.Vector3(0, 0.25, 0))), 'lbl lbl-speed lbl-aux');
    it.aux = true;
  }
  if (u.anchors.backstop) {
    const it = labels.add(() => holder.localToWorld(tmp.copy(u.anchors.backstop).add(new THREE.Vector3(0, -0.14, 0))), 'lbl lbl-bs');
    it.bs = true;
  }
}

function updateLabels(s) {
  const u = app.unit, d = app.d;
  const sense = d.hssSense;
  for (const it of labels.items) {
    if (it.shaft != null) {
      const sh = u.train.shafts[it.shaft];
      const n = s.shaftRpm[it.shaft] * sense;
      const extDir = sh.axis[2] !== 0 ? it.extDir : 1;
      const axisSign = sh.axis[2] !== 0 ? sh.axis[2] : -sh.axis[0];
      const sns = rotationSense(n * axisSign, extDir);
      const T = app.forcesNow?.shaftT?.[it.shaft];
      labels.set(it, speedLabel(sh.label, n, sns, Math.abs(s.nHss) > 0.5 ? T : null));
    } else if (it.motor) {
      labels.set(it, `<b>${tr('Motor', 'Motor')}</b> ${fmt(Math.abs(s.nMotor), 0)} ${tr('rpm', '1/min')}<br><span class="sub">${fmt(s.Tm / 1000, 2)} kNm · ${app.cfg.startMode}${app.cfg.startMode === 'VFD' ? ` ${s.fRef.toFixed(1)} Hz` : ''}</span>`);
    } else if (it.aux) {
      labels.set(it, `<b>${tr('Aux. motor', 'Hilfsmotor')}</b> ${fmt(Math.abs(s.nAuxMotor), 0)} ${tr('rpm', '1/min')}<br><span class="sub">${tr('clutch', 'Freilauf')}: ${trState(s.clutch)}</span>`);
    } else if (it.bs) {
      const locked = /LOCKED|SLIPPING/.test(s.backstop), slip = /SLIPPING/.test(s.backstop);
      it.el.classList.toggle('alarm', locked);
      labels.set(it, `<b>${tr('Backstop', 'Rücklaufsperre')}</b> ${slip ? tr('SLIPS', 'RUTSCHT') : locked ? tr('LOCKED', 'GESPERRT') : tr('free', 'frei')}${locked ? `<br><span class="sub">${fmt(s.Tbs / 1000, 2)} kNm</span>` : ''}`);
    }
  }
}

// ------------------------------------------------------------------ picking & selection
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let downXY = null;
canvas.addEventListener('pointerdown', (e) => { downXY = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (!downXY || Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) > 5) return;
  app.select(pick(e));
});
let hoverT = 0;
canvas.addEventListener('pointermove', (e) => {
  if (e.buttons || performance.now() - hoverT < 60) return;
  hoverT = performance.now();
  const id = pick(e);
  app.emit('hover', id ? { id, x: e.clientX, y: e.clientY } : null);
});
canvas.addEventListener('pointerleave', () => app.emit('hover', null));
function pick(e) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, stage.camera);
  const hits = ray.intersectObject(holder, true);
  for (const hit of hits) {
    const o = hit.object;
    if (!o.visible || o.type === 'Line' || o.parent?.type === 'ArrowHelper') continue;
    let vis = true;
    o.traverseAncestors((a) => { if (!a.visible) vis = false; });
    if (!vis) continue;
    if (o.material?.transparent && o.material.opacity < 0.3) continue;
    const planes = o.material?.clippingPlanes;
    if (planes && planes.length) {
      const clipped = o.material.clipIntersection ? planes.every((p) => p.distanceToPoint(hit.point) < 0) : planes.some((p) => p.distanceToPoint(hit.point) < 0);
      if (clipped) continue;
    }
    let g = o;
    while (g && !app.unit.parts[g.name] && g.parent) g = g.parent;
    if (g && app.unit.parts[g.name]) return g.name;
  }
  return null;
}
const hiCache = new Map();
app.select = (id) => {
  const prev = app.selected && app.unit.parts[app.selected];
  if (prev) prev.group.traverse((o) => { if (o.isMesh && o.userData.mat0) { o.material = o.userData.mat0; delete o.userData.mat0; } });
  app.selected = id && app.unit.parts[id] ? id : null;
  const p = app.selected && app.unit.parts[id];
  if (p) {
    p.group.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      let hm = hiCache.get(o.material);
      if (!hm) {
        hm = o.material.clone();
        if (o.material.onBeforeCompile) { hm.onBeforeCompile = o.material.onBeforeCompile; hm.customProgramCacheKey = o.material.customProgramCacheKey; }
        if (hm.emissive) { hm.emissive = new THREE.Color(0xf6a900); hm.emissiveIntensity = 0.32; }
        hiCache.set(o.material, hm);
      }
      hm.clippingPlanes = o.material.clippingPlanes;
      hm.clipIntersection = o.material.clipIntersection;
      hm.opacity = o.material.opacity; hm.transparent = o.material.transparent; hm.depthWrite = o.material.depthWrite;
      o.userData.mat0 = o.material;
      o.material = hm;
    });
  }
  app.emit('select', app.selected);
};

// ------------------------------------------------------------------ commands
app.command = (name, arg) => {
  const s = app.sim;
  let r;
  switch (name) {
    case 'startMain': r = s.startMain(arg ?? 1); break;
    case 'stopMain': r = s.stopMain(); break;
    case 'startAux': r = s.startAux(arg ?? 1); break;
    case 'stopAux': r = s.stopAux(); break;
    case 'powerFail': r = s.powerFailure(); break;
    case 'powerRestore': r = s.restorePower(); break;
    case 'reset': r = s.resetFault(); break;
    case 'estop': s.stopMain(); s.stopAux(); s.log(tr('EMERGENCY STOP pressed', 'NOT-HALT betätigt'), 'error'); r = true; break;
    case 'resetSim': s.reset(); s.calibrateThermal(); app.history.length = 0; r = true; break;
    default: r = false;
  }
  app.emit('command', { name, ok: r });
  return r;
};
/** Move the camera to the part of an option (or back to the whole unit when nothing is fitted). */
const INTERIOR = new Set(['heater', 'cooling']); // sits in the oil sump: shown in the cutaway view
app.focusOption = (id) => {
  const o = optionBoard(cfg, app.d).find((x) => x.id === id);
  if (!o) return;
  const part = o.part && app.unit.parts[o.part];
  const inside = INTERIOR.has(id) && ['heater', 'coolingCoil'].includes(o.part);
  const mode = part && ((id === 'backstop') || (id === 'aux')) ? id : part && inside ? 'cutaway' : 'external';
  view.apply(mode, { keepCam: !!part && mode === 'external' });
  if (part && !['backstop', 'aux'].includes(mode)) view.showPart(o.part);
  app.emit('view', mode);
};
app.chooseOption = (id, patch) => {
  const p = stage.camera.position.clone(), t = stage.controls.target.clone();
  app.set(patch);
  stage.camera.position.copy(p); // start the flight from where the user was looking
  stage.controls.target.copy(t);
  stage.controls.update();
  app.focusOption(id);
};
app.setView = (mode) => { view.apply(mode); app.emit('view', mode); };

// ------------------------------------------------------------------ main loop
const clock = new THREE.Timer();
let sampleAcc = 0;
let forceAcc = 0;
const qA = new THREE.Quaternion();
function advance(dt) {
  const s = app.sim;
  s.step(dt * app.simScale, app.thermalScale);
  const smp = s.sample();
  app.sample = smp;
  const d = app.d, u = app.unit;
  const k = dt * app.anim.scale * d.hssSense;
  app.theta.hss += rpmToRad(smp.nHss) * k;
  app.theta.motor += rpmToRad(smp.nMotor) * k;
  app.theta.auxMotor += rpmToRad(smp.nAuxMotor) * dt * app.anim.scale;
  const kAux = d.train.omega[cfg.auxConn === 'ISS1' ? 1 : 0];
  app.theta.auxOut += rpmToRad(smp.nAuxOut) * Math.sign(kAux || 1) * k;
  const pumpOn = (cfg.lube === 'motorPump' || cfg.lube === 'external' || cfg.cooling === 'oilAir' || cfg.cooling === 'oilWater' || cfg.filter) && s.powerOK && !cfg.faults?.pumpFail;
  app.theta.pump += (pumpOn ? rpmToRad(1450) : 0) * dt * app.anim.scale;
  for (const r of u.rotors) {
    const a = d.train.omega[r.shaft] * app.theta.hss * (r.factor ?? 1);
    r.pivot.quaternion.copy(qA.setFromAxisAngle(r.axis, a).multiply(r.q0));
  }
  for (const r of u.extraRotors) {
    let a = 0;
    const src = r.src;
    if (src.src === 'shaft') a = d.train.omega[src.shaft] * app.theta.hss;
    else if (src.src === 'motor') a = app.theta.motor;
    else if (src.src === 'auxMotor') a = app.theta.auxMotor;
    else if (src.src === 'auxOut') a = app.theta.auxOut;
    else if (src.src === 'pump') a = app.theta.pump;
    r.pivot.quaternion.copy(qA.setFromAxisAngle(r.axis, a * (r.sign ?? 1)).multiply(r.q0));
  }
  const bs = u.extras.backstop;
  if (bs) {
    const nBs = Math.abs(smp.shaftRpm[bs.shaft] || 0);
    const mode = /LOCKED|SLIPPING/.test(smp.backstop) ? 'locked' : nBs > (cfg.backstopLiftOff ?? 350) ? 'free' : 'contact';
    if (mode !== bs.mode) setSprags(bs, mode);
    M.sprag.color.setHex(mode === 'locked' ? 0xff5f56 : 0x9aa3ad);
  }
  if (u.extras.speedLed) {
    const bad = (Math.abs(smp.nAuxOut) > 0.01 && s.motorOn) || cfg.faults?.speedMon;
    if (!M.ledRed) M.ledRed = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    u.extras.speedLed.material = bad ? M.ledRed : M.led;
  }
  forceAcc += dt;
  if (forceAcc > 0.1) {
    forceAcc = 0;
    const locked = /LOCKED|SLIPPING/.test(smp.backstop);
    const Tin = Math.abs(smp.nHss) > 0.5 ? Math.abs(smp.Thss || 0) : locked ? Math.abs(smp.Tlss) / d.train.iActual : 0;
    app.forcesNow = trainForces(d.train, Tin);
    app.reactionsNow = shaftReactions(d.train, app.forcesNow);
    forces.update(app.forcesNow, app.reactionsNow, smp.Tlss, Math.max(0.6, u.L));
  }
  flow.update(dt, {
    splashSpeed: Math.min(3, Math.abs(smp.nLss) / 10 + Math.abs(smp.nHss) / 1500) * Math.min(1, app.anim.scale * 20),
    pumpFlow: pumpOn ? 1.4 : cfg.lube === 'shaftPump' ? Math.abs(smp.nHss) / 1000 : 0,
    water: cfg.cooling === 'coil' || cfg.cooling === 'fanCoil' || cfg.cooling === 'oilWater' ? (cfg.faults?.coolerFail ? 0 : 1) : 0,
    lubeOK: !cfg.faults?.lowOil,
  });
  if (oilViz.group.visible) {
    const wH = rpmToRad(smp.nHss) * d.hssSense;
    oilViz.update(dt, {
      scale: app.anim.scale, shaftW: d.train.omega.map((w) => w * wH), level: smp.levelDyn ?? cfg.oilLevel ?? 100,
      pump: smp.oilPressure > 0.05 || smp.oilP > 0.05 ? Math.min(1, (smp.oilP || 0) / 2) : 0,
      oilT: smp.oilT, oilType: cfg.oilType, life: smp.oilLifeUsed, faults: cfg.faults, heaterOn: smp.heaterOn,
    });
  }
  if (airViz.group.visible) airViz.update(dt, { scale: app.anim.scale, nHss: smp.nHss, blocked: !!cfg.faults?.blockedAir });
  sampleAcc += dt * app.simScale;
  if (sampleAcc >= 0.1) {
    sampleAcc = 0;
    app.history.push(smp);
    if (app.history.length > 36000) app.history.splice(0, 6000);
  }
}

function frame(dt) {
  advance(dt);
  view.update(dt);
  app.cinematic?.update(dt);
  stage.controls.update();
  updateLabels(app.sample);
  labels.update();
  app.ui?.frame(dt);
  stage.followLight();
  stage.renderer.render(stage.scene, stage.camera);
}
app.frame = frame;
app.advance = advance; // simulation only, without drawing (used by the smoke test)

function loop() {
  clock.update();
  const dt = Math.min(0.05, clock.getDelta());
  frame(dt);
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------------ boot
build();
app.ui = createUI(app);
app.cinematic = new Cinematic(app);
window.addEventListener('resize', () => { stage.resize(); app.ui?.layout(); });
app.ui.layout();
document.getElementById('loading')?.remove();
if (params.get('view')) app.setView(params.get('view'));
// start screen: only for a plain visit, never over a deep link, the film, capture mode or the bare 3-D view
const deepLink = [...params.keys()].some((k) => k in DEFAULTS || ['view', 'cinematic', 'capture', 'noui', 'nostart'].includes(k));
if (!deepLink) app.ui.start.open();

// deterministic capture hooks for the video exporter (Playwright drives these)
window.__capture = {
  /** Called by scripts/export-video.mjs after it has set the viewport (CSS px) and device scale factor. */
  setup({ ui = false } = {}) {
    document.body.classList.toggle('noui', !ui);
    setCaptureSize(stage);
    if (ui) app.ui?.layout(); else stage.setPanelInset(0, 0);
    frame(0);
    return { w: stage.renderer.domElement.width, h: stage.renderer.domElement.height, duration: app.cinematic.duration };
  },
  start() { app.cinematic.play({ capture: true }); return app.cinematic.duration; },
  frame(fps) { frame(1 / fps); return { t: app.cinematic.t, done: !app.cinematic.playing }; },
};

if (!CAPTURE) loop();
else { stage.resize(); frame(1 / 60); }
if (params.has('cinematic') && !CAPTURE) app.cinematic.play();
window.__ready = true;
