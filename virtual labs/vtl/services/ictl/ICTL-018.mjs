import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, VErr } from "../../core/util.mjs";
const tok = (s) => {
  const t = [],
    re =
      /\s*(?:(\d+\.?\d*)|([A-Z]+\d+:[A-Z]+\d+)|([A-Z]+\d+)|([A-Z][A-Z0-9.]*)(?=\()|"([^"]*)"|(<=|>=|<>|[-+*/^(),<>=]))/gy;
  let m;
  while (re.lastIndex < s.length && (m = re.exec(s)))
    t.push(
      m[1]
        ? { n: +m[1] }
        : m[2]
          ? { rg: m[2] }
          : m[3]
            ? { ref: m[3] }
            : m[4]
              ? { fn: m[4] }
              : m[5] !== undefined
                ? { s: m[5] }
                : { op: m[6] },
    );
  if (re.lastIndex < s.replace(/\s+$/, "").length)
    throw new VErr(`#NAME? bad token near "${s.slice(re.lastIndex, re.lastIndex + 8)}"`);
  return t;
};
const col = (c) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0),
  cname = (n) => {
    let s = "";
    for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  };
export default svc({
  id: "ICTL-018",
  lab: "ICTL",
  title: "Spreadsheet formula engine & checker",
  summary:
    "Evaluates student cell formulas (SUM, AVERAGE, MIN, MAX, COUNT, IF, ROUND, ABS, operators, ranges) with dependency order, circular-reference and #DIV/0! detection; checks cells against expected values.",
  fields: [
    f("cells", "json", {
      A1: 10,
      A2: 20,
      A3: 30,
      B1: "=SUM(A1:A3)",
      B2: "=AVERAGE(A1:A3)",
      B3: '=IF(B1>50,"High","Low")',
      B4: "=B1/(A1-10)",
      C1: "=C2+1",
      C2: "=C1+1",
      B5: "=ROUND(B2*1.16,1)",
    }),
    f("expected", "json", { B1: 60, B2: 20, B5: 23.2 }),
  ],
  run(i) {
    const memo = {},
      stack = [];
    const val = (ref) => {
      if (memo[ref] !== undefined) return memo[ref];
      const raw = i.cells[ref];
      if (raw === undefined || raw === null || raw === "") return 0;
      if (typeof raw !== "string" || raw[0] !== "=") return (memo[ref] = raw);
      if (stack.includes(ref)) throw new VErr("#CIRC!");
      stack.push(ref);
      try {
        const T = tok(raw.slice(1));
        let p = 0;
        const peek = () => T[p],
          eat = () => T[p++];
        const expectOp = (o) => {
          if (eat()?.op !== o) throw new VErr("#SYNTAX!");
        };
        const range = (r) => {
          const [a, b] = r.split(":"),
            [, ca, ra] = a.match(/([A-Z]+)(\d+)/),
            [, cb, rb] = b.match(/([A-Z]+)(\d+)/),
            out = [];
          for (let c = col(ca); c <= col(cb); c++)
            for (let r2 = +ra; r2 <= +rb; r2++) out.push(val(cname(c) + r2));
          return out;
        };
        const prim = () => {
          const t = eat();
          if (!t) throw new VErr("#SYNTAX!");
          if (t.n !== undefined) return t.n;
          if (t.s !== undefined) return t.s;
          if (t.ref) return val(t.ref);
          if (t.rg) return range(t.rg);
          if (t.op === "(") {
            const v = cmp();
            expectOp(")");
            return v;
          }
          if (t.op === "-") return -num(prim());
          if (t.fn) {
            expectOp("(");
            const args = [];
            if (peek()?.op !== ")")
              do {
                args.push(cmp());
              } while (peek()?.op === "," && eat());
            expectOp(")");
            return call(t.fn, args);
          }
          throw new VErr("#SYNTAX!");
        };
        const num = (v) => {
            if (typeof v === "string" && v.startsWith("#")) throw new VErr(v);
            if (typeof v !== "number") {
              if (v === "" || v === undefined) return 0;
              throw new VErr("#VALUE!");
            }
            return v;
          },
          flat = (a) => a.flat(),
          nums = (a) => flat(a).filter((x) => typeof x === "number");
        const call = (fn, a) =>
          (
            ({
              SUM: () => sum(nums(a)),
              AVERAGE: () => {
                const n = nums(a);
                if (!n.length) throw new VErr("#DIV/0!");
                return mean(n);
              },
              MIN: () => Math.min(...nums(a)),
              MAX: () => Math.max(...nums(a)),
              COUNT: () => nums(a).length,
              ABS: () => Math.abs(num(a[0])),
              ROUND: () => round(num(a[0]), a[1] ?? 0),
              IF: () => (a[0] ? a[1] : (a[2] ?? false)),
            })[fn] ||
            (() => {
              throw new VErr("#NAME?");
            })
          )();
        const pow = () => {
            let v = prim();
            while (peek()?.op === "^") {
              eat();
              v = num(v) ** num(prim());
            }
            return v;
          },
          mul = () => {
            let v = pow();
            while (["*", "/"].includes(peek()?.op)) {
              const o = eat().op,
                r = num(pow());
              if (o === "/" && r === 0) throw new VErr("#DIV/0!");
              v = o === "*" ? num(v) * r : num(v) / r;
            }
            return v;
          },
          add = () => {
            let v = mul();
            while (["+", "-"].includes(peek()?.op)) {
              const o = eat().op,
                r = mul();
              v = o === "+" ? num(v) + num(r) : num(v) - num(r);
            }
            return v;
          };
        const cmp = () => {
          let v = add();
          while (["<", ">", "=", "<=", ">=", "<>"].includes(peek()?.op)) {
            const o = eat().op,
              r = add();
            v = { "<": v < r, ">": v > r, "=": v === r, "<=": v <= r, ">=": v >= r, "<>": v !== r }[
              o
            ];
          }
          return v;
        };
        const v = cmp();
        if (p < T.length) throw new VErr("#SYNTAX!");
        return (memo[ref] = v);
      } catch (e) {
        if (e.message.startsWith("#CIRC") && stack.length > 1) throw e;
        return (memo[ref] = e.message.split(" ")[0]);
      } finally {
        stack.pop();
      }
    };
    const values = {};
    for (const k of Object.keys(i.cells)) {
      try {
        values[k] = val(k);
      } catch (e) {
        values[k] = e.message.split(" ")[0];
      }
    }
    const chk = Object.entries(i.expected || {}).map(([c, e]) => ({
      cell: c,
      expected: e,
      actual: values[c],
      pass: typeof e === "number" ? Math.abs(values[c] - e) < 1e-9 : values[c] === e,
    }));
    return {
      values,
      errors: Object.entries(values)
        .filter(([, v]) => typeof v === "string" && v.startsWith("#"))
        .map(([c, v]) => ({ cell: c, error: v, formula: i.cells[c] })),
      check: chk,
      allExpectedPass: chk.every((c) => c.pass),
    };
  },
});
