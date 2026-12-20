import { DEFAULTS } from '../../app/config.js';
import { h, tr, trObj, fmt, section, note, TAGS, button, seg } from '../dom.js';
import { decodeDesignation } from '../nameplate.js';
import { MAINTENANCE, RATING_PLATE_EXAMPLE, NOMINAL_RATIOS, SOURCES, interpTable, AMBIENT_T, F4 } from '../../data/catalog.js';
import { trainForces } from '../../sim/forces.js';
import { viscosityAt } from '../../sim/physics.js';

const T = (en, de) => ({ en, de });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(app, cond, maxMs = 20000) { const t0 = performance.now(); while (performance.now() - t0 < maxMs) { if (cond(app.sample)) return true; await wait(200); } return false; }
const restart = async (app, patch) => { app.set({ ...structuredClone(DEFAULTS), faults: {}, ...patch }, { rebuild: true }); app.command('resetSim'); await wait(100); };

/**
 * 15 predict-then-run experiments. Each runs on the real simulator; the observation is measured, not scripted.
 */
export const EXPERIMENTS = [
  { id: 'dir', title: T('Sense of rotation through the stages', 'Drehrichtung über die Stufen'),
    q: T('An H2 and an H3 unit are driven clockwise at the input. In which sense does the LSS of the H3 turn relative to the HSS (both viewed from the same side)?', 'Ein H2- und ein H3-Getriebe werden rechtsdrehend angetrieben. Wie dreht die LSS des H3 relativ zur HSS (von derselben Seite gesehen)?'),
    opts: [T('Same sense as the HSS', 'Gleicher Drehsinn wie HSS'), T('Opposite sense', 'Entgegengesetzt'), T('Depends on the ratio', 'Hängt von der Übersetzung ab')], ok: 1,
    why: T('Each external parallel-axis mesh reverses the sense. Three meshes → reversed; two meshes (H2) → same sense.', 'Jeder Außeneingriff kehrt den Drehsinn um. Drei Eingriffe → umgekehrt; zwei (H2) → gleich.'),
    run: async (app) => { await restart(app, { type: 'H3', mode: 'generic' }); app.setView('transparent'); app.command('startMain', 1); await waitFor(app, (s) => Math.abs(s.nHss) > 1000); const o = app.d.train.omega; return tr(`H3: ω_LSS/ω_HSS = ${o[o.length - 1].toFixed(4)} → ${o[o.length - 1] < 0 ? 'opposite' : 'same'} sense.`, `H3: ω_LSS/ω_HSS = ${o[o.length - 1].toFixed(4)} → ${o[o.length - 1] < 0 ? 'entgegengesetzt' : 'gleich'}.`); } },
  { id: 'torque', title: T('Torque multiplication', 'Momentenwandlung'),
    q: T('The unit runs at rated load. How does the output torque T2 compare with T1·i?', 'Das Getriebe läuft unter Nennlast. Wie verhält sich T2 zu T1·i?'),
    opts: [T('T2 = T1·i exactly', 'T2 = T1·i genau'), T('T2 slightly less than T1·i', 'T2 etwas kleiner als T1·i'), T('T2 larger than T1·i', 'T2 größer als T1·i')], ok: 1,
    why: T('Power is conserved minus losses: T2·ω2 = η·T1·ω1 → T2 = η·i·T1 with η ≈ 0.95–0.98.', 'Leistung bleibt bis auf Verluste erhalten: T2·ω2 = η·T1·ω1 → T2 = η·i·T1, η ≈ 0,95–0,98.'),
    run: async (app) => { await restart(app, {}); app.setView('loadpath'); app.command('startMain', 1); await waitFor(app, (s) => /RUNNING/.test(s.state)); await wait(2500); const s = app.sample; const i = app.d.train.iActual; return `T1 = ${fmt(s.Thss, 0)} Nm, i = ${fmt(i, 2)} → T1·i = ${fmt(s.Thss * i / 1000, 2)} kNm; T2 = ${fmt(Math.abs(s.Tlss) / 1000, 2)} kNm → η ≈ ${fmt(Math.abs(s.Tlss) / (s.Thss * i) * 100, 1)} %`; } },
  { id: 'helix', title: T('Helix angle and axial force', 'Schrägungswinkel und Axialkraft'),
    q: T('β is raised from 8° to 16° at the same torque. What happens to the axial force Fa?', 'β wird bei gleichem Moment von 8° auf 16° erhöht. Was passiert mit der Axialkraft Fa?'),
    opts: [T('Unchanged', 'Unverändert'), T('About doubles', 'Etwa verdoppelt'), T('Decreases', 'Sinkt')], ok: 1,
    why: T('Fa = Ft·tan β; tan 16° / tan 8° ≈ 2.0. More overlap (quieter) costs bearing thrust.', 'Fa = Ft·tan β; tan 16° / tan 8° ≈ 2,0. Mehr Überdeckung (leiser) kostet Axiallast in den Lagern.'),
    run: async (app) => { await restart(app, { beta: 8 }); const T1 = app.d.sim.loadTorqueRated / app.d.train.iActual; const k = app.d.fam === 'B' ? 1 : 0; const a = trainForces(app.d.train, T1).stages[k]; app.set({ beta: 16 }); const b = trainForces(app.d.train, T1).stages[k]; app.view.meshStage = k; app.setView('mesh'); return `${tr('Stage', 'Stufe')} ${k + 1}: Fa(8°) = ${fmt(a.Fa / 1000, 2)} kN → Fa(16°) = ${fmt(b.Fa / 1000, 2)} kN (× ${fmt(b.Fa / a.Fa, 2)})`; } },
  { id: 'backstop', title: T('Stopping a loaded inclined conveyor', 'Beladenen Steigförderer stoppen'),
    q: T('The main motor is switched off while the inclined conveyor is fully loaded. What happens with a backstop fitted?', 'Der Hauptmotor wird bei voll beladenem Steigförderer abgeschaltet. Was passiert mit Rücklaufsperre?'),
    opts: [T('The belt runs backwards slowly', 'Der Gurt läuft langsam rückwärts'), T('The belt stops and is held', 'Der Gurt stoppt und wird gehalten'), T('The motor brakes regeneratively', 'Der Motor bremst generatorisch')], ok: 1,
    why: T('The sprags wedge as soon as the shaft tries to reverse; the backstop carries the holding torque (gravity share of the load).', 'Die Klemmkörper verklemmen, sobald die Welle rückwärts drehen will; die Rücklaufsperre trägt das Haltemoment (Hangabtriebsanteil).'),
    run: async (app) => { await restart(app, { backstop: true, application: 'conveyor' }); app.setView('backstop'); app.command('startMain', 1); await waitFor(app, (s) => /RUNNING/.test(s.state)); await wait(1500); app.command('stopMain'); await waitFor(app, (s) => /LOCKED/.test(s.backstop), 15000); await wait(1000); const s = app.sample; return tr(`Backstop ${s.backstop}, holding ${fmt(s.Tbs / 1000, 2)} kNm, runback ${fmt(s.runback, 3)} rev of the LSS.`, `Rücklaufsperre ${s.backstop}, Haltemoment ${fmt(s.Tbs / 1000, 2)} kNm, Rücklauf ${fmt(s.runback, 3)} U der LSS.`); } },
  { id: 'nobs', title: T('Without a backstop', 'Ohne Rücklaufsperre'),
    q: T('Same stop, but the backstop is removed. What follows?', 'Gleicher Stopp, aber ohne Rücklaufsperre. Was folgt?'),
    opts: [T('The load drives the system backwards, accelerating', 'Die Last treibt das System rückwärts an, beschleunigend'), T('Friction holds the belt', 'Reibung hält den Gurt'), T('The gear unit self-locks', 'Das Getriebe ist selbsthemmend')], ok: 0,
    why: T('Helical gear units are not self-locking (high efficiency). The gravity component of the load overcomes friction and the conveyor runs back — hazardous.', 'Stirnradgetriebe sind nicht selbsthemmend (hoher Wirkungsgrad). Der Hangabtrieb überwindet die Reibung und der Förderer läuft zurück — gefährlich.'),
    run: async (app) => { await restart(app, { backstop: false, application: 'conveyor' }); app.setView('drivetrain'); app.command('startMain', 1); await waitFor(app, (s) => /RUNNING/.test(s.state)); await wait(1500); app.command('stopMain'); await wait(9000); const s = app.sample; return tr(`n2 = ${fmt(s.nLss, 2)} rpm (negative = backwards), runback ${fmt(s.runback, 2)} rev.`, `n2 = ${fmt(s.nLss, 2)} 1/min (negativ = rückwärts), Rücklauf ${fmt(s.runback, 2)} U.`); } },
  { id: 'reverse', title: T('Reverse start against the backstop', 'Rückwärtsstart gegen die Rücklaufsperre'),
    q: T('An operator presses “start reverse” on a drive with backstop. What should the control system do?', 'Ein Bediener drückt „Start rückwärts“ an einem Antrieb mit Rücklaufsperre. Was sollte die Steuerung tun?'),
    opts: [T('Start — the backstop slips', 'Starten — die Rücklaufsperre rutscht'), T('Reject the command', 'Befehl abweisen'), T('Start with reduced current', 'Mit reduziertem Strom starten')], ok: 1,
    why: T('BA 5010 §3.7: do not operate the motor against the blocking direction. Starting against a locked shaft stalls the motor and overloads backstop, couplings and gears.', 'BA 5010 §3.7: Motor nicht gegen die Sperrrichtung betreiben. Anlauf gegen die blockierte Welle bringt den Motor zum Stillstand und überlastet Rücklaufsperre, Kupplungen und Verzahnung.'),
    run: async (app) => { await restart(app, { backstop: true }); app.setView('backstop'); const ok = app.command('startMain', -1); return ok ? 'started (!)' : `${tr('Rejected', 'Abgewiesen')}: ${app.sim.events[0]?.msg.slice(0, 140)}…`; } },
  { id: 'dolvfd', title: T('DOL vs. frequency converter start', 'Direktanlauf vs. Umrichteranlauf'),
    q: T('Which start produces the higher peak motor torque?', 'Welcher Anlauf erzeugt das höhere Spitzenmoment des Motors?'),
    opts: [T('Direct-on-line', 'Direktanlauf'), T('VFD with 10 s ramp', 'Umrichter mit 10-s-Rampe'), T('Both the same', 'Beide gleich')], ok: 0,
    why: T('DOL follows the full motor curve (≈2–3 × TN starting/breakdown torque); a VFD limits current and ramps speed, keeping torque near the load requirement.', 'Direktanlauf folgt der vollen Motorkennlinie (≈2–3 × TN); der Umrichter begrenzt den Strom und fährt eine Rampe.'),
    run: async (app) => { const peak = async (mode) => { await restart(app, { startMode: mode, accTime: 10, vfdHz: app.cfg.supplyHz }); app.command('startMain', 1); let m = 0; const t0 = performance.now(); while (performance.now() - t0 < 12000) { m = Math.max(m, Math.abs(app.sample.Tm)); if (/RUNNING/.test(app.sample.state) && mode === 'DOL') break; await wait(50); } return m; }; app.setView('drivetrain'); const a = await peak('DOL'); const b = await peak('VFD'); const TN = 9550 * app.cfg.motorP / app.cfg.motorN; return `DOL: ${fmt(a, 0)} Nm (${fmt(a / TN, 2)} TN) · VFD: ${fmt(b, 0)} Nm (${fmt(b / TN, 2)} TN)`; } },
  { id: 'fludex', title: T('Fluid coupling start', 'Anlauf mit Strömungskupplung'),
    q: T('With a fluid coupling, which accelerates first?', 'Was beschleunigt mit Strömungskupplung zuerst?'),
    opts: [T('The motor, nearly unloaded', 'Der Motor, nahezu lastfrei'), T('Motor and conveyor together', 'Motor und Förderer gemeinsam'), T('The conveyor', 'Der Förderer')], ok: 0,
    why: T('Torque transmitted rises with slip and speed²; the motor reaches its stable region first, then the coupling accelerates the load smoothly.', 'Das übertragene Moment steigt mit Schlupf und Drehzahl²; der Motor erreicht zuerst seinen stabilen Bereich, dann beschleunigt die Kupplung die Last sanft.'),
    run: async (app) => { await restart(app, { startMode: 'FLUDEX', coupling: 'FLUDEX' }); app.setView('drivetrain'); app.command('startMain', 1); await wait(1500); const s = app.sample; await waitFor(app, (x) => /RUNNING/.test(x.state), 20000); const e = app.sample; return tr(`after 1.5 s: motor ${fmt(s.nMotor, 0)} rpm, HSS ${fmt(s.nHss, 0)} rpm. Running: slip ${fmt((1 - e.nHss / e.nMotor) * 100, 1)} %.`, `nach 1,5 s: Motor ${fmt(s.nMotor, 0)} 1/min, HSS ${fmt(s.nHss, 0)} 1/min. Betrieb: Schlupf ${fmt((1 - e.nHss / e.nMotor) * 100, 1)} %.`); } },
  { id: 'fan', title: T('Fan cooling', 'Lüfterkühlung'),
    q: T('How does a shaft fan change the steady oil temperature at the same load?', 'Wie ändert ein Wellenlüfter die Beharrungstemperatur bei gleicher Last?'),
    opts: [T('Hardly at all', 'Kaum'), T('Noticeably lower', 'Deutlich niedriger'), T('Higher, because the fan adds losses', 'Höher, weil der Lüfter Verluste erzeugt')], ok: 1,
    why: T('The fan roughly doubles the heat transfer (PGB ≈ 2·PGA in the catalogue tables), its own power loss is small in comparison.', 'Der Lüfter verdoppelt etwa die Wärmeabgabe (PGB ≈ 2·PGA in den Katalogtabellen); seine Eigenverluste sind vergleichsweise klein.'),
    run: async (app) => { const run1 = async (cool) => { await restart(app, { cooling: cool, loadFactor: 1.3 }); app.thermalScale = 600; app.command('startMain', 1); await wait(9000); return app.sample.oilT; }; app.setView('lube'); const a = await run1('none'); const b = await run1('fan'); app.thermalScale = 60; return tr(`after ~25 simulated hours at 130 % load: no fan ${fmt(a, 1)} °C · fan ${fmt(b, 1)} °C`, `nach ~25 simulierten Stunden bei 130 % Last: ohne Lüfter ${fmt(a, 1)} °C · Lüfter ${fmt(b, 1)} °C`); } },
  { id: 'ambient', title: T('Hot ambient', 'Hohe Umgebungstemperatur'),
    q: T('Ambient rises from 20 °C to 40 °C. The usable thermal capacity (PGA·f4, PAO oil) …', 'Die Umgebung steigt von 20 °C auf 40 °C. Die nutzbare Wärmegrenzleistung (PGA·f4, PAO) …'),
    opts: [T('stays the same', 'bleibt gleich'), T('drops to about 75 %', 'sinkt auf etwa 75 %'), T('drops to about 25 %', 'sinkt auf etwa 25 %')], ok: 1,
    why: T('Catalogue factor f4 (PAO): 1.00 at 20 °C, 0.75 at 40 °C [MD 20.1 3/12].', 'Katalogfaktor f4 (PAO): 1,00 bei 20 °C, 0,75 bei 40 °C [MD 20.1 3/12].'),
    run: async (app) => { return `f4(20 °C) = ${interpTable(AMBIENT_T, F4.PAO, 20)} · f4(40 °C) = ${interpTable(AMBIENT_T, F4.PAO, 40)}`; } },
  { id: 'visc', title: T('Viscosity and temperature', 'Viskosität und Temperatur'),
    q: T('An ISO VG 320 oil is at 90 °C instead of 40 °C. Its kinematic viscosity is …', 'Ein ISO-VG-320-Öl hat 90 °C statt 40 °C. Seine kinematische Viskosität ist …'),
    opts: [T('about the same', 'etwa gleich'), T('roughly halved', 'etwa halbiert'), T('roughly one tenth', 'etwa ein Zehntel')], ok: 2,
    why: T('Viscosity falls steeply with temperature (Ubbelohde–Walther). Below 25 mm²/s the lubricating film becomes critical [MD 20.1 2/7].', 'Die Viskosität fällt steil mit der Temperatur (Ubbelohde–Walther). Unter 25 mm²/s wird der Schmierfilm kritisch [MD 20.1 2/7].'),
    run: async () => { return `ν(40 °C) = ${fmt(viscosityAt(40, 320, 'PAO'), 0)} mm²/s · ν(90 °C) = ${fmt(viscosityAt(90, 320, 'PAO'), 0)} mm²/s`; } },
  { id: 'lowoil', title: T('Low oil level', 'Zu niedriger Ölstand'),
    q: T('The oil level is at 70 % of the mark. What does the start logic do?', 'Der Ölstand liegt bei 70 % der Marke. Was macht die Startlogik?'),
    opts: [T('Start normally', 'Normal starten'), T('Block the start', 'Start sperren'), T('Start at half speed', 'Mit halber Drehzahl starten')], ok: 1,
    why: T('Check the oil level before every start-up [BA 5010 Table 8-1]; the simulator treats it as a start permissive.', 'Ölstand vor jedem Anlauf prüfen [BA 5010 Tab. 8-1]; der Simulator behandelt ihn als Startfreigabe.'),
    run: async (app) => { await restart(app, { oilLevel: 70 }); app.setView('cutaway'); const ok = app.command('startMain', 1); const r = ok ? 'started (!)' : app.sim.events[0]?.msg; app.set({ oilLevel: 100 }); return r; } },
  { id: 'aux', title: T('Auxiliary drive speed', 'Drehzahl des Hilfsantriebs'),
    q: T('A 1450 rpm auxiliary motor with a 40:1 auxiliary gear drives ISS1 of the B3 unit. The conveyor speed is …', 'Ein Hilfsmotor mit 1450 1/min und Hilfsgetriebe 40:1 treibt die ISS1 des B3 an. Die Fördergeschwindigkeit ist …'),
    opts: [T('about normal', 'etwa normal'), T('a few % of normal', 'einige % der normalen'), T('zero — the clutch is free-wheeling', 'null — der Freilauf läuft frei')], ok: 1,
    why: T('n_LSS = n_aux / i_aux / i(ISS1→LSS): a creeping speed for inspection; the clutch drives because the auxiliary output tries to overtake the stationary main shaft.', 'n_LSS = n_aux / i_aux / i(ISS1→LSS): Schleichdrehzahl für Inspektion; der Freilauf treibt, weil der Hilfsabtrieb die stehende Hauptwelle überholen will.'),
    run: async (app) => { await restart(app, { type: 'B3', auxDrive: 'maintenance', backstop: true, mode: 'catalogue', loaded: false }); app.setView('aux'); app.command('startAux', 1); await wait(6000); const s = app.sample; return tr(`aux motor ${fmt(s.nAuxMotor, 0)} rpm → LSS ${fmt(s.nLss, 3)} rpm (${fmt(s.nLss / app.cfg.n2Rated * 100, 1)} % of rated), clutch ${s.clutch}.`, `Hilfsmotor ${fmt(s.nAuxMotor, 0)} 1/min → LSS ${fmt(s.nLss, 3)} 1/min (${fmt(s.nLss / app.cfg.n2Rated * 100, 1)} % von Nenn), Freilauf ${s.clutch}.`); } },
  { id: 'interlock', title: T('Main/aux interlock', 'Verriegelung Haupt-/Hilfsantrieb'),
    q: T('The auxiliary drive is running. Someone presses “start main”. What must happen?', 'Der Hilfsantrieb läuft. Jemand drückt „Start Hauptantrieb“. Was muss passieren?'),
    opts: [T('Main starts, clutch overruns', 'Hauptantrieb startet, Freilauf überholt'), T('Start is blocked by the interlock', 'Start wird durch die Verriegelung gesperrt'), T('Both motors run together', 'Beide Motoren laufen gemeinsam')], ok: 1,
    why: T('BA 5010 §3.18.3: interlock the motors so only one can be switched on; the speed monitor switches the main drive off if the aux output turns.', 'BA 5010 §3.18.3: Motoren verriegeln, sodass nur einer eingeschaltet werden kann; der Drehzahlwächter schaltet den Hauptantrieb ab, wenn der Hilfsabtrieb dreht.'),
    run: async (app) => { await restart(app, { type: 'B3', auxDrive: 'maintenance', mode: 'catalogue', loaded: false }); app.setView('aux'); app.command('startAux', 1); await wait(3000); const ok = app.command('startMain', 1); return ok ? 'started (!)' : app.sim.events[0]?.msg; } },
  { id: 'pitting', title: T('Pitting in the spectrum', 'Pitting im Spektrum'),
    q: T('A pinion develops pitting. Where does it show first in the (simulated) spectrum?', 'Ein Ritzel bekommt Pittings. Wo zeigt sich das zuerst im (simulierten) Spektrum?'),
    opts: [T('Sidebands around the gear mesh frequency', 'Seitenbänder um die Zahneingriffsfrequenz'), T('Only at 1 × shaft speed', 'Nur bei 1 × Drehfrequenz'), T('At the bearing cage frequency', 'Bei der Käfigfrequenz')], ok: 0,
    why: T('Local flank damage modulates the mesh once per revolution of the damaged gear → GMF ± k·f_rot sidebands.', 'Lokale Flankenschäden modulieren den Eingriff einmal pro Umdrehung des geschädigten Rads → GMF ± k·f_rot.'),
    run: async (app, ui) => { app.set({ faults: { pitting: true } }); ui.tab = 'monitor'; ui.renderPanel(); if (!app.sim.motorOn) app.command('startMain', 1); return tr('Pitting injected — see the Monitoring tab: sidebands SB± around GMF1.', 'Pitting eingebaut — siehe Reiter Überwachung: Seitenbänder SB± um GMF1.'); } },
];

