import { h, tr, trObj, lang, fmt, button, TAGS } from './dom.js';
import { VIEWS } from '../views/viewController.js';
import { infoFor } from '../model/componentInfo.js';
import { LineChart } from './chart.js';
import { configurePanel } from './panels/configure.js';
import { operatePanel } from './panels/operate.js';
import { engineeringPanel } from './panels/engineering.js';
import { thermalPanel } from './panels/thermal.js';
import { monitorPanel } from './panels/monitor.js';
import { selectionPanel } from './panels/selection.js';
import { learnPanel } from './panels/learn.js';

const TABS = [
  { id: 'configure', icon: '⚙', en: 'Configure', de: 'Konfiguration', make: configurePanel },
  { id: 'operate', icon: '▶', en: 'Operate', de: 'Betrieb', make: operatePanel },
  { id: 'engineering', icon: '⚙︎', en: 'Gears & forces', de: 'Verzahnung & Kräfte', make: engineeringPanel },
  { id: 'thermal', icon: '🌡', en: 'Lube & thermal', de: 'Schmierung & Wärme', make: thermalPanel },
  { id: 'monitor', icon: '〰', en: 'Monitoring', de: 'Überwachung', make: monitorPanel },
  { id: 'selection', icon: '⌕', en: 'Selection', de: 'Auswahl', make: selectionPanel },
  { id: 'learn', icon: '🎓', en: 'Learn', de: 'Lernen', make: learnPanel },
];

const ANIM = [[1, 'Real time'], [1 / 5, '1/5'], [1 / 20, '1/20'], [1 / 100, '1/100'], [0, 'Pause']];

