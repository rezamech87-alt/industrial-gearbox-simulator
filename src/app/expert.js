/**
 * Expert check: looks at the configuration the way an application engineer would and returns findings
 *   { id, level: 'error' | 'warn' | 'info' | 'ok', title: {en,de}, why: {en,de}, src?, fix?: {en, de, patch} }
 * Pure rules, no DOM. Limits come from the catalogue data; everything else is general engineering practice and says so.
 */
import { t2n, thermalCapacity, interpTable, AMBIENT_T, F4, F5, F1_TABLE, altitudeFactor, backstopAvailable } from '../data/catalog.js';
import { APPLICATIONS } from '../sim/physics.js';
import { minOilTemp } from '../sim/lubrication.js';
import { nearestRatio } from '../sim/selection.js';
import { matchDrive } from './config.js';
import { HOLLOW } from './options.js';

const E = (en, de) => ({ en, de: de.replace(/(MD |BA |Tab\. |§)?(\d+)\.(\d+)/g, (m, ref, a, b) => (ref ? m : `${a},${b}`)) }); // decimal comma, except in references
const PRACTICE = 'General engineering practice';
const n1f = (v) => v.toFixed(1);
/** catalogue f1 row (> 10 h/day) and utilisation factor Kth per application of the simulator */
const F1_KEY = { conveyor: 'belt150', elevator: 'bucket', kiln: 'rotaryKiln', crusher: 'breaker', rollerTable: 'rollerCont' };