const QUIZ = [
  { q: T('What does “B3SH” mean in the MD 20.1 designation key?', 'Was bedeutet „B3SH“ im Bezeichnungsschlüssel MD 20.1?'), o: [T('Bevel-helical, 3 stages, solid shaft, horizontal', 'Kegelstirnrad, 3 Stufen, Vollwelle, horizontal'), T('Bevel, size 3, hollow shaft, horizontal', 'Kegel, Größe 3, Hohlwelle, horizontal'), T('Bevel-helical, 3 kW, shrink disk, high speed', 'Kegelstirnrad, 3 kW, Schrumpfscheibe, schnell')], a: 0 },
  { q: T('Why is the backstop mounted on a high-speed shaft?', 'Warum sitzt die Rücklaufsperre auf einer schnelllaufenden Welle?'), o: [T('To keep the holding torque (and size) small', 'Um das Sperrmoment (und die Baugröße) klein zu halten'), T('Because the LSS has no space', 'Weil auf der LSS kein Platz ist'), T('For better cooling', 'Wegen besserer Kühlung')], a: 0 },
  { q: T('Torque at the input of a 75 kW motor at 1480 rpm is about …', 'Das Moment eines 75-kW-Motors bei 1480 1/min ist etwa …'), o: [T('48 Nm', '48 Nm'), T('484 Nm', '484 Nm'), T('4 840 Nm', '4 840 Nm')], a: 1 },
  { q: T('Which force does a helical gear create that a spur gear does not?', 'Welche Kraft erzeugt ein Schrägstirnrad, ein Geradstirnrad aber nicht?'), o: [T('Axial force', 'Axialkraft'), T('Tangential force', 'Tangentialkraft'), T('Radial force', 'Radialkraft')], a: 0 },
  { q: T('An overrunning clutch in the auxiliary drive …', 'Ein Freilauf im Hilfsantrieb …'), o: [T('free-wheels when the main drive runs faster', 'läuft frei, wenn der Hauptantrieb schneller läuft'), T('locks both directions', 'sperrt in beiden Richtungen'), T('limits torque like a slip clutch', 'begrenzt das Moment wie eine Rutschkupplung')], a: 0 },
  { q: T('How often must the auxiliary-drive speed monitoring be tested (BA 5010)?', 'Wie oft muss die Drehzahlüberwachung des Hilfsantriebs geprüft werden (BA 5010)?'), o: [T('At least four times a year', 'Mindestens viermal jährlich'), T('Every 10 years', 'Alle 10 Jahre'), T('Never — it is maintenance-free', 'Nie — wartungsfrei')], a: 0 },
  { q: T('Thermal capacity PGB applies to …', 'Die Wärmegrenzleistung PGB gilt für …'), o: [T('a unit with fan', 'ein Getriebe mit Lüfter'), T('a unit with cooling coil', 'ein Getriebe mit Kühlschlange'), T('a unit without auxiliary cooling', 'ein Getriebe ohne Zusatzkühlung')], a: 0 },
  { q: T('Taconite seals must be regreased …', 'Taconite-Dichtungen müssen nachgeschmiert werden …'), o: [T('every 3 000 h, at least every 6 months', 'alle 3 000 h, mindestens halbjährlich'), T('only at oil change', 'nur beim Ölwechsel'), T('never', 'nie')], a: 0 },
  { q: T('What is the gear mesh frequency of a 22-tooth pinion at 1480 rpm?', 'Wie groß ist die Zahneingriffsfrequenz eines Ritzels mit 22 Zähnen bei 1480 1/min?'), o: [T('≈ 543 Hz', '≈ 543 Hz'), T('≈ 24.7 Hz', '≈ 24,7 Hz'), T('≈ 32 560 Hz', '≈ 32 560 Hz')], a: 0 },
  { q: T('Why is the efficiency undefined at standstill?', 'Warum ist der Wirkungsgrad im Stillstand undefiniert?'), o: [T('P_out/P_in = 0/0', 'P_ab/P_an = 0/0'), T('Because the oil is cold', 'Weil das Öl kalt ist'), T('Because of the backstop', 'Wegen der Rücklaufsperre')], a: 0 },
  { q: T('Before the first coupling of a drive with backstop to the gear unit you should …', 'Vor dem ersten Kuppeln eines Antriebs mit Rücklaufsperre sollte man …'), o: [T('check the motor sense of rotation uncoupled', 'die Motordrehrichtung ungekuppelt prüfen'), T('remove the backstop', 'die Rücklaufsperre ausbauen'), T('fill the oil after start-up', 'das Öl nach dem Anlauf einfüllen')], a: 0 },
  { q: T('A 3-stage helical unit has i = 3.55 · 4 · 4.5. Total ratio?', 'Ein 3-stufiges Stirnradgetriebe hat i = 3,55 · 4 · 4,5. Gesamtübersetzung?'), o: [T('≈ 63.9', '≈ 63,9'), T('12.05', '12,05'), T('≈ 16', '≈ 16')], a: 0 },
];

