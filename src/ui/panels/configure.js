import { h, tr, trObj, fmt, select, slider, toggle, section, kv, note, TAGS, number } from '../dom.js';
import { TYPES, typeFamily, LSS_DESIGNS, isDocumentedCode, ratiosFor, catalogueSizes, sizesFor, thermalCapacity, SEALS, AUX_DRIVE, backstopAvailable, auxMotox } from '../../data/catalog.js';
import { ratiosForMode } from '../../app/config.js';
import { APPLICATIONS } from '../../sim/physics.js';

export const APP_LABEL = {
  conveyor: ['Inclined belt conveyor', 'Steigförderer (Gurt)'], elevator: ['Bucket elevator', 'Becherwerk'], kiln: ['Rotary kiln', 'Drehrohrofen'],
  crusher: ['Crusher', 'Brecher'], coolingTower: ['Cooling tower fan', 'Kühlturmlüfter'], rollerTable: ['Steel mill roller table', 'Rollgang (Walzwerk)'], none: ['Generic machine', 'Generische Maschine'],
};
export const COOL_LABEL = {
  none: ['No auxiliary cooling (PGA)', 'Ohne Zusatzkühlung (PGA)'], fan: ['Fan (PGB)', 'Lüfter (PGB)'], coil: ['Cooling coil (PGC)', 'Kühlschlange (PGC)'],
  fanCoil: ['Fan + cooling coil (PGD)', 'Lüfter + Kühlschlange (PGD)'], oilAir: ['Oil–air cooler (forced)', 'Öl-Luft-Kühler (Umlauf)'], oilWater: ['Oil–water cooler (forced)', 'Öl-Wasser-Kühler (Umlauf)'],
};
export const LUBE_LABEL = { splash: ['Splash / dip lubrication', 'Tauchschmierung'], shaftPump: ['Flange-mounted shaft pump', 'Flanschpumpe (wellengetrieben)'], motorPump: ['Forced lubrication, motor pump', 'Druckumlauf mit Motorpumpe'], external: ['External oil supply system', 'Externe Ölversorgung'] };

