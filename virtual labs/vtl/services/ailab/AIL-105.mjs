import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { barChart } from "../../core/svg.mjs";
import { scaler } from "../../core/lib/ml.mjs";
// PCA by covariance matrix + cyclic Jacobi eigen-decomposition (exact for symmetric matrices; no deflation error).
const eig = (C, k) => {
  const d = C.length,
    A = C.map((r) => [...r]),
    V = Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < d; p++) for (let q = p + 1; q < d; q++) off += A[p][q] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < d; p++)
      for (let q = p + 1; q < d; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]),
          t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)),
          c = 1 / Math.sqrt(t * t + 1),
          s = t * c;
        for (let r = 0; r < d; r++) {
          const arp = A[r][p],
            arq = A[r][q];
          A[r][p] = c * arp - s * arq;
          A[r][q] = s * arp + c * arq;
        }
        for (let r = 0; r < d; r++) {
          const apr = A[p][r],
            aqr = A[q][r];
          A[p][r] = c * apr - s * aqr;
          A[q][r] = s * apr + c * aqr;
        }
        for (let r = 0; r < d; r++) {
          const vrp = V[r][p],
            vrq = V[r][q];
          V[r][p] = c * vrp - s * vrq;
          V[r][q] = s * vrp + c * vrq;
        }
      }
  }
  const order = A.map((_, i) => i)
    .sort((a, b) => A[b][b] - A[a][a])
    .slice(0, k);
  const vecs = order.map((i) => {
    const v = V.map((r) => r[i]),
      big = v.reduce((m, x) => (Math.abs(x) > Math.abs(m) ? x : m), 0);
    return big < 0 ? v.map((x) => -x) : v;
  });
  return { vals: order.map((i) => A[i][i]), vecs };
};
export default svc({
  id: "AIL-105",
  lab: "AILAB",
  title: "Principal component analysis: variance explained, loadings & reconstruction error",
  summary:
    "Standardises features, computes the covariance matrix and its leading eigenvectors (power iteration with deflation), reports explained variance, loadings that name what each component means, and the reconstruction error when keeping k components.",
  fields: [
    f("names", "json", ["height", "weight", "age", "noise"]),
    f("data", "json", []),
    f("keep", "number", 2),
    f("seed", "text", "pca-1"),
  ],
  run(i) {
    let X = i.data;
    if (!Array.isArray(X) || !X.length) {
      const r = rng(i.seed);
      X = Array.from({ length: 200 }, () => {
        const s = r.norm(),
          a = r.norm();
        return [170 + 9 * s + r.norm(), 70 + 12 * s + 2 * r.norm(), 30 + 6 * a, r.norm()];
      });
    }
    const d = i.names.length;
    need(
      X.length >= d + 2 && X.every((r) => r.length === d && r.every(Number.isFinite)),
      `data: rows of ${d} numbers (>= ${d + 2} rows)`,
    );
    need(i.keep >= 1 && i.keep <= d, `keep 1-${d}`);
    const sc = scaler(X),
      Z = sc.apply(X),
      n = Z.length,
      C = Array.from({ length: d }, (_, a) =>
        Array.from({ length: d }, (_, b) => Z.reduce((s, r) => s + r[a] * r[b], 0) / (n - 1)),
      ),
      { vals, vecs } = eig(C, d),
      tot = vals.reduce((a, b) => a + b, 0);
    const recon = Z.map((r) => {
        const sc2 = vecs.slice(0, i.keep).map((v) => v.reduce((s, x, j) => s + x * r[j], 0));
        return r.map((_, j) => sc2.reduce((s, c, k) => s + c * vecs[k][j], 0));
      }),
      mse =
        Z.reduce((s, r, k) => s + r.reduce((t, x, j) => t + (x - recon[k][j]) ** 2, 0), 0) /
        (n * d);
    return {
      components: vals.map((l, k) => ({
        component: `PC${k + 1}`,
        eigenvalue: round(l, 4),
        explainedPct: round((l / tot) * 100, 2),
        cumulativePct: round((vals.slice(0, k + 1).reduce((a, b) => a + b, 0) / tot) * 100, 2),
        loadings: Object.fromEntries(i.names.map((nm, j) => [nm, round(vecs[k][j], 3)])),
        dominantFeatures: i.names
          .map((nm, j) => [nm, Math.abs(vecs[k][j])])
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map((x) => x[0]),
      })),
      keptComponents: i.keep,
      varianceRetainedPct: round((vals.slice(0, i.keep).reduce((a, b) => a + b, 0) / tot) * 100, 2),
      reconstructionMsePerValue: round(mse, 4),
      projectionPreview: Z.slice(0, 5).map((r) =>
        vecs.slice(0, i.keep).map((v) =>
          round(
            v.reduce((s, x, j) => s + x * r[j], 0),
            3,
          ),
        ),
      ),
      advice:
        "Keep enough components for ~90-95% variance, but remember PCs mix features and are harder to explain.",
      svg: barChart({
        title: "Explained variance % by component",
        labels: vals.map((_, k) => `PC${k + 1}`),
        series: [{ name: "%", values: vals.map((l) => round((l / tot) * 100, 1)) }],
      }),
    };
  },
});
