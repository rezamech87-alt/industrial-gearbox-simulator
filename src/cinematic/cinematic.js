import * as THREE from 'three';
import { tr } from '../ui/dom.js';
import { DEFAULTS } from '../app/config.js';

/**
 * 15-scene cinematic presentation (≈109 s). Fully deterministic: driven only by the frame dt, so the video exporter
 * can step it frame by frame. Uses the normal application API (set / command / setView) — what you see is the
 * real simulator, not a pre-rendered animation.
 */
const S = (dur, view, en, de, opts = {}) => ({ dur, view, en, de, ...opts });

export const SCENES = [
  S(7, 'external', ['Industrial gearbox engineering simulator', 'Helical and bevel-helical gear units — an independent educational simulator inspired by FLENDER industrial gear units. Not an official FLENDER tool.'],
    ['Simulator für Industriegetriebe', 'Stirnrad- und Kegelstirnradgetriebe — ein unabhängiger Lernsimulator, inspiriert von FLENDER-Industriegetrieben. Kein offizielles FLENDER-Werkzeug.'], { orbit: 0.06 }),
  S(7, 'drivetrain', ['Catalogue example: B3SH 09, iN = 56', 'Inclined belt conveyor, P2 = 71 kW at n2 = 26 rpm — the selection example of catalogue MD 20.1. Motor, coupling, gear unit, backstop and auxiliary drive.'],
    ['Katalogbeispiel: B3SH 09, iN = 56', 'Steigförderer, P2 = 71 kW bei n2 = 26 1/min — das Auswahlbeispiel des Katalogs MD 20.1. Motor, Kupplung, Getriebe, Rücklaufsperre und Hilfsantrieb.'], { orbit: 0.05 }),
  S(8, 'drivetrain', ['Direct-on-line start', 'The induction motor accelerates along its torque–speed curve; every shaft speed label is calculated live: n_out = n_in / i.'],
    ['Direktanlauf', 'Der Asynchronmotor beschleunigt entlang seiner Drehmoment-Drehzahl-Kennlinie; alle Drehzahlen werden live berechnet: n_ab = n_an / i.'], { at: [[0.5, (a) => a.command('startMain', 1)]], orbit: 0.04 }),
  S(8, 'cutaway', ['Power path', 'Spiral bevel stage turns the power flow by 90°, two helical stages follow: HSS → ISS1 → ISS2 → LSS. Each external mesh reverses the sense of rotation.'],
    ['Kraftfluss', 'Die Kegelradstufe lenkt den Kraftfluss um 90° um, zwei Stirnradstufen folgen: HSS → ISS1 → ISS2 → LSS. Jeder Außeneingriff kehrt die Drehrichtung um.'], { orbit: 0.03 }),
  S(7, 'mesh', ['Spiral bevel mesh', 'Pitch cones intersect at 90°; δ1 + δ2 = 90°. The spiral angle gives gradual engagement and an axial and radial thrust on both members.'],
    ['Kegelradeingriff', 'Die Teilkegel schneiden sich unter 90°; δ1 + δ2 = 90°. Der Spiralwinkel bewirkt einen weichen Eingriff sowie Axial- und Radialkräfte.'], { mesh: 0, anim: 1 / 40, orbit: 0.05 }),
  S(7, 'mesh', ['Helical mesh', 'Teeth inclined by β: several teeth carry the load at once. Axial force Fa = Ft · tan β is taken by the bearings.'],
    ['Schrägverzahnung', 'Um β geneigte Zähne: mehrere Zähne tragen gleichzeitig. Die Axialkraft Fa = Ft · tan β wird von den Lagern aufgenommen.'], { mesh: 1, anim: 1 / 30, orbit: -0.05 }),
  S(7, 'transparent', ['Kinematics', 'i_total = Π (z2/z1). The model tooth counts are illustrative; the ratio matches the nominal ratio within the catalogue tolerance.'],
    ['Kinematik', 'i_ges = Π (z2/z1). Die Modell-Zähnezahlen sind illustrativ; die Übersetzung trifft die Nennübersetzung im Rahmen der Katalogtoleranz.'], { orbit: 0.05 }),
  S(8, 'loadpath', ['Forces and load path', 'Tangential, radial and axial mesh forces, bearing reactions and the reaction torque into the foundation — calculated from the actual torque.'],
    ['Kräfte und Kraftfluss', 'Tangential-, Radial- und Axialkräfte, Lagerreaktionen und das Reaktionsmoment im Fundament — aus dem aktuellen Moment berechnet.'], { orbit: 0.04 }),
  S(6, 'bearing', ['Rolling bearings', 'Rings sectioned to show the rolling elements. Basic rating life L10h = 10⁶/(60 n) · (C/P)^p.'],
    ['Wälzlager', 'Ringe geschnitten, Wälzkörper sichtbar. Nominelle Lebensdauer L10h = 10⁶/(60 n) · (C/P)^p.'], { bearing: 4, orbit: 0.05 }),
  S(7, 'lube', ['Splash lubrication', 'Wheels dip into the sump and throw oil to the walls; troughs along the split joint feed the bearings.'],
    ['Tauchschmierung', 'Die Räder tauchen in den Sumpf und schleudern Öl an die Wände; Taschen an der Teilfuge versorgen die Lager.'], { orbit: 0.04 }),
  S(7, 'exploded', ['Exploded view', 'Housing halves, bearing covers, seals, shafts and gears separate along their assembly directions.'],
    ['Explosionsdarstellung', 'Gehäusehälften, Lagerdeckel, Dichtungen, Wellen und Räder trennen sich entlang ihrer Montagerichtung.'], { orbit: 0.06 }),
  S(9, 'backstop', ['Backstop holds the loaded conveyor', 'Main drive switched off: the material on the incline drives the belt backwards — the sprags wedge and the backstop takes the holding torque.'],
    ['Rücklaufsperre hält den beladenen Förderer', 'Hauptantrieb aus: das Fördergut treibt den Gurt rückwärts — die Klemmkörper verklemmen und die Rücklaufsperre nimmt das Haltemoment auf.'], { at: [[0.3, (a) => a.command('stopMain')]], orbit: 0.05 }),
  S(9, 'aux', ['Auxiliary maintenance drive', 'Belt emptied, main motor off and interlocked. The auxiliary motor turns the unit slowly in the conveying direction through the overrunning clutch — a maintenance drive moves the conveyor under no-load conditions only.'],
    ['Wartungs-Hilfsantrieb', 'Gurt leer, Hauptmotor aus und verriegelt. Der Hilfsmotor dreht das Getriebe über den Freilauf langsam in Förderrichtung — ein Wartungsantrieb bewegt den Förderer nur im Leerzustand.'], { at: [[0.2, (a) => a.set({ loaded: false })], [1.0, (a) => a.command('startAux', 1)]], anim: 1 / 4, orbit: 0.04 }),
  S(6, 'external', ['Thermal capacity and monitoring', 'Losses heat the oil; catalogue thermal capacities PGA/PGB/PGC/PGD define the cooling needed. Vibration spectra are simulated for training.'],
    ['Wärmegrenzleistung und Überwachung', 'Verluste erwärmen das Öl; die Wärmegrenzleistungen PGA/PGB/PGC/PGD bestimmen die nötige Kühlung. Schwingungsspektren werden zu Lernzwecken simuliert.'], { at: [[0.2, (a) => a.command('stopAux')]], orbit: 0.05 }),
  S(6, 'drivetrain', ['Explore it yourself', 'Configure, operate, measure, break and repair — every value is labelled as catalogue, calculated or illustrative. Independent educational simulator — not an official FLENDER engineering, maintenance or selection tool.'],
    ['Selbst ausprobieren', 'Konfigurieren, betreiben, messen, Fehler simulieren — jeder Wert ist als Katalog-, Rechen- oder Illustrationswert gekennzeichnet. Unabhängiger Lernsimulator — kein offizielles FLENDER-Werkzeug.'], { orbit: 0.05 }),
];

