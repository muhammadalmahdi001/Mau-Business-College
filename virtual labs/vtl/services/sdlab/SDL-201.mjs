import { svc, f } from "../../core/define.mjs";
import { need, VErr } from "../../core/util.mjs";
const FN = {
  sqrt: [1, Math.sqrt],
  abs: [1, Math.abs],
  sin: [1, Math.sin],
  cos: [1, Math.cos],
  ln: [1, Math.log],
  log10: [1, Math.log10],
  min: [2, Math.min],
  max: [2, Math.max],
  pow: [2, Math.pow],
};
const OPS = {
  "+": [1, "L", (a, b) => a + b],
  "-": [1, "L", (a, b) => a - b],
  "*": [2, "L", (a, b) => a * b],
  "/": [
    2,
    "L",
    (a, b) => {
      if (b === 0) throw new VErr("division by zero");
      return a / b;
    },
  ],
  "%": [2, "L", (a, b) => a % b],
  "^": [4, "R", (a, b) => a ** b],
};
const lex = (s) => {
  const t = [];
  const re = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|([A-Za-z_]\w*)|(.))/gy;
  let m;
  while (re.lastIndex < s.length && (m = re.exec(s))) {
    if (m[1] !== undefined) t.push({ k: "num", v: +m[1], pos: m.index });
    else if (m[2]) t.push({ k: "id", v: m[2], pos: m.index });
    else if (m[3]) {
      need(
        "+-*/%^(),".includes(m[3]),
        `Unexpected character "${m[3]}" at position ${m.index + (m[0].length - 1)}`,
      );
      t.push({ k: m[3], pos: m.index + m[0].length - 1 });
    }
  }
  return t;
};
export default svc({
  id: "SDL-201",
  lab: "SDLAB",
  title: "Expression parser: tokens, precedence-climbing AST, RPN, constant folding & evaluation",
  summary:
    "Tokenises an arithmetic expression, parses it with precedence climbing (right-associative ^, unary minus, functions with arity checks), prints the AST and reverse-Polish form, folds constants, evaluates with supplied variables and reports syntax errors with exact positions.",
  fields: [
    f("expression", "text", "-2 ^ 2 + max(x, 3) * (4 - 1) / sqrt(16)"),
    f("vars", "json", { x: 5 }),
  ],
  run(i) {
    const T = lex(i.expression);
    need(T.length, "empty expression");
    let p = 0;
    const peek = () => T[p],
      eat = (k) => {
        const t = T[p];
        need(t && t.k === k, `Expected "${k}" at position ${t ? t.pos : i.expression.length}`);
        p++;
        return t;
      };
    const prim = () => {
      const t = peek();
      need(t, "Unexpected end of expression");
      if (t.k === "num") {
        p++;
        return { n: "num", v: t.v };
      }
      if (t.k === "id") {
        p++;
        if (peek()?.k === "(") {
          p++;
          const a = [];
          if (peek()?.k !== ")") {
            a.push(expr(0));
            while (peek()?.k === ",") {
              p++;
              a.push(expr(0));
            }
          }
          eat(")");
          need(FN[t.v], `Unknown function "${t.v}" at position ${t.pos}`);
          need(
            FN[t.v][0] === a.length,
            `${t.v}() takes ${FN[t.v][0]} argument(s), got ${a.length}`,
          );
          return { n: "call", f: t.v, a };
        }
        return { n: "var", v: t.v };
      }
      if (t.k === "(") {
        p++;
        const e = expr(0);
        eat(")");
        return e;
      }
      if (t.k === "-") {
        p++;
        return { n: "neg", a: expr(3) };
      }
      throw new VErr(`Unexpected "${t.k}" at position ${t.pos}`);
    };
    const expr = (min) => {
      let l = prim();
      for (;;) {
        const t = peek();
        if (!t || !OPS[t.k] || OPS[t.k][0] < min) break;
        const [pr, as] = OPS[t.k];
        p++;
        l = { n: "bin", op: t.k, l, r: expr(as === "L" ? pr + 1 : pr) };
      }
      return l;
    };
    const ast = expr(0);
    need(
      p === T.length,
      p < T.length
        ? `Unexpected "${T[p].k === "num" ? T[p].v : T[p].k}" at position ${T[p].pos}`
        : "",
    );
    const rpn = (a) =>
      a.n === "num"
        ? [String(a.v)]
        : a.n === "var"
          ? [a.v]
          : a.n === "neg"
            ? [...rpn(a.a), "neg"]
            : a.n === "bin"
              ? [...rpn(a.l), ...rpn(a.r), a.op]
              : [...a.a.flatMap(rpn), `${a.f}/${a.a.length}`];
    const ev = (a) => {
      if (a.n === "num") return a.v;
      if (a.n === "var") {
        need(a.v in i.vars, `Undefined variable "${a.v}"`);
        return +i.vars[a.v];
      }
      if (a.n === "neg") return -ev(a.a);
      if (a.n === "bin") return OPS[a.op][2](ev(a.l), ev(a.r));
      return FN[a.f][1](...a.a.map(ev));
    };
    const fold = (a) => {
      if (a.n === "bin") {
        const l = fold(a.l),
          r = fold(a.r);
        return l.n === "num" && r.n === "num"
          ? { n: "num", v: OPS[a.op][2](l.v, r.v) }
          : { ...a, l, r };
      }
      if (a.n === "neg") {
        const x = fold(a.a);
        return x.n === "num" ? { n: "num", v: -x.v } : { n: "neg", a: x };
      }
      if (a.n === "call") {
        const x = a.a.map(fold);
        return x.every((y) => y.n === "num")
          ? { n: "num", v: FN[a.f][1](...x.map((y) => y.v)) }
          : { ...a, a: x };
      }
      return a;
    };
    const show = (a) =>
        a.n === "num"
          ? String(a.v)
          : a.n === "var"
            ? a.v
            : a.n === "neg"
              ? `(-${show(a.a)})`
              : a.n === "bin"
                ? `(${show(a.l)} ${a.op} ${show(a.r)})`
                : `${a.f}(${a.a.map(show).join(", ")})`,
      nodes = (a) =>
        1 +
        (a.l
          ? nodes(a.l) + nodes(a.r)
          : a.a
            ? Array.isArray(a.a)
              ? a.a.reduce((s, x) => s + nodes(x), 0)
              : nodes(a.a)
            : 0);
    return {
      tokens: T.map((t) => (t.k === "num" ? `num(${t.v})` : t.k === "id" ? `id(${t.v})` : t.k)),
      parenthesised: show(ast),
      ast,
      rpn: rpn(ast).join(" "),
      nodeCount: nodes(ast),
      folded: show(fold(ast)),
      value: ev(ast),
      precedenceNote: "Unary minus binds looser than ^, so -2^2 = -(2^2) = -4, as in mathematics.",
    };
  },
});
