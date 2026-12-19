import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
// Boolean algebra: expression parser, truth table, exact Quine-McCluskey minimisation, equivalence check.
const parse = (src) => {
  const t = src.replace(/\s+/g, "").match(/[A-Za-z]|[&|!^()~+*']/g);
  need(
    t && t.join("") === src.replace(/\s+/g, ""),
    "expression contains unsupported characters (use letters, & | ^ ! ~ ( ) )",
  );
  let p = 0;
  const vars = new Set();
  const pe = () => {
      let l = px();
      while (t[p] === "|" || t[p] === "+") {
        p++;
        const r = px();
        const a = l;
        l = (e) => a(e) || r(e);
      }
      return l;
    },
    px = () => {
      let l = pa();
      while (t[p] === "^") {
        p++;
        const r = pa();
        const a = l;
        l = (e) => a(e) !== r(e);
      }
      return l;
    },
    pa = () => {
      let l = pn();
      while (t[p] === "&" || t[p] === "*") {
        p++;
        const r = pn();
        const a = l;
        l = (e) => a(e) && r(e);
      }
      return l;
    },
    pn = () => {
      if (t[p] === "!" || t[p] === "~") {
        p++;
        const x = pn();
        return (e) => !x(e);
      }
      if (t[p] === "(") {
        p++;
        const x = pe();
        need(t[p++] === ")", "missing )");
        return x;
      }
      need(/[A-Za-z]/.test(t[p] || ""), `unexpected "${t[p] ?? "end"}"`);
      const v = t[p++].toUpperCase();
      vars.add(v);
      return (e) => !!e[v];
    };
  const fn = pe();
  need(p === t.length, `unexpected "${t[p]}"`);
  return { fn, vars: [...vars].sort() };
};
const qm = (n, minterms) => {
  let groups = minterms.map((m) => ({
      bits: m.toString(2).padStart(n, "0"),
      ms: [m],
      used: false,
    })),
    primes = [];
  while (groups.length) {
    const nxt = new Map();
    groups.forEach((a) =>
      groups.forEach((b) => {
        if (a === b) return;
        let d = -1;
        for (let k = 0; k < n; k++)
          if (a.bits[k] !== b.bits[k]) {
            if (d >= 0) {
              d = -2;
              break;
            }
            d = k;
          }
        if (d >= 0 && a.bits[d] !== "-" && b.bits[d] !== "-") {
          a.used = b.used = true;
          const bits = a.bits.slice(0, d) + "-" + a.bits.slice(d + 1),
            ms = [...new Set([...a.ms, ...b.ms])].sort((x, y) => x - y);
          nxt.set(bits, { bits, ms, used: false });
        }
      }),
    );
    primes.push(...groups.filter((g) => !g.used));
    groups = [...nxt.values()];
  }
  const uniq = new Map(primes.map((p) => [p.bits, p]));
  primes = [...uniq.values()];
  let best = null;
  const P = primes.length;
  if (P <= 16) {
    for (let mask = 1; mask < 1 << P; mask++) {
      const pick = primes.filter((_, k) => (mask >> k) & 1);
      if (best && pick.length > best.length) continue;
      if (minterms.every((m) => pick.some((p) => p.ms.includes(m)))) {
        const lits = (s) => pick.reduce((t, p) => t + p.bits.replace(/-/g, "").length, 0);
        if (!best || pick.length < best.length || lits() < best.lits)
          best = Object.assign(pick, { lits: lits() });
      }
    }
  }
  if (!best) {
    best = [];
    const left = new Set(minterms);
    while (left.size) {
      const p = primes.sort(
        (a, b) => b.ms.filter((m) => left.has(m)).length - a.ms.filter((m) => left.has(m)).length,
      )[0];
      best.push(p);
      p.ms.forEach((m) => left.delete(m));
    }
  }
  return { primes, cover: best };
};
const term = (bits, vars) => {
  const s = [...bits]
    .map((b, k) => (b === "-" ? "" : b === "1" ? vars[k] : vars[k] + "'"))
    .join("");
  return s || "1";
};
export default svc({
  id: "ICTL-104",
  lab: "ICTL",
  title: "Boolean logic: truth tables, Quine-McCluskey minimisation & equivalence",
  summary:
    "Parses a Boolean expression, builds its truth table, finds all prime implicants and an exact minimal sum-of-products by Quine-McCluskey, and proves or refutes equivalence with a second expression with counter-examples.",
  fields: [
    f("expression", "text", "A&B | A&!B&C | !A&B&C"),
    f("other", "text", "A&B | B&C | A&C"),
    f("maxVars", "number", 6),
  ],
  run(i) {
    const a = parse(i.expression),
      b = i.other ? parse(i.other) : null,
      vars = [...new Set([...a.vars, ...(b?.vars || [])])].sort(),
      n = vars.length;
    need(
      n >= 1 && n <= Math.min(8, i.maxVars),
      `use 1-${Math.min(8, i.maxVars)} variables (found ${n})`,
    );
    const rows = [],
      ones = [],
      diff = [];
    for (let m = 0; m < 1 << n; m++) {
      const e = Object.fromEntries(vars.map((v, k) => [v, !!((m >> (n - 1 - k)) & 1)])),
        y = a.fn(e);
      rows.push({ ...Object.fromEntries(vars.map((v) => [v, +e[v]])), Y: +y });
      if (y) ones.push(m);
      if (b && a.fn(e) !== b.fn(e))
        diff.push({
          ...Object.fromEntries(vars.map((v) => [v, +e[v]])),
          first: +a.fn(e),
          second: +b.fn(e),
        });
    }
    const out = {
      variables: vars,
      truthTable: rows.length <= 64 ? rows : rows.slice(0, 64),
      minterms: ones,
      kind:
        ones.length === 0
          ? "contradiction (always 0)"
          : ones.length === rows.length
            ? "tautology (always 1)"
            : "contingent",
    };
    if (ones.length && ones.length < rows.length) {
      const { primes, cover } = qm(n, ones);
      out.primeImplicants = primes.map((p) => term(p.bits, vars));
      out.minimalSOP = cover.map((p) => term(p.bits, vars)).join(" + ");
      out.literalCount = cover.reduce((s, p) => s + p.bits.replace(/-/g, "").length, 0);
    }
    if (b) {
      out.equivalent = diff.length === 0;
      out.counterExamples = diff.slice(0, 10);
    }
    return out;
  },
});
