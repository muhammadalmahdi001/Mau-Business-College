// Time-value-of-money helpers.
export const pmt = (r, n, pv) => (r === 0 ? pv / n : (pv * r) / (1 - (1 + r) ** -n));
export const npv = (r, flows) => flows.reduce((s, c, t) => s + c / (1 + r) ** t, 0);
export const irr = (flows) => {
  if (!(flows.some((x) => x < 0) && flows.some((x) => x > 0))) return null;
  let lo = -0.9999,
    hi = 10;
  let flo = npv(lo, flows),
    fhi = npv(hi, flows);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2,
      fm = npv(m, flows);
    if (fm * flo > 0) {
      lo = m;
      flo = fm;
    } else hi = m;
  }
  return (lo + hi) / 2;
};
