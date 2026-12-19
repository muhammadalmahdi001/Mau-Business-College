import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "AIL-204",
  lab: "AILAB",
  title:
    "Hidden Markov model: Viterbi decoding, forward likelihood & posterior state probabilities",
  summary:
    "Given start, transition and emission probabilities, decodes the most likely hidden state sequence (Viterbi), computes the total likelihood of the observations (forward algorithm) and the posterior probability of each state at each step (forward-backward), checking that every distribution sums to one.",
  fields: [
    f("states", "json", ["Rainy", "Sunny"]),
    f("start", "json", [0.6, 0.4]),
    f("trans", "json", [
      [0.7, 0.3],
      [0.4, 0.6],
    ]),
    f("symbols", "json", ["walk", "shop", "clean"]),
    f("emit", "json", [
      [0.1, 0.4, 0.5],
      [0.6, 0.3, 0.1],
    ]),
    f("observations", "json", ["walk", "shop", "clean"]),
  ],
  run(i) {
    const S = i.states.length,
      K = i.symbols.length,
      row1 = (a) => Math.abs(a.reduce((x, y) => x + y, 0) - 1) < 1e-9 && a.every((x) => x >= 0);
    need(
      i.start.length === S &&
        row1(i.start) &&
        i.trans.length === S &&
        i.trans.every((r) => r.length === S && row1(r)) &&
        i.emit.length === S &&
        i.emit.every((r) => r.length === K && row1(r)),
      "start, each transition row and each emission row must be probabilities summing to 1",
    );
    const O = i.observations.map((o) => {
      const k = i.symbols.indexOf(o);
      need(k >= 0, `unknown symbol "${o}"`);
      return k;
    });
    need(O.length >= 1 && O.length <= 200, "1-200 observations");
    const T = O.length,
      V = [i.start.map((p, s) => p * i.emit[s][O[0]])],
      bp = [[]];
    for (let t = 1; t < T; t++) {
      V.push([]);
      bp.push([]);
      for (let s = 0; s < S; s++) {
        let best = 0,
          arg = 0;
        for (let q = 0; q < S; q++) {
          const v = V[t - 1][q] * i.trans[q][s];
          if (v > best) {
            best = v;
            arg = q;
          }
        }
        V[t][s] = best * i.emit[s][O[t]];
        bp[t][s] = arg;
      }
    }
    let last = V[T - 1].indexOf(Math.max(...V[T - 1]));
    const path = [last];
    for (let t = T - 1; t > 0; t--) {
      last = bp[t][last];
      path.unshift(last);
    }
    const A = [i.start.map((p, s) => p * i.emit[s][O[0]])];
    for (let t = 1; t < T; t++)
      A.push(
        Array.from(
          { length: S },
          (_, s) => A[t - 1].reduce((a, v, q) => a + v * i.trans[q][s], 0) * i.emit[s][O[t]],
        ),
      );
    const lik = A[T - 1].reduce((a, b) => a + b, 0),
      B = Array.from({ length: T }, () => Array(S).fill(1));
    for (let t = T - 2; t >= 0; t--)
      for (let s = 0; s < S; s++)
        B[t][s] = i.trans[s].reduce((a, p, q) => a + p * i.emit[q][O[t + 1]] * B[t + 1][q], 0);
    return {
      observations: i.observations,
      viterbiPath: path.map((s) => i.states[s]),
      viterbiProbability: +Math.max(...V[T - 1]).toPrecision(6),
      forwardLikelihood: +lik.toPrecision(6),
      pathShareOfLikelihoodPct: round((Math.max(...V[T - 1]) / lik) * 100, 2),
      posterior: A.map((a, t) =>
        Object.fromEntries(i.states.map((st, s) => [st, round((a[s] * B[t][s]) / lik, 4)])),
      ).map((p, t) => ({ step: t + 1, observed: i.observations[t], ...p })),
      pointwiseMostLikely: A.map(
        (a, t) =>
          i.states[
            a.map((v, s) => v * B[t][s]).reduce((bi, v, s, arr) => (v > arr[bi] ? s : bi), 0)
          ],
      ),
      note: "Viterbi gives the single best joint path; the forward-backward posterior can pick a different state at some step. For long sequences work in log-space to avoid underflow.",
    };
  },
});
