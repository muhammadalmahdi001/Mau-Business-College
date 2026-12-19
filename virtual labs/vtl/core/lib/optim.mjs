// Nelder-Mead simplex minimiser (derivative-free), with bounds by clamping.
export function nelderMead(fn, x0, { step = 1, iters = 400, tol = 1e-9, lo, hi } = {}) {
  const n = x0.length,
    clamp = (x) =>
      x.map((v, i) => Math.min(hi?.[i] ?? Infinity, Math.max(lo?.[i] ?? -Infinity, v)));
  let S = [clamp(x0)];
  for (let i = 0; i < n; i++) {
    const p = [...x0];
    p[i] += Array.isArray(step) ? step[i] : step;
    S.push(clamp(p));
  }
  let F = S.map(fn);
  for (let it = 0; it < iters; it++) {
    const o = S.map((_, i) => i).sort((a, b) => F[a] - F[b]);
    S = o.map((i) => S[i]);
    F = o.map((i) => F[i]);
    if (Math.abs(F[n] - F[0]) < tol) break;
    const c = Array.from({ length: n }, (_, j) => S.slice(0, n).reduce((s, p) => s + p[j], 0) / n),
      at = (t) => clamp(c.map((v, j) => v + t * (S[n][j] - v))),
      xr = at(-1),
      fr = fn(xr);
    if (fr < F[0]) {
      const xe = at(-2),
        fe = fn(xe);
      if (fe < fr) {
        S[n] = xe;
        F[n] = fe;
      } else {
        S[n] = xr;
        F[n] = fr;
      }
    } else if (fr < F[n - 1]) {
      S[n] = xr;
      F[n] = fr;
    } else {
      const xc = fr < F[n] ? at(-0.5) : at(0.5),
        fc = fn(xc);
      if (fc < Math.min(fr, F[n])) {
        S[n] = xc;
        F[n] = fc;
      } else
        for (let i = 1; i <= n; i++) {
          S[i] = clamp(S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])));
          F[i] = fn(S[i]);
        }
    }
  }
  const b = F.indexOf(Math.min(...F));
  return { x: S[b], f: F[b] };
}
