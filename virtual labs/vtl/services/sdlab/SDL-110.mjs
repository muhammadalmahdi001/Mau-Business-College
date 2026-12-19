import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
// DFA/NFA(ε) simulation with traces, determinism check, subset construction and dead/unreachable state report.
export default svc({
  id: "SDL-110",
  lab: "SDLAB",
  title: "Finite automaton simulator (DFA / NFA-ε) with subset construction",
  summary:
    "Runs test strings through an automaton showing the set of active states per symbol, decides acceptance, checks determinism/completeness, converts an NFA to a DFA by subset construction and finds unreachable and dead states.",
  fields: [
    f("automaton", "json", {
      start: "q0",
      accept: ["q2"],
      delta: { q0: { a: ["q0", "q1"], b: ["q0"] }, q1: { b: ["q2"] }, q2: {} },
    }),
    f("alphabet", "json", ["a", "b"]),
    f("inputs", "json", ["ab", "aab", "ba", "abb", "", "bbb"]),
  ],
  run(i) {
    const M = i.automaton,
      E = "ε";
    need(M.start && M.delta && M.delta[M.start], "automaton needs start and delta[start]");
    const states = Object.keys(M.delta);
    for (const [q, t] of Object.entries(M.delta))
      for (const [s, tg] of Object.entries(t)) {
        need(s === E || i.alphabet.includes(s), `state ${q}: symbol "${s}" not in alphabet`);
        need(
          Array.isArray(tg) && tg.every((x) => states.includes(x)),
          `state ${q} on ${s}: targets must be existing states`,
        );
      }
    const ecl = (S) => {
        const o = new Set(S),
          st = [...S];
        while (st.length) {
          const q = st.pop();
          for (const t of M.delta[q][E] || [])
            if (!o.has(t)) {
              o.add(t);
              st.push(t);
            }
        }
        return o;
      },
      mv = (S, a) => ecl([...S].flatMap((q) => M.delta[q][a] || []));
    const accepts = (S) => [...S].some((q) => M.accept.includes(q)),
      runs = i.inputs.map((w) => {
        let S = ecl([M.start]);
        const trace = [[...S].sort()];
        for (const ch of String(w)) {
          need(
            i.alphabet.includes(ch),
            `input "${w}" contains symbol "${ch}" outside the alphabet`,
          );
          S = mv(S, ch);
          trace.push([...S].sort());
        }
        return { input: w, accepted: accepts(S), activeStatesAfterEachSymbol: trace };
      });
    const nondeterministic = states.some(
        (q) =>
          (M.delta[q][E] || []).length ||
          Object.entries(M.delta[q]).some(([s, t]) => s !== E && t.length > 1),
      ),
      incomplete = states.filter((q) => i.alphabet.some((a) => !(M.delta[q][a] || []).length));
    const key = (S) => "{" + [...S].sort().join(",") + "}",
      start = ecl([M.start]),
      dfa = {},
      q = [start],
      seen = new Set([key(start)]);
    while (q.length && Object.keys(dfa).length < 200) {
      const S = q.shift();
      dfa[key(S)] = { accepting: accepts(S), on: {} };
      for (const a of i.alphabet) {
        const T = mv(S, a);
        dfa[key(S)].on[a] = key(T);
        if (!seen.has(key(T))) {
          seen.add(key(T));
          q.push(T);
        }
      }
    }
    const reach = new Set([M.start]);
    for (const st = [M.start]; st.length; ) {
      const u = st.pop();
      for (const tg of Object.values(M.delta[u]))
        for (const v of tg)
          if (!reach.has(v)) {
            reach.add(v);
            st.push(v);
          }
    }
    const canAccept = new Set(M.accept);
    for (let ch = true; ch; ) {
      ch = false;
      for (const u of states)
        if (
          !canAccept.has(u) &&
          Object.values(M.delta[u]).some((tg) => tg.some((v) => canAccept.has(v)))
        ) {
          canAccept.add(u);
          ch = true;
        }
    }
    return {
      type: nondeterministic ? "NFA" : incomplete.length ? "partial DFA" : "complete DFA",
      results: runs,
      dfaStateCount: Object.keys(dfa).length,
      nfaStateCount: states.length,
      subsetConstructionDFA: dfa,
      unreachableStates: states.filter((s) => !reach.has(s)),
      deadStates: states.filter((s) => !canAccept.has(s)),
      missingTransitionsFrom: incomplete,
    };
  },
});
