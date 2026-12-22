/**
 * Options board: every important option of an H/B gear unit with its variants, what it is for, when it is needed and
 * whether it is documented for the chosen unit. Pure data + rules (no DOM) — tested in scripts/calc-test.mjs.
 *
 * Status of a variant:
 *   documented  described in the FLENDER documents used here (MD 20.1, MD 20.2, BA 5010) for this kind of unit
 *   request     technically usual, but not confirmed for this unit in those documents → ask the manufacturer
 *   blocked     not possible or excluded for this unit (the reason is given)
 */
import { LSS_DESIGNS, isDocumentedCode, backstopAvailable, thermalCapacity, auxMotox } from '../data/catalog.js';

const E = (en, de) => ({ en, de });
export const HOLLOW = ['H', 'D', 'K'];
const COOLERS = ['oilAir', 'oilWater'];

export function optionBoard(cfg, d) {
  const isB = d.fam === 'B';
  const hollow = HOLLOW.includes(cfg.lss);
  const cat = cfg.mode === 'catalogue';
  const ch = (id, en, de, status, why, patch, active) => ({ id, en, de, status, why, patch, active: !!active });

  // ---- backstop
  const bs = backstopAvailable(cfg.type, cfg.size, cfg.lss);
  const bsStatus = bs.ok ? 'documented' : bs.request ? 'request' : 'blocked';
  const bsWhy = E(bs.why, bs.whyDe);
  const backstop = {
    id: 'backstop', group: 'safety', name: E('Backstop', 'Rücklaufsperre'), part: 'backstop', view: 'backstop',
    what: E('Lets the shaft turn in one direction only, so a loaded conveyor cannot run back.', 'Lässt nur eine Drehrichtung zu, damit ein beladener Förderer nicht zurückläuft.'),
    when: E('Needed for inclined conveyors, bucket elevators and hoists. Not for reversing drives.', 'Nötig bei Steigförderern, Becherwerken und Hebezeugen. Nicht bei Reversierbetrieb.'),
    choices: [
      ch('none', 'Without', 'Ohne', 'documented', E('Suitable for horizontal and reversing drives.', 'Geeignet für horizontale und reversierende Antriebe.'), { backstop: false }, !cfg.backstop),
      ch('standard', 'Standard sprag backstop', 'Klemmkörper-Rücklaufsperre', bsStatus, bsWhy, { backstop: true, backstopType: 'standard' }, cfg.backstop && cfg.backstopType !== 'torqueLimiting'),
      ch('torqueLimiting', 'Torque-limiting backstop', 'Drehmomentbegrenzende Rücklaufsperre', bsStatus === 'blocked' ? 'blocked' : 'request',
        bsStatus === 'blocked' ? bsWhy : E('Special version, e.g. for twin drives: a spring-loaded friction brake slips before the gear unit is overloaded (FLENDER B3.A operating instructions §3.8).', 'Sonderausführung, z. B. für Doppelantriebe: eine federbelastete Reibungsbremse rutscht durch, bevor das Getriebe überlastet wird (FLENDER-Betriebsanleitung B3.A §3.8).'),
        { backstop: true, backstopType: 'torqueLimiting' }, cfg.backstop && cfg.backstopType === 'torqueLimiting'),
    ],
  };

  // ---- auxiliary drive
  const auxDoc = cfg.type === 'B3' && cfg.mount === 'H';
  const auxBlocked = isB && cfg.outputSide === 0;
  const auxStatus = auxBlocked ? 'blocked' : auxDoc ? 'documented' : 'request';
  const auxWhy = (kind) => {
    if (auxBlocked) return E('The output shaft uses both sides, so the bevel-wheel shaft has no free end for the auxiliary drive.', 'Die Abtriebswelle liegt auf beiden Seiten; für den Hilfsantrieb ist kein Wellenende frei.');
    const m = auxDoc ? auxMotox(cfg.size, kind) : null;
    if (m) return E(`MD 20.2 assigns the geared motor ${m.type}, ${m.P} kW, to size ${cfg.size}.`, `MD 20.2 ordnet der Größe ${cfg.size} den Getriebemotor ${m.type}, ${m.P} kW, zu.`);
    if (auxDoc) return E('BA 5010 §3.18 describes this drive for B3 units; MD 20.2 lists no motor for this size.', 'BA 5010 §3.18 beschreibt diesen Antrieb für B3-Getriebe; MD 20.2 nennt für diese Größe keinen Motor.');
    return E(`BA 5010 and MD 20.2 confirm it for B3 units in horizontal position. For ${cfg.type}${cfg.mount === 'V' ? ' vertical' : ''} ask the manufacturer.`, `BA 5010 und MD 20.2 bestätigen ihn für B3-Getriebe in horizontaler Einbaulage. Für ${cfg.type}${cfg.mount === 'V' ? ' vertikal' : ''} beim Hersteller anfragen.`);
  };
  const auxPatch = (kind) => ({
    auxDrive: kind, auxP: (auxMotox(cfg.size, kind) ?? auxMotox(cfg.size < 4 ? 4 : 18, kind)).P,
    ...(cfg.type === 'H1' ? { auxConn: 'HSS' } : {}),
  });
  const aux = {
    id: 'aux', group: 'safety', name: E('Auxiliary drive', 'Hilfsantrieb'), part: 'auxMotor', view: 'aux',
    what: E('A small geared motor turns the machine slowly through an overrunning clutch while the main motor is off.', 'Ein kleiner Getriebemotor dreht die Maschine über einen Freilauf langsam, während der Hauptmotor aus ist.'),
    when: E('For belt inspection and maintenance, or to empty a loaded belt after a failure of the main drive.', 'Für Gurtinspektion und Wartung oder um einen beladenen Gurt nach Ausfall des Hauptantriebs leer zu fahren.'),
    choices: [
      ch('none', 'Without', 'Ohne', 'documented', E('The machine can only be moved with the main drive.', 'Die Maschine lässt sich nur mit dem Hauptantrieb bewegen.'), { auxDrive: 'none' }, cfg.auxDrive === 'none'),
      ch('maintenance', 'Maintenance drive (empty belt)', 'Wartungsantrieb (leerer Gurt)', auxStatus, auxWhy('maintenance'), auxPatch('maintenance'), cfg.auxDrive === 'maintenance'),
      ch('load', 'Load drive (loaded belt)', 'Lastantrieb (beladener Gurt)', auxStatus, auxWhy('load'), auxPatch('load'), cfg.auxDrive === 'load'),
    ],
  };

  // ---- holding brake
  const brakeWhy = E('Part of the coupling and motor package; MD 20.1 does not size it. The braking torque in the simulator is illustrative.', 'Teil des Kupplungs- und Motorpakets; MD 20.1 legt sie nicht aus. Das Bremsmoment im Simulator ist illustrativ.');
  const brake = {
    id: 'brake', group: 'safety', name: E('Holding brake', 'Haltebremse'), part: 'coupling', view: 'drivetrain',
    what: E('A spring-applied disc brake on the coupling holds the drive when the motor is off.', 'Eine federbetätigte Scheibenbremse an der Kupplung hält den Antrieb bei ausgeschaltetem Motor.'),
    when: E('For positioning, declining conveyors and reversing drives that must hold a load.', 'Zum Positionieren, bei Abwärtsförderern und bei reversierenden Antrieben, die eine Last halten müssen.'),
    choices: [
      ch('none', 'Without', 'Ohne', 'documented', E('The drive coasts to a stop.', 'Der Antrieb läuft frei aus.'), { brake: false }, !cfg.brake),
      ch('yes', 'Disc brake on the coupling', 'Scheibenbremse an der Kupplung', 'request', brakeWhy, { brake: true, showMotor: true }, cfg.brake),
    ],
  };

  // ---- cooling
  const n1 = Math.max(1000, Math.min(1800, cfg.motorN));
  const pgText = (k) => { const v = thermalCapacity(cfg.type, cfg.size, cfg.iN, n1, k); return v ? Math.round(v.kW) : null; };
  const cool = (id, en, de, key) => {
    const kW = key && pgText(key);
    const why = !key ? E('Designed for the actual heat load by the manufacturer. The lubrication changes to forced oil circulation.', 'Wird vom Hersteller für die tatsächliche Verlustwärme ausgelegt. Die Schmierung wechselt auf Ölumlauf.')
      : kW ? E(`Thermal capacity ${kW} kW at 20 °C (MD 20.1).`, `Wärmegrenzleistung ${kW} kW bei 20 °C (MD 20.1).`)
        : E('MD 20.1 prints no thermal capacity for this unit and ratio.', 'MD 20.1 nennt für dieses Getriebe und diese Übersetzung keine Wärmegrenzleistung.');
    const patch = { cooling: id };
    if (!key && cfg.lube === 'splash') patch.lube = 'motorPump';
    return ch(id, en, de, kW || id === 'none' ? 'documented' : 'request', why, patch, cfg.cooling === id);
  };
  const cooling = {
    id: 'cooling', group: 'oil', name: E('Cooling', 'Kühlung'), part: { fan: 'fan', fanCoil: 'fan', coil: 'coolingCoil', oilAir: 'cooler', oilWater: 'cooler' }[cfg.cooling] ?? null, view: null,
    what: E('Removes the heat that gears, bearings and oil churning produce.', 'Führt die Wärme ab, die Verzahnung, Lager und Ölplanschen erzeugen.'),
    when: E('Needed when the power to transmit is above the thermal capacity without cooling.', 'Nötig, wenn die zu übertragende Leistung über der Wärmegrenzleistung ohne Kühlung liegt.'),
    choices: [
      cool('none', 'No cooling', 'Ohne Kühlung', 'PGA'), cool('fan', 'Shaft fan', 'Wellenlüfter', 'PGB'),
      cool('coil', 'Cooling coil (water)', 'Kühlschlange (Wasser)', 'PGC15'), cool('fanCoil', 'Fan and cooling coil', 'Lüfter und Kühlschlange', 'PGD15'),
      cool('oilAir', 'Oil-air cooler', 'Öl-Luft-Kühler'), cool('oilWater', 'Oil-water cooler', 'Öl-Wasser-Kühler'),
    ],
  };

  // ---- lubrication
  const LN = { splash: ['Splash lubrication', 'Tauchschmierung'], shaftPump: ['Pump driven by the gear shaft', 'Pumpe von der Getriebewelle'], motorPump: ['Motor pump', 'Motorpumpe'], external: ['Separate oil system', 'Separate Ölanlage'] };
  const lube = {
    id: 'lube', group: 'oil', name: E('Lubrication', 'Schmierung'), part: { shaftPump: 'shaftPump', motorPump: 'pumpUnit', external: 'pumpUnit' }[cfg.lube] ?? null, view: 'lube',
    what: E('Brings oil to the teeth and bearings, either by the dipping wheels or with a pump.', 'Bringt Öl an Zähne und Lager, entweder über die eintauchenden Räder oder mit einer Pumpe.'),
    when: E('A pump is needed for oil coolers, high speeds and many vertical units.', 'Eine Pumpe ist bei Ölkühlern, hohen Drehzahlen und vielen vertikalen Getrieben nötig.'),
    choices: d.lubeOpts.map((o) => ch(o.key, ...LN[o.key], o.ok ? 'documented' : 'request', E(o.note, o.noteDe || o.note),
      { lube: o.key, ...(o.key === 'splash' && COOLERS.includes(cfg.cooling) ? { cooling: 'fan' } : {}) }, cfg.lube === o.key)),
  };
  const forced = cfg.lube !== 'splash' || COOLERS.includes(cfg.cooling);

  const filter = {
    id: 'filter', group: 'oil', name: E('Oil filter', 'Ölfilter'), part: 'filter', view: null,
    what: E('Removes wear particles and dust from the oil.', 'Entfernt Verschleißpartikel und Staub aus dem Öl.'),
    when: E('For dusty plants, long oil-change intervals and units with a pump.', 'Bei staubigen Anlagen, langen Ölwechselintervallen und Getrieben mit Pumpe.'),
    choices: [
      ch('none', 'Without', 'Ohne', 'documented', E('The magnetic drain plug still collects steel particles.', 'Die magnetische Ablassschraube sammelt weiterhin Stahlpartikel.'), { filter: false }, !cfg.filter),
      ch('yes', forced ? (cfg.size >= 13 ? 'Double change-over filter' : 'Filter in the oil circuit') : 'Off-line filter with its own pump', forced ? (cfg.size >= 13 ? 'Doppel-Umschaltfilter' : 'Filter im Ölkreislauf') : 'Nebenstromfilter mit eigener Pumpe', forced ? 'documented' : 'request',
        forced ? E('MD 20.1 10/8: from size 13 a double change-over filter, so one element can be changed while running.', 'MD 20.1 10/8: ab Größe 13 ein Doppel-Umschaltfilter, damit ein Element im Betrieb gewechselt werden kann.')
          : E('With splash lubrication there is no oil circuit, so the filter needs its own small pump.', 'Bei Tauchschmierung gibt es keinen Ölkreislauf; der Filter braucht daher eine eigene kleine Pumpe.'), { filter: true }, cfg.filter),
    ],
  };
  const heater = {
    id: 'heater', group: 'oil', name: E('Oil heater', 'Ölheizung'), part: 'heater', view: null,
    what: E('Warms the oil before the start when it is cold.', 'Wärmt das Öl vor dem Anlauf auf, wenn es kalt ist.'),
    when: E('Needed when the ambient temperature can fall below the minimum temperature of the oil.', 'Nötig, wenn die Umgebung kälter werden kann als die Mindesttemperatur des Öls.'),
    choices: [
      ch('none', 'Without', 'Ohne', 'documented', E('Sufficient for indoor plants.', 'Für Anlagen in Gebäuden ausreichend.'), { heater: false }, !cfg.heater),
      ch('yes', 'Heating elements with temperature monitor', 'Heizstäbe mit Temperaturwächter', 'documented', E('MD 20.1 10/19 and BA 5010 §5.11. The elements must always be covered with oil.', 'MD 20.1 10/19 und BA 5010 §5.11. Die Heizstäbe müssen immer vollständig im Öl liegen.'), { heater: true }, cfg.heater),
    ],
  };

  // ---- seals and sensors
  const lantern = !isB && cfg.bellHousing;
  const seal = {
    id: 'seal', group: 'oil', name: E('Shaft seals', 'Wellendichtungen'), part: `seal${d.train.shafts.length - 1}_${(cfg.outputSide || 1) > 0 ? 'f' : 'r'}`, view: null,
    what: E('Keep the oil in and dust and water out.', 'Halten das Öl innen und Staub und Wasser außen.'),
    when: E('Taconite seals for ore, cement and other abrasive dust.', 'Taconite-Dichtungen bei Erz, Zement und anderem abrasivem Staub.'),
    choices: [
      ch('radial', 'Radial shaft seals', 'Radialwellendichtringe', 'documented', E('Standard version (MD 20.1 10/2).', 'Standardausführung (MD 20.1 10/2).'), { seal: 'radial' }, cfg.seal === 'radial'),
      ch('taconite', 'Taconite seals, greased', 'Taconite-Dichtungen, gefettet', lantern ? 'blocked' : 'documented',
        lantern ? E('MD 20.1: no Taconite seals on H units with a motor lantern.', 'MD 20.1: keine Taconite-Dichtung bei H-Getrieben mit Motorlaterne.') : E('Grease-filled labyrinth in front of the radial seal (MD 20.1 10/2–10/5).', 'Fettgefülltes Labyrinth vor dem Radialdichtring (MD 20.1 10/2–10/5).'), { seal: 'taconite' }, cfg.seal === 'taconite'),
      ch('labyrinth', 'Labyrinth seals', 'Labyrinthdichtungen', 'documented', E('Non-contact and free of wear (MD 20.1 10/2–10/5).', 'Berührungslos und verschleißfrei (MD 20.1 10/2–10/5).'), { seal: 'labyrinth' }, cfg.seal === 'labyrinth'),
    ],
  };
  const sensors = {
    id: 'sensors', group: 'oil', name: E('Monitoring', 'Überwachung'), part: 'cmSensors', view: null,
    what: E('Sensors report oil level, temperature and bearing condition.', 'Sensoren melden Ölstand, Temperatur und Lagerzustand.'),
    when: E('For drives whose failure stops the plant.', 'Bei Antrieben, deren Ausfall die Anlage stillsetzt.'),
    choices: [
      ch('none', 'Without', 'Ohne', 'documented', E('Oil level is checked by eye at the sight glass or dipstick.', 'Der Ölstand wird am Schauglas oder Peilstab von Hand geprüft.'), { condition: false, levelSwitch: false }, !cfg.condition && !cfg.levelSwitch),
      ch('basic', 'Oil level switch', 'Ölstandsgrenzschalter', 'documented', E('Blocks the start when the oil level is too low (BA 5010 §5.13).', 'Sperrt den Anlauf bei zu niedrigem Ölstand (BA 5010 §5.13).'), { condition: false, levelSwitch: true }, !cfg.condition && cfg.levelSwitch),
      ch('cm', 'Level switch, temperature and vibration', 'Grenzschalter, Temperatur und Schwingung', 'request', E('The sensor package depends on the plant; the positions in the model are illustrative.', 'Das Sensorpaket hängt von der Anlage ab; die Positionen im Modell sind illustrativ.'), { condition: true, levelSwitch: true }, cfg.condition),
    ],
  };

  // ---- output shaft
  const supportOff = (k) => (HOLLOW.includes(k) || k === 'F' ? {} : { torqueArm: false });
  const lss = {
    id: 'lss', group: 'mount', name: E('Output shaft', 'Abtriebswelle'), part: `shaft${d.train.shafts.length - 1}`, view: null,
    what: E('Connects the gear unit to the driven machine.', 'Verbindet das Getriebe mit der Arbeitsmaschine.'),
    when: E('Solid shaft with a coupling on a foundation; hollow shaft when the unit sits directly on the machine shaft.', 'Vollwelle mit Kupplung auf Fundament; Hohlwelle, wenn das Getriebe direkt auf der Maschinenwelle sitzt.'),
    choices: Object.entries(LSS_DESIGNS).map(([k, v]) => {
      const doc = isDocumentedCode(cfg.type, k, cfg.mount);
      return ch(k, `${k}: ${v.en}`, `${k}: ${v.de}`, doc ? 'documented' : cat ? 'blocked' : 'request',
        doc ? E(`${cfg.type}${k}${cfg.mount} is a designation in MD 20.1.`, `${cfg.type}${k}${cfg.mount} ist eine Bezeichnung in MD 20.1.`) : E(`${cfg.type}${k}${cfg.mount} does not appear in MD 20.1.`, `${cfg.type}${k}${cfg.mount} kommt in MD 20.1 nicht vor.`),
        { lss: k, ...supportOff(k) }, cfg.lss === k);
    }),
  };

  // a new shaft design can rule out the backstop that is fitted (B2 units)
  for (const q of lss.choices) {
    const b = backstopAvailable(cfg.type, cfg.size, q.id);
    if (cfg.backstop && !b.ok && !b.request) q.patch.backstop = false;
  }

  const lanternOpt = {
    id: 'lantern', group: 'mount', name: E('Motor lantern', 'Motorlaterne'), part: 'lantern', view: 'drivetrain',
    what: E('Bolts the motor directly to the gear unit; the coupling sits inside.', 'Verbindet den Motor direkt mit dem Getriebe; die Kupplung sitzt innen.'),
    when: E('Saves the alignment of motor and gear unit on site.', 'Erspart das Ausrichten von Motor und Getriebe vor Ort.'),
    choices: [
      ch('none', 'Motor on its own feet', 'Motor auf eigenen Füßen', 'documented', E('Motor and gear unit are aligned on the foundation or base frame.', 'Motor und Getriebe werden auf Fundament oder Grundrahmen ausgerichtet.'), { bellHousing: false }, !lantern),
      ch('yes', 'Motor lantern', 'Motorlaterne', isB ? 'blocked' : 'documented', isB ? E('MD 20.1 lists motor lanterns for H units only.', 'MD 20.1 führt Motorlaternen nur für H-Getriebe.') : E('Listed in MD 20.1 for H units.', 'In MD 20.1 für H-Getriebe aufgeführt.'),
        { bellHousing: true, showMotor: true, ...(cfg.seal === 'taconite' ? { seal: 'radial' } : {}) }, lantern),
    ],
  };

  const armStatus = hollow ? 'documented' : cfg.lss === 'F' ? 'request' : 'blocked';
  const sup = cfg.torqueArm ? 'arm' : cfg.swingBase ? 'swing' : cfg.baseFrame ? 'frame' : 'feet';
  const S = (id) => ({ torqueArm: id === 'arm', swingBase: id === 'swing', baseFrame: id === 'frame' });
  const support = {
    id: 'support', group: 'mount', name: E('Mounting', 'Aufstellung'), part: { arm: 'torqueArm', swing: 'swingBase', frame: 'baseFrame' }[sup] ?? null, view: 'external',
    what: E('Takes up the weight and the reaction torque.', 'Nimmt Gewicht und Reaktionsmoment auf.'),
    when: E('Units with a hollow or flanged shaft need a torque arm or a swing base.', 'Getriebe mit Hohl- oder Flanschwelle brauchen eine Drehmomentstütze oder einen Pendelrahmen.'),
    choices: [
      ch('feet', 'Feet on the foundation', 'Füße auf dem Fundament', 'documented', E('Standard for units with a solid shaft.', 'Standard bei Getrieben mit Vollwelle.'), S('feet'), sup === 'feet'),
      ch('frame', 'Base frame with motor', 'Grundrahmen mit Motor', 'request', E('Supplied to order; the frame in the model is illustrative.', 'Auftragsbezogen; der Rahmen im Modell ist illustrativ.'), S('frame'), sup === 'frame'),
      ch('swing', 'Swing base', 'Pendelrahmen', 'request', E('Supplied to order for shaft-mounted units; the model is illustrative.', 'Auftragsbezogen für Aufsteckgetriebe; das Modell ist illustrativ.'), S('swing'), sup === 'swing'),
      ch('arm', 'Torque arm', 'Drehmomentstütze', armStatus, armStatus === 'blocked' ? E('Only useful with a hollow or flanged output shaft.', 'Nur bei Hohl- oder Flanschwelle sinnvoll.') : E('Supports a shaft-mounted unit on the structure.', 'Stützt ein Aufsteckgetriebe an der Konstruktion ab.'), S('arm'), sup === 'arm'),
    ],
  };

  return [backstop, aux, brake, cooling, lube, filter, heater, seal, sensors, lss, lanternOpt, support];
}

export const OPTION_GROUPS = [
  { id: 'safety', en: 'Hold and move the load', de: 'Last halten und bewegen' },
  { id: 'oil', en: 'Oil, cooling and protection', de: 'Öl, Kühlung und Schutz' },
  { id: 'mount', en: 'Shafts and mounting', de: 'Wellen und Aufstellung' },
];
