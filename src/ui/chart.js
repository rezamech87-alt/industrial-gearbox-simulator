import { h, fmt } from './dom.js';

/** Series colours: dark-mode categorical slots 1–3 of the dataviz reference palette (validated all-pairs for ≤3). */
export const SERIES = ['#338ced', '#e76624', '#00a888'];

/**
 * Minimal canvas line chart: one y-axis, ≤3 series with the same unit, legend for ≥2 series,
 * crosshair + tooltip on hover, recessive grid. data: { x: Float64Array|[], series: [{name, y: []}] }.
 */
export class LineChart {
  constructor({ unit = '', xUnit = 's', height = 150, yMin = null, yMax = null, logX = false } = {}) {
    this.unit = unit; this.xUnit = xUnit; this.yMin = yMin; this.yMax = yMax; this.logX = logX;
    this.canvas = h('canvas', { class: 'chart-cv', style: { height: `${height}px` } });
    this.tip = h('div', { class: 'chart-tip' });
    this.legend = h('div', { class: 'chart-legend' });
    this.el = h('div', { class: 'chart' }, this.legend, h('div', { class: 'chart-wrap' }, this.canvas, this.tip));
    this.hoverX = null;
    this.canvas.addEventListener('pointermove', (e) => { const r = this.canvas.getBoundingClientRect(); this.hoverX = e.clientX - r.left; this.draw(); });
    this.canvas.addEventListener('pointerleave', () => { this.hoverX = null; this.tip.style.display = 'none'; this.draw(); });
    this.data = null;
  }
  set(data) { this.data = data; this.draw(); }
  draw() {
    const cv = this.canvas, d = this.data;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = cv.clientWidth || 300, H = cv.clientHeight || 150;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!d || !d.x.length) { g.fillStyle = '#7d8793'; g.font = '12px Inter'; g.fillText('no data yet', 10, H / 2); return; }
    const pl = 46, pr = 12, pt = 16, pb = 20;
    const xs = d.x;
    const fx = this.logX ? (v) => Math.log10(Math.max(v, 1e-3)) : (v) => v;
    let x0 = fx(xs[0]), x1 = fx(xs[xs.length - 1]);
    if (d.xRange) { x0 = fx(d.xRange[0]); x1 = fx(d.xRange[1]); }
    if (x1 - x0 < 1e-9) x1 = x0 + 1;
    let y0 = Infinity, y1 = -Infinity;
    for (const s of d.series) for (const v of s.y) if (Number.isFinite(v)) { if (v < y0) y0 = v; if (v > y1) y1 = v; }
    if (this.yMin != null) y0 = Math.min(this.yMin, y0);
    if (this.yMax != null) y1 = Math.max(this.yMax, y1);
    if (!Number.isFinite(y0)) { y0 = 0; y1 = 1; }
    if (y1 - y0 < 1e-9) { y1 += 1; y0 -= 1; }
    const span = niceStep((y1 - y0) / 4);
    y0 = Math.floor(y0 / span) * span; y1 = Math.ceil(y1 / span) * span;
    const X = (v) => pl + ((fx(v) - x0) / (x1 - x0)) * (W - pl - pr);
    const Y = (v) => pt + (1 - (v - y0) / (y1 - y0)) * (H - pt - pb);
    // grid + axes (recessive)
    g.font = '10px "JetBrains Mono", monospace';
    g.fillStyle = '#8a94a0'; g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1;
    for (let v = y0; v <= y1 + span * 0.01; v += span) {
      const y = Math.round(Y(v)) + 0.5;
      g.beginPath(); g.moveTo(pl, y); g.lineTo(W - pr, y); g.stroke();
      g.textAlign = 'right'; g.fillText(fmtAxis(v), pl - 6, y + 3);
    }
    g.textAlign = 'left'; g.fillText(this.unit, 4, 10); // y unit sits above the axis, clear of the top tick
    // x ticks: nice linear steps, or decades on a log axis
    const xt = [];
    if (this.logX) { for (let e = Math.ceil(x0); e <= Math.floor(x1); e++) xt.push(10 ** e); }
    else { const xs0 = niceStep((x1 - x0) / Math.max(2, Math.floor((W - pl - pr) / 90))); for (let v = Math.ceil(x0 / xs0) * xs0; v <= x1 + xs0 * 1e-6; v += xs0) xt.push(v); }
    g.textAlign = 'center';
    for (const v of xt) {
      const x = Math.round(X(v)) + 0.5;
      if (x < pl + 8 || x > W - pr - 22) continue;
      g.beginPath(); g.moveTo(x, H - pb); g.lineTo(x, H - pb + 3); g.stroke();
      g.fillText(fmtAxis(v), x, H - 5);
    }
    g.textAlign = 'right'; g.fillText(this.xUnit, W - pr, H - 5);
    // vertical markers (e.g. GMF lines)
    for (const m of d.markers || []) {
      if (m.x < (d.xRange ? d.xRange[0] : xs[0]) || m.x > (d.xRange ? d.xRange[1] : xs[xs.length - 1])) continue;
      const x = Math.round(X(m.x)) + 0.5;
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(x, pt); g.lineTo(x, H - pb); g.stroke(); g.setLineDash([]);
      if (m.label) { g.fillStyle = '#b7c0ca'; g.textAlign = 'left'; g.fillText(m.label, x + 2, pt + 9 + (m.row || 0) * 11); }
    }
    // series (2px lines)
    d.series.forEach((s, k) => {
      g.strokeStyle = s.color || SERIES[k % SERIES.length]; g.lineWidth = 2; g.lineJoin = 'round';
      g.beginPath();
      let started = false;
      const step = Math.max(1, Math.floor(xs.length / (W * 1.5)));
      for (let i = 0; i < xs.length; i += step) {
        const v = s.y[i];
        if (!Number.isFinite(v)) { started = false; continue; }
        const px = X(xs[i]), py = Y(v);
        if (!started) { g.moveTo(px, py); started = true; } else g.lineTo(px, py);
      }
      g.stroke();
    });
    // legend (≥2 series)
    const lg = d.series.length >= 2 ? d.series.map((s, k) => `<span><i style="background:${s.color || SERIES[k]}"></i>${s.name}</span>`).join('') : '';
    if (this.legend.innerHTML !== lg) this.legend.innerHTML = lg;
    // hover crosshair + tooltip
    if (this.hoverX != null && this.hoverX > pl) {
      const xv = x0 + ((this.hoverX - pl) / (W - pl - pr)) * (x1 - x0);
      let bi = 0, bd = Infinity;
      for (let i = 0; i < xs.length; i++) { const dd = Math.abs(fx(xs[i]) - xv); if (dd < bd) { bd = dd; bi = i; } }
      const px = X(xs[bi]);
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(px + 0.5, pt); g.lineTo(px + 0.5, H - pb); g.stroke();
      d.series.forEach((s, k) => {
        const v = s.y[bi]; if (!Number.isFinite(v)) return;
        g.fillStyle = '#12161b'; g.beginPath(); g.arc(px, Y(v), 5, 0, Math.PI * 2); g.fill();
        g.fillStyle = s.color || SERIES[k]; g.beginPath(); g.arc(px, Y(v), 4, 0, Math.PI * 2); g.fill();
      });
      this.tip.style.display = 'block';
      this.tip.innerHTML = `<div class="tt-x">${fmt(xs[bi], xs[bi] < 10 ? 2 : 1)} ${this.xUnit}</div>` + d.series.map((s, k) => `<div><i style="background:${s.color || SERIES[k]}"></i>${s.name}: <b>${fmt(s.y[bi], Math.abs(s.y[bi]) < 10 ? 2 : 1)}</b> ${this.unit}</div>`).join('');
      const tw = this.tip.offsetWidth;
      this.tip.style.left = `${Math.min(W - tw - 4, Math.max(4, px + 10))}px`;
      this.tip.style.top = '6px';
    }
  }
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(Math.abs(raw) || 1));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
function fmtAxis(v) {
  const a = Math.abs(v);
  if (a < 1e-9) return '0';
  if (a >= 10000) return `${(v / 1000).toFixed(0)}k`;
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(0);
  return v.toFixed(a < 1 ? 2 : 1);
}