export function configurePanel(app) {
  const root = h('div', { class: 'pnl' });
  const set = (p) => app.set(p);

  function changeType(type) {
    const c = app.cfg;
    const sizes = c.mode === 'catalogue' ? catalogueSizes(type) : sizesFor(type);
    const size = sizes.includes(c.size) ? c.size : sizes.reduce((a, s) => (Math.abs(s - c.size) < Math.abs(a - c.size) ? s : a), sizes[0]);
    const rs = ratiosFor(type, size);
    const iN = rs.includes(c.iN) ? c.iN : rs.reduce((a, r) => (Math.abs(Math.log(r / c.iN)) < Math.abs(Math.log(a / c.iN)) ? r : a), rs[0]);
    let lss = c.lss;
    if (!isDocumentedCode(type, lss, c.mount)) lss = Object.keys(LSS_DESIGNS).find((k) => isDocumentedCode(type, k, c.mount)) || 'S';
    const patch = { type, size, iN, lss };
    if (typeFamily(type) === 'H') { patch.bellHousing = c.bellHousing; if (c.auxDrive !== 'none' && c.mode === 'catalogue') patch.auxDrive = 'none'; }
    else patch.bellHousing = false;
    if (type === 'H1' && c.backstop && c.mode === 'catalogue') patch.backstop = false;
    set(patch);
  }
  function changeSize(size) {
    const c = app.cfg;
    const rs = ratiosFor(c.type, size);
    const iN = c.mode !== 'catalogue' || rs.includes(c.iN) ? c.iN : rs.reduce((a, r) => (Math.abs(Math.log(r / c.iN)) < Math.abs(Math.log(a / c.iN)) ? r : a), rs[0]);
    set({ size, iN });
  }

  function render() {
    const c = app.cfg, d = app.d;
    const fam = d.fam;
    const isCat = c.mode === 'catalogue';
    root.innerHTML = '';
    // ---- validation
    const msgs = d.msgs.map((m) => note(trObj(m), m.level === 'error' ? 'error' : m.level === 'warn' ? 'warn' : 'info'));
    if (!d.msgs.some((m) => m.level === 'error') && isCat) msgs.unshift(note(tr(`${d.designation}: combination documented in catalogue MD 20.1.`, `${d.designation}: Kombination im Katalog MD 20.1 dokumentiert.`), 'ok'));

    // ---- gear unit
    const lssOpts = Object.entries(LSS_DESIGNS).map(([k, v]) => [k, `${k} — ${trObj(v)}`, isCat && !isDocumentedCode(c.type, k, c.mount)]);
    const unitSec = section(tr('Gear unit', 'Getriebe'), [
      select(tr('Type (family + stages)', 'Typ (Bauart + Stufen)'), c.type, TYPES.map((t) => [t, `${t} — ${t[0] === 'H' ? tr('helical', 'Stirnrad') : tr('bevel-helical', 'Kegelstirnrad')}, ${t[1]} ${tr('stages', 'Stufen')}`]), changeType),
      select(tr('Size', 'Größe'), c.size, d.sizes.map((s) => [s, String(s)]), changeSize, { hint: isCat ? tr('sizes with catalogue dimension data', 'Größen mit Katalog-Maßdaten') : tr('all sizes; envelope scaled where not printed', 'alle Größen; Hüllmaße skaliert, wo nicht gedruckt') }),
      select(tr('Nominal ratio iN', 'Nennübersetzung iN'), c.iN, ratiosForMode(c).map((r) => [r, String(r)]), (v) => set({ iN: v }), { hint: tr(`model ratio i = ${d.train.iActual.toFixed(3)} (Δ ${((d.train.iActual / c.iN - 1) * 100).toFixed(1)} %)`, `Modell i = ${d.train.iActual.toFixed(3)} (Δ ${((d.train.iActual / c.iN - 1) * 100).toFixed(1)} %)`) }),
      select(tr('Output shaft (LSS) design', 'Abtriebswelle (LSS)'), c.lss, lssOpts, (v) => set({ lss: v })),
      select(tr('Mounting position', 'Einbaulage'), c.mount, [['H', tr('H — horizontal', 'H — horizontal')], ['V', tr('V — vertical', 'V — vertikal')]], (v) => set({ mount: v })),
    ], { tag: isCat ? TAGS.cat() : TAGS.illus() });

    // ---- shafts & rotation
    const hollow = ['H', 'D', 'K'].includes(c.lss);
    const shaftSec = section(tr('Shaft arrangement & rotation', 'Wellenanordnung & Drehrichtung'), [
      select(tr('Input shaft (HSS) side', 'Antriebswelle (HSS) Seite'), c.inputSide, fam === 'B'
        ? [[1, tr('Bevel input (fixed, −X end)', 'Kegelantrieb (fest, −X)')]]
        : [[1, tr('Front (+Z)', 'Vorne (+Z)')], [-1, tr('Rear (−Z)', 'Hinten (−Z)')]], (v) => set({ inputSide: v }), { disabled: fam === 'B' }),
      select(tr('Output shaft (LSS) side', 'Abtriebswelle (LSS) Seite'), c.outputSide, hollow
        ? [[c.outputSide, tr('Hollow shaft — machine shaft from either side', 'Hohlwelle — Maschinenwelle beidseitig')]]
        : [[-1, tr('Rear (−Z)', 'Hinten (−Z)')], [1, tr('Front (+Z)', 'Vorne (+Z)')], [0, tr('Both sides (double extension)', 'Beidseitig (doppelter Wellenzapfen)')]], (v) => set({ outputSide: v }), { disabled: hollow }),
      select(tr('LSS sense of rotation (viewed on shaft end)', 'LSS-Drehrichtung (auf Wellenende gesehen)'), c.lssRotation, [['CW', tr('Clockwise (CW)', 'Rechtslauf (CW)')], ['CCW', tr('Counter-clockwise (CCW)', 'Linkslauf (CCW)')]], (v) => set({ lssRotation: v }),
        { hint: tr('Backstop free direction follows this conveying direction', 'Freilaufrichtung der Rücklaufsperre folgt dieser Förderrichtung') }),
    ]);

    // ---- geometry (advanced)
    const geoSec = section(tr('Gear geometry (model)', 'Verzahnungsgeometrie (Modell)'), [
      note(tr('Tooth counts, modules and helix angles are synthesised for the 3-D model (DIN 780 modules, hunting-tooth ratios). They are illustrative, not FLENDER design data.', 'Zähnezahlen, Moduln und Schrägungswinkel werden für das 3-D-Modell erzeugt (DIN-780-Moduln, teilerfremde Zähnezahlen). Illustrativ, keine FLENDER-Konstruktionsdaten.'), 'info'),
      slider(tr('Helix angle β', 'Schrägungswinkel β'), c.beta, 0, 20, 1, (v) => set({ beta: v }), { unit: '°' }),
      slider(tr('Normal pressure angle αn', 'Normaleingriffswinkel αn'), c.alphaN, 17.5, 25, 2.5, (v) => set({ alphaN: v }), { unit: '°', d: 1 }),
      fam === 'B' ? slider(tr('Bevel mean spiral angle βm', 'Kegelrad-Spiralwinkel βm'), c.spiral, 0, 40, 5, (v) => set({ spiral: v }), { unit: '°' }) : null,
      slider(tr('Backlash (visual)', 'Flankenspiel (visuell)'), c.backlash, 0, 0.6, 0.05, (v) => set({ backlash: v }), { unit: '·m', d: 2 }),
    ], { open: false, level: 'advanced', tag: TAGS.illus() });

    // ---- input / motor
    const motorSec = section(tr('Motor & input', 'Motor & Antrieb'), [
      number(tr('Motor rated power', 'Motor-Nennleistung'), c.motorP, (v) => set({ motorP: Math.max(1, v) }), { unit: 'kW', step: 0.5, min: 1 }),
      number(tr('Motor rated speed', 'Motor-Nenndrehzahl'), c.motorN, (v) => set({ motorN: Math.max(300, Math.min(3600, v)) }), { unit: tr('rpm', '1/min'), step: 5 }),
      select(tr('Supply frequency', 'Netzfrequenz'), c.supplyHz, [[50, '50 Hz'], [60, '60 Hz']], (v) => set({ supplyHz: v, motorN: v === 60 ? Math.round(c.motorN * 1.2) : Math.round(c.motorN / 1.2), vfdHz: v })),
      select(tr('Starting method', 'Anlaufart'), c.startMode, [['DOL', tr('Direct-on-line (DOL)', 'Direktanlauf (DOL)')], ['VFD', tr('Frequency converter (VFD)', 'Frequenzumrichter (FU)')], ['FLUDEX', tr('Fluid coupling (FLUDEX-type)', 'Strömungskupplung (Bauart FLUDEX)')]], (v) => set({ startMode: v, coupling: v === 'FLUDEX' ? 'FLUDEX' : c.coupling === 'FLUDEX' ? 'NEUPEX' : c.coupling })),
      select(tr('Coupling (visual reference)', 'Kupplung (visuelle Referenz)'), c.coupling, [['NEUPEX', tr('Flexible cam coupling (N-EUPEX type)', 'Klauenkupplung (Bauart N-EUPEX)')], ['RUPEX', tr('Pin & bush coupling (RUPEX type)', 'Bolzenkupplung (Bauart RUPEX)')], ['ZAPEX', tr('Gear coupling (ZAPEX type)', 'Zahnkupplung (Bauart ZAPEX)')], ['FLUDEX', tr('Fluid coupling (FLUDEX type)', 'Strömungskupplung (Bauart FLUDEX)')]], (v) => set({ coupling: v, startMode: v === 'FLUDEX' ? 'FLUDEX' : c.startMode === 'FLUDEX' ? 'DOL' : c.startMode }), { disabled: c.bellHousing && false }),
      fam === 'H' ? toggle(tr('Motor bell housing (lantern)', 'Motorlaterne'), c.bellHousing, (v) => set({ bellHousing: v }), { hint: tr('MD 20.1 lists motor lanterns for H units', 'MD 20.1 führt Motorlaternen für H-Getriebe') }) : null,
      toggle(tr('Show motor & coupling', 'Motor & Kupplung anzeigen'), c.showMotor, (v) => set({ showMotor: v })),
    ], { tag: TAGS.illus() });

    // ---- mounting
    const mountSec = section(tr('Mounting & support', 'Befestigung & Abstützung'), [
      toggle(tr('Base frame (gear unit + motor)', 'Grundrahmen (Getriebe + Motor)'), c.baseFrame, (v) => set({ baseFrame: v, swingBase: v ? false : c.swingBase })),
      toggle(tr('Swing base', 'Pendelrahmen'), c.swingBase, (v) => set({ swingBase: v, baseFrame: v ? false : c.baseFrame }), { hint: tr('for shaft-mounted units', 'für Aufsteckgetriebe') }),
      toggle(tr('Torque arm', 'Drehmomentstütze'), c.torqueArm, (v) => set({ torqueArm: v }), { hint: hollow ? tr('recommended for hollow shaft units', 'empfohlen für Hohlwellengetriebe') : '' }),
    ]);

    // ---- accessories
    const bsInfo = backstopAvailable(c.type, c.size, c.lss);
    const accSec = section(tr('Backstop & auxiliary drive', 'Rücklaufsperre & Hilfsantrieb'), [
      toggle(tr('Backstop', 'Rücklaufsperre'), c.backstop, (v) => set({ backstop: v }), { hint: bsInfo.ok ? tr('available per MD 20.1 10/23', 'lt. MD 20.1 10/23 verfügbar') : bsInfo.why }),
      c.backstop ? select(tr('Backstop position (shaft)', 'Position (Welle)'), d.sim.backstopShaft, d.train.shafts.slice(0, -1).map((s, i) => [i, `${s.label}${i === (fam === 'B' ? 1 : 0) ? tr(' (default)', ' (Standard)') : ''}`]), (v) => set({ backstopShaft: v }), { level: 'advanced', hint: tr('MD 20.1: attached at the highest possible speed position', 'MD 20.1: an möglichst schnelllaufender Position') }) : null,
      c.backstop ? slider(tr('Sprag lift-off speed (model)', 'Abhebedrehzahl (Modell)'), c.backstopLiftOff, 100, 900, 10, (v) => set({ backstopLiftOff: v }), { unit: tr('rpm', '1/min'), level: 'advanced' }) : null,
      select(tr('Auxiliary drive', 'Hilfsantrieb'), c.auxDrive, [['none', tr('None', 'Keiner')], ['maintenance', tr('Maintenance drive (no-load)', 'Wartungsantrieb (leer)')], ['load', tr('Load drive (loaded conveyor)', 'Lastantrieb (beladen)')]], (v) => { const m = auxMotox(c.size, v); set({ auxDrive: v, auxP: m ? m.P : v === 'load' ? Math.max(c.auxP, Math.round(c.motorP * 0.12)) : c.auxP }); }, { hint: tr('BA 5010 §5.16 · MD 20.2', 'BA 5010 §5.16 · MD 20.2') }),
      c.auxDrive !== 'none' && d.auxMotox && c.mode === 'catalogue'
        ? note(tr(`MD 20.2: MOTOX bevel-helical geared motor ${d.auxMotox.type}, ${d.auxMotox.P} kW (for size ${c.size})`, `MD 20.2: MOTOX-Kegelstirnradgetriebemotor ${d.auxMotox.type}, ${d.auxMotox.P} kW (für Größe ${c.size})`), 'info')
        : c.auxDrive !== 'none' ? number(tr('Auxiliary motor power', 'Hilfsmotorleistung'), c.auxP, (v) => set({ auxP: Math.max(0.37, v) }), { unit: 'kW', step: 0.25 }) : null,
      c.auxDrive !== 'none' ? number(tr('Auxiliary gear ratio', 'Hilfsgetriebe-Übersetzung'), c.auxRatio, (v) => set({ auxRatio: Math.max(5, v) }), { step: 1, level: 'intermediate' }) : null,
      c.auxDrive !== 'none' ? select(tr('Connection shaft', 'Anschlusswelle'), c.auxConn, [['ISS1', 'ISS1'], ['HSS', 'HSS']], (v) => set({ auxConn: v }), { level: 'advanced', hint: tr('position per order drawing (BA 5010)', 'Position lt. Maßbild (BA 5010)') }) : null,
      c.auxDrive !== 'none' ? toggle(tr('Brake on main drive side', 'Bremse auf Hauptantriebsseite'), c.brake, (v) => set({ brake: v })) : null,
      c.auxDrive !== 'none' ? note(AUX_DRIVE.facts[4], 'info') : null,
    ], { tag: TAGS.cat() });

    // ---- lube & cooling
    const lubeOpts = d.lubeOpts.map((o) => [o.key, `${tr(...LUBE_LABEL[o.key])}${o.ok ? '' : ` — ${tr('on request', 'auf Anfrage')}`}`, isCat && !o.ok && o.key !== 'splash' && o.key !== c.lube ? false : false]);
    const coolSec = section(tr('Lubrication, cooling & seals', 'Schmierung, Kühlung & Dichtungen'), [
      select(tr('Cooling', 'Kühlung'), c.cooling, Object.entries(COOL_LABEL).map(([k, v]) => [k, tr(...v)]), (v) => set({ cooling: v, lube: (v === 'oilAir' || v === 'oilWater') && c.lube === 'splash' ? 'motorPump' : c.lube })),
      select(tr('Lubrication', 'Schmierung'), c.lube, lubeOpts, (v) => set({ lube: v })),
      select(tr('Shaft seals', 'Wellendichtungen'), c.seal, [['radial', tr('Radial shaft seals (FKM)', 'Radialwellendichtringe (FKM)')], ['taconite', tr('Taconite (dust-proof)', 'Taconite (staubdicht)')], ['labyrinth', tr('Labyrinth (non-contact)', 'Labyrinth (berührungslos)')]], (v) => set({ seal: v }), { hint: SEALS[c.seal]?.slice(0, 90) + '…' }),
      toggle(tr('Oil heater', 'Ölheizung'), c.heater, (v) => set({ heater: v })),
      toggle(tr('Condition-monitoring sensors', 'Sensoren Zustandsüberwachung'), c.condition, (v) => set({ condition: v })),
    ]);

    // ---- application
    const appSec = section(tr('Driven machine', 'Arbeitsmaschine'), [
      select(tr('Application', 'Anwendung'), c.application, Object.keys(APPLICATIONS).map((k) => [k, tr(...APP_LABEL[k])]), (v) => set({ application: v })),
      number(tr('Absorbed power P2 (rated)', 'Leistungsbedarf P2 (Nenn)'), c.P2, (v) => set({ P2: Math.max(0.5, v) }), { unit: 'kW', step: 0.5 }),
      number(tr('Rated output speed n2', 'Nennabtriebsdrehzahl n2'), c.n2Rated, (v) => set({ n2Rated: Math.max(0.5, v) }), { unit: tr('rpm', '1/min'), step: 0.1 }),
      toggle(tr('Show driven machine', 'Arbeitsmaschine anzeigen'), c.showMachine, (v) => set({ showMachine: v })),
    ]);

    // ---- catalogue data
    const n1t = Math.max(1000, Math.min(1800, c.motorN));
    const pg = (k) => thermalCapacity(c.type, c.size, c.iN, n1t, k);
    const pgRow = (k, l) => { const v = pg(k); return [l, v ? `${fmt(v.kW, 1)} kW${v.interpolated ? ' *' : ''}` : tr('not printed', 'nicht gedruckt'), v ? TAGS.cat() : null]; };
    const T2N = d.rating?.kNm;
    const catSec = section(tr('Catalogue data (MD 20.1)', 'Katalogdaten (MD 20.1)'), [
      kv([
        [tr('Nominal output torque T2N', 'Nennabtriebsmoment T2N'), T2N ? `${fmt(T2N, 1)} kNm` : '—', T2N ? TAGS.cat() : null],
        [tr('P2N at n1 = ', 'P2N bei n1 = ') + c.motorN, T2N ? `${fmt((T2N * 1000 * (c.motorN / c.iN)) / 9550, 1)} kW` : '—', TAGS.calc()],
        [tr('Service factor P2N/P2', 'Betriebsfaktor P2N/P2'), T2N ? fmt((T2N * 1000 * (c.motorN / c.iN)) / 9550 / c.P2, 2) : '—', TAGS.calc()],
        [tr('LSS diameter d2 × length l2', 'LSS-Ø d2 × Länge l2'), `${d.lss.d2} × ${d.lss.l2} mm`, d.catalogue ? TAGS.cat() : TAGS.illus()],
        [tr('Oil quantity', 'Ölmenge'), `${fmt(d.lss.oil_l, 0)} l`, d.catalogue ? TAGS.cat() : TAGS.illus()],
        [tr('Weight', 'Gewicht'), `${fmt(d.lss.weight_kg, 0)} kg`, d.catalogue ? TAGS.cat() : TAGS.illus()],
        [tr('Envelope a × b × H', 'Hüllmaße a × b × H'), `${Math.round(d.env.a)} × ${Math.round(d.env.b)} × ${Math.round(d.env.H)} mm`, d.catalogue ? TAGS.cat() : TAGS.illus()],
        pgRow('PGA', tr('PGA (no aux. cooling)', 'PGA (ohne Zusatzkühlung)')),
        pgRow('PGB', tr('PGB (fan)', 'PGB (Lüfter)')),
        pgRow('PGC15', tr('PGC (coil, 15 °C water)', 'PGC (Kühlschlange, 15 °C)')),
        pgRow('PGD15', tr('PGD (fan + coil)', 'PGD (Lüfter + Kühlschlange)')),
      ]),
      h('p', { class: 'muted small' }, tr(`* interpolated between printed speeds (n1 = ${n1t} rpm). Thermal capacities apply to the catalogue reference conditions; correct with f4…f7 (see Selection).`, `* zwischen gedruckten Drehzahlen interpoliert (n1 = ${n1t} 1/min). Wärmegrenzleistungen gelten für Katalog-Referenzbedingungen; Korrektur mit f4…f7 (siehe Auswahl).`)),
    ]);

    root.append(h('div', { class: 'msgs' }, msgs), unitSec, shaftSec, motorSec, accSec, coolSec, appSec, mountSec, geoSec, catSec,
      h('p', { class: 'muted small' }, tr(`Model rebuilt in ${fmt(app.buildMs, 0)} ms.`, `Modell in ${fmt(app.buildMs, 0)} ms neu aufgebaut.`)));
  }
  render();
  return { el: root, refresh: render };
}
