import { h, tr, fmt, section, kv, note, TAGS, formula, seg, table } from '../dom.js';
import { trainForces, shaftReactions, bearingLife, bearingArrangement } from '../../sim/forces.js';

const deg = (r) => (r * 180) / Math.PI;

/**
 * Gear lab, kinematics, forces, bearings and an illustrative strength estimate.
 * Basis can be the live operating torque or the rated torque (9550·P2/n2 at the LSS).
 */
export function engineeringPanel(app) {
  const root = h('div', { class: 'pnl' });
  const st = { basis: 'rated' };
  const refs = {};

  function Tin() {
    const d = app.d, s = app.sample;
    if (st.basis === 'rated') return d.sim.loadTorqueRated / d.train.iActual / 0.95; // HSS torque that produces rated T2 (η ≈ 0.95)
    if (st.basis === 'T2N') return d.sim.T2Nnom / d.train.iActual / 0.95;
    return Math.abs(s?.Thss || 0) || (/LOCKED/.test(s?.backstop) ? Math.abs(s.Tlss) / d.train.iActual : 0);
  }
  function nIn() {
    const s = app.sample;
    if (st.basis === 'live') return Math.abs(s?.nHss || 0);
    return app.cfg.motorN;
  }

  function render() {
    root.innerHTML = '';
    const d = app.d, tr0 = d.train;
    const stages = tr0.stagesOut;
    // ---- kinematics
    const iList = stages.map((s) => `${s.z2}/${s.z1}`).join(' · ');
    const kin = section(tr('Kinematics', 'Kinematik'), [
      formula('i_stage = z2 / z1', null),
      formula(`i_total = Π i_stage = ${iList}`, `= ${fmt(tr0.iActual, 3)}`),
      formula(`n_out = n_in / i = ${app.cfg.motorN} / ${fmt(tr0.iActual, 3)}`, `= ${fmt(app.cfg.motorN / tr0.iActual, 2)} ${tr('rpm', '1/min')}`),
      formula(`ω = 2π·n/60 ;  T_out ≈ T_in · i · η`, null),
      kv([
        [tr('Nominal ratio iN', 'Nennübersetzung iN'), String(app.cfg.iN), TAGS.cat()],
        [tr('Model ratio i', 'Modellübersetzung i'), fmt(tr0.iActual, 3), TAGS.illus()],
        [tr('Deviation', 'Abweichung'), `${fmt((tr0.iActual / app.cfg.iN - 1) * 100, 2)} %`, TAGS.calc()],
        [tr('External meshes (sense reversals)', 'Außeneingriffe (Richtungswechsel)'), String(stages.filter((s) => s.kind === 'helical').length) + (d.fam === 'B' ? tr(' + bevel (90°)', ' + Kegel (90°)') : '')],
      ]),
    ], { tag: TAGS.calc() });

    // ---- gear data
    const helRows = stages.map((s) => s.kind === 'helical'
      ? [`${s.k + 1}`, tr('helical', 'Stirn'), `${s.z1}/${s.z2}`, fmt(s.u, 3), fmt(s.mn, 1), fmt(deg(s.beta), 1), fmt(s.a * 1000, 0), fmt(s.b * 1000, 0), fmt(s.d1 * 1000, 1), fmt(s.d2 * 1000, 1), fmt(s.eAlpha, 2), fmt(s.eBeta, 2)]
      : [`${s.k + 1}`, tr('spiral bevel', 'Kegel'), `${s.z1}/${s.z2}`, fmt(s.u, 3), `${fmt(s.me, 1)} (me)`, `${fmt(deg(s.betaM), 0)} (βm)`, `Re ${fmt(s.Re * 1000, 0)}`, fmt(s.b * 1000, 0), `${fmt(s.de1 * 1000, 1)} (de)`, `${fmt(s.de2 * 1000, 1)} (de)`, `δ1 ${fmt(deg(s.delta1), 1)}°`, `δ2 ${fmt(deg(s.delta2), 1)}°`]);
    const gears = section(tr('Gear lab — stage data (model)', 'Verzahnungslabor — Stufendaten (Modell)'), [
      note(tr('Approximated geometry: involute helical profiles; spiral bevel teeth via Tredgold back-cone approximation with a logarithmic spiral. Tooth counts and modules are synthesised — not FLENDER design data.', 'Angenäherte Geometrie: Evolventen-Schrägstirnräder; Spiralkegelräder über Tredgold-Ersatzkegel mit logarithmischer Spirale. Zähnezahlen und Moduln synthetisiert — keine FLENDER-Konstruktionsdaten.'), 'info'),
      h('div', { class: 'tbl-wrap' }, table([tr('Stage', 'Stufe'), tr('kind', 'Art'), 'z1/z2', 'u', 'mn [mm]', 'β [°]', 'a [mm]', 'b [mm]', 'd1 [mm]', 'd2 [mm]', 'εα', 'εβ'], helRows, { cls: 'tbl-xs' })),
      formula('d = z·mn / cos β ;  a = (d1 + d2)/2 ;  εβ = b·sin β /(π·mn)', null),
      h('div', { class: 'gl-actions' }, h('button', { class: 'btn btn-sm', onclick: () => { app.view.meshStage = 0; app.setView('mesh'); } }, tr('Inspect stage 1 mesh', 'Eingriff Stufe 1 ansehen')), stages.length > 1 ? h('button', { class: 'btn btn-sm', onclick: () => { app.view.meshStage = 1; app.setView('mesh'); } }, tr('Stage 2', 'Stufe 2')) : null),
    ], { tag: TAGS.illus() });

    // ---- force basis
    refs.forces = h('div');
    refs.bearings = h('div');
    refs.strength = h('div');
    const basisSeg = seg([['rated', tr('Rated T2 (9550·P2/n2)', 'Nenn-T2 (9550·P2/n2)')], ['T2N', 'T2N'], ['live', tr('Live', 'Live')]], st.basis, (v) => { st.basis = v; render(); });
    const forces = section(tr('Mesh forces', 'Zahnkräfte'), [basisSeg,
      formula('Ft = 2·T / d ;  Fa = Ft·tan β ;  Fr = Ft·tan αt  (αt = atan(tan αn / cos β))', null),
      formula(tr('bevel: Fa,p = Ft/cos βm·(tan αn·sin δ1 ± sin βm·cos δ1) ; Fr,p = Ft/cos βm·(tan αn·cos δ1 ∓ sin βm·sin δ1)', 'Kegel: Fa,p = Ft/cos βm·(tan αn·sin δ1 ± sin βm·cos δ1) ; Fr,p = Ft/cos βm·(tan αn·cos δ1 ∓ sin βm·sin δ1)'), null),
      refs.forces,
      h('button', { class: 'btn btn-sm', onclick: () => app.setView('loadpath') }, tr('Show force arrows in 3-D', 'Kraftpfeile in 3-D zeigen'))], { tag: TAGS.calc() });
    const brg = section(tr('Bearings — reactions & L10h', 'Lager — Reaktionen & L10h'), [
      formula('L10 = (C/P)^p  [10⁶ rev] ;  L10h = 10⁶/(60·n) · (C/P)^p ;  p = 10/3 (roller)', null),
      note(tr('C is estimated from the model bearing envelope with the ISO 281 roller-bearing formula (assumed roller geometry) — illustrative only. Bearing reactions from a two-support beam model.', 'C wird aus dem Modell-Lagerbauraum mit der ISO-281-Formel (angenommene Rollengeometrie) geschätzt — nur illustrativ. Lagerreaktionen aus einem Zweistützen-Balkenmodell.'), 'warn'),
      refs.bearings,
      h('button', { class: 'btn btn-sm', onclick: () => app.setView('bearing') }, tr('Bearing close-up', 'Lager-Nahansicht'))], { tag: TAGS.illus(), level: 'intermediate' });
    const strength = section(tr('Gear strength — illustrative estimate', 'Zahnfestigkeit — illustrative Abschätzung'), [
      note(tr('Simplified structure of ISO 6336 (helical) / ISO 10300 (bevel) without the load factors KA, Kv, KHβ, KHα and without material/life factors. For teaching the influence of torque, width and module only — not a rating, no conformity claim.', 'Vereinfachte Struktur nach ISO 6336 (Stirnrad) / ISO 10300 (Kegelrad) ohne Lastfaktoren KA, Kv, KHβ, KHα und ohne Werkstoff-/Lebensdauerfaktoren. Nur zur Veranschaulichung von Moment, Breite und Modul — keine Tragfähigkeitsberechnung, keine Konformitätsaussage.'), 'warn'),
      formula('σH ≈ ZE·ZH·Zε·√( Ft/(b·d1) · (u+1)/u )   ZE = 189.8 √MPa', null),
      formula('σF ≈ Ft/(b·mn) · YFS · Yε · Yβ    (YFS ≈ 4.4)', null),
      refs.strength,
      h('p', { class: 'muted small' }, tr('Reference values for case-hardened steel (ISO 6336-5, quality MQ, typical): σHlim ≈ 1 500 MPa, σFE ≈ 1 000 MPa (σFlim ≈ 500 MPa).', 'Referenzwerte für Einsatzstahl (ISO 6336-5, Qualität MQ, typisch): σHlim ≈ 1 500 MPa, σFE ≈ 1 000 MPa (σFlim ≈ 500 MPa).')),
      h('p', { class: 'muted small' }, tr('Related standards: ISO 6336 (helical gear capacity), ISO 10300 (bevel gear capacity), ISO 281 (bearing rating life), ISO 1328 (gear accuracy), ISO 12925-1 (industrial gear oils), DIN 3990, AGMA 2001/6013.', 'Verwandte Normen: ISO 6336, ISO 10300, ISO 281, ISO 1328, ISO 12925-1, DIN 3990, AGMA 2001/6013.')),
    ], { tag: TAGS.illus(), level: 'advanced' });
    refs.gmf = h('div');
    const gmf = section(tr('Mesh frequencies at current speed', 'Zahneingriffsfrequenzen bei aktueller Drehzahl'), [formula('GMF = z1 · n_pinion / 60', null), refs.gmf], { tag: TAGS.calc(), open: false });

    root.append(kin, gears, forces, brg, strength, gmf);
    tick(true);
  }

  let last = 0;
  function tick(force) {
    if (!force && st.basis !== 'live' && performance.now() - last < 1500) return;
    last = performance.now();
    const d = app.d, tr0 = d.train, s = app.sample;
    const T = Tin();
    const F = trainForces(tr0, T);
    const R = shaftReactions(tr0, F);
    // forces table
    const fRows = F.stages.map((f) => f.kind === 'helical'
      ? [`${f.stage + 1}`, fmt(f.Tpinion / 1000, 2), fmt(f.Ft / 1000, 2), fmt(f.Fr / 1000, 2), fmt(f.Fa / 1000, 2)]
      : [`${f.stage + 1} ◢`, fmt(f.Tpinion / 1000, 2), fmt(f.pinion.Ft / 1000, 2), `${fmt(f.pinion.Fr / 1000, 2)} / ${fmt(f.wheel.Fr / 1000, 2)}`, `${fmt(f.pinion.Fa / 1000, 2)} / ${fmt(f.wheel.Fa / 1000, 2)}`]);
    const fh = tbl([tr('Stage', 'Stufe'), 'T_pinion [kNm]', 'Ft [kN]', 'Fr [kN]', 'Fa [kN]'], fRows) +
      `<p class="muted small">${tr('Bevel: pinion / wheel values. Shaft torques', 'Kegel: Ritzel / Rad. Wellenmomente')}: ${F.shaftT.map((t, i) => `${tr0.shafts[i].label} ${fmt(t / 1000, 2)} kNm`).join(' · ')}</p>`;
    if (refs.forces.innerHTML !== fh) refs.forces.innerHTML = fh;
    // bearings
    const n1 = nIn();
    const bRows = tr0.shafts.map((sh, i) => {
      const r = R[i];
      const arr = bearingArrangement(tr0, i);
      const b = app.unit.brg[i];
      const dmm = b.bore * 1000, Dmm = b.od * 1000, Bmm = b.w * 1000;
      const Dwe = 0.25 * (Dmm - dmm), Lwe = 0.6 * Bmm, Z = Math.max(8, Math.floor((Math.PI * (Dmm + dmm) / 2) / (1.35 * Dwe)));
      const Cr = 1.1 * 88 * (Lwe) ** (7 / 9) * Z ** 0.75 * Dwe ** (29 / 27); // N (ISO 281 structure, fc ≈ 88 assumed)
      const P = Math.max(r.A, r.B) + 0.4 * (r.axial || 0);
      const n = Math.abs(n1 * tr0.omega[i]);
      const L = n > 0.01 && P > 1 ? bearingLife({ C: Cr, P, n }) : null;
      return [sh.label, arr.type.split('(')[0].trim(), `${fmt(dmm, 0)}×${fmt(Dmm, 0)}×${fmt(Bmm, 0)}`, fmt(r.A / 1000, 1), fmt(r.B / 1000, 1), fmt((r.axial || 0) / 1000, 1), fmt(Cr / 1000, 0), L ? (L.L10h > 1e6 ? '> 10⁶' : fmt(L.L10h, 0)) : '—'];
    });
    const bh = tbl([tr('Shaft', 'Welle'), tr('type', 'Bauart'), 'd×D×B [mm]', 'RA [kN]', 'RB [kN]', 'Fa [kN]', 'C est. [kN]', 'L10h [h]'], bRows, 'tbl-xs');
    if (refs.bearings.innerHTML !== bh) refs.bearings.innerHTML = bh;
    // strength
    const ZE = 189.8;
    const sRows = F.stages.map((f) => {
      const sg = tr0.stagesOut[f.stage];
      if (sg.kind !== 'helical') {
        const dm1 = sg.dm1 * 1000, b = sg.b * 1000, mmn = sg.mn;
        const sh = ZE * 2.5 * Math.sqrt(Math.max(0, f.pinion.Ft / (b * dm1) * ((sg.u + 1) / sg.u)) * 0.8);
        const sf = (f.pinion.Ft / (b * mmn)) * 4.4 * 0.7;
        return [`${f.stage + 1} ◢`, fmt(sh, 0), fmt(sh / 1500 * 100, 0), fmt(sf, 0), fmt(sf / 500 * 100, 0)];
      }
      const at = Math.atan(Math.tan(sg.alphaN) / Math.cos(sg.beta));
      const bb = Math.atan(Math.tan(sg.beta) * Math.cos(at));
      const ZH = Math.sqrt((2 * Math.cos(bb)) / (Math.cos(at) ** 2 * Math.tan(at)));
      const Ze = Math.sqrt(1 / Math.max(1, sg.eAlpha));
      const b = sg.b * 1000, d1 = sg.d1 * 1000;
      const sigH = ZE * ZH * Ze * Math.sqrt(Math.max(0, (f.Ft / (b * d1)) * ((sg.u + 1) / sg.u)));
      const Yb = 1 - Math.min(1, sg.eBeta) * deg(sg.beta) / 120;
      const sigF = (f.Ft / (b * sg.mn)) * 4.4 * (0.25 + 0.75 / Math.max(1, sg.eAlpha)) * Yb;
      return [`${f.stage + 1}`, fmt(sigH, 0), fmt(sigH / 1500 * 100, 0), fmt(sigF, 0), fmt(sigF / 500 * 100, 0)];
    });
    const sh = tbl([tr('Stage', 'Stufe'), 'σH [MPa]', 'σH/σHlim [%]', 'σF [MPa]', 'σF/σFlim [%]'], sRows);
    if (refs.strength.innerHTML !== sh) refs.strength.innerHTML = sh;
    // gmf
    const nl = Math.abs(s?.nHss || 0);
    const gh = tbl([tr('Stage', 'Stufe'), 'z1', 'n_pinion [rpm]', 'GMF [Hz]'], tr0.stagesOut.map((sg) => { const np = nl * Math.abs(tr0.omega[sg.k]); return [`${sg.k + 1}`, sg.z1, fmt(np, 1), fmt((sg.z1 * np) / 60, 1)]; }));
    if (refs.gmf.innerHTML !== gh) refs.gmf.innerHTML = gh;
  }
  render();
  return { el: root, tick: () => tick(false), refresh: render };
}

function tbl(head, rows, cls = '') {
  return `<div class="tbl-wrap"><table class="tbl ${cls}"><thead><tr>${head.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
