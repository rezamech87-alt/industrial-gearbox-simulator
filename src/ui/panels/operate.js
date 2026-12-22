import { h, tr, fmt, slider, toggle, section, kv, note, TAGS, button, formula, select, trState, trObj } from '../dom.js';
import { rotationSense } from '../../sim/geartrain.js';
import { AUX_DRIVE } from '../../data/catalog.js';

export function operatePanel(app, ui) {
  const root = h('div', { class: 'pnl' });
  const refs = {};
  const cmd = (n, a) => app.command(n, a);

  function render() {
    const c = app.cfg;
    root.innerHTML = '';
    const hasAux = c.auxDrive !== 'none';
    // ---- control desk
    const desk = h('div', { class: 'desk' },
      h('div', { class: 'desk-row' },
        button(tr('▶ Start (conveying)', '▶ Start (Förderrichtung)'), () => cmd('startMain', 1), { cls: 'btn-go' }),
        button(tr('◀ Start reverse', '◀ Start rückwärts'), () => cmd('startMain', -1), { cls: 'btn-warnish', title: tr('Try it with a backstop fitted', 'Mit Rücklaufsperre ausprobieren') }),
        button(tr('■ Stop', '■ Stopp'), () => cmd('stopMain'), { cls: 'btn-stop' })),
      hasAux ? h('div', { class: 'desk-row' },
        button(tr('▶ Aux drive start', '▶ Hilfsantrieb Start'), () => cmd('startAux', 1), { cls: 'btn-go btn-sm' }),
        button(tr('◀ Aux reverse', '◀ Hilfsantrieb rückwärts'), () => cmd('startAux', -1), { cls: 'btn-warnish btn-sm' }),
        button(tr('■ Aux stop', '■ Hilfsantrieb Stopp'), () => cmd('stopAux'), { cls: 'btn-stop btn-sm' })) : null,
      h('div', { class: 'desk-row' },
        button(tr('⚡ Power failure', '⚡ Netzausfall'), () => cmd('powerFail'), { cls: 'btn-sm btn-ghost' }),
        button(tr('Restore power', 'Netz wieder da'), () => cmd('powerRestore'), { cls: 'btn-sm btn-ghost' }),
        button(tr('Reset fault', 'Störung quittieren'), () => cmd('reset'), { cls: 'btn-sm btn-ghost' }),
        button(tr('Reset simulation', 'Simulation zurücksetzen'), () => cmd('resetSim'), { cls: 'btn-sm btn-ghost' })),
      h('button', { class: 'estop', title: tr('Emergency stop', 'Not-Halt'), onclick: () => cmd('estop') }, h('span', {}, tr('E-STOP', 'NOT-HALT'))));
    refs.state = h('div', { class: 'state-big' });
    refs.perm = h('div', { class: 'perm' });
    refs.permAux = h('div', { class: 'perm' });

    // ---- drive settings
    const drive = section(tr('Drive & load', 'Antrieb & Last'), [
      c.startMode === 'VFD' ? slider(tr('VFD frequency setpoint', 'FU-Frequenzsollwert'), c.vfdHz, 5, c.supplyHz * 1.2, 0.5, (v) => app.set({ vfdHz: v }), { unit: 'Hz', d: 1 }) : null,
      c.startMode === 'VFD' ? slider(tr('Acceleration ramp', 'Hochlauframpe'), c.accTime, 1, 60, 1, (v) => app.set({ accTime: v }), { unit: 's' }) : null,
      c.startMode === 'VFD' ? slider(tr('Deceleration ramp', 'Rücklauframpe'), c.decTime, 1, 60, 1, (v) => app.set({ decTime: v }), { unit: 's' }) : null,
      c.startMode === 'VFD' ? toggle(tr('Ramp-down on stop (else coast)', 'Rampe beim Stopp (sonst Auslauf)'), c.vfdRampStop, (v) => app.set({ vfdRampStop: v })) : null,
      toggle(tr('Conveyor / machine loaded', 'Förderer / Maschine beladen'), c.loaded, (v) => app.set({ loaded: v })),
      slider(tr('Load factor (× rated P2)', 'Lastfaktor (× Nenn-P2)'), c.loadFactor, 0, 1.6, 0.05, (v) => app.set({ loadFactor: v }), { d: 2 }),
      slider(tr('Load inertia factor', 'Trägheitsfaktor Last'), c.loadInertia, 0.2, 4, 0.1, (v) => app.set({ loadInertia: v }), { d: 1, level: 'advanced' }),
      slider(tr('Ambient temperature', 'Umgebungstemperatur'), c.ambient, -30, 50, 1, (v) => app.set({ ambient: v }), { unit: '°C' }),
      select(tr('Thermal time acceleration', 'Zeitraffer Wärme'), app.thermalScale, [[1, '×1'], [60, '×60'], [600, '×600']], (v) => { app.thermalScale = v; }, { hint: tr('mechanics always run in real time', 'Mechanik läuft immer in Echtzeit') }),
    ], { tag: TAGS.illus() });

    // ---- live values
    refs.live = h('div');
    refs.rot = h('div');
    const liveSec = section(tr('Live drive values', 'Live-Antriebswerte'), [refs.live], { tag: TAGS.calc() });
    const rotSec = section(tr('Shaft speeds & sense of rotation', 'Wellendrehzahlen & Drehrichtung'), [refs.rot,
      h('p', { class: 'muted small' }, tr('Sense viewed on the shaft end face. Each external helical mesh reverses the sense; the bevel stage relates senses through the 90° axes.', 'Drehrichtung auf die Wellenstirnseite gesehen. Jeder Außeneingriff kehrt die Richtung um; die Kegelstufe verknüpft über die 90°-Achsen.'))]);

    // ---- scenarios
    const sc = (txt, fn, hint) => h('button', { class: 'scn', title: hint, onclick: fn }, txt);
    const scenarios = section(tr('Scenarios', 'Szenarien'), [h('div', { class: 'scn-grid' },
      sc(tr('Normal start under load', 'Normaler Anlauf unter Last'), () => { app.set({ faults: {}, loaded: true, loadFactor: 1 }); cmd('resetSim'); cmd('startMain', 1); app.setView('drivetrain'); }),
      sc(tr('Stop a loaded incline → backstop', 'Beladenen Förderer stoppen → Rücklaufsperre'), () => { app.set({ backstop: true, backstopType: 'standard', brake: false }); app.set({ loaded: true, loadFactor: 1, application: c.application === 'conveyor' || c.application === 'elevator' ? c.application : 'conveyor' }); setTimeout(() => { if (!app.sim.motorOn) cmd('startMain', 1); setTimeout(() => { cmd('stopMain'); app.setView('backstop'); }, 6000); }, 50); }),
      sc(tr('Without backstop: runback', 'Ohne Rücklaufsperre: Rücklauf'), () => { app.set({ backstop: false, brake: false, loaded: true, application: c.application === 'elevator' ? 'elevator' : 'conveyor' }); setTimeout(() => { cmd('startMain', 1); setTimeout(() => cmd('stopMain'), 6000); }, 50); }),
      sc(tr('Torque-limiting backstop slips', 'Drehmomentbegrenzende Sperre rutscht'), () => { app.set({ backstop: true, backstopType: 'torqueLimiting', backstopSlip: 0.8, brake: false, loaded: true, loadFactor: 1, application: c.application === 'elevator' ? 'elevator' : 'conveyor' }); setTimeout(() => { cmd('startMain', 1); setTimeout(() => { cmd('stopMain'); app.setView('backstop'); }, 6000); }, 50); }, tr('The slip torque is set below the load torque on purpose', 'Das Rutschmoment liegt hier absichtlich unter dem Lastmoment')),
      sc(tr('Holding brake holds the load', 'Haltebremse hält die Last'), () => { app.set({ backstop: false, brake: true, loaded: true, loadFactor: 1, application: c.application === 'elevator' ? 'elevator' : 'conveyor' }); setTimeout(() => { cmd('startMain', 1); setTimeout(() => cmd('stopMain'), 6000); }, 50); }),
      sc(tr('Attempt reverse start', 'Rückwärtsstart versuchen'), () => cmd('startMain', -1)),
      sc(tr('Power failure at full load', 'Netzausfall bei Volllast'), () => { if (!app.sim.motorOn) { cmd('startMain', 1); setTimeout(() => cmd('powerFail'), 6000); } else cmd('powerFail'); }),
      sc(tr('Overload 140 %', 'Überlast 140 %'), () => { app.set({ loadFactor: 1.4 }); if (!app.sim.motorOn) cmd('startMain', 1); }),
      hasAux ? sc(tr('Inspection run on aux drive', 'Inspektionsfahrt mit Hilfsantrieb'), () => { cmd('stopMain'); app.setView('aux'); const t = setInterval(() => { if (Math.abs(app.sample.nHss) < 1) { clearInterval(t); cmd('startAux', 1); } }, 300); }) : null,
      hasAux ? sc(tr('Start main while aux runs', 'Hauptantrieb starten während Hilfsantrieb läuft'), () => cmd('startMain', 1)) : null,
      hasAux ? sc(tr('Speed monitor failed', 'Drehzahlwächter ausgefallen'), () => app.set({ faults: { ...c.faults, speedMon: true } })) : null,
      hasAux ? sc(tr('Seized overrunning clutch', 'Freilauf blockiert'), () => app.set({ faults: { ...c.faults, clutch: true } })) : null,
      sc(tr('Clear all faults', 'Alle Fehler löschen'), () => { app.set({ faults: {}, loadFactor: 1 }); cmd('reset'); }),
    ), !hasAux ? note(tr('Add an auxiliary drive under Configure to use the auxiliary-drive scenarios.', 'Unter Konfiguration einen Hilfsantrieb anbauen, um die Hilfsantriebs-Szenarien zu nutzen.'), 'info') : null]);

    // ---- aux facts
    const auxSec = hasAux ? section(tr('Auxiliary drive — rules (BA 5010 §3.18)', 'Hilfsantrieb — Regeln (BA 5010 §3.18)'), [h('ul', { class: 'facts' }, AUX_DRIVE.facts.map((f) => h('li', {}, trObj(f)))), refs.permAux], { open: false, tag: TAGS.cat() }) : null;

    refs.log = h('div', { class: 'log' });
    root.append(desk, refs.state, section(tr('Main-drive permissives', 'Freigaben Hauptantrieb'), [refs.perm]), drive, liveSec, rotSec, scenarios, auxSec,
      section(tr('Event log', 'Ereignisprotokoll'), [refs.log]));
    tick();
  }

  function tick() {
    const s = app.sample; if (!s) return;
    const sim = app.sim, d = app.d, c = app.cfg;
    refs.state.className = `state-big ${s.fault ? 'bad' : /RUNNING/.test(s.state) ? 'ok' : /STARTING|STOPPING/.test(s.state) ? 'busy' : ''}`;
    const st = `${trState(s.state)}${s.fault ? ` — ${s.fault.code}: ${s.fault.msg}` : ''}${sim.powerOK ? '' : tr(' — NO POWER', ' — KEIN NETZ')}`;
    if (refs.state.textContent !== st) refs.state.textContent = st;
    const permHTML = (list) => list.map((p) => `<div class="${p.ok ? 'ok' : 'no'}">${p.ok ? '✔' : '✖'} ${p.name.replace(/^[^:]+/, (n) => trState(n))}</div>`).join('');
    const ph = permHTML(sim.mainPermissives());
    if (refs.perm.innerHTML !== ph) refs.perm.innerHTML = ph;
    if (refs.permAux && c.auxDrive !== 'none') { const pa = `<h4>${tr('Auxiliary permissives', 'Freigaben Hilfsantrieb')}</h4>` + permHTML(sim.auxPermissives()); if (refs.permAux.innerHTML !== pa) refs.permAux.innerHTML = pa; }
    // live values with the formulas
    const TN = (9550 * c.motorP) / c.motorN;
    const w1 = (2 * Math.PI * s.nHss) / 60;
    const T2N = d.sim.T2Nnom;
    const rows = [
      [tr('Motor speed n_m', 'Motordrehzahl n_m'), `${fmt(s.nMotor, 0)} ${tr('rpm', '1/min')}`],
      [tr('Input speed n1 (HSS)', 'Antriebsdrehzahl n1 (HSS)'), `${fmt(s.nHss, 1)} ${tr('rpm', '1/min')}`],
      ['ω1 = 2π·n1/60', `${fmt(w1, 2)} rad/s`],
      [tr('Output speed n2 = n1/i', 'Abtriebsdrehzahl n2 = n1/i'), `${fmt(s.nLss, 3)} ${tr('rpm', '1/min')}`],
      [tr('Motor torque Tm', 'Motormoment Tm'), `${fmt(s.Tm, 0)} Nm (${fmt((s.Tm / TN) * 100, 0)} % TN)`],
      [tr('Rated motor torque TN = 9550·P/n', 'Motor-Nennmoment TN = 9550·P/n'), `${fmt(TN, 0)} Nm`],
      [tr('Input torque T1', 'Antriebsmoment T1'), `${fmt(s.Thss, 0)} Nm`],
      [tr('Output torque T2', 'Abtriebsmoment T2'), `${fmt(s.Tlss / 1000, 2)} kNm`],
      [tr('Rated load torque 9550·P2/n2', 'Nennlastmoment 9550·P2/n2'), `${fmt(d.sim.loadTorqueRated / 1000, 2)} kNm`],
      [tr('Nominal T2N (catalogue)', 'Nenn-T2N (Katalog)'), `${fmt(T2N / 1000, 1)} kNm`],
      [tr('Peak T2 (this run)', 'Spitzen-T2 (dieser Lauf)'), `${fmt(Math.max(...app.history.slice(-3000).map((x) => Math.abs(x.Tlss)), 0) / 1000, 2)} kNm`],
      ['P1 / P2 / Ploss', `${fmt(s.Pin, 1)} / ${fmt(s.Pout, 1)} / ${fmt(s.Ploss, 2)} kW`],
      ['η = P2/P1', Math.abs(s.nHss) > 1 && s.Pin > 0.5 ? `${fmt(s.eta * 100, 1)} %` : tr('— (undefined at standstill)', '— (im Stillstand undefiniert)')],
      [tr('Backstop', 'Rücklaufsperre'), `${c.backstop ? trState(s.backstop) : tr('none', 'keine')}${/LOCKED|SLIPPING/.test(s.backstop) ? ` · ${fmt(s.Tbs / 1000, 2)} kNm` : ''}`],
      c.brake ? [tr('Holding brake', 'Haltebremse'), trState(s.brake)] : null,
      c.auxDrive !== 'none' ? [tr('Aux motor / output / clutch', 'Hilfsmotor / -abtrieb / Freilauf'), `${fmt(s.nAuxMotor, 0)} / ${fmt(s.nAuxOut, 2)} ${tr('rpm', '1/min')} · ${trState(s.clutch)}`] : null,
      s.runback ? [tr('Runback (LSS)', 'Rücklauf (LSS)'), `${fmt(s.runback, 2)} ${tr('rev', 'U')}`] : null,
    ].filter(Boolean);
    const html = `<table class="kv">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`;
    if (refs.live.innerHTML !== html) refs.live.innerHTML = html;
    // rotation table
    const sense = d.hssSense;
    const rh = `<table class="tbl"><thead><tr><th>${tr('Shaft', 'Welle')}</th><th>n [${tr('rpm', '1/min')}]</th><th>${tr('ratio to HSS', 'zu HSS')}</th><th>${tr('sense', 'Richtung')}</th><th>T [kNm]</th></tr></thead><tbody>${d.train.shafts.map((sh, i) => {
      const n = s.shaftRpm[i] * sense;
      const ext = Object.values(app.unit.anchors.extEnds).find((e) => e.shaft === i);
      const axisSign = sh.axis[2] !== 0 ? sh.axis[2] : -sh.axis[0];
      const sns = Math.abs(n) < 0.01 ? '—' : rotationSense(n * axisSign, sh.axis[2] !== 0 ? (ext?.side || 1) : 1);
      const T = app.forcesNow?.shaftT?.[i];
      return `<tr><td><b>${sh.label}</b></td><td>${fmt(Math.abs(n), Math.abs(n) < 10 ? 2 : 0)}</td><td>1 : ${fmt(1 / Math.abs(d.train.omega[i]), 2)}</td><td>${sns}</td><td>${T != null && Math.abs(s.nHss) > 0.5 ? fmt(T / 1000, 2) : '—'}</td></tr>`;
    }).join('')}</tbody></table>`;
    if (refs.rot.innerHTML !== rh) refs.rot.innerHTML = rh;
    // log
    const lh = sim.events.slice(0, 30).map((e) => `<div class="lg-${e.level}"><span>${fmt(e.t, 1)} s</span> ${e.msg}</div>`).join('');
    if (refs.log.innerHTML !== lh) refs.log.innerHTML = lh;
  }
  render();
  void formula; void kv;
  return { el: root, tick, refresh: render };
}
