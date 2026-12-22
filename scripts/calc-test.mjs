#!/usr/bin/env node
/**
 * Numerical verification of the engineering core (no browser):
 *  - catalogue example MD 20.1 3/8–3/9 is reproduced by the selection assistant
 *  - gear trains for every type mesh, have no interference and meet the nominal ratio
 *  - bevel kinematics, force relations, bearing life, FFT
 *  - drive simulation: start, power failure with/without backstop, reverse rejection, aux interlocks
 */
import { createServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const load = (p) => server.ssrLoadModule(p);
let fails = 0;
const check = (name, cond, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); if (!cond) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

try {
  const cat = await load('/src/data/catalog.js');
  const gt = await load('/src/sim/geartrain.js');
  const sel = await load('/src/sim/selection.js');
  const fo = await load('/src/sim/forces.js');
  const vib = await load('/src/sim/vibration.js');
  const ph = await load('/src/sim/physics.js');

  // --- catalogue data spot checks
  check('T2N B3 size 9 iN 56 = 35.7 kNm', cat.t2n('B3', 9, 56)?.kNm === 35.7);
  const pg = cat.thermalCapacity('B3', 9, 56, 1500, 'PGA');
  check('PGA B3-9 iN56 n1 1500 = 79.2 kW', pg?.kW === 79.2);
  check('B3SH11 weight 1455 kg (rating plate example)', cat.lssData('B3', 11)?.weight_kg === 1455);

  // --- selection example (MD 20.1 3/8)
  const E = cat.CATALOGUE_EXAMPLE;
  const r = sel.select({ n1: E.n1, n2: E.n2, P2: E.P2, f1: E.f1, f2: E.f2, f3: E.f3, TA: E.TA, Kth: E.Kth, ambient: 40, altitude: 0, oil: 'PAO', family: 'B' });
  check('is = 57.7', near(r.is, 57.7, 0.05), r.is.toFixed(2));
  check('iN = 56', r.iN === 56);
  check('P2N required = 92.3 kW', near(r.P2req, 92.3, 0.05), r.P2req.toFixed(2));
  check('Peak check 73.5 kW', near(r.Ppeak, 73.5, 0.1), r.Ppeak.toFixed(2));
  const b3 = r.candidates.find((c) => c.type === 'B3');
  check('Selects B3 size 9 with P2N ≈ 100 kW', b3?.size === 9 && near(b3.P2N, 100, 0.5), `${b3?.type}${b3?.size} P2N=${b3?.P2N.toFixed(1)}`);
  const pgb = b3.cool.find((c) => c.kind === 'PGB');
  check('Fan cooling PG = 169·0.75 = 126.75 kW ≥ 60.35 → fan adequate', near(pgb.PG, 126.75, 0.01) && b3.cooling === 'fan', `${b3.cooling}`);

  // --- gear trains
  for (const type of cat.TYPES) {
    for (const size of cat.catalogueSizes(type).filter((s, i, a) => i % 4 === 0 || s === a[a.length - 1])) {
      const ratios = cat.ratiosFor(type, size);
      for (const iN of [ratios[0], ratios[Math.floor(ratios.length / 2)], ratios[ratios.length - 1]]) {
        const tr = gt.designGearTrain({ type, env: cat.envelope(type, size), iN, beta: 12, alphaN: 20 });
        const dev = Math.abs(tr.iActual / iN - 1);
        const ok = tr.interference.length === 0 && dev < 0.06;
        if (!ok || size === 9) check(`${type}-${size} iN ${iN}: i=${tr.iActual.toFixed(3)} (${(dev * 100).toFixed(1)} %), interference ${tr.interference.length}, fits width ${tr.fitsWidth}`, ok);
        // mesh check: centre distance = (d1+d2)/2 for every helical stage
        for (const s of tr.stagesOut) if (s.kind === 'helical') {
          const p = tr.gears.find((g) => g.id === `g${s.k}p`), w = tr.gears.find((g) => g.id === `g${s.k}w`);
          const dist = Math.hypot(p.pos[0] - w.pos[0], p.pos[1] - w.pos[1]);
          if (!near(dist, (s.d1 + s.d2) / 2, 1e-9)) check(`${type}-${size} stage ${s.k} centre distance`, false);
        }
      }
    }
  }
  // rotation reversal per parallel mesh
  const h2 = gt.designGearTrain({ type: 'H2', env: cat.envelope('H2', 9), iN: 14 });
  check('H2: LSS same sense as HSS (two reversals)', Math.sign(h2.omega[2]) === 1);
  const h3 = gt.designGearTrain({ type: 'H3', env: cat.envelope('H3', 9), iN: 56 });
  check('H3: LSS opposite sense to HSS (three reversals)', Math.sign(h3.omega[3]) === -1);
  const b3t = gt.designGearTrain({ type: 'B3', env: cat.envelope('B3', 9), iN: 56 });
  const bs = b3t.stagesOut[0];
  check('B3 bevel |ω_wheel/ω_pinion| = z1/z2', near(Math.abs(b3t.omega[1]), bs.z1 / bs.z2, 1e-9), `${Math.abs(b3t.omega[1]).toFixed(4)} vs ${(bs.z1 / bs.z2).toFixed(4)}`);
  check('B3 actual ratio', near(b3t.iActual, 56, 56 * 0.06), `i=${b3t.iActual.toFixed(2)} stages ${b3t.stagesOut.map((s) => `${s.z1}/${s.z2}`).join(' · ')}`);

  // --- forces
  const f = fo.helicalForces(1000, 100, (15 * Math.PI) / 180, (20 * Math.PI) / 180);
  check('Ft = 2T/d = 20 kN', near(f.Ft, 20000, 1e-6));
  check('Fa = Ft·tanβ', near(f.Fa, 20000 * Math.tan((15 * Math.PI) / 180), 1e-6));
  check('αt from αn', near(f.alphaT * 180 / Math.PI, 20.6469, 1e-3), (f.alphaT * 180 / Math.PI).toFixed(4));
  const bl = fo.bearingLife({ C: 200, P: 40, n: 300, type: 'roller' });
  check('L10h roller (C/P=5, n=300)', near(bl.L10h, (1e6 / (60 * 300)) * 5 ** (10 / 3), 1e-6), bl.L10h.toFixed(0));

  // --- FFT: pure tone amplitude
  const N = 4096, fs = 4096, x = new Float32Array(N);
  for (let i = 0; i < N; i++) x[i] = 2 * Math.sin((2 * Math.PI * 256 * i) / fs);
  const sp = vib.spectrum(x, fs);
  check('FFT amplitude of 2.0 tone at 256 Hz', near(sp.mag[256], 2, 0.02), sp.mag[256].toFixed(3));

  // --- drive simulation
  const mkCfg = (extra = {}) => ({
    type: 'B3', size: 9, iN: 56, motorP: 75, motorN: 1480, supplyHz: 50, startMode: 'DOL', vfdHz: 50, accTime: 10, decTime: 10,
    loadTorqueRated: (9550 * 71) / 26, loadFactor: 1, loaded: true, application: 'conveyor', n2Rated: 26, ambient: 25, altitude: 0,
    cooling: 'fan', lube: 'splash', oilType: 'PAO', vg: 320, oilLevel: 100, oilQty: 42, weight: 890, T2Nnom: 35700,
    backstop: true, backstopShaft: 1, auxDrive: 'none', auxP: 3, auxN: 1450, auxRatio: 40, auxEta: 0.9, auxConn: 'ISS1', faults: {}, ...extra,
  });
  const sim = new ph.DriveSim();
  sim.configure(b3t, mkCfg()); sim.reset();
  sim.startMain(1);
  for (let k = 0; k < 20 * 60; k++) sim.step(1 / 60);
  const s1 = sim.sample();
  check('DOL start reaches running state', s1.state === 'MAIN_RUNNING', `state ${s1.state}, n1 ${s1.nHss.toFixed(0)} rpm, n2 ${s1.nLss.toFixed(2)} rpm`);
  check('n2 = n1 / i', near(Math.abs(s1.nLss), Math.abs(s1.nHss) / b3t.iActual, 1e-6));
  const T1 = (9550 * s1.Pin) / s1.nHss;
  check('Efficiency in plausible range (illustrative model)', s1.eta > 0.9 && s1.eta < 0.99, `η ${(s1.eta * 100).toFixed(1)} %, Ploss ${s1.Ploss.toFixed(2)} kW`);
  check('Energy balance at steady state: T_HSS·ω_HSS = P_in (no double-counted losses)', near(s1.Thss * s1.nHss / 9550, s1.Pin, 0.01), `T_HSS·ω = ${(s1.Thss * s1.nHss / 9550).toFixed(2)} kW vs P_in ${s1.Pin.toFixed(2)} kW`);
  check('P_in = P_out + P_loss', near(s1.Pin, s1.Pout + s1.Ploss, 0.005), `${s1.Pin.toFixed(2)} vs ${(s1.Pout + s1.Ploss).toFixed(2)} kW`);
  check('Reverse start rejected with backstop', sim.startMain(-1) === false);
  sim.powerFailure();
  for (let k = 0; k < 30 * 60; k++) sim.step(1 / 60);
  const s2 = sim.sample();
  check('Power failure: backstop holds (speed 0, locked)', Math.abs(s2.nHss) < 0.01 && /LOCKED/.test(s2.backstop), `${s2.backstop}, Tbs ${(s2.Tbs / 1000).toFixed(2)} kNm`);
  const expectedHold = (sim.TloadLss) / sim.iBsToLss;
  check('Holding torque at backstop ≈ load torque / ratio(bs→LSS)', near(s2.Tbs, expectedHold, expectedHold * 0.08), `${s2.Tbs.toFixed(0)} vs ${expectedHold.toFixed(0)} Nm`);

  const sim2 = new ph.DriveSim();
  sim2.configure(b3t, mkCfg({ backstop: false })); sim2.reset();
  sim2.startMain(1);
  for (let k = 0; k < 20 * 60; k++) sim2.step(1 / 60);
  sim2.powerFailure();
  for (let k = 0; k < 20 * 60; k++) sim2.step(1 / 60);
  check('Without backstop: loaded conveyor runs back', sim2.nHss < -1, `n1 ${sim2.nHss.toFixed(0)} rpm, runback ${sim2.runback.toFixed(2)} rev`);

  // aux interlocks
  const sim3 = new ph.DriveSim();
  sim3.configure(b3t, mkCfg({ auxDrive: 'maintenance', loaded: false })); sim3.reset();
  sim3.startMain(1);
  for (let k = 0; k < 10 * 60; k++) sim3.step(1 / 60);
  check('Aux start blocked while main runs', sim3.startAux(1) === false);
  sim3.stopMain();
  for (let k = 0; k < 60 * 60; k++) sim3.step(1 / 60);
  check('Aux start allowed after main stopped', sim3.startAux(1) === true, sim3.sample().state);
  for (let k = 0; k < 20 * 60; k++) sim3.step(1 / 60);
  const s3 = sim3.sample();
  const nAuxExp = 1450 / 40 / sim3.iAuxConnToLss;
  check('Aux output speed ≈ n_aux/(i_aux·i_main,remaining)', near(Math.abs(s3.nLss), nAuxExp, nAuxExp * 0.08), `n2 ${Math.abs(s3.nLss).toFixed(3)} rpm vs ${nAuxExp.toFixed(3)} (clutch ${s3.clutch})`);
  check('Main start blocked while aux runs', sim3.startMain(1) === false);
  check('Aux reverse rejected', sim3.startAux(-1) === false);

  // --- torque-limiting backstop: holds below its slip torque, slips (without exceeding it) above
  const steps = (S, sec) => { for (let k = 0; k < sec * 60; k++) S.step(1 / 60); };
  const runDown = (extra) => { const S = new ph.DriveSim(); S.configure(b3t, mkCfg(extra)); S.reset(); S.startMain(1); steps(S, 15); S.powerFailure(); steps(S, 20); return S; };
  const tl = runDown({ backstopType: 'torqueLimiting', backstopSlip: 1.2 });
  check('Torque-limiting backstop holds a load below its slip torque', Math.abs(tl.nHss) < 0.01 && /LOCKED/.test(tl.backstop), `${tl.backstop}, Tbs ${(tl.Tbs / 1000).toFixed(2)} kNm`);
  const ts = runDown({ backstopType: 'torqueLimiting', backstopSlip: 0.3 });
  check('Torque-limiting backstop slips above its slip torque', ts.nHss < -1 && /SLIPPING/.test(ts.backstop) && !/fault/.test(ts.backstop), `${ts.backstop}, n1 ${ts.nHss.toFixed(0)} rpm`);
  check('Slipping backstop transmits exactly its slip torque', near(ts.Tbs, ts.TbsSlip, 1e-6) && ts.TbsPeak <= ts.TbsSlip + 1e-6, `${ts.Tbs.toFixed(0)} Nm, limit ${ts.TbsSlip.toFixed(0)} Nm`);
  check('Slipping is slower than running back without a backstop', Math.abs(ts.nHss) < Math.abs(sim2.nHss), `${ts.nHss.toFixed(0)} vs ${sim2.nHss.toFixed(0)} rpm`);

  // --- holding brake on the main drive side
  const br = runDown({ backstop: false, brake: true });
  check('Holding brake holds the loaded conveyor without a backstop', Math.abs(br.nHss) < 0.01 && /closed/.test(br.brake), br.brake);
  br.restorePower();
  check('Brake opens and the drive starts again', br.startMain(1) === true && (steps(br, 15), br.state === 'MAIN_RUNNING') && br.brake === 'open', `${br.state}, brake ${br.brake}`);
  const nb = runDown({});
  check('No brake fitted → brake state n/a', nb.brake === 'n/a');
  const ba = new ph.DriveSim(); ba.configure(b3t, mkCfg({ brake: true, auxDrive: 'maintenance', loaded: false })); ba.reset(); ba.startAux(1); steps(ba, 15);
  check('Brake is open while the auxiliary drive runs', ba.state === 'AUX_RUNNING' && ba.brake === 'open' && ba.nHss > 1, `${ba.state}, n1 ${ba.nHss.toFixed(1)} rpm`);

  // --- options board
  {
  const { DEFAULTS, derive } = await load('/src/app/config.js');
  const { optionBoard } = await load('/src/app/options.js');
  const { expertCheck } = await load('/src/app/expert.js');
  const { unitPatch } = await load('/src/app/config.js');
  const mk = (p = {}) => { const c = { ...structuredClone(DEFAULTS), ...p }; const d = derive(c); return { c, d, b: optionBoard(c, d), x: expertCheck(c, d) }; };
  const pick = (r, id, v) => r.b.find((o) => o.id === id)?.choices.find((q) => q.id === v);
  const IDS = ['backstop', 'aux', 'brake', 'cooling', 'lube', 'filter', 'heater', 'seal', 'sensors', 'lss', 'lantern', 'support'];
  const base = mk();
  check('Options board lists every option', IDS.every((i) => base.b.some((o) => o.id === i)) && base.b.length === IDS.length, base.b.map((o) => o.id).join(' '));
  const bad = [], badChoice = [], lost = [];
  for (const type of cat.TYPES) for (const mode of ['catalogue', 'generic']) for (const size of [cat.catalogueSizes(type)[0], cat.catalogueSizes(type).at(-1)]) {
    const u = { ...structuredClone(DEFAULTS), mode }; Object.assign(u, unitPatch(u, { type, size }));
    const r = mk(u);
    if (r.d.msgs.some((m) => m.level === 'error')) lost.push(`${type}-${size} ${mode}: ${r.d.msgs.find((m) => m.level === 'error').en}`);
    for (const o of r.b) {
      if (!o.name.en || !o.name.de || !o.what.en || !o.what.de || !o.when.en || !o.when.de) bad.push(`${o.id} texts`);
      if (o.choices.filter((q) => q.active).length !== 1) bad.push(`${type}-${size} ${o.id}: ${o.choices.filter((q) => q.active).length} active`);
      for (const q of o.choices) {
        if (!['documented', 'request', 'blocked'].includes(q.status) || !q.en || !q.de || !q.why?.en || !q.why?.de) bad.push(`${type} ${o.id}.${q.id}`);
        if (!Object.keys(q.patch).every((k) => k in DEFAULTS)) bad.push(`${o.id}.${q.id} patch key`);
        if (q.status === 'blocked') continue;
        const n = mk({ ...u, ...q.patch });
        if (!pick(n, o.id, q.id)?.active) badChoice.push(`${type}-${size} ${o.id}.${q.id} not active after choosing`);
        const e = n.d.msgs.find((m) => m.level === 'error');
        if (e) badChoice.push(`${type}-${size} ${mode} ${o.id}.${q.id}: ${e.en}`);
      }
    }
  }
  check('Every option has complete texts, one active variant and valid keys', bad.length === 0, bad.slice(0, 3).join(' | '));
  check('Every variant offered can be chosen without a configuration error (all types)', badChoice.length === 0, badChoice.slice(0, 3).join(' | '));
  check('Changing the gear unit type always gives a valid configuration', lost.length === 0, lost.slice(0, 3).join(' | '));
  check('Auxiliary drive: documented for B3 horizontal', pick(base, 'aux', 'maintenance').status === 'documented' && pick(base, 'aux', 'load').status === 'documented');
  const h3 = mk(unitPatch(DEFAULTS, { type: 'H3' }));
  check('Auxiliary drive: on request for helical H3', pick(h3, 'aux', 'maintenance').status === 'request');
  check('Auxiliary drive: not possible with output shaft on both sides (B)', pick(mk({ outputSide: 0 }), 'aux', 'load').status === 'blocked');
  check('Torque-limiting backstop: on request', pick(base, 'backstop', 'torqueLimiting').status === 'request');
  check('Backstop: blocked for B2SH 9', pick(mk(unitPatch(DEFAULTS, { type: 'B2' })), 'backstop', 'standard').status === 'blocked');
  check('Motor bell housing only for H units', pick(base, 'lantern', 'yes').status === 'blocked' && pick(h3, 'lantern', 'yes').status !== 'blocked');
  check('Changing to a helical unit keeps the auxiliary drive', unitPatch({ ...DEFAULTS, auxDrive: 'maintenance' }, { type: 'H3' }).auxDrive === undefined);

  // --- expert check
  const has = (r, id, lvl) => r.x.some((e) => e.id === id && (!lvl || e.level === lvl));
  check('Expert: catalogue example has no error or warning', !base.x.some((e) => e.level === 'error' || e.level === 'warn'), base.x.filter((e) => /error|warn/.test(e.level)).map((e) => e.id).join(' '));
  const inc = mk({ backstop: false });
  check('Expert: inclined conveyor without backstop → error with fix', has(inc, 'runback', 'error') && inc.x.find((e) => e.id === 'runback').fix?.patch.backstop === true);
  check('Expert: the offered fix removes the finding', !has(mk({ backstop: false, ...inc.x.find((e) => e.id === 'runback').fix.patch }), 'runback'));
  check('Expert: auxiliary drive → speed monitoring and interlock reminder', has(mk({ auxDrive: 'load' }), 'auxSafety', 'info'));
  check('Expert: maintenance drive on a loaded conveyor → warning', has(mk({ auxDrive: 'maintenance' }), 'auxLoad', 'warn') && !has(mk({ auxDrive: 'load' }), 'auxLoad'));
  check('Expert: no fan at 40 °C → thermal finding', has(mk({ cooling: 'none', ambient: 45, P2: 74 }), 'thermal') && !has(base, 'thermal', 'warn'));
  check('Expert: overloaded unit → service factor error', has(mk({ P2: 110, motorP: 132 }), 'service', 'error'));
  check('Expert: cold start without heater → warning', has(mk({ ambient: -25, vg: 460, oilType: 'mineral' }), 'cold', 'warn'));
  check('Expert: hollow shaft without support → warning', has(mk({ lss: 'H' }), 'support', 'warn') && !has(mk({ lss: 'H', torqueArm: true }), 'support', 'warn'));
  check('Expert: slip torque below the load → error', has(mk({ backstopType: 'torqueLimiting', backstopSlip: 0.5 }), 'slip', 'error') && !has(mk({ backstopType: 'torqueLimiting', backstopSlip: 1.2 }), 'slip', 'error'));
  check('Expert: every finding has EN and DE text and valid fix keys', [base, h3, inc, mk({ auxDrive: 'maintenance', lss: 'H', ambient: -30, cooling: 'coil', application: 'rollerTable' })].every((r) => r.x.every((e) => e.title.en && e.title.de && e.why.en && e.why.de && (!e.fix || (e.fix.en && e.fix.de && Object.keys(e.fix.patch).every((k) => k in DEFAULTS))))));
  }
} catch (e) {
  console.error(e);
  fails++;
} finally {
  await server.close();
}
console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