export function learnPanel(app, ui) {
  const root = h('div', { class: 'pnl' });
  const st = ui.learnState || (ui.learnState = { sec: ui.learnSection || 'exp', pred: {}, res: {}, busy: null, quiz: {}, plate: {} });
  if (ui.learnSection) { st.sec = ui.learnSection; ui.learnSection = null; }

  function render() {
    root.innerHTML = '';
    const nav = seg([['exp', tr('Experiments', 'Experimente')], ['quiz', tr('Quiz', 'Quiz')], ['maint', tr('Install & maintain', 'Montage & Wartung')], ['nameplate', tr('Nameplate', 'Typenschild')], ['about', tr('Sources', 'Quellen')]], st.sec, (v) => { st.sec = v; render(); }, { cls: 'seg-nav' });
    root.append(nav);
    if (st.sec === 'exp') root.append(...experiments());
    if (st.sec === 'quiz') root.append(...quiz());
    if (st.sec === 'maint') root.append(...maintenance());
    if (st.sec === 'nameplate') root.append(...nameplate());
    if (st.sec === 'about') root.append(...about());
  }

  function experiments() {
    const done = Object.keys(st.res).length;
    return [
      note(tr(`Predict first, then run. Each experiment reconfigures and drives the real simulation; the observation is measured live. (${done}/${EXPERIMENTS.length} run)`, `Erst vorhersagen, dann ausführen. Jedes Experiment konfiguriert und betreibt die echte Simulation; die Beobachtung wird live gemessen. (${done}/${EXPERIMENTS.length} ausgeführt)`), 'info'),
      ...EXPERIMENTS.map((e, n) => {
        const pred = st.pred[e.id];
        const res = st.res[e.id];
        return section(`${n + 1}. ${trObj(e.title)}`, [
          h('p', {}, trObj(e.q)),
          h('div', { class: 'pred' }, e.opts.map((o, k) => h('label', { class: `pchip ${pred === k ? 'on' : ''} ${res ? (k === e.ok ? 'right' : pred === k ? 'wrong' : '') : ''}` },
            h('input', { type: 'radio', name: `p-${e.id}`, checked: pred === k, disabled: !!res, onchange: () => { st.pred[e.id] = k; render(); } }), trObj(o)))),
          h('div', { class: 'row-wrap' },
            button(st.busy === e.id ? tr('Running…', 'Läuft…') : tr('Run experiment', 'Experiment ausführen'), async () => {
              if (pred == null) { ui.toast(tr('Make a prediction first.', 'Zuerst eine Vorhersage treffen.'), 'warn'); return; }
              if (st.busy) return;
              st.busy = e.id; render();
              try { const obs = await e.run(app, ui); st.res[e.id] = { obs: obs || '' }; } catch (err) { st.res[e.id] = { obs: `error: ${err.message}` }; }
              st.busy = null; if (ui.tab === 'learn') ui.renderPanel();
            }, { cls: 'btn-accent btn-sm', disabled: (st.busy && st.busy !== e.id) || pred == null }),
            res ? button(tr('Reset', 'Zurücksetzen'), () => { delete st.res[e.id]; delete st.pred[e.id]; render(); }, { cls: 'btn-ghost btn-sm' }) : null),
          res ? h('div', { class: `result ${pred === e.ok ? 'right' : 'wrong'}` },
            h('b', {}, pred === e.ok ? tr('✔ Prediction correct', '✔ Vorhersage richtig') : tr('✖ Prediction differs', '✖ Vorhersage abweichend')),
            h('div', { class: 'obs' }, h('span', {}, tr('Observed: ', 'Beobachtet: ')), res.obs),
            h('div', {}, trObj(e.why))) : null,
        ], { open: n < 2 || !!res || st.busy === e.id });
      }),
    ];
  }

  function quiz() {
    const answered = Object.keys(st.quiz).length;
    const score = Object.entries(st.quiz).filter(([i, a]) => QUIZ[i].a === a).length;
    return [
      h('div', { class: 'quiz-score' }, tr(`Score ${score} / ${answered} answered (${QUIZ.length} questions)`, `Punkte ${score} / ${answered} beantwortet (${QUIZ.length} Fragen)`), answered ? button(tr('Restart', 'Neu starten'), () => { st.quiz = {}; render(); }, { cls: 'btn-ghost btn-sm' }) : null),
      ...QUIZ.map((q, i) => h('div', { class: 'quiz-q' },
        h('p', {}, h('b', {}, `${i + 1}. `), trObj(q.q)),
        h('div', { class: 'pred' }, q.o.map((o, k) => {
          const a = st.quiz[i];
          return h('button', { class: `pchip ${a == null ? '' : k === q.a ? 'right' : a === k ? 'wrong' : ''}`, disabled: a != null, onclick: () => { st.quiz[i] = k; render(); } }, trObj(o));
        })))),
    ];
  }

  function maintenance() {
    const loto = [
      T('Inform affected personnel; plan the work and the permit.', 'Betroffene informieren; Arbeit und Freigabe planen.'),
      T('Stop the conveyor/machine with the normal stop command; wait for standstill.', 'Förderer/Maschine mit normalem Stoppbefehl anhalten; Stillstand abwarten.'),
      T('Isolate ALL energy sources: main motor, auxiliary motor, VFD, lubrication pump, cooler fan, heater, brake supply.', 'ALLE Energiequellen trennen: Hauptmotor, Hilfsmotor, Umrichter, Schmierpumpe, Kühlerlüfter, Heizung, Bremsversorgung.'),
      T('Apply personal locks and tags at every isolation point.', 'Persönliche Schlösser und Anhänger an jeder Trennstelle anbringen.'),
      T('Control stored energy: a loaded inclined conveyor or elevator is held only by the backstop/brake — secure the load mechanically (e.g. belt clamp, unload) before working on backstop, couplings or shafts.', 'Gespeicherte Energie beherrschen: ein beladener Steigförderer oder ein Becherwerk wird nur von Rücklaufsperre/Bremse gehalten — Last mechanisch sichern (z. B. Gurtklemme, entladen), bevor an Rücklaufsperre, Kupplungen oder Wellen gearbeitet wird.'),
      T('Let hot oil and surfaces cool down; beware of pressurised oil lines and cooling water.', 'Heißes Öl und Oberflächen abkühlen lassen; Vorsicht bei Öldruckleitungen und Kühlwasser.'),
      T('Verify zero energy: try-start at the local control station (with everyone clear), measure voltage.', 'Energiefreiheit prüfen: Startversuch am Vor-Ort-Bedienplatz (alle außer Gefahr), Spannung messen.'),
      T('After the work: remove tools, refit guards, remove locks in order, check sense of rotation before coupling, then restart.', 'Nach der Arbeit: Werkzeug entfernen, Schutzeinrichtungen montieren, Schlösser geordnet entfernen, Drehrichtung vor dem Kuppeln prüfen, dann wieder anfahren.'),
    ];
    const install = [
      T('Foundation flat and rigid; check for soft foot before tightening the foot bolts.', 'Fundament eben und steif; vor dem Anziehen der Fußschrauben auf Kippfuß prüfen.'),
      T('Lift only at the designated lifting points of the housing.', 'Nur an den vorgesehenen Anschlagpunkten anheben.'),
      T('Align motor, coupling and gear unit within the coupling manufacturer’s limits (radial, angular, axial).', 'Motor, Kupplung und Getriebe innerhalb der Grenzwerte des Kupplungsherstellers ausrichten (radial, winklig, axial).'),
      T('Replace the transport plug by the breather; fill oil of the grade/quantity on the rating plate to the mark.', 'Transportverschluss durch Entlüftung ersetzen; Öl lt. Typenschild (Sorte/Menge) bis zur Marke füllen.'),
      T('With a backstop: check the motor’s sense of rotation while uncoupled.', 'Mit Rücklaufsperre: Motordrehrichtung im ungekuppelten Zustand prüfen.'),
      T('Shrink disk / hollow shaft: tighten bolts in sequence to the specified torque from the order documentation.', 'Schrumpfscheibe / Hohlwelle: Schrauben in Reihenfolge auf das Anzugsmoment lt. Auftragsunterlagen anziehen.'),
      T('Auxiliary drive: test the speed monitor and the main/aux interlock before commissioning.', 'Hilfsantrieb: Drehzahlwächter und Verriegelung Haupt-/Hilfsantrieb vor der Inbetriebnahme prüfen.'),
    ];
    return [
      note(tr('Training summary only. For real work follow the operating instructions supplied with the unit (BA 5010 / BA 5011) and your site safety rules; values such as tightening torques and oil quantities come from the order documentation.', 'Nur Schulungszusammenfassung. Für reale Arbeiten gelten die mitgelieferte Betriebsanleitung (BA 5010 / BA 5011) und die Sicherheitsregeln des Standorts; Werte wie Anzugsmomente und Ölmengen stammen aus den Auftragsunterlagen.'), 'warn'),
      section(tr('Lock-out / tag-out sequence', 'Freischalten (LOTO)'), [h('ol', { class: 'steps check' }, loto.map((s, i) => h('li', {}, h('label', {}, h('input', { type: 'checkbox' }), ' ', trObj(s)))))]),
      section(tr('Installation & commissioning', 'Montage & Inbetriebnahme'), [h('ol', { class: 'steps check' }, install.map((s) => h('li', {}, h('label', {}, h('input', { type: 'checkbox' }), ' ', trObj(s)))))]),
      section(tr('Maintenance intervals (BA 5010 Table 8-1, abridged)', 'Wartungsintervalle (BA 5010 Tab. 8-1, gekürzt)'), [h('table', { class: 'tbl tbl-xs' }, h('tbody', {}, MAINTENANCE.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v)))))], { tag: TAGS.cat() }),
    ];
  }

  function nameplate() {
    const pd = app.plateData();
    const p = st.plate;
    const dec = decodeDesignation(p.type || '');
    const i = p.n1 && p.n2 ? p.n1 / p.n2 : null;
    const iN = i ? NOMINAL_RATIOS.reduce((b, r) => (Math.abs(Math.log(r / i)) < Math.abs(Math.log(b / i)) ? r : b), NOMINAL_RATIOS[0]) : null;
    const field = (k, label, ph) => h('label', { class: 'ctl' }, h('span', { class: 'ctl-l' }, label), h('input', { type: 'text', value: p[k] ?? '', placeholder: ph, oninput: (e) => { p[k] = e.target.value; }, onchange: () => render() }));
    const img = h('div', { class: 'photo' }, p.photo ? h('img', { src: p.photo, alt: tr('uploaded nameplate photo (stays in this browser)', 'hochgeladenes Typenschildfoto (bleibt im Browser)') }) : h('span', { class: 'muted small' }, tr('No photo', 'Kein Foto')));
    return [
      section(tr('Simulator rating plate', 'Simulator-Typenschild'), [
        h('p', { class: 'muted small' }, tr(`Field list after the catalogue rating-plate example [MD 20.1 2/8]: ${RATING_PLATE_EXAMPLE.fields.join(', ')}. The production number is never invented.`, `Feldliste nach dem Katalog-Typenschildbeispiel [MD 20.1 2/8]: ${RATING_PLATE_EXAMPLE.fields.join(', ')}. Die Fertigungsnummer wird nie erfunden.`)),
        h('table', { class: 'kv' }, h('tbody', {}, [[tr('Type, size', 'Typ, Größe'), pd.type], ['n1 / n2', `${pd.n1} / ${fmt(pd.n2, 2)} ${tr('rpm', '1/min')}`], ['P2', `${pd.P2} kW`], [tr('Oil', 'Öl'), `${pd.oil} ${fmt(pd.oilQty, 0)} l`], [tr('Weight', 'Gewicht'), `${fmt(pd.weight, 0)} kg`], [tr('Production no.', 'Fertigungsnr.'), tr('not assigned (simulator)', 'nicht vergeben (Simulator)')]].map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v))))),
        h('button', { class: 'btn btn-sm', onclick: () => { app.setView('external'); app.select('nameplate'); app.view.showPart?.('nameplate'); } }, tr('Show plate on the 3-D model', 'Schild am 3-D-Modell zeigen')),
      ]),
      section(tr('Read a real plate: photo + manual entry', 'Echtes Schild lesen: Foto + manuelle Eingabe'), [
        note(tr('The photo is only displayed locally in your browser for reference — it is not uploaded or analysed. Type the values you read from it.', 'Das Foto wird nur lokal im Browser angezeigt — es wird weder hochgeladen noch ausgewertet. Die abgelesenen Werte eintippen.'), 'info'),
        h('input', { type: 'file', accept: 'image/*', onchange: (e) => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => { p.photo = r.result; render(); }; r.readAsDataURL(f); } }),
        img,
        h('div', { class: 'grid2' }, field('type', tr('Type, size (e.g. B3SH 09)', 'Typ, Größe (z. B. B3SH 09)'), 'B3SH 09'), field('n1', 'n1 [rpm]', '1475'), field('n2', 'n2 [rpm]', '26'), field('P2', 'P2 [kW]', '71'), field('oil', tr('Oil', 'Öl'), 'CLP PAO VG 320'), field('qty', tr('Oil quantity [l]', 'Ölmenge [l]'), '')),
        dec ? h('div', { class: 'decode' }, h('h4', {}, tr('Designation decoded', 'Bezeichnung entschlüsselt')), h('ul', {}, [dec.family, dec.stages, dec.lss, dec.mount, dec.size].map((x) => h('li', {}, trObj(x)))),
          button(tr('Load this type into the configurator', 'Diesen Typ in den Konfigurator laden'), () => { app.set({ ...dec.cfg, mode: 'generic' }); ui.toast(tr('Loaded (generic mode — ratio not known from the designation).', 'Geladen (generischer Modus — Übersetzung nicht aus der Bezeichnung bekannt).'), 'ok'); }, { cls: 'btn-sm' }))
          : p.type ? note(tr('Not a valid MD 20.1 designation pattern (e.g. B3SH 09, H2DV 12).', 'Kein gültiges Muster nach MD 20.1 (z. B. B3SH 09, H2DV 12).'), 'warn') : null,
        i ? note(tr(`i = n1/n2 = ${fmt(i, 2)} → nearest nominal ratio iN = ${iN}`, `i = n1/n2 = ${fmt(i, 2)} → nächste Nennübersetzung iN = ${iN}`), 'ok') : null,
        p.P2 && p.n2 ? note(`T2 = 9550·P2/n2 = ${fmt(9550 * Number(p.P2) / Number(p.n2) / 1000, 2)} kNm`, 'info') : null,
      ]),
    ];
  }

  function about() {
    return [
      section(tr('About this simulator', 'Über diesen Simulator'), [
        h('p', {}, tr('Independent educational simulator inspired by FLENDER helical (H) and bevel-helical (B) industrial gear units. It is not an official FLENDER engineering, maintenance or product-selection tool, and is not affiliated with or endorsed by Flender GmbH.', 'Unabhängiger Lernsimulator, inspiriert von FLENDER Stirnrad- (H) und Kegelstirnradgetrieben (B). Kein offizielles FLENDER-Engineering-, Wartungs- oder Auswahlwerkzeug; keine Verbindung zu oder Billigung durch die Flender GmbH.')),
        h('p', {}, TAGS.cat(), ' ', tr('type codes, sizes, ratio ranges, T2N, dimensions, oil quantities, weights, thermal capacities, factors f1–f7, backstop rules, auxiliary-drive rules, maintenance intervals.', 'Typbezeichnungen, Größen, Übersetzungsbereiche, T2N, Maße, Ölmengen, Gewichte, Wärmegrenzleistungen, Faktoren f1–f7, Rücklaufsperren- und Hilfsantriebsregeln, Wartungsintervalle.')),
        h('p', {}, TAGS.calc(), ' ', tr('kinematics, torques, powers, forces, bearing life, GMF and bearing frequencies.', 'Kinematik, Momente, Leistungen, Kräfte, Lagerlebensdauer, Eingriffs- und Lagerfrequenzen.')),
        h('p', {}, TAGS.illus(), ' ', tr('3-D geometry, tooth counts and modules, motor/coupling/load dynamics, loss split, thermal time constant, stress estimates, vibration signals.', '3-D-Geometrie, Zähnezahlen und Moduln, Motor-/Kupplungs-/Lastdynamik, Verlustaufteilung, thermische Zeitkonstante, Spannungsabschätzungen, Schwingungssignale.')),
      ]),
      section(tr('Sources', 'Quellen'), [h('ul', { class: 'facts' }, Object.values(SOURCES).map((s) => h('li', {}, s)),
        h('li', {}, 'flender.com — Helical and bevel-helical gear units (product page)'),
        h('li', {}, 'three.js — examples and documentation (threejs.org)'),
        h('li', {}, 'ISO 6336, ISO 10300, ISO 281, ISO 1328, ISO 12925-1 (referenced for method structure only)'))]),
    ];
  }

  render();
  return { el: root, refresh: () => { if (!st.busy) render(); } };
}