export class Cinematic {
  constructor(app) {
    this.app = app;
    this.playing = false;
    this.t = 0;
    this.idx = -1;
    this.duration = SCENES.reduce((s, x) => s + x.dur, 0);
    this.capEl = document.getElementById('caption');
  }

  play({ capture = false } = {}) {
    const a = this.app;
    this.saved = { cfg: structuredClone(a.cfg), anim: a.anim.scale, view: a.view.mode };
    this.capture = capture;
    // deterministic starting state: catalogue example with backstop and maintenance auxiliary drive
    a.set({ ...structuredClone(DEFAULTS), auxDrive: 'maintenance', backstop: true, cooling: 'fan', seal: 'taconite', startMode: 'DOL', application: 'conveyor' }, { rebuild: true });
    a.command('resetSim');
    a.select(null);
    this.t = 0;
    this.idx = -1;
    this.playing = true;
    document.body.classList.add('cinematic');
    a.emit('cinematic', true);
  }

  stop({ restore = true } = {}) {
    if (!this.playing) return;
    this.playing = false;
    document.body.classList.remove('cinematic');
    this.capEl.classList.remove('on');
    const a = this.app;
    if (restore && this.saved) {
      a.anim.scale = this.saved.anim;
      a.set(this.saved.cfg, { rebuild: true });
      a.setView(this.saved.view);
    }
    a.emit('cinematic', false);
  }

  update(dt) {
    if (!this.playing) return;
    const a = this.app;
    this.t += dt;
    let acc = 0, i = 0;
    for (; i < SCENES.length; i++) { if (this.t < acc + SCENES[i].dur) break; acc += SCENES[i].dur; }
    if (i >= SCENES.length) { this.stop({ restore: !this.capture }); return; }
    const sc = SCENES[i];
    const local = this.t - acc;
    if (i !== this.idx) {
      this.idx = i;
      sc.fired = new Set();
      if (sc.mesh != null) a.view.meshStage = sc.mesh;
      if (sc.bearing != null) a.view.bearingIdx = sc.bearing;
      a.anim.scale = sc.anim ?? 1 / 20;
      a.setView(sc.view);
      const [h, b] = tr(sc.en, sc.de);
      this.capEl.innerHTML = `<div class="cap-n">${String(i + 1).padStart(2, '0')} / ${SCENES.length}</div><div class="cap-h">${h}</div><div class="cap-b">${b}</div>`;
      this.capEl.classList.add('on');
    }
    for (const [tAt, fn] of sc.at || []) {
      if (local >= tAt && !sc.fired.has(tAt)) { sc.fired.add(tAt); fn(a); }
    }
    // slow orbit about the target once the camera move has settled
    if (sc.orbit && !a.view.cam) {
      const c = a.stage.camera, tg = a.stage.controls.target;
      const off = c.position.clone().sub(tg);
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), sc.orbit * dt);
      c.position.copy(tg).add(off);
    }
    const prog = document.getElementById('cineProg');
    if (prog) prog.style.width = `${(this.t / this.duration) * 100}%`;
  }
}
