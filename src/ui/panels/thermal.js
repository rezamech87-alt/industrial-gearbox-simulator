import { h, tr, fmt, section, kv, note, TAGS, formula, select, slider, toggle } from '../dom.js';
import { thermalCapacity, interpTable, AMBIENT_T, F4, F5, altitudeFactor, OIL_LIMITS, MAINTENANCE, LUBE } from '../../data/catalog.js';
import { oilLifeHours, LUBE_ASSUME } from '../../sim/lubrication.js';
import { viscosityAt } from '../../sim/physics.js';
import { LUBE_LABEL, COOL_LABEL } from './configure.js';

export function thermalPanel(app) {
  const root = h('div', { class: 'pnl' });
  const refs = {};

  function render() {
    root.innerHTML = '';
    const c = app.cfg, d = app.d;
    const oilKey = c.oilType === 'PAO' ? 'PAO' : 'mineral';
    // ---- thermal capacity comparison
    const n1t = Math.max(1000, Math.min(1800, c.motorN));
    const f4 = interpTable(AMBIENT_T, F4[oilKey], c.ambient), f5 = interpTable(AMBIENT_T, F5[oilKey], c.ambient);
    const f6 = altitudeFactor(c.altitude || 0, false), f7 = altitudeFactor(c.altitude || 0, true);
    const rows = [['PGA', 'none', f4 * f6], ['PGB', 'fan', f4 * f6], ['PGC15', 'coil', f5 * f7], ['PGD15', 'fanCoil', f5 * f7]].map(([k, cool, f]) => {
      const v = thermalCapacity(c.type, c.size, c.iN, n1t, k);
      const corr = v ? v.kW * f : null;
      const ok = corr != null && corr >= c.P2;
      return h('tr', { class: c.cooling === cool ? 'cur' : '' }, h('td', {}, k), h('td', {}, tr(...COOL_LABEL[cool])), h('td', {}, v ? fmt(v.kW, 1) : '—'), h('td', {}, fmt(f, 2)), h('td', {}, corr ? fmt(corr, 1) : '—'), h('td', { class: corr == null ? '' : ok ? 'ok' : 'no' }, corr == null ? '—' : ok ? '✔' : '✖'));
    });
    const capSec = section(tr('Thermal capacity (catalogue) vs. P2', 'Wärmegrenzleistung (Katalog) vs. P2'), [
      formula(`PG_corr = PG · f4·f6 (PGA/PGB)  or  PG · f5·f7 (PGC/PGD)  ≥  P2 = ${c.P2} kW`, null),
      h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['PG', tr('cooling', 'Kühlung'), tr('table [kW]', 'Tabelle [kW]'), 'f', tr('corr. [kW]', 'korr. [kW]'), '≥ P2'].map((x) => h('th', {}, x)))), h('tbody', {}, rows))),
      h('p', { class: 'muted small' }, tr(`f4/f5: ambient ${c.ambient} °C, ${c.oilType} oil; f6/f7: altitude ${c.altitude || 0} m [MD 20.1 3/12]. Simplified (Kth duty factor = 1).`, `f4/f5: Umgebung ${c.ambient} °C, ${c.oilType}-Öl; f6/f7: Höhe ${c.altitude || 0} m [MD 20.1 3/12]. Vereinfacht (Kth = 1).`)),
      slider(tr('Site altitude', 'Aufstellhöhe'), c.altitude || 0, 0, 5000, 100, (v) => app.set({ altitude: v }), { unit: 'm' }),
    ], { tag: TAGS.cat() });

    // ---- live thermal
    refs.therm = h('div');
    refs.bars = h('div', { class: 'bars' });
    refs.flow = h('div', { class: 'pflow' });
    const liveSec = section(tr('Thermal model (live)', 'Wärmemodell (live)'), [
      formula('C·dϑ/dt = P_loss − k·(ϑ_oil − ϑ_amb) − k_x·(ϑ_oil − ϑ_coolant)', null),
      note(tr('The dissipation coefficient k is calibrated so that the catalogue thermal capacity PG gives 100 °C oil at 20 °C ambient — a teaching assumption, see README.', 'Der Wärmeabgabekoeffizient k ist so kalibriert, dass die Katalog-Wärmegrenzleistung PG bei 20 °C Umgebung 100 °C Öl ergibt — Lernannahme, siehe README.'), 'info'),
      refs.therm,
    ], { tag: TAGS.illus() });
    const effSec = section(tr('Efficiency & power flow', 'Wirkungsgrad & Leistungsfluss'), [
      formula('η = P_out / P_in ;  P_loss = P_in − P_out ;  P_out = T2·ω2', null),
      refs.flow, h('h4', {}, tr('Loss breakdown (model)', 'Verlustaufteilung (Modell)')), refs.bars,
    ], { tag: TAGS.illus() });

    // ---- lubrication configurator
    const lim = OIL_LIMITS[oilKey][`VG${c.vg}`];
    const lubeSec = section(tr('Lubrication configurator', 'Schmierungs-Konfigurator'), [
      select(tr('Lubrication method', 'Schmierart'), c.lube, d.lubeOpts.map((o) => [o.key, `${tr(...LUBE_LABEL[o.key])}${o.ok ? '' : ` — ${tr('not catalogue standard', 'kein Katalogstandard')}`}`]), (v) => app.set({ lube: v })),
      h('ul', { class: 'facts' }, d.lubeOpts.map((o) => h('li', { class: o.ok ? 'ok' : 'na' }, `${tr(...LUBE_LABEL[o.key])}: ${tr(o.note, o.noteDe)}`))),
      select(tr('Oil type', 'Ölart'), c.oilType, [['PAO', tr('Synthetic PAO (CLP PAO)', 'Synthetisch PAO (CLP PAO)')], ['mineral', tr('Mineral oil (CLP)', 'Mineralöl (CLP)')]], (v) => app.set({ oilType: v })),
      select(tr('Viscosity grade', 'Viskositätsklasse'), c.vg, [[220, 'ISO VG 220'], [320, 'ISO VG 320'], [460, 'ISO VG 460']], (v) => app.set({ vg: v })),
      slider(tr('Oil level (% of nominal)', 'Ölstand (% von Soll)'), c.oilLevel, 50, 130, 5, (v) => app.set({ oilLevel: v }), { unit: '%' }),
      toggle(tr('Oil filter', 'Ölfilter'), c.filter, (v) => app.set({ filter: v })),
      slider(tr('Contamination (ISO 4406 first code)', 'Verschmutzung (ISO 4406, erste Zahl)'), c.contamination, 13, 23, 1, (v) => app.set({ contamination: v }), { level: 'advanced' }),
      kv([
        [tr('Permissible oil temperature', 'Zulässige Öltemperatur'), lim ? `${lim[0]} … ${lim[1]} °C (${tr('briefly', 'kurzzeitig')} ${OIL_LIMITS[oilKey].brief} °C)` : '—', TAGS.cat()],
        [tr('Minimum operating viscosity', 'Mindestviskosität im Betrieb'), `${OIL_LIMITS.minViscosity_cSt} mm²/s`, TAGS.cat()],
        [tr('Viscosity at 40 / 70 / 90 °C', 'Viskosität bei 40 / 70 / 90 °C'), `${fmt(viscosityAt(40, c.vg, c.oilType), 0)} / ${fmt(viscosityAt(70, c.vg, c.oilType), 0)} / ${fmt(viscosityAt(90, c.vg, c.oilType), 0)} mm²/s`, TAGS.calc()],
        [tr('Oil quantity', 'Ölmenge'), `${fmt(d.lss.oil_l, 0)} l`, d.catalogue ? TAGS.cat() : TAGS.illus()],
      ]),
      refs.lubeLive = h('div'),
      h('button', { class: 'btn btn-sm', onclick: () => app.setView('lube') }, tr('Show oil flow in 3-D', 'Ölfluss in 3-D zeigen')),
    ], { tag: TAGS.cat() });
    // ---- oil system: equipment, colour code, filling, live oil condition
    const gk = c.levelGauge || 'sightGlass';
    const fsaT = gk.startsWith('FSAT');
    const gLen = +(gk.replace(/\D/g, '')) || 176;
    const swatch = (col) => h('i', { class: 'swatch', style: { background: col } });
    const COL = { yellow: '#f6b700', red: '#c8281e', white: '#f2f2ee' };
    const colourRows = [
      [tr('Air relief (breather)', 'Entlüftung'), LUBE.colours.airRelief],
      [tr('Oil filling', 'Öleinfüllung'), LUBE.colours.oilFill],
      [tr('Oil level indicator / measurement', 'Ölstandsanzeige / -messung'), LUBE.colours.oilLevel],
      [tr('Oil drain', 'Ölablass'), LUBE.colours.oilDrain],
      [tr('Grease point', 'Schmierstelle Fett'), LUBE.colours.greasePoint],
    ];
    const colName = { yellow: tr('yellow', 'gelb'), red: tr('red', 'rot'), white: tr('white', 'weiß') };
    const lifeRef = LUBE.oilLife[oilKey];
    refs.oilLive = h('div');
    const oilSys = section(tr('Oil system & service points', 'Ölsystem & Servicestellen'), [
      select(tr('Oil level indicator', 'Ölstandsanzeige'), gk.startsWith('FSA') ? `FSA${gLen}` : 'sightGlass', [
        ['sightGlass', tr('Oil sight glass (+ dipstick)', 'Ölschauglas (+ Ölmessstab)')],
        ...LUBE.levelGauges.map((g) => [g.replace(' ', ''), `${g} ${tr('oil level indicator (option)', 'Ölstandsanzeiger (Option)')}`]),
      ], (v) => app.set({ levelGauge: v === 'sightGlass' ? v : (fsaT ? v.replace('FSA', 'FSAT') : v) }), { hint: tr('Dipstick standard; FSA indicators optional [MD 20.1 10/27]', 'Ölmessstab Standard; FSA-Anzeiger optional [MD 20.1 10/27]') }),
      gk.startsWith('FSA') ? toggle(tr('FSA-T: with dial thermometer', 'FSA-T: mit Zeigerthermometer'), fsaT, (v) => app.set({ levelGauge: (v ? 'FSAT' : 'FSA') + gLen })) : null,
      select(tr('Oil drain', 'Ölablass'), c.drain || 'magnet', [['magnet', tr('Drain screw with permanent magnet (standard)', 'Ölablassschraube mit Dauermagnet (Standard)')], ['valve', tr('Oil drain valve (option)', 'Ölablasshahn (Option)')]], (v) => app.set({ drain: v }), { hint: '[MD 20.1 10/27]' }),
      select(tr('Air filter (breather)', 'Luftfilter (Entlüftung)'), c.breather || 'std', [
        ['std', tr('Standard air filter (splash water / dust)', 'Standard-Luftfilter (Spritzwasser/Staub)')],
        ['mann40', tr('MANN air filter 40 µm with filling sieve', 'MANN-Luftfilter 40 µm mit Einfüllsieb')],
        ['wet3', tr('Wet air filter 3 µm (humid sites, intermittent duty)', 'Nassluftfilter 3 µm (feuchte Umgebung, Aussetzbetrieb)')],
      ], (v) => app.set({ breather: v }), { hint: '[MD 20.1 10/27]' }),
      toggle(tr('Oil level limit switch (standstill monitoring)', 'Ölstandsgrenzschalter (Stillstandsüberwachung)'), c.levelSwitch ?? true, (v) => app.set({ levelSwitch: v }), { hint: tr('Bridged while running [BA 5010 §5.13]', 'Im Betrieb überbrückt [BA 5010 §5.13]') }),
      toggle(tr('Oil heater', 'Ölheizung'), c.heater, (v) => app.set({ heater: v }), { hint: tr(`Max. ${LUBE.heaterLoad.map((r) => r[2]).join(' / ')} W/cm² by ambient band [BA 5010 §5.11]`, `Max. ${LUBE.heaterLoad.map((r) => String(r[2]).replace('.', ',')).join(' / ')} W/cm² je Umgebungsbereich [BA 5010 §5.11]`) }),
      h('h4', {}, tr('Colour code of the service points', 'Farbkennzeichnung der Servicestellen')),
      h('table', { class: 'tbl tbl-xs' }, h('tbody', {}, colourRows.map(([k, col]) => h('tr', {}, h('th', {}, k), h('td', {}, swatch(COL[col]), ' ', colName[col]))))),
      h('p', { class: 'muted small' }, tr('MD 20.1 2/9; BA 5010 §5.3. The 3-D fittings use these colours.', 'MD 20.1 2/9; BA 5010 §5.3. Die 3-D-Armaturen verwenden diese Farben.')),
      h('h4', {}, tr('Filling and first oil change', 'Befüllen und erster Ölwechsel')),
      h('ol', { class: 'facts' },
        h('li', {}, tr(`Fill through a filter of max. ${LUBE.fillFilter_um} µm mesh [BA 5010 §7.1.2].`, `Über einen Filter mit max. ${LUBE.fillFilter_um} µm Maschenweite einfüllen [BA 5010 §7.1.2].`)),
        h('li', {}, tr('Fill to the MAX mark of the dipstick / middle of the sight glass; check the level at standstill.', 'Bis zur MAX-Marke des Ölmessstabs / Mitte des Schauglases füllen; Ölstand im Stillstand prüfen.')),
        c.backstop ? h('li', {}, tr(`Backstop: approx. ${LUBE.backstopFill_l} l through its own plug [BA 5010 §7.1.2].`, `Rücklaufsperre: ca. ${String(LUBE.backstopFill_l).replace('.', ',')} l über eigene Verschlussschraube [BA 5010 §7.1.2].`)) : null,
        h('li', {}, tr(`First oil change approx. ${LUBE.firstOilChange_h} operating hours after start-up [BA 5010 Table 30].`, `Erster Ölwechsel ca. ${LUBE.firstOilChange_h} Betriebsstunden nach Inbetriebnahme [BA 5010 Tab. 30].`)),
        h('li', {}, tr(`Oil life at 80 °C average oil temperature: ${lifeRef.h.toLocaleString('en')} h / ${lifeRef.years} years (${c.oilType}); every +10 K halves it [BA 5010 §10.1.1].`, `Öl-Gebrauchsdauer bei 80 °C mittlerer Öltemperatur: ${lifeRef.h.toLocaleString('de')} h / ${lifeRef.years} Jahre (${c.oilType}); je +10 K halbiert [BA 5010 §10.1.1].`))),
      slider(tr('Operating hours since last oil change', 'Betriebsstunden seit letztem Ölwechsel'), c.oilHours ?? 0, 0, lifeRef.h, 250, (v) => app.set({ oilHours: v }), { unit: 'h' }),
      refs.oilLive,
    ], { tag: TAGS.cat() });
    const maint = section(tr('Oil change & inspection intervals (BA 5010 Table 8-1, abridged)', 'Ölwechsel- & Inspektionsintervalle (BA 5010 Tab. 8-1, gekürzt)'), [
      h('table', { class: 'tbl tbl-xs' }, h('tbody', {}, MAINTENANCE.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v))))),
    ], { open: false, tag: TAGS.cat() });
    root.append(capSec, liveSec, effSec, lubeSec, oilSys, maint);
    tick();
  }

  function tick() {
    const s = app.sample; if (!s) return;
    const c = app.cfg;
    const th = s.thermal || {};
    const ss = th.k ? app.cfg.ambient + (s.Ploss + 0) / ((th.k || 1) + (th.kx || 0)) : null;
    const lim = c.oilType === 'PAO' ? 100 : 90;
    const rows = [
      [tr('Oil temperature', 'Öltemperatur'), `${fmt(s.oilT, 1)} °C`, s.oilT > lim ? '✖' : ''],
      [tr('Bearing / housing', 'Lager / Gehäuse'), `${fmt(s.bearingT, 1)} / ${fmt(s.housingT, 1)} °C`],
      [tr('Viscosity at oil temperature', 'Viskosität bei Öltemperatur'), `${fmt(s.viscosity, 0)} mm²/s`, s.viscosity < 25 ? '✖ < 25' : ''],
      [tr('Heat in (losses) / heat out', 'Wärme zu (Verluste) / ab'), `${fmt(th.Qin, 2)} / ${fmt(th.Qout, 2)} kW`],
      [tr('Model PG for this cooling', 'Modell-PG dieser Kühlung'), `${fmt(th.PG, 1)} kW (${th.kind})${th.estimated ? tr(' — estimated, not printed', ' — geschätzt, nicht gedruckt') : ''}`],
      [tr('Steady-state estimate at present loss', 'Beharrungstemperatur bei aktuellem Verlust'), ss != null && Math.abs(s.nHss) > 1 ? `${fmt(ss, 0)} °C` : '—'],
      [tr('Operating hours (accelerated)', 'Betriebsstunden (Zeitraffer)'), `${fmt(s.hours, 2)} h`],
    ];
    const html = `<table class="kv">${rows.map(([k, v, w]) => `<tr><th>${k}</th><td>${v}${w ? ` <span class="bad">${w}</span>` : ''}</td></tr>`).join('')}</table>`;
    if (refs.therm.innerHTML !== html) refs.therm.innerHTML = html;
    // loss bars (one hue, sorted by size — magnitude, not identity)
    const L = app.sim.lossBreakdown;
    if (L) {
      const items = [[tr('Tooth mesh', 'Verzahnung'), L.mesh], [tr('Churning (oil)', 'Planschen (Öl)'), L.churn], [tr('Bearings', 'Lager'), L.bearings], [tr('Seals', 'Dichtungen'), L.seals], [tr('Shaft fan', 'Wellenlüfter'), L.fan], [tr('Aux. equipment', 'Zusatzaggregate'), L.aux]].filter(([, v]) => v > 0.0005).sort((a, b) => b[1] - a[1]);
      const mx = Math.max(0.01, ...items.map((x) => x[1]));
      const bh = items.map(([k, v]) => `<div class="bar"><span class="bl">${k}</span><span class="bt"><i style="width:${(v / mx) * 100}%"></i></span><span class="bv">${fmt(v, 2)} kW</span></div>`).join('') || `<p class="muted small">${tr('No losses at standstill.', 'Keine Verluste im Stillstand.')}</p>`;
      if (refs.bars.innerHTML !== bh) refs.bars.innerHTML = bh;
    }
    const Pin = Math.max(0, s.Pin), Pout = Math.max(0, s.Pout), Pl = Math.max(0, s.Ploss);
    const tot = Math.max(0.001, Pin);
    const fh = Pin > 0.2
      ? `<div class="pf-row"><span>P1 ${fmt(Pin, 1)} kW</span></div><div class="pf-bar"><i class="pf-out" style="width:${(Pout / tot) * 100}%">P2 ${fmt(Pout, 1)} kW</i><i class="pf-loss" style="width:${(Pl / tot) * 100}%"></i></div><div class="pf-row"><span>η = ${fmt(s.eta * 100, 1)} %</span><span>${tr('loss', 'Verlust')} ${fmt(Pl, 2)} kW → ${tr('heat', 'Wärme')}</span></div>`
      : `<p class="muted small">${tr('Start the drive to see the power flow. η is undefined at standstill (0/0).', 'Antrieb starten, um den Leistungsfluss zu sehen. η ist im Stillstand undefiniert (0/0).')}</p>`;
    if (refs.flow.innerHTML !== fh) refs.flow.innerHTML = fh;
    if (refs.oilLive) {
      const life = oilLifeHours(c.oilType, Math.max(20, s.oilT ?? 40));
      const used = Math.max(0, s.oilLifeUsed ?? 0);
      const rows2 = [
        [tr('Oil level at standstill / running', 'Ölstand Stillstand / Betrieb'), `${fmt(s.levelStatic ?? c.oilLevel, 0)} / ${fmt(s.levelDyn ?? c.oilLevel, 0)} %`, (s.levelStatic ?? 100) < LUBE_ASSUME.minMarkPct ? tr('below MIN', 'unter MIN') : ''],
        [tr('Oil held up in housing / circuit', 'Im Gehäuse / Kreislauf gebundenes Öl'), `${fmt((s.holdUp ?? 0) * 100, 1)} %`],
        [tr('Oil age', 'Ölalter'), `${fmt(s.oilHours ?? c.oilHours ?? 0, 0)} h`],
        [tr('Oil life used (temperature-weighted)', 'Verbrauchte Öl-Gebrauchsdauer (temperaturgewichtet)'), `${fmt(used * 100, 0)} %`, used >= 1 ? tr('change oil', 'Öl wechseln') : ''],
        [tr('Expected oil life at present oil temperature', 'Erwartete Öl-Gebrauchsdauer bei aktueller Öltemperatur'), (s.oilT ?? 0) >= 60 ? `${fmt(life, 0)} h` : tr('— (rule applies around 80 °C)', '— (Regel gilt um 80 °C)')],
        c.heater ? [tr('Heater', 'Heizung'), s.heaterOn ? tr('on', 'ein') : tr('off', 'aus'), s.heaterImmersed === false ? tr('not immersed!', 'nicht eingetaucht!') : ''] : null,
        s.starved ? [tr('Oil starvation', 'Ölmangel'), tr('wheels no longer dip properly', 'Räder tauchen nicht mehr ausreichend ein'), '✖'] : null,
      ].filter(Boolean);
      const oh = `<table class="kv">${rows2.map(([k, v, w]) => `<tr><th>${k}</th><td>${v}${w ? ` <span class="bad">${w}</span>` : ''}</td></tr>`).join('')}</table><p class="muted small">${tr('Level while running, hold-up and ageing weighting are simplified teaching models.', 'Ölstand im Betrieb, gebundene Ölmenge und Alterungsgewichtung sind vereinfachte Lernmodelle.')}</p>`;
      if (refs.oilLive.innerHTML !== oh) refs.oilLive.innerHTML = oh;
    }
    if (refs.lubeLive) {
      const lh = c.lube !== 'splash' ? `<table class="kv"><tr><th>${tr('Oil flow', 'Ölstrom')}</th><td>${fmt(s.oilFlow, 1)} l/min</td></tr><tr><th>${tr('Oil pressure', 'Öldruck')}</th><td>${fmt(s.oilP, 2)} bar</td></tr><tr><th>${tr('Filter Δp', 'Filter-Δp')}</th><td>${c.filter ? `${fmt(s.filterDp, 2)} bar` : '—'}</td></tr></table>` : '';
      if (refs.lubeLive.innerHTML !== lh) refs.lubeLive.innerHTML = lh;
    }
  }
  render();
  return { el: root, tick, refresh: render };
}
