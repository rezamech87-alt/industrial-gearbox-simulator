/**
 * Tiny DOM + i18n helpers. Every UI string is written as tr('English', 'Deutsch');
 * switching the language re-renders the panels.
 */
export const lang = { cur: 'en' };
export const tr = (en, de) => (lang.cur === 'de' && de ? de : en);
export const trObj = (o) => (o ? (lang.cur === 'de' && o.de ? o.de : o.en) : '');

/** German texts for the status strings that the simulation core reports in English. */
const STATE_DE = {
  STOPPED: 'STEHT', READY: 'BEREIT', MAIN_STARTING: 'HOCHLAUF', MAIN_RUNNING: 'LÄUFT', MAIN_STOPPING: 'AUSLAUF', STOPPING: 'AUSLAUF',
  AUX_STARTING: 'HILFSANTRIEB HOCHLAUF', AUX_RUNNING: 'HILFSANTRIEB LÄUFT', AUX_STOPPING: 'HILFSANTRIEB AUSLAUF', FAULT: 'STÖRUNG',
  'LOCKED · holding reverse load': 'GESPERRT · hält die Last', 'SLIPPING · torque limited': 'RUTSCHT · Moment begrenzt', free: 'frei',
  'free-wheeling · sprags lifted (wear-free)': 'Freilauf · Klemmkörper abgehoben (verschleißfrei)', 'free-wheeling · sprags in contact': 'Freilauf · Klemmkörper schleifen',
  'n/a': 'nicht vorhanden', 'closed · holding': 'zu · hält', 'closed · braking': 'zu · bremst', open: 'offen',
  'seized (fault)': 'blockiert (Fehler)', 'engaged (aux drives)': 'eingekuppelt (Hilfsantrieb treibt)', 'free-wheeling (main drives)': 'Freilauf (Hauptantrieb treibt)',
  'Auxiliary motor off': 'Hilfsmotor aus', 'Auxiliary output speed = 0 (speed monitor)': 'Hilfsabtrieb steht (Drehzahlwächter)',
  'Speed monitoring healthy (mandatory, BA 5010 §3.18.1)': 'Drehzahlüberwachung in Ordnung (Pflicht, BA 5010 §3.18.1)', 'Power supply available': 'Netz vorhanden',
  'No active fault': 'Keine Störung', 'Auxiliary drive installed': 'Hilfsantrieb angebaut', 'Main motor switched off (electrical interlock)': 'Hauptmotor aus (elektrische Verriegelung)',
  'Main drive at standstill': 'Hauptantrieb steht', 'Overrunning clutch healthy': 'Freilauf in Ordnung', 'Speed monitoring healthy': 'Drehzahlüberwachung in Ordnung', Lubrication: 'Schmierung',
};
export const trState = (s) => (lang.cur === 'de' ? STATE_DE[s] ?? s : String(s ?? '').replace(/^([A-Z]+)_([A-Z]+)$/, '$1 $2'));

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const fmt = (v, d = 1) => (v == null || !Number.isFinite(v) ? '—' : Number(v).toLocaleString(lang.cur === 'de' ? 'de-DE' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const fmtk = (v, d = 1) => (Math.abs(v) >= 1000 ? `${fmt(v / 1000, d)} k` : fmt(v, d));

/** Tag chips for data provenance */
export const TAGS = {
  cat: () => h('span', { class: 'tag tag-cat', title: tr('Value taken from the official FLENDER catalogue MD 20.1 / operating instructions', 'Wert aus dem offiziellen FLENDER-Katalog MD 20.1 / Betriebsanleitung') }, tr('Catalogue', 'Katalog')),
  calc: () => h('span', { class: 'tag tag-calc', title: tr('Calculated from the displayed formula', 'Aus der angezeigten Formel berechnet') }, tr('Calculated', 'Berechnet')),
  illus: () => h('span', { class: 'tag tag-illus', title: tr('Illustrative model value — not manufacturer data', 'Illustrativer Modellwert — keine Herstellerangabe') }, tr('Illustrative', 'Illustrativ')),
  sim: () => h('span', { class: 'tag tag-sim', title: tr('Simulated signal', 'Simuliertes Signal') }, tr('Simulated', 'Simuliert')),
  approx: () => h('span', { class: 'tag tag-illus', title: tr('Approximated geometry', 'Angenäherte Geometrie') }, tr('Approximated', 'Angenähert')),
};

/** Form controls */
export function select(label, value, options, onChange, { hint, disabled, level } = {}) {
  const sel = h('select', { disabled, onchange: (e) => onChange(parseVal(e.target.value)) },
    options.map((o) => {
      const [v, txt, dis] = Array.isArray(o) ? o : [o, o];
      return h('option', { value: String(v), selected: String(v) === String(value), disabled: dis }, txt);
    }));
  return h('label', { class: 'ctl', 'data-level': level }, h('span', { class: 'ctl-l' }, label), sel, hint ? h('span', { class: 'ctl-h' }, hint) : null);
}
const parseVal = (v) => (v === 'true' ? true : v === 'false' ? false : v !== '' && !Number.isNaN(Number(v)) && /^-?[\d.]+$/.test(v) ? Number(v) : v);

export function slider(label, value, min, max, step, onChange, { unit = '', d = 0, level, onInput } = {}) {
  const out = h('span', { class: 'ctl-v' }, `${fmt(value, d)} ${unit}`);
  const inp = h('input', {
    type: 'range', min, max, step, value,
    oninput: (e) => { const v = Number(e.target.value); out.textContent = `${fmt(v, d)} ${unit}`; onInput?.(v); },
    onchange: (e) => onChange(Number(e.target.value)),
  });
  return h('label', { class: 'ctl ctl-slider', 'data-level': level }, h('span', { class: 'ctl-l' }, label, out), inp);
}

export function toggle(label, value, onChange, { hint, disabled, level } = {}) {
  return h('label', { class: 'ctl ctl-toggle', 'data-level': level },
    h('input', { type: 'checkbox', checked: !!value, disabled, onchange: (e) => onChange(e.target.checked) }),
    h('span', { class: 'switch' }), h('span', { class: 'ctl-l' }, label), hint ? h('span', { class: 'ctl-h' }, hint) : null);
}

export function number(label, value, onChange, { unit = '', step = 'any', min, max, level } = {}) {
  return h('label', { class: 'ctl ctl-num', 'data-level': level }, h('span', { class: 'ctl-l' }, label),
    h('span', { class: 'num-wrap' }, h('input', { type: 'number', value, step, min, max, onchange: (e) => onChange(Number(e.target.value)) }), h('span', { class: 'unit' }, unit)));
}

export function seg(options, value, onChange, { cls = '' } = {}) {
  return h('div', { class: `seg ${cls}` }, options.map(([v, txt, title]) => h('button', { class: String(v) === String(value) ? 'on' : '', title, onclick: () => onChange(v) }, txt)));
}

const secOpen = {}; // sections keep their open/closed state when a panel is rendered again
export function section(title, body, { open = true, level, tag, id } = {}) {
  const det = h('details', { class: 'sec', open: id && id in secOpen ? secOpen[id] : open, 'data-level': level, 'data-sec': id, ontoggle: (e) => { if (id) secOpen[id] = e.target.open; } }, h('summary', {}, h('span', {}, title), tag || null), h('div', { class: 'sec-b' }, body));
  return det;
}

export function kv(rows) {
  return h('table', { class: 'kv' }, h('tbody', {}, rows.filter(Boolean).map(([k, v, tag]) => h('tr', {}, h('th', {}, k), h('td', {}, v, tag ? ' ' : null, tag || null)))));
}

export function table(head, rows, { cls = '' } = {}) {
  return h('table', { class: `tbl ${cls}` }, h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, x))))));
}

export function button(txt, onClick, { cls = '', title, disabled } = {}) {
  return h('button', { class: `btn ${cls}`, title, disabled, onclick: onClick }, txt);
}

export function note(txt, kind = 'info') { return h('div', { class: `note note-${kind}` }, txt); }

/** Formula line: rendered with a mono font + result */
export function formula(expr, result) {
  return h('div', { class: 'formula' }, h('code', {}, expr), result != null ? h('span', { class: 'res' }, result) : null);
}
