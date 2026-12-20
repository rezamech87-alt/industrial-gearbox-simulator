import { h, tr, fmt, section, note, TAGS, number, select, toggle, button } from '../dom.js';
import { F1_TABLE, F2_TABLE, f3For, CATALOGUE_EXAMPLE } from '../../data/catalog.js';
import { select as runSelect } from '../../sim/selection.js';

/** Selection wizard following the MD 20.1 procedure (pages 3/3–3/12). */
export function selectionPanel(app, ui) {
  const root = h('div', { class: 'pnl' });
  const E = CATALOGUE_EXAMPLE;
  const st = ui.selState || (ui.selState = {
    P1: E.P1, n1: E.n1, P2: E.P2, n2: E.n2, TA: E.TA, hours: E.hoursPerDay, peaks: E.startsPerHour, alternating: false,
    app: 'belt150', prime: 0, ambient: E.ambient, altitude: E.altitude, oil: 'PAO', family: 'B', f1: null, result: null,
  });

  function inputs() {
    const row = F1_TABLE.find((r) => r.key === st.app);
    const col = st.hours <= 0.5 ? 0 : st.hours <= 10 ? 1 : 2;
    const f1 = st.f1 ?? row.f?.[col] ?? null;
    const f2 = F2_TABLE[st.prime].f;
    const f3 = f3For(st.peaks, st.alternating);
    return { f1, f2, f3, Kth: row.kth, row };
  }

  function run() {
    const { f1, f2, f3, Kth } = inputs();
    if (f1 == null) { st.result = { error: tr('f1 not given in the catalogue excerpt for this duty (marked “–” / on request): enter f1 manually or consult the manufacturer.', 'f1 für diesen Betrieb im Katalogauszug nicht angegeben („–“ / auf Anfrage): f1 manuell eingeben oder Hersteller fragen.') }; render(); return; }
    st.result = runSelect({ n1: st.n1, n2: st.n2, P2: st.P2, f1, f2, TA: st.TA, f3, ambient: st.ambient, altitude: st.altitude, oil: st.oil, Kth, family: st.family });
    render();
  }

  function render() {
    root.innerHTML = '';
    const { f1, f2, f3, Kth, row } = inputs();
    const set = (k) => (v) => { st[k] = v; if (k === 'app' || k === 'hours') st.f1 = null; st.result = null; render(); };
    const inSec = section(tr('1 · Application data', '1 · Anwendungsdaten'), [
      note(tr('Procedure of catalogue MD 20.1, p. 3/3–3/12. A type designation is proposed only where the catalogue tables contain values; otherwise the required specification is shown. Final selection must be confirmed by the manufacturer.', 'Verfahren nach Katalog MD 20.1, S. 3/3–3/12. Eine Typbezeichnung wird nur vorgeschlagen, wenn die Katalogtabellen Werte enthalten; sonst wird die erforderliche Spezifikation angezeigt. Die endgültige Auswahl muss der Hersteller bestätigen.'), 'info'),
      h('div', { class: 'grid2' },
        number(tr('Motor power P1', 'Motorleistung P1'), st.P1, set('P1'), { unit: 'kW' }),
        number(tr('Input speed n1', 'Antriebsdrehzahl n1'), st.n1, set('n1'), { unit: tr('rpm', '1/min') }),
        number(tr('Power required P2', 'Leistungsbedarf P2'), st.P2, set('P2'), { unit: 'kW' }),
        number(tr('Output speed n2', 'Abtriebsdrehzahl n2'), st.n2, set('n2'), { unit: tr('rpm', '1/min') }),
        number(tr('Peak / starting torque TA (motor)', 'Spitzen-/Anlaufmoment TA (Motor)'), st.TA, set('TA'), { unit: 'Nm' }),
        number(tr('Operating hours per day', 'Betriebsstunden pro Tag'), st.hours, set('hours'), { unit: 'h' }),
        number(tr('Load peaks / starts per hour', 'Lastspitzen / Anläufe pro Stunde'), st.peaks, set('peaks'), {}),
        number(tr('Ambient temperature', 'Umgebungstemperatur'), st.ambient, set('ambient'), { unit: '°C' }),
        number(tr('Altitude', 'Aufstellhöhe'), st.altitude, set('altitude'), { unit: 'm' })),
      toggle(tr('Alternating load direction', 'Wechselnde Lastrichtung'), st.alternating, set('alternating')),
      select(tr('Driven machine (factor f1)', 'Arbeitsmaschine (Faktor f1)'), st.app, F1_TABLE.map((r) => [r.key, tr(r.en, r.de)]), set('app')),
      select(tr('Prime mover (factor f2)', 'Antriebsmaschine (Faktor f2)'), st.prime, F2_TABLE.map((r, i) => [i, tr(r.en, r.de)]), set('prime')),
      select(tr('Oil', 'Öl'), st.oil, [['PAO', 'PAO'], ['mineral', tr('Mineral', 'Mineral')]], set('oil')),
      select(tr('Family', 'Bauart'), st.family, [['B', tr('B — bevel-helical', 'B — Kegelstirnrad')], ['H', tr('H — helical', 'H — Stirnrad')], ['any', tr('any', 'beliebig')]], set('family')),
      h('div', { class: 'factors' },
        h('span', {}, 'f1 = ', h('b', {}, f1 ?? '–'), TAGS.cat()), h('span', {}, 'f2 = ', h('b', {}, f2), TAGS.cat()), h('span', {}, 'f3 = ', h('b', {}, f3), TAGS.cat()), h('span', {}, 'Kth = ', h('b', {}, Kth), TAGS.cat())),
      row.f == null || f1 == null ? number(tr('f1 (manual entry)', 'f1 (manuelle Eingabe)'), st.f1 ?? 1.3, (v) => { st.f1 = v; render(); }) : null,
      h('div', { class: 'row-wrap' }, button(tr('Run selection', 'Auswahl berechnen'), run, { cls: 'btn-accent' }),
        button(tr('Load catalogue example', 'Katalogbeispiel laden'), () => { ui.selState = null; ui.renderPanel(); }, { cls: 'btn-ghost btn-sm' })),
    ]);
    root.append(inSec);
    const r = st.result;
    if (r?.error) root.append(note(r.error, 'warn'));
    else if (r) {
      const steps = section(tr('2 · Calculation steps', '2 · Rechenschritte'), [h('ol', { class: 'steps' }, r.steps.map((s) => h('li', {}, h('code', {}, s.k), ' ', s.text)))], { tag: TAGS.calc() });
      const cands = r.candidates;
      const res = section(tr('3 · Result', '3 · Ergebnis'), [
        cands.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
          h('thead', {}, h('tr', {}, [tr('Type/size', 'Typ/Größe'), 'iN', 'T2N [kNm]', 'P2N [kW]', 'P2N/P2', tr('cooling', 'Kühlung'), tr('weight', 'Gewicht'), ''].map((x) => h('th', {}, x)))),
          h('tbody', {}, cands.map((cd, i) => h('tr', { class: i === 0 ? 'cur' : '' },
            h('td', {}, h('b', {}, `${cd.type}.${String(cd.size).padStart(2, '0')}`), cd.ambiguous ? ' *' : ''), h('td', {}, cd.iN), h('td', {}, fmt(cd.T2N, 1)), h('td', {}, fmt(cd.P2N, 1)), h('td', {}, fmt(cd.fB, 2)),
            h('td', { class: cd.coolOk ? 'ok' : 'no' }, cd.cooling), h('td', {}, cd.lss ? `${cd.lss.weight_kg} kg` : '—'),
            h('td', {}, h('button', { class: 'btn btn-sm', onclick: () => applyCand(cd) }, tr('Configure', 'Übernehmen')))))))) : null,
        cands.length ? h('p', { class: 'muted small' }, tr('Smallest size per type that passes the mechanical checks, sorted by weight. * T2N from a combined table (type resolved by ratio range). LSS design (S/V/C/H/D/K/F) and mounting must still be chosen.', 'Kleinste Größe je Typ, die die mechanischen Prüfungen besteht, nach Gewicht sortiert. * T2N aus kombinierter Tabelle. Abtriebswellenform und Einbaulage noch wählen.')) : null,
        !cands.length ? note(tr('No catalogue size satisfies the requirements in the printed tables — no designation is proposed.', 'Keine Kataloggröße erfüllt die Anforderungen in den gedruckten Tabellen — es wird keine Bezeichnung vorgeschlagen.'), 'warn') : null,
        h('h4', {}, tr('Required specification', 'Erforderliche Spezifikation')),
        h('table', { class: 'kv' }, h('tbody', {},
          h('tr', {}, h('th', {}, tr('Ratio i_s → iN', 'Übersetzung i_s → iN')), h('td', {}, `${fmt(r.is, 2)} → ${r.iN}`)),
          h('tr', {}, h('th', {}, 'T2 = 9550·P2/n2'), h('td', {}, `${fmt(r.T2 / 1000, 2)} kNm`)),
          h('tr', {}, h('th', {}, 'P2N ≥ P2·f1·f2'), h('td', {}, `${fmt(r.P2req, 1)} kW`)),
          h('tr', {}, h('th', {}, 'P2N ≥ TA·n1/9550·f3'), h('td', {}, `${fmt(r.Ppeak, 1)} kW`)),
          h('tr', {}, h('th', {}, 'PG ≥ P2·Kth'), h('td', {}, `${fmt(r.PGreq, 1)} kW (f4 ${fmt(r.f4, 2)}, f5 ${fmt(r.f5, 2)})`)))),
        h('p', { class: 'muted small' }, tr('Catalogue example (MD 20.1 3/9): i_s = 57.7 → iN 56, P2N required 92.3 kW → B3SH 9 with P2N = 100 kW; PGA·f4 = 79.2·0.75 → fan or coil needed at 40 °C ambient.', 'Katalogbeispiel (MD 20.1 3/9): i_s = 57,7 → iN 56, P2N erforderlich 92,3 kW → B3SH 9 mit P2N = 100 kW; PGA·f4 = 79,2·0,75 → Lüfter oder Kühlschlange bei 40 °C nötig.')),
      ]);
      root.append(steps, res);
    }
  }

  function applyCand(cd) {
    const coolMap = { 'no auxiliary cooling': 'none', fan: 'fan', 'cooling coil': 'coil', 'fan + cooling coil': 'fanCoil' };
    const fam = cd.type[0];
    app.set({ mode: 'catalogue', type: cd.type, size: cd.size, iN: cd.iN, P2: st.P2, n2Rated: st.n2, motorP: st.P1, motorN: st.n1 === 1500 ? 1480 : st.n1, ambient: st.ambient, altitude: st.altitude, oilType: st.oil, cooling: coolMap[cd.cooling] || app.cfg.cooling, bellHousing: fam === 'H' ? app.cfg.bellHousing : false, auxDrive: fam === 'B' && cd.type === 'B3' ? app.cfg.auxDrive : 'none' });
    ui.toast(tr(`Configured ${cd.type} size ${cd.size}, iN ${cd.iN}`, `${cd.type} Größe ${cd.size}, iN ${cd.iN} übernommen`), 'ok');
  }
  render();
  return { el: root };
}
