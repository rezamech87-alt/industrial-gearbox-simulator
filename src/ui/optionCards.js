import { h, tr, trObj, note } from './dom.js';
import { optionBoard, OPTION_GROUPS } from '../app/options.js';
import { expertCheck } from '../app/expert.js';

const STATUS = {
  documented: ['Catalogue', 'Katalog'], request: ['On request', 'Auf Anfrage'], blocked: ['Not possible', 'Nicht möglich'],
};
const badge = (s) => h('span', { class: `st-badge st-${s}` }, tr(...STATUS[s]));

/**
 * Options board: one card per option. The open card explains the option and lists its variants; choosing one changes the
 * model and moves the camera to the part. `extras[id]` adds the detailed settings of an option (advanced values).
 */
export function optionCards(app, ui, extras = {}) {
  const board = optionBoard(app.cfg, app.d);
  const card = (o) => {
    const cur = o.choices.find((c) => c.active);
    const open = ui.openOpt === o.id;
    const fitted = cur && !/^(none|off|splash|radial)$/.test(cur.id);
    return h('div', { class: `opt ${open ? 'open' : ''} ${fitted ? 'fitted' : ''}`, 'data-opt': o.id },
      h('button', { class: 'opt-h', 'aria-expanded': String(open), onclick: () => { ui.openOpt = open ? null : o.id; ui.panel.refresh(); if (!open) app.focusOption(o.id); } },
        h('span', { class: 'opt-n' }, trObj(o.name)),
        h('span', { class: 'opt-v' }, cur ? trObj(cur) : '—'),
        cur && cur.status !== 'documented' ? badge(cur.status) : null),
      open ? h('div', { class: 'opt-b' },
        h('p', {}, trObj(o.what)),
        h('p', { class: 'opt-when' }, h('b', {}, tr('When needed: ', 'Wann nötig: ')), trObj(o.when)),
        h('div', { class: 'opt-cs', role: 'radiogroup', 'aria-label': trObj(o.name) }, o.choices.map((c) => h('button', {
          class: `opt-c ${c.active ? 'on' : ''}`, role: 'radio', 'aria-checked': String(!!c.active), 'data-choice': c.id, disabled: c.status === 'blocked' && !c.active,
          onclick: () => { if (!c.active) app.chooseOption(o.id, c.patch); else app.focusOption(o.id); },
        }, h('span', { class: 'opt-ct' }, trObj(c), badge(c.status)), c.why && trObj(c.why) ? h('span', { class: 'opt-cw' }, trObj(c.why)) : null))),
        extras[o.id] ? h('div', { class: 'opt-x' }, extras[o.id]) : null) : null);
  };
  return h('div', { class: 'opts' }, OPTION_GROUPS.map((g) => [h('h3', { class: 'opt-g' }, trObj(g)), board.filter((o) => o.group === g.id).map(card)]));
}

export function expertSummary(app) {
  const f = expertCheck(app.cfg, app.d);
  const n = (l) => f.filter((x) => x.level === l).length;
  return { findings: f, errors: n('error'), warns: n('warn'), infos: n('info') };
}

/** Expert check: findings with reason, source and (where there is one) a button that applies the remedy. */
export function expertPanel(app) {
  const all = expertSummary(app).findings;
  const findings = all.filter((f) => f.level !== 'ok'), good = all.filter((f) => f.level === 'ok');
  const LV = { error: ['Problem', 'Problem'], warn: ['Check', 'Prüfen'], info: ['Note', 'Hinweis'], ok: ['OK', 'OK'] };
  return h('div', { class: 'finds' }, findings.map((f) => h('details', { class: `find find-${f.level}`, open: f.level === 'error', 'data-find': f.id },
    h('summary', {}, h('span', { class: 'find-l' }, tr(...LV[f.level])), h('span', { class: 'find-t' }, trObj(f.title))),
    h('div', { class: 'find-b' },
      h('p', {}, trObj(f.why)),
      f.fix ? h('button', { class: 'btn btn-sm btn-fix', onclick: () => app.set(f.fix.patch) }, trObj(f.fix)) : null,
      f.src ? h('p', { class: 'muted small' }, tr('Source: ', 'Quelle: '), f.src) : null))),
    good.length ? h('details', { class: 'find find-ok', 'data-find': 'ok' }, h('summary', {}, h('span', { class: 'find-l' }, 'OK'), h('span', { class: 'find-t' }, good.length === 1 ? tr('1 check passed', '1 Prüfung bestanden') : tr(`${good.length} checks passed`, `${good.length} Prüfungen bestanden`))),
      h('div', { class: 'find-b' }, good.map((f) => h('p', {}, h('b', {}, trObj(f.title)), '. ', trObj(f.why))))) : null,
    all.length ? null : note(tr('Nothing to report for this selection.', 'Keine Hinweise zu dieser Auswahl.'), 'ok'));
}
