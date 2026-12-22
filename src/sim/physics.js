/**
 * Drivetrain dynamics, operating states, interlocks, backstop, overrunning clutch, efficiency and
 * thermal model. Deterministic: advanced only with fixed sub-steps from `step(dt)`.
 *
 * Classification used in the UI:
 *   CALCULATED   exact relations (ω = 2πn/60, T = 9550·P/n, i_total = Πi, n_out = n_in/i, Ft = 2T/d, …)
 *   ILLUSTRATIVE models chosen for teaching (motor curve, fluid coupling curve, loss model, thermal RC model)
 *   CATALOGUE    values transcribed from MD 20.1 / BA 5010 (see data/catalog.js)
 */
import { thermalCapacity, interpTable, AMBIENT_T, F4, F5, altitudeFactor, OIL_LIMITS } from '../data/catalog.js';
import { ratioFromShaft } from './geartrain.js';
import { LUBE_ASSUME, dipLevel, immersion, levelPct, holdUp, isForced, oilLifeHours, minOilTemp } from './lubrication.js';
import { LUBE } from '../data/catalog.js';

export const TWO_PI = Math.PI * 2;
export const rpmToRad = (n) => (TWO_PI * n) / 60; // ω = 2π n / 60
export const torqueFromPower = (PkW, n) => (Math.abs(n) < 1e-6 ? NaN : (9550 * PkW) / n); // T = 9550 P / n — undefined at n = 0

export const STATES = ['STOPPED', 'MAIN_STARTING', 'MAIN_RUNNING', 'MAIN_STOPPING', 'AUX_STARTING', 'AUX_RUNNING', 'AUX_STOPPING', 'FAULT'];

/** Load characteristics per application (illustrative). gravity = share of rated LSS torque that is gravitational (reversing) */
export const APPLICATIONS = {
  conveyor: { gravity: 0.62, friction: 0.38, breakaway: 1.25, fan: 0, inertia: 30, shock: 0, cyclic: 0, label: 'Inclined belt conveyor' },
  elevator: { gravity: 0.85, friction: 0.15, breakaway: 1.15, fan: 0, inertia: 15, shock: 0, cyclic: 0, label: 'Bucket elevator' },
  kiln: { gravity: 0.0, friction: 0.75, breakaway: 1.6, fan: 0, inertia: 60, shock: 0, cyclic: 0.25, label: 'Rotary kiln' },
  crusher: { gravity: 0, friction: 0.55, breakaway: 1.2, fan: 0, inertia: 8, shock: 1.0, cyclic: 0, label: 'Crusher' },
  coolingTower: { gravity: 0, friction: 0.04, breakaway: 1.0, fan: 0.96, inertia: 25, shock: 0, cyclic: 0, label: 'Cooling tower fan' },
  rollerTable: { gravity: 0, friction: 0.6, breakaway: 1.3, fan: 0, inertia: 10, shock: 0.25, cyclic: 0, label: 'Steel mill roller table' },
  none: { gravity: 0, friction: 1, breakaway: 1.1, fan: 0, inertia: 4, shock: 0, cyclic: 0, label: 'Generic driven machine' },
};

