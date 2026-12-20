/**
 * Gear unit selection assistant following the procedure in FLENDER MD 20.1 (2018) pages 3/3–3/12.
 *   1.1  i_s = n1 / n2                       → nearest nominal ratio iN
 *   1.2  P2N ≥ P2 · f1 · f2
 *   1.3  P2N ≥ TA · n1 / 9550 · f3          (peak / starting torque check)
 *        "It is not necessary to consult us if 3.33·P2 ≥ P2N"
 *   1.4  additional LSS forces → consult the manufacturer
 *   3.   thermal: PG ≥ P2 · Kth ;  PG = PGA·f4 (no aux cooling) … PGD·f5  (+ altitude f6/f7)
 * P2N is derived from the catalogue nominal output torque: P2N = T2N · (n1/iN) / 9550.
 * Recommendations are only made where catalogue table values exist; otherwise the required
 * specification is shown instead of a type designation.
 */
import { TYPES, NOMINAL_RATIOS, sizesFor, overview, t2n, thermalCapacity, interpTable, AMBIENT_T, F4, F5, altitudeFactor, lssData, envelope } from '../data/catalog.js';

export function nearestRatio(is) {
  return NOMINAL_RATIOS.reduce((b, r) => (Math.abs(Math.log(r / is)) < Math.abs(Math.log(b / is)) ? r : b), NOMINAL_RATIOS[0]);
}

export function select(inp) {
  const steps = [];
  const is = inp.n1 / inp.n2;
  const iN = nearestRatio(is);
  steps.push({ k: '1.1', text: `Required ratio i_s = n1/n2 = ${inp.n1}/${inp.n2} = ${is.toFixed(2)} → nominal iN = ${iN}`, ok: true });
  const T2 = (9550 * inp.P2) / inp.n2; // Nm at LSS
  const P2req = inp.P2 * inp.f1 * inp.f2;
  steps.push({ k: '1.2', text: `P2N ≥ P2·f1·f2 = ${inp.P2}·${inp.f1}·${inp.f2} = ${P2req.toFixed(1)} kW   (T2 = 9550·P2/n2 = ${(T2 / 1000).toFixed(2)} kNm; required nominal T2 ≥ ${((T2 * inp.f1 * inp.f2) / 1000).toFixed(2)} kNm)`, ok: true });
  const Ppeak = (inp.TA * inp.n1) / 9550 * inp.f3;
  steps.push({ k: '1.3', text: `Peak check: P2N ≥ TA·n1/9550·f3 = ${inp.TA}·${inp.n1}/9550·${inp.f3} = ${Ppeak.toFixed(1)} kW`, ok: true });
  const f4 = interpTable(AMBIENT_T, F4[inp.oil], inp.ambient);
  const f5 = interpTable(AMBIENT_T, F5[inp.oil], inp.ambient);
  const f6 = altitudeFactor(inp.altitude, false), f7 = altitudeFactor(inp.altitude, true);
  const PGreq = inp.P2 * inp.Kth;
  steps.push({ k: '3', text: `Thermal: PG ≥ P2·Kth = ${inp.P2}·${inp.Kth} = ${PGreq.toFixed(1)} kW; f4 = ${f4.toFixed(2)}, f5 = ${f5.toFixed(2)} (${inp.oil}, ${inp.ambient} °C), f6 = ${f6}, f7 = ${f7}`, ok: true });

  const candidates = [];
  const types = TYPES.filter((t) => (inp.family === 'any' || t[0] === inp.family));
  for (const type of types) {
    for (const size of sizesFor(type)) {
      const o = overview(type, size);
      if (iN < o.i[0] - 1e-6 || iN > o.i[1] + 1e-6) continue;
      const T = t2n(type, size, iN);
      if (!T) continue;
      const P2N = (T.kNm * 1000 * (inp.n1 / iN)) / 9550;
      const passTorque = P2N >= P2req;
      const passPeak = P2N >= Ppeak;
      if (!passTorque || !passPeak) continue;
      // thermal — choose the simplest sufficient cooling
      const n1t = Math.max(1000, Math.min(1800, inp.n1));
      const cool = [];
      for (const [kind, fT, fA, label] of [['PGA', f4, f6, 'no auxiliary cooling'], ['PGB', f4, f6, 'fan'], ['PGC15', f5, f7, 'cooling coil'], ['PGD15', f5, f7, 'fan + cooling coil']]) {
        const pg = thermalCapacity(type, size, iN, n1t, kind);
        if (pg) cool.push({ kind, label, PG: pg.kW * fT * fA, raw: pg.kW });
      }
      const ok = cool.find((c) => c.PG >= PGreq);
      candidates.push({
        type, size, iN, T2N: T.kNm, ambiguous: T.ambiguous, P2N, fB: P2N / inp.P2, consult: 3.33 * inp.P2 < P2N,
        cooling: ok ? ok.label : cool.length ? 'oil-air / oil-water cooler (PG table insufficient) — consult' : 'thermal data not printed — consult',
        coolOk: !!ok, cool, lss: lssData(type, size), env: envelope(type, size),
      });
      break; // smallest size per type that passes the mechanical checks
    }
  }
  candidates.sort((a, b) => (a.lss?.weight_kg ?? 1e9) - (b.lss?.weight_kg ?? 1e9));
  return { is, iN, T2, P2req, Ppeak, PGreq, f4, f5, f6, f7, steps, candidates };
}
