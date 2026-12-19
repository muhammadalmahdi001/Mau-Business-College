import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { solve } from "../../core/stats.mjs";
import { inv, mul, eye } from "../../core/lib/mat.mjs";
export default svc({
  id: "STL-206",
  lab: "STATLAB",
  title:
    "Markov chains: steady state, n-step distribution, absorption probabilities & expected time",
  summary:
    "Classifies the states of a transition matrix (absorbing, recurrent classes, transient), computes the long-run steady-state distribution when it exists, the distribution after n steps from a starting vector and, for absorbing chains, the fundamental matrix with absorption probabilities and the expected number of steps to absorption.",
  fields: [
    f("states", "json", ["0", "1", "2", "3", "4"]),
    f("P", "json", [
      [1, 0, 0, 0, 0],
      [0.5, 0, 0.5, 0, 0],
      [0, 0.5, 0, 0.5, 0],
      [0, 0, 0.5, 0, 0.5],
      [0, 0, 0, 0, 1],
    ]),
    f("start", "json", [0, 0, 1, 0, 0]),
    f("steps", "number", 10),
  ],
  run(i) {
    const n = i.states.length,
      P = i.P;
    need(
      n >= 2 &&
        n <= 30 &&
        P.length === n &&
        P.every(
          (r) =>
            r.length === n &&
            r.every((x) => x >= 0) &&
            Math.abs(r.reduce((a, b) => a + b, 0) - 1) < 1e-9,
        ),
      "P must be square with non-negative rows summing to 1",
    );
    need(
      i.start.length === n &&
        Math.abs(i.start.reduce((a, b) => a + b, 0) - 1) < 1e-9 &&
        i.steps >= 0 &&
        i.steps <= 10000,
      "start must be a distribution; steps 0-10000",
    );
    const reach = P.map((r, a) => r.map((x, b) => a === b || x > 0));
    for (let k = 0; k < n; k++)
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++) if (reach[a][k] && reach[k][b]) reach[a][b] = true;
    const absorbing = i.states.filter((_, a) => P[a][a] === 1),
      recurrent = i.states.filter((_, a) => reach[a].every((r, b) => !r || reach[b][a])),
      transient = i.states.filter((s) => !recurrent.includes(s)),
      irreducible = reach.every((r) => r.every(Boolean));
    let v = [...i.start];
    for (let s = 0; s < i.steps; s++)
      v = v.map((_, j) => v.reduce((t, x, a) => t + x * P[a][j], 0));
    let steady = null;
    if (irreducible) {
      const A = Array.from({ length: n }, (_, r) =>
        r === n - 1 ? Array(n).fill(1) : P.map((row, a) => row[r] - (a === r ? 1 : 0)),
      );
      steady = solve(
        A,
        Array.from({ length: n }, (_, r) => (r === n - 1 ? 1 : 0)),
      );
    }
    let abs = null;
    if (absorbing.length && transient.length && transient.length + absorbing.length === n) {
      const ti = transient.map((s) => i.states.indexOf(s)),
        ai = absorbing.map((s) => i.states.indexOf(s)),
        Q = ti.map((a) => ti.map((b) => P[a][b])),
        Rm = ti.map((a) => ai.map((b) => P[a][b])),
        N = inv(eye(ti.length).map((r, a) => r.map((x, b) => x - Q[a][b]))),
        t = N.map((r) => r.reduce((a, b) => a + b, 0)),
        B = mul(N, Rm);
      abs = {
        transientStates: transient,
        absorbingStates: absorbing,
        expectedStepsToAbsorption: Object.fromEntries(transient.map((s, k) => [s, round(t[k], 4)])),
        absorptionProbability: Object.fromEntries(
          transient.map((s, k) => [
            s,
            Object.fromEntries(absorbing.map((a, q) => [a, round(B[k][q], 4)])),
          ]),
        ),
      };
    }
    return {
      classification: { absorbing, recurrent, transient, irreducible },
      distributionAfterSteps: {
        steps: i.steps,
        distribution: Object.fromEntries(i.states.map((s, k) => [s, round(v[k], 5)])),
      },
      steadyState: steady
        ? Object.fromEntries(i.states.map((s, k) => [s, round(steady[k], 5)]))
        : "no unique steady state: the chain is not irreducible (it has transient or absorbing states)",
      absorption: abs || "not an absorbing chain with transient states",
      note: "A steady state exists independent of the start only for an irreducible chain; if the chain is periodic the n-step distribution oscillates instead of converging, although the steady vector still exists.",
    };
  },
});