/** Deterministic pseudo random (for shock loads) */
function lcg(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** Kinematic viscosity (mm²/s) from ISO VG and VI via Ubbelohde–Walther through the 40 °C and 100 °C points */
export function viscosityAt(T, vg = 320, oil = 'PAO') {
  const nu40 = vg;
  const nu100 = oil === 'PAO' ? (vg === 220 ? 25 : vg === 460 ? 44 : 34) : (vg === 220 ? 19 : vg === 460 ? 30 : 24); // illustrative typical values
  const W = (nu) => Math.log10(Math.log10(nu + 0.7));
  const t1 = Math.log10(313.15), t2 = Math.log10(373.15);
  const B = (W(nu40) - W(nu100)) / (t2 - t1);
  const A = W(nu40) + B * t1;
  const w = A - B * Math.log10(T + 273.15);
  return 10 ** (10 ** w) - 0.7;
}

export class DriveSim {
  constructor() {
    this.t = 0;
    this.rand = lcg(12345);
    this.cfg = null;
    this.events = [];
    this.reset();
  }

  /** Apply a configuration (gear train + operating parameters). Keeps dynamic state where sensible. */
  configure(train, cfg) {
    this.train = train;
    this.cfg = cfg;
    const i = train.iActual;
    this.i = i;
    // backstop and auxiliary connection shafts (indices into train.shafts)
    this.bsShaft = cfg.backstopShaft ?? 0;
    this.auxShaft = cfg.auxConn === 'ISS1' ? 1 : 0;
    this.iBsToLss = ratioFromShaft(train, this.bsShaft);
    this.iAuxConnToLss = ratioFromShaft(train, this.auxShaft);
    // signed relation: LSS ω = HSS ω · omega[last]
    this.kLss = train.omega[train.omega.length - 1];
    this.kBs = train.omega[this.bsShaft];
    this.kAux = train.omega[this.auxShaft];
    // dipping gears at the nominal level: peripheral speed factor v_rim = k · ω_HSS (for the splash hold-up)
    const dl = dipLevel(train);
    this.dip = immersion(train, dl.level).filter((g) => g.dips);
    this.vRimK = Math.max(0, ...this.dip.map((g) => g.ra * Math.abs(train.omega[g.shaft])));
    this.thermalCal = null;
  }

  /** Torque-limiting backstop: slip torque at the backstop shaft, set as a multiple of the rated load torque (illustrative) */
  get TbsSlip() {
    const c = this.cfg;
    return c.backstopType === 'torqueLimiting' ? (c.backstopSlip ?? 1.2) * c.loadTorqueRated / this.iBsToLss : Infinity;
  }

  reset() {
    this.rand = lcg(12345); // reseed: identical runs after every reset (deterministic video export)
    this.startT = undefined; this.auxStartT = null; this.auxSlowSince = null;
    this.state = 'STOPPED';
    this.fault = null;
    this.motorOn = false;
    this.auxOn = false;
    this.powerOK = true;
    this.dir = 1; // commanded direction (+1 forward = permitted backstop direction)
    this.nMotor = 0; // rpm
    this.nHss = 0; // rpm (turbine side for fluid coupling)
    this.nAuxMotor = 0;
    this.fRef = 0; // VFD output frequency
    this.backstop = 'free';
    this.bsLocked = false;
    this.brake = this.cfg?.brake ? 'closed · holding' : 'n/a'; // spring-applied: closed without power
    this.clutch = 'open';
    this.Tbs = 0;
    this.TbsPeak = 0;
    this.oilT = this.cfg?.ambient ?? 25;
    this.housingT = this.oilT;
    this.bearingT = this.oilT;
    this.hours = 0;
    this.runback = 0;
    // oil state
    this.oilRunH = 0; // operating hours accumulated since this run started (added to cfg.oilHours)
    this.lifeAcc = 0; // share of the oil service life consumed in this run (temperature weighted)
    this.levelLoss = 0; // % of the fill lost through a leaking seal
    this.holdUp = 0; // fraction of the fill held up in the housing / circuit while running
    this.heaterDemand = false; this.heaterOn = false; this.heaterImmersed = true;
    this.oilPressure = 0; this.oilFlow = 0; this.pressLowT = 0;
    this.levelStatic = this.cfg ? levelPct(this.fillPct(), this.oilT) : 100;
    this.levelDyn = this.levelStatic;
    this.lssAngle = 0;
    this.etaMeshLast = null; this.Tm = 0; this.Thss = 0; this.Tlss = 0; this.TloadLss = 0; this.Pin = 0; this.Pout = 0; this.Ploss = 0;
    this.eta = 0;
    this.history = [];
    this.lastSample = -1;
    this.events = [];
    this.alarms = new Set();
  }

  log(msg, level = 'info') {
    this.events.unshift({ t: this.t, msg, level });
    if (this.events.length > 60) this.events.length = 60;
  }

  // ---------------------------------------------------------------- permissives / commands
  /** Oil fill in % of nominal (cold) — configured level, faults and leakage */
  fillPct() {
    const c = this.cfg || {}, f = c.faults || {};
    return (c.oilLevel ?? 100) * (f.lowOil ? 0.72 : 1) * (f.highOil ? 1.18 : 1) - (this.levelLoss || 0);
  }

  lubeOK() {
    const c = this.cfg;
    const running = this.motorOn || this.auxOn;
    const sw = c.levelSwitch ?? true;
    // level limit switch = standstill monitoring; its signal is bridged during operation (BA 5010 §5.13)
    if (sw && !running && levelPct(this.fillPct(), this.oilT) < LUBE_ASSUME.minMarkPct) return { ok: false, why: 'Oil level below MIN mark (level limit switch, standstill monitoring)', key: 'level' };
    const tmin = minOilTemp(c);
    if (tmin != null && this.oilT < tmin) return { ok: false, why: `Oil below the minimum temperature for ${isForced(c) ? 'oil circulation' : 'dip lubrication'} (${tmin} °C, MD 20.1 2/7): heating required`, key: 'cold' };
    if (isForced(c) && (this.viscosity ?? 0) > 1800) return { ok: false, why: 'Operating viscosity above 1800 mm²/s — not permitted for oil circulation (MD 20.1 2/6): heat the oil first', key: 'visc' };
    if ((c.lube === 'motorPump' || c.lube === 'external') && c.faults?.pumpFail) return { ok: false, why: 'Forced-lubrication pump failure: no oil pressure', key: 'pump' };
    if (c.faults?.lowOil) return { ok: false, why: 'Insufficient lubrication (oil level / pressure switch)', key: 'low' };
    return { ok: true };
  }

  mainPermissives() {
    const c = this.cfg, list = [];
    list.push({ name: 'Auxiliary motor off', ok: !this.auxOn });
    list.push({ name: 'Auxiliary output speed = 0 (speed monitor)', ok: Math.abs(this.nAuxOut()) < 0.01 || c.auxDrive === 'none' });
    if (c.auxDrive !== 'none') list.push({ name: 'Speed monitoring healthy (mandatory, BA 5010 §3.18.1)', ok: !c.faults?.speedMon });
    const l = this.lubeOK();
    list.push({ name: `Lubrication${l.ok ? '' : ': ' + l.why}`, ok: l.ok });
    list.push({ name: 'Power supply available', ok: this.powerOK });
    list.push({ name: 'No active fault', ok: !this.fault });
    return list;
  }

  auxPermissives() {
    const c = this.cfg, list = [];
    list.push({ name: 'Auxiliary drive installed', ok: c.auxDrive !== 'none' });
    list.push({ name: 'Main motor switched off (electrical interlock)', ok: !this.motorOn });
    list.push({ name: 'Main drive at standstill', ok: Math.abs(this.nHss) < 1 && Math.abs(this.nMotor) < 1 });
    list.push({ name: 'Overrunning clutch healthy', ok: !c.faults?.clutch });
    list.push({ name: 'Speed monitoring healthy', ok: !c.faults?.speedMon });
    const l = this.lubeOK();
    list.push({ name: `Lubrication${l.ok ? '' : ': ' + l.why}`, ok: l.ok });
    list.push({ name: 'Power supply available', ok: this.powerOK });
    list.push({ name: 'No active fault', ok: !this.fault });
    return list;
  }

  startMain(direction = 1) {
    const c = this.cfg;
    if (direction < 0 && c.backstop) {
      this.log('REJECTED: reverse start against the backstop blocking direction. Starting against a backstop stalls the motor against a locked shaft — high current, shock torque in couplings and gears, possible sprag/backstop damage (BA 5010 §3.7: "Do not operate the motor adversely to the blocking direction").', 'error');
      return false;
    }
    const perm = this.mainPermissives().filter((p) => !p.ok);
    if (perm.length) { this.log(`Main start blocked: ${perm.map((p) => p.name).join('; ')}`, 'warn'); return false; }
    this.dir = direction;
    this.motorOn = true;
    this.startT = this.t;
    this.state = 'MAIN_STARTING';
    this.fRef = c.startMode === 'VFD' ? Math.max(this.fRef, 0.5) : c.supplyHz;
    this.log(`Main drive start (${c.startMode}, ${direction > 0 ? 'forward' : 'reverse'})`);
    return true;
  }

  stopMain() {
    if (!this.motorOn) return;
    this.motorOn = false;
    this.state = Math.abs(this.nHss) > 1 ? 'MAIN_STOPPING' : 'STOPPED';
    this.log('Main drive stop command');
  }

  startAux(direction = 1) {
    const c = this.cfg;
    if (c.auxDrive === 'none') { this.log('No auxiliary drive configured', 'warn'); return false; }
    if (direction < 0) {
      this.log('REJECTED: the auxiliary drive operates only in the same direction as the main drive (BA 5010 §3.18). A reverse command would load the overrunning clutch in its free-wheel sense and act against the backstop.', 'error');
      return false;
    }
    const perm = this.auxPermissives().filter((p) => !p.ok);
    if (perm.length) { this.log(`Auxiliary start blocked: ${perm.map((p) => p.name).join('; ')}`, 'warn'); return false; }
    this.auxOn = true;
    this.auxSlowSince = null;
    this.auxStartT = null;
    this.state = 'AUX_STARTING';
    this.log(`Auxiliary ${c.auxDrive} drive start`);
    return true;
  }

  stopAux() {
    if (!this.auxOn) return;
    this.auxOn = false;
    this.state = Math.abs(this.nAuxMotor) > 1 ? 'AUX_STOPPING' : 'STOPPED';
    this.log('Auxiliary drive stop command');
  }

  powerFailure() {
    this.powerOK = false;
    if (this.motorOn || this.auxOn) this.log('POWER FAILURE: all motors de-energised', 'error');
    this.motorOn = false; this.auxOn = false;
    this.fRef = 0;
    this.state = Math.abs(this.nHss) > 1 ? 'MAIN_STOPPING' : 'STOPPED';
  }
  restorePower() { this.powerOK = true; this.log('Power restored'); }

  tripFault(code, msg) {
    if (this.fault) return;
    this.fault = { code, msg };
    this.motorOn = false; this.auxOn = false;
    this.state = 'FAULT';
    this.log(`FAULT ${code}: ${msg}`, 'error');
  }
  resetFault() {
    if (!this.fault) return;
    if (Math.abs(this.nHss) > 1) { this.log('Fault reset only at standstill', 'warn'); return; }
    this.fault = null; this.state = 'STOPPED'; this.log('Fault reset');
  }

  nAuxOut() { // outer-ring (auxiliary gear unit output) speed referred to the connection shaft (rpm)
    return this.nAuxMotor / (this.cfg.auxRatio || 1);
  }

  // ---------------------------------------------------------------- torque models (illustrative)
  motorTorque(nSync, n, TN, sN) {
    // Kloss characteristic with breakdown slip sk; starting torque limited (≈2.2·TN)
    if (nSync === 0) return 0;
    const sk = 0.16;
    const Tk = 2.8 * TN;
    const s = (nSync - n) / nSync;
    const sAbs = Math.max(Math.abs(s), 1e-5);
    let T = (2 * Tk) / (sAbs / sk + sk / sAbs) * Math.sign(s);
    // calibrate so that T(sN) ≈ TN
    const Tn = (2 * Tk) / (sN / sk + sk / sN);
    T *= TN / Tn;
    if (Math.abs(s) > 0.6) T *= 0.85; // starting region dip
    return T;
  }

  fluidCouplingTorque(np, nt, TN, nN) {
    // FLUDEX-type characteristic (illustrative): T ∝ n_pump² · f(slip); 3 % slip at rated torque; limited by fill ≈ 1.8·TN
    if (Math.abs(np) < 1) return 0;
    const s = (np - nt) / np;
    const k = 1.8 * (1 - Math.exp(-Math.max(s, -0.2) / 0.037));
    return TN * (np / nN) ** 2 * k * Math.sign(np);
  }

  /** LSS load torque (positive = resisting forward motion) */
  loadTorqueLss(nLss) {
    const c = this.cfg;
    const app = APPLICATIONS[c.application] || APPLICATIONS.none;
    const Tr = c.loadTorqueRated * (c.loadFactor ?? 1); // Nm at LSS
    const grav = Tr * app.gravity * (c.loaded ? 1 : 0.08);
    // friction share split into a Coulomb part and a speed-proportional part (belt/idler/bucket drag, limits runback
    // speed — illustrative) so that grav + friction = rated torque at rated speed
    const kv = app.gravity > 0 ? Math.min(0.3, app.friction * 0.7) : 0;
    const loadK = c.loaded ? 1 : 0.35;
    let fric = Tr * (app.friction - kv) * loadK;
    const fan = Tr * app.fan * (nLss / (c.n2Rated || 1)) ** 2 * Math.sign(nLss);
    const visc = Tr * kv * loadK * (nLss / (c.n2Rated || 1));
    const moving = Math.abs(nLss) > 0.01;
    let T = grav + fan + visc;
    if (moving) T += fric * Math.sign(nLss);
    this._fricNow = moving ? fric * Math.sign(nLss) : 0;
    if (app.cyclic && moving) T += Tr * app.cyclic * Math.sin(this.lssAngle);
    if (app.shock && moving && c.loaded) {
      if (this.rand() < 0.012 * app.shock) this.shock = Tr * (0.6 + 1.4 * this.rand()) * app.shock;
      this.shock = (this.shock || 0) * 0.93;
      T += this.shock;
    }
    // static friction (breakaway) handled as available holding torque
    this._staticFric = fric * app.breakaway;
    return T;
  }

  /** Efficiency model: per-stage mesh loss (load dependent) + speed-dependent no-load loss (illustrative) */
  losses(PoutKW, nHss) {
    const c = this.cfg, tr = this.train;
    let etaMesh = 1;
    for (const s of tr.stagesOut) etaMesh *= s.kind === 'bevel' ? 0.988 : 0.993; // illustrative full-load mesh efficiencies
    const nu = viscosityAt(this.oilT, c.vg, c.oilType);
    const nuRef = viscosityAt(70, c.vg, c.oilType);
    const level = Math.max(0, this.levelDyn ?? c.oilLevel ?? 100) / 100;
    const sizeK = (c.T2Nnom ?? 30000) ** 0.66 / 900; // scales with unit size
    const nRel = Math.abs(nHss) / 1500;
    const churn = sizeK * 0.4 * nRel ** 1.4 * (nu / nuRef) ** 0.35 * (0.6 + 0.4 * level ** 2.2) * (1 + 0.15 * (tr.stages - 1));
    const bearings0 = sizeK * 0.25 * nRel * (nu / nuRef) ** 0.2;
    const seals = 0.03 * sizeK * nRel * (c.seal === 'taconite' ? 1.2 : 1);
    const fan = c.cooling === 'fan' || c.cooling === 'fanCoil' ? sizeK * 0.12 * nRel ** 3 : 0;
    const aux = (c.lube === 'motorPump' || c.lube === 'external' ? 0.75 : 0) + (c.cooling === 'oilAir' ? 0.55 : 0) + (c.cooling === 'oilWater' ? 0.37 : 0) + (this.heaterOn ? 2 : 0);
    const meshLoss = Math.abs(PoutKW) * (1 / etaMesh - 1);
    const faultK = 1 + (this.cfg.faults?.misalign ? 0.12 : 0) + (this.cfg.faults?.wear ? 0.08 : 0) + (this.cfg.faults?.lowOil ? 0.25 : 0) + (this.cfg.faults?.scuffing ? 0.3 : 0);
    const P0 = (churn + bearings0 + seals + fan) * (Math.abs(nHss) > 0.5 ? 1 : 0);
    return { mesh: meshLoss * faultK, churn, bearings: bearings0, seals, fan, aux, total: meshLoss * faultK + P0, etaMesh };
  }

  /** Dissipation coefficient (kW/K) from catalogue thermal capacity — calibrated so PG ↔ 100 °C at 20 °C ambient (see README) */
  calibrateThermal() {
    const c = this.cfg;
    const kind = { none: 'PGA', fan: 'PGB', coil: 'PGC15', fanCoil: 'PGD15' }[c.cooling] || 'PGA';
    let pg = thermalCapacity(c.type, c.size, c.iN, Math.max(1000, Math.min(1800, c.motorN)), kind);
    let estimated = false;
    if (!pg) {
      const base = thermalCapacity(c.type, c.size, c.iN, Math.max(1000, Math.min(1800, c.motorN)), 'PGA');
      const fac = { PGB: 2.1, PGC15: 2.6, PGD15: 3.6 }[kind] || 1;
      if (base) pg = { kW: base.kW * fac, interpolated: true };
      else {
        const e = this.train.env; // surface-area estimate
        const A = 2 * (e.L * e.W + e.L * e.H + e.W * e.H);
        pg = { kW: 18 * A * (kind === 'PGA' ? 1 : 2) };
      }
      estimated = true;
    }
    // loss at PG transmitted at rated n1 (iterate eta model at 70 °C)
    const saveT = this.oilT; this.oilT = 70;
    const L = this.losses(pg.kW, c.motorN);
    this.oilT = saveT;
    const Tlim = 100;
    let k = L.total / (Tlim - 20);
    let kExtra = 0;
    if (c.cooling === 'oilAir') kExtra = (c.coolerKW ?? 30) / 40; // cooler rated at ΔT(oil-air) = 40 K
    if (c.cooling === 'oilWater') kExtra = (c.coolerKW ?? 45) / 35;
    this.thermalCal = { PG: pg.kW, kind, estimated, k, kExtra, Tlim };
    return this.thermalCal;
  }

  // ---------------------------------------------------------------- integration
  step(dtTotal, thermalScale = 1) {
    if (!this.cfg) return;
    const sub = Math.max(1, Math.ceil(dtTotal / (1 / 400)));
    const dt = dtTotal / sub;
    for (let k = 0; k < sub; k++) this.substep(dt, thermalScale);
  }

  substep(dt, thermalScale) {
    const c = this.cfg;
    const i = this.i;
    const kL = this.kLss; // ω_LSS / ω_HSS (signed)
    const TN = (9550 * c.motorP) / c.motorN; // rated motor torque (Nm) — T = 9550 P/n at rated speed
    const nSyncN = c.supplyHz * 60 / 2; // 4-pole
    const sN = (nSyncN - c.motorN) / nSyncN;
    const nLss = this.nHss * kL;
    this.lssAngle += rpmToRad(nLss) * dt;

    // ---- main motor electromagnetic torque
    let Tm = 0;
    if (this.motorOn && this.powerOK) {
      if (c.startMode === 'VFD') {
        const fTarget = c.vfdHz;
        const rateUp = c.supplyHz / Math.max(0.2, c.accTime), rateDn = c.supplyHz / Math.max(0.2, c.decTime);
        this.fRef = this.fRef < fTarget ? Math.min(fTarget, this.fRef + rateUp * dt) : Math.max(fTarget, this.fRef - rateDn * dt);
        const nSync = this.dir * this.fRef * 30;
        Tm = this.motorTorque(nSync, this.nMotor, TN, sN);
        const lim = 1.5 * TN; // converter current limit (illustrative)
        Tm = Math.max(-lim, Math.min(lim, Tm));
      } else {
        Tm = this.motorTorque(this.dir * nSyncN, this.nMotor, TN, sN);
      }
    } else if (c.startMode === 'VFD' && !this.motorOn && this.powerOK && c.vfdRampStop && Math.abs(this.nMotor) > 1 && this.state === 'MAIN_STOPPING') {
      // controlled ramp-down
      this.fRef = Math.max(0, this.fRef - (c.supplyHz / Math.max(0.2, c.decTime)) * dt);
      Tm = this.motorTorque(Math.sign(this.nMotor) * this.fRef * 30, this.nMotor, TN, sN);
      Tm = Math.max(-1.5 * TN, Math.min(1.5 * TN, Tm));
    }
    this.Tm = Tm;

    // ---- inertias (kg m²): motor, gearbox (HSS-referred), load (LSS) — illustrative scaling with rated power
    const Jm = 0.004 * c.motorP ** 1.25 + 0.05;
    const Jg = 0.002 * c.motorP + 0.02;
    const app = APPLICATIONS[c.application] || APPLICATIONS.none;
    const JloadLss = (c.loadInertia ?? 1) * app.inertia * (c.loadTorqueRated / 1000) * 30;
    const JloadHss = JloadLss * kL * kL;

    // ---- load torque referred to the HSS (power-flow-dependent efficiency)
    // Load evaluated in the forward-positive frame q = n_HSS·|k_L| (independent of the LSS sense of rotation,
    // which reverses with every external parallel-axis mesh). Positive T resists forward motion.
    const q = this.nHss * Math.abs(kL);
    const TloadLss = this.loadTorqueLss(q);
    this.TloadLss = TloadLss;
    // mesh (load-dependent) efficiency only: speed-dependent no-load losses act separately as the drag torque below
    const eta = this.etaMeshLast || 0.97;
    const forward = TloadLss * Math.sign(q || this.dir) >= 0; // load absorbs power → losses add to input
    const etaUse = Math.abs(q) < 0.01 ? 1 : eta; // static holding: no power flow
    const TloadHss = TloadLss * Math.abs(kL) * (forward ? 1 / etaUse : etaUse); // power balance T_HSS·ω_HSS = T_LSS·ω_LSS / η

    // ---- auxiliary drive & overrunning clutch
    // Connection shaft speed n_conn = n_HSS · k_aux (signed about its own axis). The forward sense of the
    // connection shaft is sign(k_aux). Torque referral by power balance: T_HSS,eq = T_conn · k_aux.
    let TauxHss = 0;
    let JauxHss = 0;
    const nConn = this.nHss * this.kAux;
    const dirConn = Math.sign(this.kAux) || 1;
    if (c.auxDrive !== 'none') {
      const TNa = (9550 * c.auxP) / c.auxN;
      const r = c.auxRatio || 1;
      const nOuter = Math.abs(this.nAuxOut()); // outer ring speed in the connection shaft's forward sense
      const nInner = nConn * dirConn; // inner ring (connection shaft) speed in its forward sense
      const clutchLocked = c.faults?.clutch; // failed (seized) clutch transmits in both directions
      // sprag clutch transmits when the outer ring tries to overtake the inner ring in the forward sense
      // once engaged it stays engaged while the auxiliary motor drives (no chatter); disengages when the
      // main drive overtakes (inner ring faster) or the auxiliary motor is switched off
      const engaged = clutchLocked || (this.auxOn && (this.clutchEngaged || nOuter >= nInner - 0.05));
      this.clutchEngaged = engaged && this.auxOn;
      this.clutch = clutchLocked ? 'seized (fault)' : engaged && this.auxOn ? 'engaged (aux drives)' : Math.abs(nConn) > 1 ? 'free-wheeling (main drives)' : 'open';
      if (engaged && (this.auxOn || clutchLocked)) {
        // rigid connection: the auxiliary motor turns with the connection shaft
        this.nAuxMotor = nConn * dirConn * r;
        JauxHss = (0.003 * c.auxP + 0.004) * (r * this.kAux) ** 2;
        if (this.auxOn && this.powerOK) {
          const Ta = this.motorTorque(c.auxN / 0.96, this.nAuxMotor, TNa, 0.04);
          TauxHss = Ta * r * (c.auxEta ?? 0.9) * Math.abs(this.kAux);
          this.Taux = Ta;
          // overload: required torque beyond breakdown → stall → trip
          const reqAtMotor = Math.abs(TloadLss) / ((c.auxRatio || 1) * this.iAuxConnToLss * (c.auxEta ?? 0.9) * 0.97);
          this.auxLoadRatio = reqAtMotor / TNa;
          // motor protection: immediate trip far beyond breakdown torque, or a stall lasting > 4 s (illustrative relay)
          const slow = Math.abs(this.nAuxMotor) < 0.2 * c.auxN;
          if (!slow) this.auxSlowSince = null; else if (this.auxSlowSince == null) this.auxSlowSince = this.t;
          const stalled = slow && this.auxSlowSince != null && this.t - this.auxSlowSince > 4;
          if ((this.auxLoadRatio > 2.6 && slow && this.t - (this.auxStartT || 0) > 1.5) || stalled) {
            this.tripFault('AUX-OVL', c.auxDrive === 'maintenance'
              ? 'Auxiliary motor overload: a MAINTENANCE drive may only move the conveyor under no-load conditions (BA 5010 §3.18.1).'
              : 'Auxiliary motor overload: required torque exceeds the load auxiliary drive capacity.');
          }
        } else this.Taux = 0;
        // failed clutch while main drive runs: aux drive is back-driven to overspeed
        if (clutchLocked && this.motorOn && Math.abs(this.nAuxMotor) > 1.15 * c.auxN) {
          if (!c.faults?.speedMon) this.tripFault('AUX-OVS', 'Speed monitor detected auxiliary output speed > 0 while the main drive runs (overrunning clutch fault). Main drive switched off (BA 5010 §3.18.1).');
          else if (!this.alarms.has('ovs')) { this.alarms.add('ovs'); this.log('DANGER: clutch seized AND speed monitoring failed — auxiliary drive back-driven far above rated speed. BA 5010 warns the auxiliary drive can break apart explosively. This is why speed monitoring is mandatory.', 'error'); }
        }
      } else {
        // free-wheel: aux drive spins on its own
        const Ta = this.auxOn && this.powerOK ? this.motorTorque(c.auxN / 0.96, this.nAuxMotor, TNa, 0.04) : 0;
        const Ja = 0.003 * c.auxP + 0.004;
        const drag = 0.02 * TNa * Math.sign(this.nAuxMotor);
        this.nAuxMotor += ((Ta - drag) / Ja) * dt * 60 / TWO_PI;
        if (!this.auxOn && Math.abs(this.nAuxMotor) < 2) this.nAuxMotor = 0;
        this.Taux = Ta;
      }
      if (this.auxOn && this.state === 'AUX_STARTING' && this.auxStartT == null) this.auxStartT = this.t;
    }

    // ---- fluid coupling (two-mass) or rigid coupling (one mass)
    let Tc; // torque into HSS from motor side
    if (c.startMode === 'FLUDEX') {
      Tc = this.fluidCouplingTorque(this.nMotor, this.nHss, TN, c.motorN);
      const dnm = ((Tm - Tc - 0.004 * TN * Math.sign(this.nMotor)) / (Jm * 0.7)) * dt * 60 / TWO_PI;
      this.nMotor += dnm;
    } else {
      Tc = Tm;
    }

    // ---- HSS equation of motion (rigid gear train + load), with friction / backstop constraints
    const Jeq = (c.startMode === 'FLUDEX' ? Jm * 0.3 + Jg : Jm + Jg) + JloadHss + JauxHss;
    this.Jeq = Jeq;
    // no-load (churning/bearing) losses act as a drag torque; mesh losses are in η above
    const P0 = this.lossBreakdown ? this.lossBreakdown.churn + this.lossBreakdown.bearings + this.lossBreakdown.seals + this.lossBreakdown.fan : 0;
    const dragT = Math.abs(this.nHss) > 0.5 ? (P0 * 1000) / Math.max(rpmToRad(Math.abs(this.nHss)), 20) * Math.sign(this.nHss) : 0;
    let Tnet = Tc + TauxHss - TloadHss - dragT;
    let a = Tnet / Jeq; // rad/s²
    let w = rpmToRad(this.nHss) + a * dt;
    // static friction hold at standstill
    const TstaticHss = (this._staticFric || 0) * Math.abs(kL);
    const Tgrav = (TloadLss - (this._fricNow || 0)) * Math.abs(kL);
    if (Math.abs(this.nHss) < 0.5 && Math.abs(Tc + TauxHss - Tgrav) < TstaticHss && !(this.motorOn && Math.abs(Tm) > 0) && !(this.auxOn && TauxHss > 0)) {
      w = 0;
    }
    // holding brake on the main drive side: spring-applied, released while a motor is energised (BA 5010 §3.18.3: it must
    // be open for the auxiliary drive); closes near standstill. Brake torque 2·T_N is illustrative.
    this.brake = 'n/a';
    if (c.brake) {
      this.brake = 'open';
      if (!this.motorOn && !this.auxOn && Math.abs(this.nHss) < 0.05 * c.motorN) {
        const Tb = 2 * TN;
        const w0 = rpmToRad(this.nHss);
        const dir = Math.abs(this.nHss) > 0.01 ? Math.sign(this.nHss) : Math.sign(Tnet);
        const rest = Tnet - dir * Tb;
        const wb = w0 + (rest / Jeq) * dt;
        if (Math.abs(this.nHss) <= 0.01 ? Math.abs(Tnet) <= Tb : Math.sign(wb) !== dir) { w = 0; Tnet = 0; a = 0; this.brake = 'closed · holding'; }
        else { w = wb; Tnet = rest; a = rest / Jeq; this.brake = 'closed · braking'; }
      }
    }
    // backstop: blocks rotation opposite to the permitted direction (at its shaft)
    this.backstop = 'n/a';
    if (c.backstop) {
      const wBs = w * this.kBs; // signed about backstop shaft axis
      const permittedSign = Math.sign(this.kBs); // forward HSS rotation maps to this sense
      const nBs = (w * this.kBs * 60) / TWO_PI;
      const liftOff = c.backstopLiftOff ?? 350;
      if (wBs * permittedSign < 0 || (Math.abs(w) < 1e-6 && Tnet < 0)) {
        // reverse motion attempted → sprags wedge between inner and outer ring
        const wasLocked = this.bsLocked;
        // engagement spike: kinetic energy of any reverse speed absorbed in a short, stiff engagement (illustrative 15 ms)
        const impact = wasLocked ? 0 : (Math.abs(rpmToRad(this.nHss)) * Jeq) / 0.015;
        w = 0;
        this.Tbs = Math.abs(Tnet / this.kBs); // static holding torque at the backstop shaft
        const slips = this.Tbs > this.TbsSlip || (this.TbsSlip < Infinity && this.nHss < -0.01);
        this.TbsPeak = Math.max(this.TbsPeak, Math.min(this.TbsSlip, this.Tbs + impact / Math.abs(this.kBs)));
        this.backstop = 'LOCKED · holding reverse load';
        if (!wasLocked && !slips && (Math.abs(this.TloadLss) > 1)) this.log(`Backstop engaged: holding ${(this.Tbs / 1000).toFixed(2)} kNm at ${this.train.shafts[this.bsShaft].label} (≙ ${(Math.abs(this.TloadLss) / 1000).toFixed(1)} kNm at the LSS)`);
        this.bsLocked = true;
        if (slips) { // friction pack slips: the sprags stay wedged, the reverse motion is braked with the slip torque
          this.bsLocked = false;
          this.Tbs = this.TbsSlip;
          w = rpmToRad(this.nHss) + ((Tnet + this.TbsSlip * Math.abs(this.kBs)) / Jeq) * dt;
          if (w > 0) w = 0;
          this.backstop = 'SLIPPING · torque limited';
          if (w < 0 && !this.alarms.has('slip')) { this.alarms.add('slip'); this.log(`Torque-limiting backstop slips at ${(this.TbsSlip / 1000).toFixed(2)} kNm: the load is lowered under braking instead of overloading the gear unit`, 'warn'); }
        } else this.alarms.delete('slip');
        if (c.faults?.backstop) { // failed backstop slips: reverse rotation continues, partially braked
          w = rpmToRad(this.nHss) + a * dt * 0.6;
          this.backstop = 'SLIPPING (backstop fault)';
          this.bsLocked = false;
        }
      } else {
        this.bsLocked = false;
        this.Tbs = 0;
        this.backstop = Math.abs(nBs) >= liftOff ? 'free-wheeling · sprags lifted (wear-free)' : Math.abs(nBs) > 0.5 ? 'free-wheeling · sprags in contact' : 'free';
      }
    }
    this.nHss = (w * 60) / TWO_PI;
    if (c.startMode !== 'FLUDEX') this.nMotor = this.nHss;
    // rigidly connected auxiliary drive follows the connection shaft after integration
    if (c.auxDrive !== 'none' && (this.clutchEngaged || c.faults?.clutch)) this.nAuxMotor = this.nHss * this.kAux * dirConn * (c.auxRatio || 1);

    // ---- clamp near zero when stopped
    if (!this.motorOn && !this.auxOn && Math.abs(this.nHss) < 0.05 && Math.abs(Tnet) < TstaticHss + 1) this.nHss = 0;
    if (c.startMode === 'FLUDEX' && !this.motorOn && Math.abs(this.nMotor) < 1) this.nMotor = 0;

    // ---- runback (no backstop)
    if (!c.backstop && this.nHss * Math.sign(this.dir || 1) < -0.5 && (this.cfg.application === 'conveyor' || this.cfg.application === 'elevator') && c.loaded) {
      if (!this.alarms.has('runback')) { this.alarms.add('runback'); this.log('RUNBACK: without a backstop the loaded conveyor drives the gear unit and motor in reverse — material falls back to the loading point (MD 20.1 10/23).', 'error'); }
      this.runback += Math.abs(nLss) / 60 * dt;
    } else if (c.backstop && this.nHss < -0.5 && c.loaded) this.runback += Math.abs(nLss) / 60 * dt; // slipping or failed backstop
    else if (this.nHss >= 0) this.alarms.delete('runback');

    // ---- torques, power, efficiency
    const nL = this.nHss * kL;
    this.nLss = nL;
    this.Thss = Tc + TauxHss;
    this.Tlss = TloadLss + (Jeq - (Jm + Jg)) * a / kL * 0; // displayed: load torque at LSS (dynamic part shown separately)
    this.Tdyn = JloadLss * a * kL;
    const PoutKW = (TloadLss * rpmToRad(this.nHss * Math.abs(kL))) / 1000;
    const L = this.losses(PoutKW, this.nHss);
    this.lossBreakdown = L;
    const PinKW = Math.abs(PoutKW) + L.total * (Math.abs(this.nHss) > 0.5 ? 1 : 0);
    this.Pout = PoutKW;
    this.Pin = PoutKW >= 0 ? PinKW : PoutKW + L.total; // overhauling: power flows back
    this.Ploss = L.total + L.aux;
    this.PlossLast = L.total;
    this.etaLast = Math.abs(PoutKW) > 0.05 ? Math.max(0.5, Math.min(0.995, Math.abs(PoutKW) / (Math.abs(PoutKW) + L.total))) : this.etaLast || 0.95;
    this.eta = Math.abs(PoutKW) > 0.05 ? this.etaLast : 0;
    if (Math.abs(PoutKW) > 0.05) this.etaMeshLast = Math.max(0.5, Math.min(0.999, Math.abs(PoutKW) / (Math.abs(PoutKW) + L.mesh)));

    // ---- state machine bookkeeping
    if (this.motorOn) {
      this.startT ??= this.t;
      const target = c.startMode === 'VFD' ? c.vfdHz * 30 * (1 - sN) : c.motorN;
      if (Math.abs(this.nHss) >= 0.97 * target && this.state === 'MAIN_STARTING') { this.state = 'MAIN_RUNNING'; this.log(`Main drive at speed (start time ${(this.t - this.startT).toFixed(1)} s)`); }
      if (this.state === 'MAIN_STARTING' && this.t - this.startT > 25 && Math.abs(this.nHss) < 0.3 * target) this.tripFault('STALL', 'Main motor failed to accelerate (locked rotor / overload).');
    } else {
      this.startT = undefined;
    }
    if (this.auxOn) {
      const target = c.auxN / (c.auxRatio || 1) * 0.95;
      if (this.state === 'AUX_STARTING' && Math.abs(this.nAuxOut()) >= target) this.state = 'AUX_RUNNING';
    } else this.auxStartT = undefined;
    if (!this.motorOn && !this.auxOn && !this.fault) {
      if (Math.abs(this.nHss) < 0.5 && Math.abs(this.nAuxMotor) < 1) this.state = 'STOPPED';
      else if (Math.abs(this.nAuxMotor) > 1 && Math.abs(this.nHss) < 0.5) this.state = 'AUX_STOPPING';
      else if (this.state !== 'AUX_STOPPING') this.state = 'MAIN_STOPPING';
    }

    // ---- thermal (RC model, accelerated by thermalScale)
    if (!this.thermalCal) this.calibrateThermal();
    const tc = this.thermalCal;
    const amb = c.ambient;
    let k = tc.k * altitudeFactor(c.altitude || 0, tc.kind !== 'PGA' && tc.kind !== 'PGB');
    if ((c.cooling === 'fan' || c.cooling === 'fanCoil') && !c.faults?.blockedAir) k *= 0.45 + 0.55 * Math.min(1, Math.abs(this.nHss) / 1500); // shaft fan depends on speed
    if (c.faults?.blockedAir) k *= c.cooling === 'fan' || c.cooling === 'fanCoil' ? 0.4 : 0.7;
    let kx = tc.kExtra;
    if (c.faults?.coolerFail) { kx = 0; if (c.cooling === 'coil' || c.cooling === 'fanCoil') k *= 0.55; }
    const oilMass = (c.oilQty || 40) * 0.87 * Math.max(0.3, this.fillPct() / 100);
    const C = oilMass * 1.9 + (c.weight || 800) * 0.5 * 0.45; // kJ/K
    const Qin = this.Ploss - L.aux + (this.heaterOn ? 2.0 : 0);
    const Qout = k * (this.oilT - amb) + kx * Math.max(0, this.oilT - (c.cooling === 'oilWater' ? 25 : amb));
    this.thermal = { Qin, Qout, k, kx, C, PG: tc.PG, kind: tc.kind, estimated: tc.estimated };
    this.oilT += ((Qin - Qout) / C) * dt * thermalScale;
    this.housingT = amb + (this.oilT - amb) * 0.82;
    const bearingRise = 4 + 10 * Math.min(1.5, Math.abs(this.nHss) / 1500) * (0.5 + 0.5 * Math.min(2, Math.abs(TloadLss) / (c.loadTorqueRated || 1))) * (c.faults?.bearingOuter || c.faults?.bearingInner ? 1.8 : 1) * (c.faults?.lowOil || this.starved ? 1.6 : 1);
    this.bearingT += ((this.oilT + (Math.abs(this.nHss) > 1 ? bearingRise : 0) - this.bearingT) * 0.05) * dt * thermalScale;
    if (this.oilT > (c.oilType === 'PAO' ? 100 : 90)) {
      if (!this.alarms.has('hot')) { this.alarms.add('hot'); this.log(`Oil temperature above the permissible continuous value (${c.oilType === 'PAO' ? 100 : 90} °C, MD 20.1 2/7)`, 'warn'); }
    } else this.alarms.delete('hot');
    if (this.oilT > (c.oilType === 'PAO' ? 110 : 100) && (this.motorOn || this.auxOn)) this.tripFault('OIL-HOT', 'Oil over-temperature trip');
    // lubrication starvation while running
    if ((this.motorOn || this.auxOn) && !this.lubeOK().ok) {
      if (!this.alarms.has('lube')) { this.alarms.add('lube'); this.log(`Lubrication permissive lost while running: ${this.lubeOK().why}`, 'error'); }
      if (this.t % 5 < dt) this.tripFault('LUBE', this.lubeOK().why);
    }

    // ---- oil pressure / flow (forced lubrication)
    const nu = viscosityAt(this.oilT, c.vg, c.oilType);
    this.viscosity = nu;
    const flowK = (c.T2Nnom / 30000) ** 0.6;
    if (c.lube === 'shaftPump') {
      // flange pump driven by the gear unit: delivery ∝ speed, independent of the direction of rotation (BA 5010 §5.5.2)
      this.oilFlow = 18 * flowK * Math.abs(this.nHss) / 1500; // l/min
      this.oilPressure = this.oilFlow > 0.1 ? 0.25 + 1.6 * (this.oilFlow / (18 * flowK)) * (nu / 100) ** 0.3 : 0;
    } else if (isForced(c)) {
      const on = !c.faults?.pumpFail && this.powerOK;
      this.oilFlow = on ? 20 * flowK : 0;
      this.oilPressure = on ? Math.min(6, 1.5 + 0.9 * (nu / 150) ** 0.5) : 0;
    } else { this.oilFlow = 0; this.oilPressure = 0; }
    if (c.faults?.lowOil && this.oilPressure > 0) this.oilPressure *= 0.3; // pump sucks air
    const contam = c.contamination ?? 16; // ISO 4406 code (first number, illustrative)
    this.filterDp = c.filter && this.oilFlow > 0 ? 0.15 * (this.oilFlow / 20) * (nu / 68) ** 0.6 * 2 ** ((contam - 16) / 2) : 0;
    // pressure monitor "0.5 bar falling" (MD 20.1 10/8, BA 5010 §5.5.2): trips the drive after a start-up bridging time
    const pm = LUBE.pressureMonitor_bar;
    if (isForced(c) && this.motorOn && this.t - (this.startT ?? this.t) > 6) {
      if (this.oilPressure < pm) {
        this.pressLowT += dt;
        if (!this.alarms.has('press')) { this.alarms.add('press'); this.log(`Oil pressure ${this.oilPressure.toFixed(2)} bar below the pressure-monitor setpoint ${pm} bar`, 'error'); }
        if (this.pressLowT > 2) this.tripFault('LUBE-P', `Pressure monitor: oil pressure below ${pm} bar`);
      } else { this.pressLowT = 0; this.alarms.delete('press'); }
    }

    // ---- oil level: thermal expansion, hold-up while running, leakage
    const wHss = rpmToRad(Math.abs(this.nHss));
    const pumping = this.oilFlow > 0.1;
    const hu = holdUp(this.vRimK * wHss, c, pumping);
    this.holdUp += (hu - this.holdUp) * Math.min(1, dt / 4); // drains back / builds up within seconds
    if (c.faults?.sealLeak && Math.abs(this.nHss) > 1) this.levelLoss += LUBE_ASSUME.leakRate * dt * thermalScale / 3600;
    const fill = this.fillPct();
    this.levelStatic = levelPct(fill, this.oilT, 0);
    this.levelDyn = levelPct(fill, this.oilT, this.holdUp);
    this.starved = (this.motorOn || this.auxOn) && this.levelDyn < 60;
    if (this.starved) { if (!this.alarms.has('starve')) { this.alarms.add('starve'); this.log('Oil level so low that the wheels no longer dip properly — oil starvation, bearing temperatures rise', 'error'); } }
    else this.alarms.delete('starve');

    // ---- oil heater with temperature monitor; elements must be completely immersed (BA 5010 §5.11)
    if (c.heater) {
      const [on, off] = LUBE_ASSUME.thermostat;
      if (this.oilT < on) this.heaterDemand = true; else if (this.oilT > off) this.heaterDemand = false;
      this.heaterImmersed = this.levelDyn > 40;
      this.heaterOn = this.heaterDemand && this.heaterImmersed && this.powerOK;
      if (this.heaterDemand && !this.heaterImmersed) { if (!this.alarms.has('heaterDry')) { this.alarms.add('heaterDry'); this.log('Heater interlocked: heating elements not completely immersed in oil (fire hazard, BA 5010 §5.11)', 'error'); } }
      else this.alarms.delete('heaterDry');
    } else { this.heaterOn = false; this.heaterDemand = false; }

    // ---- oil ageing: service life halves per +10 K above 80 °C (BA 5010 §10.1.1)
    const dtH = dt * thermalScale / 3600;
    this.lifeAcc += dtH / oilLifeHours(c.oilType, this.oilT);
    if (Math.abs(this.nHss) > 1) this.oilRunH += dtH;

    // ---- operating hours
    if (Math.abs(this.nHss) > 1) this.hours += dt * thermalScale / 3600;
    this.t += dt;
  }

  /** Snapshot for UI / charts */
  sample() {
    const c = this.cfg;
    const s = this.train.omega.map((w) => w * this.nHss);
    return {
      t: this.t, nMotor: this.nMotor, nHss: this.nHss, nLss: this.nLss || 0, shaftRpm: s,
      Tm: this.Tm, Thss: this.Thss, Tlss: this.TloadLss, Tdyn: this.Tdyn || 0,
      Pin: this.Pin, Pout: this.Pout, Ploss: this.Ploss, eta: this.eta,
      oilT: this.oilT, bearingT: this.bearingT, housingT: this.housingT,
      oilP: this.oilPressure, oilFlow: this.oilFlow, filterDp: this.filterDp, viscosity: this.viscosity,
      backstop: c.backstop ? this.backstop : 'not fitted', Tbs: this.Tbs, TbsPeak: this.TbsPeak, TbsSlip: this.TbsSlip, brake: this.brake,
      clutch: c.auxDrive !== 'none' ? this.clutch : 'n/a', nAuxMotor: this.nAuxMotor, nAuxOut: this.nAuxOut(),
      state: this.state, fault: this.fault, hours: this.hours, runback: this.runback, thermal: this.thermal,
      fRef: this.fRef,
      levelStatic: this.levelStatic, levelDyn: this.levelDyn, holdUp: this.holdUp, fill: this.fillPct(),
      heaterOn: this.heaterOn, heaterImmersed: this.heaterImmersed, starved: !!this.starved,
      oilHours: (c.oilHours || 0) + this.oilRunH, oilLifeUsed: (c.oilHours || 0) / oilLifeHours(c.oilType, LUBE.oilLife.Tref) + this.lifeAcc,
    };
  }
}
