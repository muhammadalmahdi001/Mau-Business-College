// Small dense-matrix helpers (Gauss-Jordan via stats.solve): used by regression, portfolio and Markov services.
import { solve } from "../stats.mjs";
export const T = (A) => A[0].map((_, j) => A.map((r) => r[j]));
export const mul = (A, B) =>
  A.map((r) => B[0].map((_, j) => r.reduce((s, x, k) => s + x * B[k][j], 0)));
export const mv = (A, v) => A.map((r) => r.reduce((s, x, k) => s + x * v[k], 0));
export const inv = (A) => {
  const n = A.length,
    cols = Array.from({ length: n }, (_, j) =>
      solve(
        A,
        Array.from({ length: n }, (_, i) => (i === j ? 1 : 0)),
      ),
    );
  return T(cols);
};
export const eye = (n) =>
  Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