export function expertCheck(cfg, d) {
  const out = [];
  const add = (level, id, title, why, extra = {}) => out.push({ level, id, title, why, ...extra });
  const app = APPLICATIONS[cfg.application] || APPLICATIONS.none;
  const gravity = app.gravity > 0;
  const machine = cfg.application === 'elevator' ? E('A loaded bucket elevator', 'Ein beladenes Becherwerk') : E('A loaded inclined conveyor', 'Ein beladener Steigförderer');

  // ---- configuration messages (catalogue combinations etc.)
  d.msgs.forEach((m, k) => add(m.level, `cfg${k}`, m.level === 'error' ? E('This combination does not fit', 'Diese Kombination passt nicht') : m.level === 'warn' ? E('Check this combination', 'Diese Kombination prüfen') : /request/i.test(m.en ?? '') ? E('Ask the manufacturer', 'Beim Hersteller anfragen') : E('Good to know', 'Gut zu wissen'), E(m.en, m.de)));

  // ---- strength
  const f1row = F1_TABLE.find((r) => r.key === (cfg.application === 'conveyor' && cfg.P2 > 150 ? 'beltBig' : F1_KEY[cfg.application]));
  const f1 = f1row?.f?.[2] ?? 1.3;
  const T2N = t2n(cfg.type, cfg.size, cfg.iN)?.kNm;
  const match = () => ({ en: 'Match load and motor to this unit', de: 'Last und Motor an das Getriebe anpassen', patch: matchDrive(cfg, Math.max(1.4, f1 + 0.05)) });
  if (T2N) {
    const P2N = (T2N * 1000 * (cfg.motorN / cfg.iN)) / 9550;
    const fB = P2N / cfg.P2;
    const why = E(`Nominal power ${n1f(P2N)} kW / required power ${n1f(cfg.P2)} kW = ${fB.toFixed(2)}. The machine factor f1 for more than 10 h per day is ${f1.toFixed(1)}.`, `Nennleistung ${n1f(P2N)} kW / Leistungsbedarf ${n1f(cfg.P2)} kW = ${fB.toFixed(2)}. Der Maschinenfaktor f1 bei mehr als 10 h pro Tag ist ${f1.toFixed(1)}.`);
    const src = 'MD 20.1 3/3, 3/10';
    if (fB < 1) add('error', 'service', E('The gear unit is overloaded', 'Das Getriebe ist überlastet'), why, { src, fix: match() });
    else if (fB < f1 - 0.005) add('warn', 'service', E('The service factor is too low', 'Der Betriebsfaktor ist zu niedrig'), why, { src, fix: match() });
    else if (cfg.P2 * 3.33 < P2N) add('info', 'service', E('The gear unit is much larger than needed', 'Das Getriebe ist deutlich größer als nötig'), why, { src, fix: match() });
    else add('ok', 'service', E(`Service factor ${fB.toFixed(2)} is sufficient`, `Betriebsfaktor ${fB.toFixed(2)} ist ausreichend`), why, { src });
  }

  // ---- speed and motor
  const n2 = cfg.motorN / d.train.iActual;
  const dev = n2 / cfg.n2Rated - 1;
  if (Math.abs(dev) > 0.08) {
    const iN = d.ratios.length ? d.ratios.reduce((a, r) => (Math.abs(Math.log(r / (cfg.motorN / cfg.n2Rated))) < Math.abs(Math.log(a / (cfg.motorN / cfg.n2Rated))) ? r : a)) : nearestRatio(cfg.motorN / cfg.n2Rated);
    add('warn', 'speed', E('The output speed does not match the machine', 'Die Abtriebsdrehzahl passt nicht zur Maschine'),
      E(`The ratio gives ${n1f(n2)} rpm, the machine needs ${n1f(cfg.n2Rated)} rpm.`, `Die Übersetzung ergibt ${n1f(n2)} 1/min, die Maschine braucht ${n1f(cfg.n2Rated)} 1/min.`),
      { fix: iN !== cfg.iN ? { en: `Use ratio ${iN}`, de: `Übersetzung ${iN} wählen`, patch: { iN } } : match() });
  }
  if (cfg.motorP < cfg.P2) add('warn', 'motor', E('The motor is too small', 'Der Motor ist zu klein'), E(`Motor ${cfg.motorP} kW, machine ${n1f(cfg.P2)} kW plus gear losses.`, `Motor ${cfg.motorP} kW, Maschine ${n1f(cfg.P2)} kW plus Getriebeverluste.`), { fix: match() });

  // ---- heat
  const kinds = { none: 'PGA', fan: 'PGB', coil: 'PGC15', fanCoil: 'PGD15' };
  const oil = cfg.oilType === 'PAO' ? 'PAO' : 'mineral';
  const PG = (c) => {
    const v = thermalCapacity(cfg.type, cfg.size, cfg.iN, Math.max(1000, Math.min(1800, cfg.motorN)), kinds[c]);
    if (!v) return null;
    const coil = c === 'coil' || c === 'fanCoil';
    return v.kW * interpTable(AMBIENT_T, (coil ? F5 : F4)[oil], Math.max(10, Math.min(50, cfg.ambient))) * altitudeFactor(cfg.altitude || 0, coil);
  };
  const need = cfg.P2 * (f1row?.kth ?? 1);
  if (kinds[cfg.cooling]) {
    const pg = PG(cfg.cooling);
    if (pg == null) add('info', 'thermalData', E('No thermal capacity printed for this unit', 'Für dieses Getriebe ist keine Wärmegrenzleistung gedruckt'), E('MD 20.1 gives no value for this type, size and ratio. The manufacturer has to confirm the cooling.', 'MD 20.1 nennt für Typ, Größe und Übersetzung keinen Wert. Der Hersteller muss die Kühlung bestätigen.'), { src: 'MD 20.1 3/14–3/65' });
    else {
      const why = E(`Permissible ${n1f(pg)} kW at ${cfg.ambient} °C, required ${n1f(need)} kW.`, `Zulässig ${n1f(pg)} kW bei ${cfg.ambient} °C, erforderlich ${n1f(need)} kW.`);
      if (pg < need) {
        const better = ['fan', 'coil', 'fanCoil'].find((c) => (PG(c) ?? 0) >= need);
        const name = { fan: ['Fit a shaft fan', 'Wellenlüfter anbauen'], coil: ['Fit a cooling coil', 'Kühlschlange einbauen'], fanCoil: ['Fit a fan and a cooling coil', 'Lüfter und Kühlschlange einbauen'] }[better] ?? ['Use an oil-air cooler', 'Öl-Luft-Kühler verwenden'];
        add('warn', 'thermal', E('The gear unit gets too hot', 'Das Getriebe wird zu heiß'), why, { src: 'MD 20.1 3/14–3/65', fix: { en: name[0], de: name[1], patch: better ? { cooling: better } : { cooling: 'oilAir', ...(cfg.lube === 'splash' ? { lube: 'motorPump', filter: true } : {}) } } });
      } else add('ok', 'thermalOk', E('The cooling is sufficient', 'Die Kühlung ist ausreichend'), why, { src: 'MD 20.1 3/14–3/65' });
    }
  } else add('info', 'coolerSize', E('The oil cooler has to be sized', 'Der Ölkühler muss ausgelegt werden'), E('The manufacturer sizes the cooler for the real heat load. The capacity in the simulator is a setting.', 'Der Hersteller legt den Kühler für die tatsächliche Verlustwärme aus. Die Leistung im Simulator ist ein Einstellwert.'));

  const tMin = minOilTemp(cfg);
  if (tMin != null && cfg.ambient < tMin && !cfg.heater) add('warn', 'cold', E('The oil is too cold to start', 'Das Öl ist für den Anlauf zu kalt'),
    E(`Ambient ${cfg.ambient} °C is below the minimum oil temperature of ${tMin} °C for ${oil === 'PAO' ? 'PAO' : 'mineral oil'} VG ${cfg.vg}.`, `Umgebung ${cfg.ambient} °C liegt unter der Mindest-Öltemperatur von ${tMin} °C für ${oil === 'PAO' ? 'PAO' : 'Mineralöl'} VG ${cfg.vg}.`),
    { src: 'MD 20.1 2/7, 10/19', fix: { en: 'Fit an oil heater', de: 'Ölheizung einbauen', patch: { heater: true } } });

  // ---- holding the load
  const bs = backstopAvailable(cfg.type, cfg.size, cfg.lss);
  if (gravity && !cfg.backstop) {
    const canBs = bs.ok || bs.request;
    const fix = canBs ? { en: 'Fit a backstop', de: 'Rücklaufsperre anbauen', patch: { backstop: true } } : { en: 'Fit a holding brake', de: 'Haltebremse anbauen', patch: { brake: true } };
    if (!cfg.brake) add('error', 'runback', E('The load can run back', 'Die Last kann zurücklaufen'), E(`${machine.en} turns the drive backwards when the motor stops or the power fails.`, `${machine.de} dreht den Antrieb rückwärts, wenn der Motor stoppt oder der Strom ausfällt.`), { src: 'MD 20.1 10/23', fix });
    else add('warn', 'brakeOnly', E('Only the brake holds the load', 'Nur die Bremse hält die Last'), E('A backstop also holds the load if the brake or its control fails.', 'Eine Rücklaufsperre hält die Last auch dann, wenn die Bremse oder ihre Steuerung ausfällt.'), { src: PRACTICE, ...(canBs ? { fix } : {}) });
  } else if (gravity) add('ok', 'runbackOk', E('The backstop holds the load', 'Die Rücklaufsperre hält die Last'), E('It sits on a fast shaft, where the holding torque is small.', 'Sie sitzt an einer schnellen Welle, wo das Haltemoment klein ist.'), { src: 'MD 20.1 10/23' });
  if (cfg.application === 'rollerTable' && cfg.backstop) add('warn', 'reversing', E('The backstop blocks reversing', 'Die Rücklaufsperre blockiert den Reversierbetrieb'), E('Roller tables usually run in both directions.', 'Rollgänge laufen meist in beide Richtungen.'), { src: PRACTICE, fix: { en: 'Remove the backstop', de: 'Rücklaufsperre entfernen', patch: { backstop: false } } });

  if (cfg.backstop && cfg.backstopType === 'torqueLimiting') {
    const slip = cfg.backstopSlip ?? 1.2;
    if (gravity && slip < app.gravity) add('error', 'slip', E('The backstop slips under the normal load', 'Die Rücklaufsperre rutscht schon bei normaler Last'), E(`The slip torque is ${Math.round(slip * 100)} % of the rated load; the load at standstill needs ${Math.round(app.gravity * 100)} % (model values).`, `Das Rutschmoment beträgt ${Math.round(slip * 100)} % der Nennlast; im Stillstand sind ${Math.round(app.gravity * 100)} % nötig (Modellwerte).`), { fix: { en: 'Set the slip torque to 120 %', de: 'Rutschmoment auf 120 % stellen', patch: { backstopSlip: 1.2 } } });
    else add('info', 'slipInfo', E('Let the manufacturer set the slip torque', 'Rutschmoment vom Hersteller einstellen lassen'), E('Springs set the slip torque for the drive. Check the friction linings every 12 months.', 'Federn stellen das Rutschmoment für den Antrieb ein. Reibbeläge alle 12 Monate prüfen.'), { src: 'B3.A §3.8; BA 5010 Table 8-1' });
  }

  // ---- auxiliary drive
  if (cfg.auxDrive !== 'none') {
    add('info', 'auxSafety', E('The auxiliary drive needs speed monitoring and an interlock', 'Der Hilfsantrieb braucht Drehzahlüberwachung und Verriegelung'),
      E('The speed monitor must switch the main drive off if the auxiliary output turns. Only one motor may be switched on at a time.', 'Der Drehzahlwächter muss den Hauptantrieb abschalten, wenn der Hilfsabtrieb dreht. Es darf immer nur ein Motor eingeschaltet sein.'), { src: 'BA 5010 §3.18.1, §3.18.3' });
    if (cfg.auxDrive === 'maintenance' && cfg.loaded && gravity) add('warn', 'auxLoad', E('A maintenance drive cannot move a loaded belt', 'Ein Wartungsantrieb bewegt keinen beladenen Gurt'), E('It is sized for no-load operation only.', 'Er ist nur für den Leerlauf ausgelegt.'), { src: 'BA 5010 §3.18.1', fix: { en: 'Empty the belt', de: 'Gurt entladen', patch: { loaded: false } } });
    if (gravity && !cfg.backstop) add('warn', 'auxBackstop', E('Combine the auxiliary drive with a backstop', 'Hilfsantrieb mit Rücklaufsperre kombinieren'), E('The overrunning clutch does not hold the load when the auxiliary motor is off.', 'Der Freilauf hält die Last nicht, wenn der Hilfsmotor aus ist.'), { src: PRACTICE });
    if (cfg.brake) add('info', 'auxBrake', E('Open the brake before the auxiliary drive starts', 'Bremse vor dem Start des Hilfsantriebs lüften'), E('The auxiliary drive also turns the main motor shaft slowly.', 'Der Hilfsantrieb dreht auch die Hauptmotorwelle langsam mit.'), { src: 'BA 5010 §3.18.3' });
  }

  // ---- support, start and seals
  if ((HOLLOW.includes(cfg.lss) || cfg.lss === 'F') && !cfg.torqueArm && !cfg.swingBase) add('warn', 'support', E('The reaction torque is not supported', 'Das Reaktionsmoment ist nicht abgestützt'),
    E('A unit that sits on the machine shaft needs a torque arm or a swing base.', 'Ein Getriebe, das auf der Maschinenwelle sitzt, braucht eine Drehmomentstütze oder einen Pendelrahmen.'), { src: PRACTICE, fix: { en: 'Add a torque arm', de: 'Drehmomentstütze anbauen', patch: { torqueArm: true, swingBase: false, baseFrame: false } } });
  if (cfg.startMode === 'DOL' && cfg.motorP >= 45 && ['conveyor', 'elevator', 'crusher', 'kiln'].includes(cfg.application)) add('info', 'softStart', E('Consider a soft start', 'Sanftanlauf prüfen'),
    E('A fluid coupling or a frequency converter reduces the starting torque on belt, coupling and teeth.', 'Eine Strömungskupplung oder ein Frequenzumrichter senkt das Anlaufmoment an Gurt, Kupplung und Zähnen.'), { src: PRACTICE, fix: { en: 'Use a fluid coupling', de: 'Strömungskupplung verwenden', patch: { startMode: 'FLUDEX', coupling: 'FLUDEX' } } });
  if (cfg.application === 'crusher' && cfg.seal === 'radial' && !cfg.bellHousing) add('info', 'dust', E('Use better seals against dust', 'Bessere Dichtungen gegen Staub verwenden'), E('Abrasive dust wears radial seals. Greased Taconite seals keep it out.', 'Abrasiver Staub verschleißt Radialdichtringe. Gefettete Taconite-Dichtungen halten ihn fern.'), { src: 'MD 20.1 10/2–10/5', fix: { en: 'Use Taconite seals', de: 'Taconite-Dichtungen verwenden', patch: { seal: 'taconite' } } });

  const rank = { error: 0, warn: 1, info: 2, ok: 3 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
