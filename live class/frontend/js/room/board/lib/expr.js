// A small, safe maths expression language for the graph tool: no eval, no access to anything but numbers and a fixed set of functions.
// Supports + - * / ^ ( ), implicit multiplication (2x, 3(x+1), x sin x is NOT allowed: write x*sin(x)), constants pi and e,
// functions sin cos tan asin acos atan sinh cosh tanh sqrt cbrt abs ln log (base 10) exp floor ceil round sign, and the variable x.
const FUN = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
};
const CONST = { pi: Math.PI, e: Math.E };
export class ExprError extends Error {}

function tokenize(src) {
  const out = [];
  const s = String(src)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/√/g, 'sqrt')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .toLowerCase();
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) i++;
    else if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/.exec(s.slice(i));
      if (!m) throw new ExprError('Bad number near "' + s.slice(i, i + 5) + '"');
      out.push({ t: 'n', v: Number(m[0]) });
      i += m[0].length;
    } else if (/[a-z]/.test(ch)) {
      const m = /^[a-z]+/.exec(s.slice(i))[0];
      out.push({ t: 'id', v: m });
      i += m.length;
    } else if ('+-*/^(),'.includes(ch)) {
      out.push({ t: ch });
      i++;
    } else throw new ExprError('Unexpected "' + ch + '"');
  }
  return out;
}
// Recursive-descent parser building a tree: {n}, {x}, {op,a,b}, {neg}, {f,arg}
export function parse(src) {
  const tk = tokenize(src);
  let p = 0;
  const peek = () => tk[p],
    eat = t => {
      if (tk[p]?.t === t) return tk[p++];
      throw new ExprError(`Expected "${t}"`);
    };
  const startsAtom = t =>
    t && (t.t === 'n' || t.t === '(' || (t.t === 'id' && (t.v === 'x' || t.v in CONST || t.v in FUN)));
  const expr = () => {
    let a = term();
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = tk[p++].t;
      a = { op, a, b: term() };
    }
    return a;
  };
  const term = () => {
    let a = unary();
    for (;;) {
      const t = peek();
      if (t && (t.t === '*' || t.t === '/')) {
        p++;
        a = { op: t.t, a, b: unary() };
      } else if (t && startsAtom(t) && !(t.t === 'id' && t.v in FUN && false))
        a = { op: '*', a, b: power() }; // implicit multiplication: 2x, 3(x+1), 2sin(x)
      else return a;
    }
  };
  const unary = () => {
    if (peek()?.t === '-') {
      p++;
      return { neg: unary() };
    }
    if (peek()?.t === '+') {
      p++;
      return unary();
    }
    return power();
  };
  const power = () => {
    const base = atom();
    if (peek()?.t === '^') {
      p++;
      const ex = peek()?.t === '-' ? (p++, { neg: powOperand() }) : powOperand();
      return { op: '^', a: base, b: ex };
    }
    return base;
  };
  const powOperand = () => power(); // right associative: 2^3^2 = 2^(3^2)
  const atom = () => {
    const t = tk[p];
    if (!t) throw new ExprError('The expression ends too early');
    if (t.t === 'n') {
      p++;
      return { n: t.v };
    }
    if (t.t === '(') {
      p++;
      const e = expr();
      eat(')');
      return e;
    }
    if (t.t === 'id') {
      p++;
      if (t.v === 'x') return { x: 1 };
      if (t.v in CONST) return { n: CONST[t.v] };
      if (t.v in FUN) {
        if (peek()?.t === '(') {
          p++;
          const a = expr();
          eat(')');
          return { f: t.v, arg: a };
        }
        return { f: t.v, arg: unary() }; // sin x, sqrt 2
      }
      throw new ExprError(`Unknown name "${t.v}" (use x, pi, e or a function like sin, sqrt, ln)`);
    }
    throw new ExprError(`Unexpected "${t.t}"`);
  };
  const tree = expr();
  if (p < tk.length)
    throw new ExprError(`Unexpected "${tk[p].t === 'id' ? tk[p].v : tk[p].t === 'n' ? tk[p].v : tk[p].t}"`);
  return tree;
}
const run = (t, x) => {
  if ('n' in t) return t.n;
  if ('x' in t) return x;
  if ('neg' in t) return -run(t.neg, x);
  if ('f' in t) return FUN[t.f](run(t.arg, x));
  const a = run(t.a, x),
    b = run(t.b, x);
  switch (t.op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return a / b;
    default:
      return a < 0 && !Number.isInteger(b) ? NaN : Math.pow(a, b);
  }
};
// "y = 2x + 1" and "f(x) = x^2" are accepted; returns a function of x or throws ExprError.
export function compile(src) {
  let s = String(src).trim();
  if (!s) throw new ExprError('Type a formula such as x^2 - 4');
  if (s.length > 160) throw new ExprError('The formula is too long');
  s = s.replace(/^\s*(y|f\s*\(\s*x\s*\))\s*=\s*/i, '');
  const tree = parse(s);
  return x => run(tree, x);
}
export function sample(fn, xmin, xmax, n = 400, ymin = -Infinity, ymax = Infinity) {
  // runs of connected points; a jump or an undefined value breaks the line (asymptotes such as tan x or 1/x)
  const runs = [];
  let cur = [],
    prevY = null;
  for (let i = 0; i <= n; i++) {
    const x = xmin + ((xmax - xmin) * i) / n;
    const y = fn(x);
    const bad = !Number.isFinite(y) || y < ymin - (ymax - ymin) * 4 || y > ymax + (ymax - ymin) * 4;
    const jump = prevY !== null && Number.isFinite(y) && Math.abs(y - prevY) > (ymax - ymin) * 1.5;
    if (bad || jump) {
      if (cur.length > 1) runs.push(cur);
      cur = bad ? [] : [[x, y]];
    } else cur.push([x, y]);
    prevY = bad ? null : y;
  }
  if (cur.length > 1) runs.push(cur);
  return runs;
}
// Roots (sign changes refined by bisection) in an interval.
export function roots(fn, xmin, xmax, n = 800) {
  const out = [];
  let px = xmin,
    py = fn(px);
  for (let i = 1; i <= n; i++) {
    const x = xmin + ((xmax - xmin) * i) / n,
      y = fn(x);
    if (Number.isFinite(py) && Number.isFinite(y)) {
      if (py === 0) out.push(px);
      else if (py * y < 0) {
        let a = px,
          b = x;
        for (let k = 0; k < 50; k++) {
          const m = (a + b) / 2;
          if (fn(a) * fn(m) <= 0) b = m;
          else a = m;
        }
        const r = (a + b) / 2;
        if (Math.abs(fn(r)) < 1e-6 * Math.max(1, Math.abs(py), Math.abs(y)) * 1e3) out.push(r);
      }
    }
    px = x;
    py = y;
  }
  return out.filter((r, i) => i === 0 || Math.abs(r - out[i - 1]) > (xmax - xmin) * 1e-6);
}
// Where two curves cross.
export const intersections = (f, g, xmin, xmax) => roots(x => f(x) - g(x), xmin, xmax).map(x => [x, f(x)]);
// A local minimum or maximum by golden-section search around the lowest/highest sample.
export function extremum(fn, xmin, xmax, kind = 'min') {
  const sgn = kind === 'min' ? 1 : -1;
  let best = xmin,
    bv = Infinity;
  for (let i = 0; i <= 400; i++) {
    const x = xmin + ((xmax - xmin) * i) / 400,
      v = sgn * fn(x);
    if (Number.isFinite(v) && v < bv) {
      bv = v;
      best = x;
    }
  }
  const step = (xmax - xmin) / 400;
  let a = Math.max(xmin, best - step),
    b = Math.min(xmax, best + step);
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let k = 0; k < 60; k++) {
    const c = b - gr * (b - a),
      d = a + gr * (b - a);
    if (sgn * fn(c) < sgn * fn(d)) b = d;
    else a = c;
  }
  const x = (a + b) / 2;
  return [x, fn(x)];
}
// A step size for axis labels that gives 4 to 10 ticks.
export function niceStep(span, target = 8) {
  const raw = span / target,
    mag = 10 ** Math.floor(Math.log10(raw)),
    r = raw / mag;
  return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * mag;
}