export function createUI(app) {
  const ui = { tab: 'configure', panel: null, tickAcc: 0, dashOpen: true, series: 'speed' };
  const top = document.getElementById('topbar');
  const viewbar = document.getElementById('viewbar');
  const panelEl = document.getElementById('panel');
  const dash = document.getElementById('dash');
  const info = document.getElementById('infoCard');
  const tooltip = document.getElementById('tooltip');
  const toasts = document.getElementById('toasts');
  const modal = document.getElementById('modal');
  document.body.classList.add(`lvl-${app.level}`);

  ui.toast = (msg, kind = 'info', ms = 4200) => {
    const t = h('div', { class: `toast toast-${kind}` }, msg);
    toasts.prepend(t);
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 400);
  };
  ui.modal = (title, body, { wide } = {}) => {
    modal.innerHTML = '';
    const close = () => { modal.classList.remove('on'); modal.innerHTML = ''; };
    modal.append(h('div', { class: `modal-box ${wide ? 'wide' : ''}` },
      h('div', { class: 'modal-h' }, h('h2', {}, title), h('button', { class: 'icon-btn', title: tr('Close', 'Schließen'), onclick: close }, '✕')),
      h('div', { class: 'modal-b' }, body)));
    modal.classList.add('on');
    modal.onclick = (e) => { if (e.target === modal) close(); };
    return close;
  };

  // ---------------------------------------------------------------- top bar
  function renderTop() {
    top.innerHTML = '';
    const d = app.d;
    top.append(
      h('div', { class: 'brand' },
        h('div', { class: 'logo', 'aria-hidden': 'true' }, svgGear()),
        h('div', {},
          h('div', { class: 'brand-t' }, tr('Industrial Gearbox Engineering Simulator', 'Simulator für Industriegetriebe')),
          h('div', { class: 'brand-s' }, tr('Independent educational simulator inspired by FLENDER helical & bevel-helical gear units — not an official FLENDER engineering, maintenance or product-selection tool.', 'Unabhängiger Lernsimulator, inspiriert von FLENDER Stirnrad- und Kegelstirnradgetrieben — kein offizielles FLENDER-Engineering-, Wartungs- oder Auswahlwerkzeug.')))),
      h('div', { class: 'top-mid' },
        h('span', { class: 'chip chip-type', title: tr('Gear unit designation (MD 20.1 key)', 'Getriebebezeichnung (Schlüssel MD 20.1)') }, d.designation),
        h('span', { class: 'chip' }, `iN ${app.cfg.iN} · i ${d.train.iActual.toFixed(2)}`),
        h('div', { class: 'seg seg-mode' },
          h('button', { class: app.cfg.mode === 'catalogue' ? 'on' : '', title: tr('Only combinations verified in the official catalogue MD 20.1', 'Nur im Katalog MD 20.1 verifizierte Kombinationen'), onclick: () => { app.set({ mode: 'catalogue' }); } }, tr('Catalogue mode', 'Katalogmodus')),
          h('button', { class: app.cfg.mode === 'generic' ? 'on' : '', title: tr('Free engineering exploration; results labelled illustrative', 'Freie Exploration; Ergebnisse als illustrativ gekennzeichnet'), onclick: () => { app.set({ mode: 'generic' }); } }, tr('Generic mode', 'Generischer Modus')))),
      h('div', { class: 'top-r' },
        h('select', { class: 'sel-sm', title: tr('Learning level', 'Lernniveau'), onchange: (e) => setLevel(e.target.value) },
          [['beginner', tr('Beginner', 'Einsteiger')], ['intermediate', tr('Intermediate', 'Fortgeschritten')], ['advanced', tr('Advanced', 'Experte')]].map(([v, t]) => h('option', { value: v, selected: app.level === v }, t))),
        h('div', { class: 'seg' }, ['en', 'de'].map((l) => h('button', { class: lang.cur === l ? 'on' : '', onclick: () => setLang(l) }, l.toUpperCase()))),
        h('button', { class: 'btn btn-accent', id: 'btnCine', onclick: () => (app.cinematic.playing ? app.cinematic.stop() : app.cinematic.play()) }, app.cinematic?.playing ? tr('■ Stop film', '■ Film stoppen') : tr('▶ Cinematic tour', '▶ Filmtour')),
        h('button', { class: 'icon-btn', title: tr('Fullscreen', 'Vollbild'), onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()) }, '⛶'),
        h('button', { class: 'icon-btn', title: tr('Help & keyboard shortcuts', 'Hilfe & Tastenkürzel'), onclick: showHelp }, '?')));
  }

  function setLevel(l) {
    document.body.classList.remove(`lvl-${app.level}`);
    app.level = l;
    document.body.classList.add(`lvl-${l}`);
    renderPanel();
  }
  function setLang(l) {
    lang.cur = l;
    document.documentElement.lang = l;
    const wm = document.getElementById('watermark');
    if (wm) wm.textContent = tr('Independent educational simulator inspired by FLENDER industrial gear units — not an official FLENDER tool · simulated values', 'Unabhängiger Lernsimulator, inspiriert von FLENDER-Industriegetrieben — kein offizielles FLENDER-Werkzeug · simulierte Werte');
    renderAll();
    app.select(app.selected);
  }

  // ---------------------------------------------------------------- view bar
  function renderViewbar() {
    viewbar.innerHTML = '';
    const mode = app.view.mode;
    const sub = [];
    if (mode === 'mesh') {
      sub.push(h('div', { class: 'seg seg-sub' }, app.unit.anchors.meshes.map((m, k) => h('button', { class: app.view.meshStage === k ? 'on' : '', onclick: () => { app.view.meshStage = k; app.setView('mesh'); } }, `${tr('Stage', 'Stufe')} ${k + 1}${m.kind === 'bevel' ? ' ◢' : ''}`))));
    }
    if (mode === 'bearing') {
      const list = app.view.bearingList();
      sub.push(h('select', { class: 'sel-sm', onchange: (e) => { app.view.bearingIdx = Number(e.target.value); app.setView('bearing'); } },
        list.map((b, k) => h('option', { value: k, selected: app.view.bearingIdx % list.length === k }, `${app.unit.train.shafts[b.shaft].label} · ${b.side > 0 ? tr('front (+Z)', 'vorn (+Z)') : tr('rear (−Z)', 'hinten (−Z)')}`))));
    }
    viewbar.append(
      h('div', { class: 'views' }, VIEWS.map((v) => h('button', {
        class: `vbtn ${mode === v.id ? 'on' : ''}`, 'data-view': v.id, title: `${tr(v.en, v.de)} [${v.key}]`,
        disabled: (v.id === 'backstop' && !app.unit.anchors.backstop) || (v.id === 'aux' && !app.unit.anchors.aux),
        onclick: () => app.setView(v.id),
      }, h('span', { class: 'vk' }, v.key), tr(v.en, v.de)))),
      h('div', { class: 'vb-row' },
        ...sub,
        h('label', { class: 'mini-toggle', title: tr('Speed / torque labels', 'Drehzahl-/Momentanzeigen') }, h('input', { type: 'checkbox', checked: app.labels.visible, onchange: (e) => { app.labels.visible = e.target.checked; } }), tr('Labels', 'Labels')),
        h('label', { class: 'mini-toggle' }, h('input', { type: 'checkbox', checked: app.view.overlay.forces, onchange: (e) => { app.view.overlay.forces = e.target.checked; app.view.apply(app.view.mode, { keepCam: true }); } }), tr('Forces', 'Kräfte')),
        h('label', { class: 'mini-toggle' }, h('input', { type: 'checkbox', checked: app.view.overlay.flow, onchange: (e) => { app.view.overlay.flow = e.target.checked; app.view.apply(app.view.mode, { keepCam: true }); } }), tr('Oil flow', 'Ölfluss')),
        app.unit.anchors.fan ? h('label', { class: 'mini-toggle', title: tr('Cooling air of the shaft fan (illustrative streaks, not a flow calculation)', 'Kühlluft des Wellenlüfters (illustrative Strömungslinien, keine Strömungsberechnung)') }, h('input', { type: 'checkbox', checked: app.view.overlay.air, onchange: (e) => { app.view.overlay.air = e.target.checked; app.view.apply(app.view.mode, { keepCam: true }); } }), tr('Cooling air', 'Kühlluft')) : null,
        h('span', { class: 'vb-l', title: tr('Visual slow motion only — displayed speeds are unchanged', 'Nur visuelle Zeitlupe — angezeigte Drehzahlen bleiben unverändert') }, tr('Animation', 'Animation')),
        h('div', { class: 'seg' }, ANIM.map(([v, t]) => h('button', { class: Math.abs(app.anim.scale - v) < 1e-9 ? 'on' : '', onclick: () => { app.anim.scale = v; renderViewbar(); } }, v === 1 ? tr('Real', 'Echt') : v === 0 ? '❚❚' : t))),
        h('span', { class: 'vb-note' }, app.anim.scale !== 1 ? tr('slow motion — values unchanged', 'Zeitlupe — Werte unverändert') : '')));
  }

  // ---------------------------------------------------------------- panel
  function renderPanel() {
    const prev = panelEl.querySelector('.panel-b');
    const keep = prev && ui._lastTab === ui.tab ? prev.scrollTop : 0;
    ui._lastTab = ui.tab;
    panelEl.innerHTML = '';
    const tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map((t) => h('button', { role: 'tab', class: ui.tab === t.id ? 'on' : '', title: tr(t.en, t.de), onclick: () => { ui.tab = t.id; renderPanel(); } }, h('span', { class: 'ti' }, t.icon), h('span', { class: 'tl' }, tr(t.en, t.de)))));
    const T = TABS.find((t) => t.id === ui.tab);
    ui.panel = T.make(app, ui);
    const body = h('div', { class: 'panel-b' }, ui.panel.el);
    requestAnimationFrame(() => { body.scrollTop = keep; });
    panelEl.append(tabs, body, h('button', { class: 'panel-toggle', title: tr('Hide / show panel', 'Panel ein-/ausblenden'), onclick: () => { document.body.classList.toggle('panel-hidden'); ui.layout(); } }, '⟩'));
  }

  // ---------------------------------------------------------------- dashboard
  const chart = new LineChart({ unit: 'rpm', height: 110 });
  const SERIES_SETS = {
    speed: { en: 'Motor speed', de: 'Motordrehzahl', unit: 'rpm', ser: [['n1', (s) => Math.abs(s.nMotor)], ['HSS', (s) => Math.abs(s.nHss)]] },
    lss: { en: 'Output speed', de: 'Abtriebsdrehzahl', unit: 'rpm', ser: [['n2', (s) => s.nLss]] },
    torque: { en: 'Output torque', de: 'Abtriebsmoment', unit: 'kNm', ser: [['T2', (s) => s.Tlss / 1000], ['T backstop', (s) => (/LOCKED/.test(s.backstop) ? s.Tbs / 1000 : 0)]] },
    power: { en: 'Power', de: 'Leistung', unit: 'kW', ser: [['P in', (s) => s.Pin], ['P out', (s) => s.Pout], ['P loss', (s) => s.Ploss]] },
    temp: { en: 'Temperatures', de: 'Temperaturen', unit: '°C', ser: [['oil', (s) => s.oilT], ['bearing', (s) => s.bearingT], ['housing', (s) => s.housingT]] },
    motorT: { en: 'Motor torque', de: 'Motormoment', unit: 'Nm', ser: [['Tm', (s) => s.Tm]] },
  };
  const kpis = {};
  function renderDash() {
    dash.innerHTML = '';
    const K = (id, label, unit, tag) => {
      const v = h('b', {}, '—');
      kpis[id] = v;
      return h('div', { class: 'kpi', 'data-k': id }, h('span', { class: 'kpi-l' }, label, tag ? ' ' : '', tag || ''), h('span', { class: 'kpi-v' }, v, h('small', {}, unit)));
    };
    const head = h('div', { class: 'dash-h' },
      h('button', { class: 'dash-tg', onclick: () => { ui.dashOpen = !ui.dashOpen; dash.classList.toggle('closed', !ui.dashOpen); ui.layout(); } }, '▾ ', tr('Live dashboard', 'Live-Dashboard')),
      h('span', { class: 'state', id: 'dashState' }, ''),
      h('div', { class: 'dash-act' },
        h('select', { class: 'sel-sm', onchange: (e) => { ui.series = e.target.value; chart.unit = SERIES_SETS[ui.series].unit; } }, Object.entries(SERIES_SETS).map(([k, v]) => h('option', { value: k, selected: ui.series === k }, `${tr(v.en, v.de)} (${v.unit})`))),
        button(tr('Export CSV', 'CSV-Export'), exportCSV, { cls: 'btn-sm' }),
        button(tr('Clear', 'Leeren'), () => { app.history.length = 0; }, { cls: 'btn-sm btn-ghost' })));
    const tiles = h('div', { class: 'kpis' },
      K('n1', 'n1', tr('rpm', '1/min')), K('n2', 'n2', tr('rpm', '1/min')), K('T2', 'T2', 'kNm'), K('Pin', 'P1', 'kW'), K('Pout', 'P2', 'kW'),
      K('eta', 'η', '%'), K('Ploss', tr('Loss', 'Verlust'), 'kW'), K('oil', tr('Oil', 'Öl'), '°C'), K('svc', 'T2/T2N', '%'), K('bs', tr('Backstop', 'Rücklaufsp.'), ''));
    dash.append(head, h('div', { class: 'dash-b' }, tiles, chart.el, h('div', { class: 'dash-note' }, TAGS.sim(), ' ', tr('Illustrative dynamic model — rated values from catalogue data where available.', 'Illustratives Dynamikmodell — Nennwerte aus Katalogdaten, wo verfügbar.'))));
    dash.classList.toggle('closed', !ui.dashOpen);
  }
  function updateDash() {
    const s = app.sample; if (!s) return;
    const set = (k, v) => { if (kpis[k] && kpis[k].textContent !== v) kpis[k].textContent = v; };
    set('n1', fmt(Math.abs(s.nMotor), 0));
    set('n2', fmt(Math.abs(s.nLss), 2));
    set('T2', fmt(Math.abs(s.Tlss) / 1000, 2));
    set('Pin', fmt(s.Pin, 1)); set('Pout', fmt(s.Pout, 1));
    set('eta', s.eta > 0 && Math.abs(s.nHss) > 1 ? fmt(s.eta * 100, 1) : '—');
    set('Ploss', fmt(s.Ploss, 2)); set('oil', fmt(s.oilT, 1));
    const svc = (Math.abs(s.Tlss) / app.d.sim.T2Nnom) * 100;
    set('svc', fmt(svc, 0));
    kpis.svc?.parentElement.parentElement.classList.toggle('warn', svc > 100);
    const locked = /LOCKED/.test(s.backstop);
    set('bs', !app.cfg.backstop ? tr('n/a', 'n. v.') : locked ? tr('LOCKED', 'GESPERRT') : tr('free', 'frei'));
    kpis.bs?.parentElement.parentElement.classList.toggle('alarm', locked);
    kpis.oil?.parentElement.parentElement.classList.toggle('warn', s.oilT > 90);
    const st = document.getElementById('dashState');
    if (st) {
      const txt = `${s.state}${s.fault ? ` · ${s.fault.code}` : ''} · t = ${fmt(s.t, 1)} s · ${tr('thermal ×', 'Wärme ×')}${app.thermalScale}`;
      if (st.textContent !== txt) st.textContent = txt;
      st.className = `state ${s.fault ? 'bad' : /RUNNING/.test(s.state) ? 'ok' : ''}`;
    }
    // chart: last 60 s
    const H = app.history;
    const n = H.length; const i0 = Math.max(0, n - 600);
    const S = SERIES_SETS[ui.series];
    const x = []; const ys = S.ser.map(() => []);
    for (let i = i0; i < n; i++) { x.push(H[i].t); S.ser.forEach(([, f], k) => ys[k].push(f(H[i]))); }
    const xr = n ? [Math.max(0, H[n - 1].t - 60), Math.max(60, H[n - 1].t)] : null;
    chart.set({ x, xRange: xr, series: S.ser.map(([name], k) => ({ name, y: ys[k] })) });
  }
  function exportCSV() {
    const H = app.history;
    if (!H.length) { ui.toast(tr('No data recorded yet — start the drive first.', 'Noch keine Daten — zuerst den Antrieb starten.'), 'warn'); return; }
    const cols = [['t_s', (s) => s.t], ['state', (s) => s.state], ['n_motor_rpm', (s) => s.nMotor], ['n_HSS_rpm', (s) => s.nHss], ['n_LSS_rpm', (s) => s.nLss], ['T_motor_Nm', (s) => s.Tm], ['T_HSS_Nm', (s) => s.Thss], ['T_LSS_Nm', (s) => s.Tlss], ['P_in_kW', (s) => s.Pin], ['P_out_kW', (s) => s.Pout], ['P_loss_kW', (s) => s.Ploss], ['eta', (s) => s.eta], ['oil_T_C', (s) => s.oilT], ['bearing_T_C', (s) => s.bearingT], ['housing_T_C', (s) => s.housingT], ['viscosity_cSt', (s) => s.viscosity], ['oil_p_bar', (s) => s.oilP], ['backstop', (s) => s.backstop], ['T_backstop_Nm', (s) => s.Tbs], ['clutch', (s) => s.clutch], ['n_aux_motor_rpm', (s) => s.nAuxMotor], ['n_aux_out_rpm', (s) => s.nAuxOut], ['VFD_Hz', (s) => s.fRef]];
    const head = `# Industrial Gearbox Engineering Simulator — independent educational simulator, not an official FLENDER tool. Simulated data (illustrative model).\n# ${app.d.designation} iN=${app.cfg.iN} i=${app.d.train.iActual.toFixed(3)} application=${app.cfg.application} start=${app.cfg.startMode}\n`;
    const csv = head + cols.map((c) => c[0]).join(',') + '\n' + H.map((s) => cols.map(([, f]) => { const v = f(s); return typeof v === 'number' ? v.toFixed(4) : `"${String(v ?? '').replace(/"/g, "'")}"`; }).join(',')).join('\n');
    let framed = false; try { framed = window.self !== window.top; } catch { framed = true; }
    if (framed) {
      // sandboxed embed (downloads are blocked): show the CSV with a Copy button instead
      const ta = h('textarea', { class: 'csv-box', readonly: true, rows: 14, style: 'width:100%;font:12px var(--mono, monospace);background:#0d1117;color:#c9d1d9;border:1px solid #30363d;border-radius:6px;padding:8px' });
      ta.value = csv;
      const copy = () => { ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ } ui.toast(ok ? tr('CSV copied to clipboard', 'CSV in die Zwischenablage kopiert') : tr('Press Ctrl/Cmd+C to copy', 'Zum Kopieren Strg/Cmd+C drücken'), ok ? 'ok' : 'warn'); };
      ui.modal(tr(`Recorded data (${H.length} rows, CSV)`, `Aufgezeichnete Daten (${H.length} Zeilen, CSV)`), h('div', {}, h('p', {}, tr('Downloads are blocked in this embedded view — copy the CSV and paste it into a file.', 'Downloads sind in dieser eingebetteten Ansicht gesperrt — CSV kopieren und in eine Datei einfügen.')), ta, h('div', { style: 'margin-top:8px' }, button(tr('Copy CSV', 'CSV kopieren'), copy, { cls: 'btn-primary' }))), { wide: true });
      return;
    }
    const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `gearbox-sim-${app.cfg.type}${app.cfg.size}-${Date.now()}.csv` });
    document.body.append(a); a.click(); a.remove();
    ui.toast(tr(`CSV exported (${H.length} rows)`, `CSV exportiert (${H.length} Zeilen)`), 'ok');
  }

  // ---------------------------------------------------------------- info card
  function renderInfo(id) {
    info.innerHTML = '';
    if (!id) { info.classList.remove('on'); return; }
    const p = app.unit.parts[id];
    const I = infoFor(p.kind);
    const live = h('div', { class: 'info-live', id: 'infoLive' });
    info.append(
      h('div', { class: 'info-h' }, h('div', {}, h('div', { class: 'info-k' }, p.kind.replace(/_/g, ' ')), h('h3', {}, p.label ? trObj(p.label) || p.label : trObj(I.name))), h('button', { class: 'icon-btn', onclick: () => app.select(null) }, '✕')),
      I.approx ? h('div', { class: 'info-tags' }, TAGS.approx()) : null,
      I.visualRef ? h('div', { class: 'info-tags' }, TAGS.illus(), ' ', tr('generic visual reference', 'generische visuelle Referenz')) : null,
      h('div', { class: 'info-sec' }, h('h4', {}, tr('Function', 'Funktion')), h('p', {}, trObj(I.fn))),
      h('div', { class: 'info-sec' }, h('h4', {}, tr('Typical material', 'Typischer Werkstoff')), h('p', {}, trObj(I.mat))),
      h('div', { class: 'info-sec' }, h('h4', {}, tr('Failure mechanisms', 'Schadensmechanismen')), h('p', {}, trObj(I.fail))),
      live,
      p.kind === 'nameplate' ? button(tr('Open nameplate trainer', 'Typenschild-Trainer öffnen'), () => { ui.tab = 'learn'; ui.learnSection = 'nameplate'; renderPanel(); }, { cls: 'btn-sm' }) : null);
    info.classList.add('on');
    updateInfoLive();
  }
  function updateInfoLive() {
    const el = document.getElementById('infoLive');
    if (!el || !app.selected) return;
    const p = app.unit.parts[app.selected];
    const s = app.sample; if (!s) return;
    const rows = [];
    const d = p.data || {};
    if (d.shaft != null) {
      const sh = app.unit.train.shafts[d.shaft];
      rows.push([tr('Shaft', 'Welle'), sh.label], [tr('Speed', 'Drehzahl'), `${fmt(Math.abs(s.shaftRpm[d.shaft]), 2)} ${tr('rpm', '1/min')}`]);
      const T = app.forcesNow?.shaftT?.[d.shaft];
      if (T != null) rows.push([tr('Torque', 'Moment'), `${fmt(T / 1000, 2)} kNm`]);
    }
    if (d.z) rows.push([tr('Teeth z', 'Zähnezahl z'), `${d.z} (${tr('illustrative', 'illustrativ')})`]);
    if (d.stage != null && app.forcesNow?.stages[d.stage]) {
      const f = app.forcesNow.stages[d.stage];
      rows.push(['Ft / Fr / Fa', `${fmt(f.Ft / 1000, 1)} / ${fmt(f.Fr / 1000, 1)} / ${fmt(f.Fa / 1000, 1)} kN`]);
    }
    if (p.kind === 'oil' || p.kind === 'oilLevel') rows.push([tr('Oil temperature', 'Öltemperatur'), `${fmt(s.oilT, 1)} °C`], [tr('Viscosity', 'Viskosität'), `${fmt(s.viscosity, 0)} mm²/s`], [tr('Quantity (catalogue)', 'Menge (Katalog)'), `${fmt(app.d.lss.oil_l, 0)} l`]);
    if (p.kind === 'backstop') rows.push([tr('State', 'Zustand'), s.backstop], [tr('Holding torque', 'Haltemoment'), `${fmt(s.Tbs / 1000, 2)} kNm`], [tr('Peak', 'Spitze'), `${fmt(s.TbsPeak / 1000, 2)} kNm`]);
    if (p.kind === 'auxFlange') rows.push([tr('Clutch', 'Freilauf'), s.clutch], [tr('Aux output', 'Hilfsabtrieb'), `${fmt(s.nAuxOut, 2)} ${tr('rpm', '1/min')}`]);
    if (p.kind === 'motor') rows.push([tr('Speed', 'Drehzahl'), `${fmt(s.nMotor, 0)} ${tr('rpm', '1/min')}`], [tr('Torque', 'Moment'), `${fmt(s.Tm, 0)} Nm`], [tr('Rated', 'Nenn'), `${app.cfg.motorP} kW / ${app.cfg.motorN} ${tr('rpm', '1/min')}`]);
    if (p.kind.startsWith('housing')) rows.push([tr('Housing temperature', 'Gehäusetemperatur'), `${fmt(s.housingT, 1)} °C`], [tr('Weight (catalogue)', 'Gewicht (Katalog)'), `${fmt(app.d.lss.weight_kg, 0)} kg`]);
    if (p.kind.startsWith('bearing')) rows.push([tr('Bearing temperature (model)', 'Lagertemperatur (Modell)'), `${fmt(s.bearingT, 1)} °C`]);
    const html = rows.length ? `<h4>${tr('Live values', 'Live-Werte')}</h4><table class="kv">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>` : '';
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  // ---------------------------------------------------------------- hover tooltip
  app.on((ev, data) => {
    if (ev === 'hover') {
      if (!data) { tooltip.style.display = 'none'; document.body.style.cursor = ''; return; }
      const p = app.unit.parts[data.id];
      if (!p) return;
      const I = infoFor(p.kind);
      tooltip.textContent = p.label ? trObj(p.label) || p.label : trObj(I.name);
      tooltip.style.display = 'block';
      tooltip.style.transform = `translate(${data.x + 14}px, ${data.y + 12}px)`;
      document.body.style.cursor = 'pointer';
    }
    if (ev === 'select') renderInfo(data);
    if (ev === 'build') { renderAll(); }
    if (ev === 'config') { renderTop(); ui.panel?.refresh?.(); }
    if (ev === 'view') renderViewbar();
    if (ev === 'cinematic') renderTop();
    if (ev === 'command' && data.ok === false) {
      const e = app.sim.events[0];
      if (e && (e.level === 'error' || e.level === 'warn')) ui.toast(e.msg, e.level === 'error' ? 'error' : 'warn', 7000);
    }
  });

  // ---------------------------------------------------------------- help + keyboard
  function showHelp() {
    ui.modal(tr('Help', 'Hilfe'), h('div', { class: 'help' },
      h('p', {}, tr('Orbit: left drag · Pan: right drag / Shift+drag · Zoom: wheel. Click any component for its function, material, failure mechanisms and live values.', 'Drehen: linke Maustaste · Verschieben: rechte Maustaste · Zoom: Mausrad. Bauteil anklicken für Funktion, Werkstoff, Schadensmechanismen und Live-Werte.')),
      h('table', { class: 'kv' }, h('tbody', {},
        VIEWS.map((v) => h('tr', {}, h('th', {}, h('kbd', {}, v.key)), h('td', {}, tr(v.en, v.de)))),
        h('tr', {}, h('th', {}, h('kbd', {}, 'S')), h('td', {}, tr('Start / stop main drive', 'Hauptantrieb start/stopp'))),
        h('tr', {}, h('th', {}, h('kbd', {}, 'Space')), h('td', {}, tr('Pause / resume animation', 'Animation pausieren/fortsetzen'))),
        h('tr', {}, h('th', {}, h('kbd', {}, 'Esc')), h('td', {}, tr('Deselect · stop cinematic', 'Auswahl aufheben · Film stoppen'))),
        h('tr', {}, h('th', {}, h('kbd', {}, 'F')), h('td', {}, tr('Fullscreen', 'Vollbild'))))),
      h('h3', {}, tr('Data provenance', 'Datenherkunft')),
      h('p', {}, TAGS.cat(), ' ', tr('Taken from FLENDER catalogue MD 20.1 or operating instructions BA 5010 (cited).', 'Aus FLENDER-Katalog MD 20.1 oder Betriebsanleitung BA 5010 (zitiert).')),
      h('p', {}, TAGS.calc(), ' ', tr('Calculated with the formula shown.', 'Mit der angezeigten Formel berechnet.')),
      h('p', {}, TAGS.illus(), ' ', tr('Illustrative model value (geometry, tooth counts, losses, dynamics) — not manufacturer data.', 'Illustrativer Modellwert (Geometrie, Zähnezahlen, Verluste, Dynamik) — keine Herstellerangabe.')),
      h('p', { class: 'muted' }, tr('This is an independent educational simulator inspired by FLENDER industrial gear units. It is not an official FLENDER engineering, maintenance or product-selection tool. FLENDER is a trademark of its owner; no affiliation is implied.', 'Dies ist ein unabhängiger Lernsimulator, inspiriert von FLENDER-Industriegetrieben. Es ist kein offizielles FLENDER-Engineering-, Wartungs- oder Auswahlwerkzeug. FLENDER ist eine Marke ihres Inhabers; es besteht keine Verbindung.'))));
  }
  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea')) return;
    if (e.key === 'Escape') { if (app.cinematic.playing) app.cinematic.stop(); else app.select(null); return; }
    const v = VIEWS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
    if (v && !e.metaKey && !e.ctrlKey) { app.setView(v.id); return; }
    if (e.key === 's' || e.key === 'S') { if (app.sim.motorOn) app.command('stopMain'); else app.command('startMain', 1); }
    if (e.key === ' ') { e.preventDefault(); app.anim.scale = app.anim.scale === 0 ? 1 / 20 : 0; renderViewbar(); }
    if (e.key === 'f' || e.key === 'F') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  });

  // ---------------------------------------------------------------- layout & frame
  ui.layout = () => {
    const hidden = document.body.classList.contains('panel-hidden') || document.body.classList.contains('noui');
    const pw = hidden ? 0 : panelEl.offsetWidth;
    const dh = document.body.classList.contains('noui') ? 0 : dash.offsetHeight;
    app.stage.setPanelInset?.(pw, dh);
  };
  ui.frame = (dt) => {
    ui.tickAcc += dt;
    if (ui.tickAcc < 0.2) return;
    ui.tickAcc = 0;
    updateDash();
    updateInfoLive();
    ui.panel?.tick?.();
    const b = document.getElementById('btnCine');
    if (b) { const t = app.cinematic?.playing ? tr('■ Stop film', '■ Film stoppen') : tr('▶ Cinematic tour', '▶ Filmtour'); if (b.textContent !== t) b.textContent = t; }
  };

  function renderAll() { renderTop(); renderViewbar(); renderPanel(); renderDash(); if (app.selected) renderInfo(app.selected); requestAnimationFrame(() => ui.layout()); }
  ui.renderPanel = renderPanel;
  ui.renderAll = renderAll;
  ui.setLang = setLang;
  setLang(lang.cur);
  // show the disclaimer once per session
  let seen = false; // storage can be blocked in sandboxed embeds
  try { seen = !!sessionStorage.getItem('gbx-disclaimer'); sessionStorage.setItem('gbx-disclaimer', '1'); } catch { /* show it again */ }
  if (!seen && !document.body.classList.contains('capture')) {
    setTimeout(() => ui.toast(tr('Independent educational simulator — not an official FLENDER tool. Values are tagged Catalogue / Calculated / Illustrative.', 'Unabhängiger Lernsimulator — kein offizielles FLENDER-Werkzeug. Werte sind als Katalog / Berechnet / Illustrativ gekennzeichnet.'), 'info', 8000), 600);
  }
  return ui;
}

function svgGear() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 32 32');
  let d = '';
  const z = 10, ro = 14, ri = 11.2;
  for (let i = 0; i < z; i++) {
    const a = (i / z) * Math.PI * 2, w = Math.PI / z;
    const p = (r, t) => `${(16 + r * Math.cos(t)).toFixed(2)},${(16 + r * Math.sin(t)).toFixed(2)}`;
    d += `${i ? 'L' : 'M'}${p(ri, a - w * 0.5)}L${p(ro, a - w * 0.28)}L${p(ro, a + w * 0.28)}L${p(ri, a + w * 0.5)}`;
  }
  s.innerHTML = `<path d="${d}Z" fill="currentColor"/><circle cx="16" cy="16" r="4.4" fill="var(--bg-1)"/>`;
  return s;
}
