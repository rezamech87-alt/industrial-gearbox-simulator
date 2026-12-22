import { LSS_DESIGNS } from '../data/catalog.js';
/**
 * Rating-plate texture drawn from the simulator configuration. Layout follows the field list of the catalogue
 * rating-plate example [MD20.1 2/8]. No manufacturer logo, no serial/order number is invented: those fields are
 * marked "not assigned (simulator)".
 */
export function drawPlate(texture, d) {
  const cv = texture.image;
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  // brushed stainless background
  const grd = g.createLinearGradient(0, 0, W, H);
  grd.addColorStop(0, '#cfd3d6'); grd.addColorStop(0.5, '#e7eaec'); grd.addColorStop(1, '#bfc4c8');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.07;
  for (let y = 0; y < H; y += 2) { g.fillStyle = y % 4 ? '#000' : '#fff'; g.fillRect(0, y, W, 1); }
  g.globalAlpha = 1;
  g.strokeStyle = '#3a3f44'; g.lineWidth = 6; g.strokeRect(14, 14, W - 28, H - 28);
  // rivets
  g.fillStyle = '#8b9196';
  for (const [x, y] of [[40, 40], [W - 40, 40], [40, H - 40], [W - 40, H - 40]]) { g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#1d2226';
  g.font = '700 40px Barlow, Arial, sans-serif';
  g.fillText('GEAR UNIT  ·  SIMULATOR PLATE', 70, 92);
  g.font = '500 20px Barlow, Arial, sans-serif';
  g.fillStyle = '#5b2a20';
  g.fillText('Educational simulator — not a manufacturer rating plate', 70, 122);
  g.fillStyle = '#1d2226';
  const rows = [
    ['Type / size', `${d.type}`],
    ['Production no.', 'not assigned (simulator)'],
    ['Total weight', d.weight ? `${Math.round(d.weight)} kg${d.catalogue ? '' : ' (est.)'}` : '—'],
    ['P2', `${d.P2} kW`],
    ['n1 / n2', `${Math.round(d.n1)} / ${d.n2.toFixed(2)} rpm`],
    ['iN / i (model)', `${d.iN} / ${d.i.toFixed(2)}`],
    ['Oil', `${d.oil}  ${Math.round(d.oilQty)} l`],
    ['Instructions', d.ba],
  ];
  let y = 180;
  for (const [k, v] of rows) {
    g.font = '500 26px Barlow, Arial, sans-serif'; g.fillStyle = '#4a5157'; g.fillText(k, 70, y);
    g.font = '700 31px "Barlow Semi Condensed", Arial, sans-serif'; g.fillStyle = '#111518'; g.fillText(v, 340, y);
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1; g.beginPath(); g.moveTo(70, y + 14); g.lineTo(W - 70, y + 14); g.stroke();
    y += 54;
  }
  texture.needsUpdate = true;
}

/** Designation decoder (MD 20.1 type designation key) */
export function decodeDesignation(str) {
  const s = String(str || '').toUpperCase().replace(/\s+/g, ' ').trim();
  const m = s.match(/^([HB])([1-4])([SVCHDKF])([HV])\s*0?(\d{1,2})$/) || s.replace(/\s/g, '').match(/^([HB])([1-4])([SVCHDKF])([HV])0?(\d{1,2})$/);
  if (!m) return null;
  const [, fam, st, lss, mount, size] = m;
  return {
    family: fam === 'H' ? { en: 'H = helical gear unit (parallel shafts)', de: 'H = Stirnradgetriebe (parallele Wellen)' } : { en: 'B = bevel-helical gear unit (right angle)', de: 'B = Kegelstirnradgetriebe (rechtwinklig)' },
    stages: { en: `${st} = number of stages`, de: `${st} = Anzahl der Stufen` },
    lss: { en: `${lss} = ${LSS_DESIGNS[lss].en}`, de: `${lss} = ${LSS_DESIGNS[lss].de}` },
    mount: mount === 'H' ? { en: 'H = horizontal mounting position', de: 'H = horizontale Einbaulage' } : { en: 'V = vertical mounting position', de: 'V = vertikale Einbaulage' },
    size: { en: `${Number(size)} = gear unit size`, de: `${Number(size)} = Getriebegröße` },
    cfg: { type: `${fam}${st}`, lss, mount, size: Number(size) },
  };
}
