import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
// Functional-dependency theory: closure, candidate keys, normal-form diagnosis (2NF/3NF/BCNF), minimal cover, 3NF synthesis.
const parse = (fds, A) =>
  fds.map((s, k) => {
    const m = String(s).split("->");
    need(m.length === 2, `FD ${k + 1} "${s}" must look like A,B->C`);
    const l = m[0]
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
      r = m[1]
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    need(l.length && r.length, `FD ${k + 1} has an empty side`);
    for (const a of [...l, ...r]) need(A.includes(a), `FD ${k + 1} uses unknown attribute ${a}`);
    return { l, r };
  });
const closure = (X, F) => {
  const c = new Set(X);
  for (let ch = true; ch; ) {
    ch = false;
    for (const { l, r } of F)
      if (l.every((a) => c.has(a)) && !r.every((a) => c.has(a))) {
        r.forEach((a) => c.add(a));
        ch = true;
      }
  }
  return c;
};
const subsets = (A) => {
  const out = [[]];
  for (const a of A) out.push(...out.map((s) => [...s, a]));
  return out;
};
export default svc({
  id: "SDL-104",
  lab: "SDLAB",
  title: "Database normalisation analyser (functional dependencies)",
  summary:
    "From a relation and its functional dependencies computes attribute closures, all candidate keys, 2NF/3NF/BCNF violations with the offending FD, a minimal cover, and a lossless, dependency-preserving 3NF decomposition.",
  fields: [
    f("attributes", "json", [
      "StudentID",
      "Name",
      "CourseCode",
      "CourseTitle",
      "Lecturer",
      "Grade",
    ]),
    f("fds", "json", [
      "StudentID->Name",
      "CourseCode->CourseTitle,Lecturer",
      "StudentID,CourseCode->Grade",
    ]),
  ],
  run(i) {
    const A = i.attributes;
    need(Array.isArray(A) && A.length >= 2 && A.length <= 12, "attributes: 2-12 names");
    need(new Set(A).size === A.length, "duplicate attribute names");
    const F = parse(i.fds, A),
      all = new Set(A);
    const keys = [];
    for (const s of subsets(A).sort((a, b) => a.length - b.length)) {
      if (!s.length || keys.some((k) => k.every((x) => s.includes(x)))) continue;
      if (closure(s, F).size === all.size) keys.push(s);
    }
    const prime = new Set(keys.flat()),
      isSuper = (X) => closure(X, F).size === all.size,
      nonprime = A.filter((a) => !prime.has(a)),
      v2 = [],
      v3 = [],
      vb = [];
    for (const k of keys)
      for (const s of subsets(k)) {
        if (!s.length || s.length === k.length) continue;
        const dep = [...closure(s, F)].filter((a) => !s.includes(a) && !prime.has(a));
        if (dep.length)
          v2.push({ partialKeyPart: s.join(","), ofKey: k.join(","), determinesNonPrime: dep });
      }
    for (const { l, r } of F)
      for (const a of r) {
        if (l.includes(a)) continue;
        if (!isSuper(l)) {
          vb.push({ fd: `${l.join(",")}->${a}`, reason: "determinant is not a superkey" });
          if (!prime.has(a))
            v3.push({
              fd: `${l.join(",")}->${a}`,
              reason:
                "non-prime attribute depends on a non-superkey (transitive/partial dependency)",
            });
        }
      }
    let G = F.flatMap(({ l, r }) => r.map((a) => ({ l: [...l], r: [a] })));
    for (const g of G)
      for (const a of [...g.l])
        if (
          g.l.length > 1 &&
          closure(
            g.l.filter((x) => x !== a),
            G,
          ).has(g.r[0])
        )
          g.l = g.l.filter((x) => x !== a);
    G = G.filter(
      (g, k) =>
        !closure(
          g.l,
          G.filter((_, j) => j !== k),
        ).has(g.r[0]),
    );
    const seen = new Set();
    G = G.filter((g) => {
      const key = g.l.join() + ">" + g.r[0];
      return seen.has(key) ? false : seen.add(key);
    });
    const groups = {};
    for (const g of G)
      (groups[g.l.join(",")] ||= { l: g.l, attrs: new Set(g.l) }).attrs.add(g.r[0]);
    let rels = Object.values(groups).map((x) => [...x.attrs]);
    rels = rels.filter(
      (r, k) =>
        !rels.some(
          (o, j) => j !== k && r.every((a) => o.includes(a)) && (o.length > r.length || j < k),
        ),
    );
    if (!rels.some((r) => keys.some((k) => k.every((a) => r.includes(a))))) rels.push([...keys[0]]);
    const covered = new Set(rels.flat());
    A.filter((a) => !covered.has(a)).length && rels.push(A.filter((a) => !covered.has(a)));
    const nf = v2.length ? "1NF" : v3.length ? "2NF" : vb.length ? "3NF" : "BCNF";
    return {
      candidateKeys: keys.map((k) => k.join(", ")),
      primeAttributes: [...prime],
      nonPrimeAttributes: nonprime,
      highestNormalForm: nf,
      violations: {
        "2NF_partialDependencies": v2,
        "3NF_transitiveDependencies": v3,
        BCNF_nonSuperkeyDeterminants: vb,
      },
      minimalCover: G.map((g) => `${g.l.join(",")} -> ${g.r[0]}`),
      decomposition3NF: rels.map((r, k) => ({
        relation: `R${k + 1}(${r.join(", ")})`,
        keyCandidates: keys.filter((kk) => kk.every((a) => r.includes(a))).map((x) => x.join(",")),
      })),
      guarantees:
        "The synthesis algorithm yields a lossless-join, dependency-preserving 3NF decomposition (BCNF is not always dependency-preserving).",
    };
  },
});
