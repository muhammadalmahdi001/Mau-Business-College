// A small reverse-mode automatic differentiation engine on Float64Array tensors.
// Supports N-d broadcasting, batched matrix multiplication, fused softmax / cross-entropy / layer-norm,
// embeddings, concatenation and permutation. Gradients are verified against finite differences
// (see gradCheck) in the test-suite, so the layers and optimisers built on top can be trusted.
import { Rng } from "./rng.mjs";

let gradEnabled = true;

export function noGrad(fn) {
  const prev = gradEnabled;
  gradEnabled = false;
  try {
    return fn();
  } finally {
    gradEnabled = prev;
  }
}

export const isGradEnabled = () => gradEnabled;

const prod = (a) => {
  let p = 1;
  for (const x of a) p *= x;
  return p;
};
const sameShape = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

export class Tensor {
  constructor(data, shape, opts = {}) {
    this.data = data instanceof Float64Array ? data : Float64Array.from(data);
    this.shape = Array.from(shape);
    this.size = this.data.length;
    if (prod(this.shape) !== this.size)
      throw new Error(`Tensor shape [${this.shape}] does not match ${this.size} values`);
    this.requiresGrad = !!opts.requiresGrad;
    this.grad = null;
    this._parents = opts.parents || [];
    this._backward = opts.backward || null;
    this.op = opts.op || "leaf";
  }

  get ndim() {
    return this.shape.length;
  }

  item() {
    if (this.size !== 1) throw new Error("item() needs a single-element tensor");
    return this.data[0];
  }

  detach() {
    return new Tensor(this.data, this.shape);
  }
  clone() {
    return new Tensor(this.data.slice(), this.shape, { requiresGrad: this.requiresGrad });
  }
  zeroGrad() {
    this.grad = null;
  }

  toRows() {
    if (this.ndim !== 2) throw new Error("toRows() needs a 2-d tensor");
    const [n, m] = this.shape;
    return Array.from({ length: n }, (_, i) => this.data.slice(i * m, (i + 1) * m));
  }

  // Run back-propagation from this (scalar) tensor. Intermediate gradients are released unless retain is set.
  backward({ retain = false } = {}) {
    if (this.size !== 1) throw new Error("backward() needs a scalar tensor");
    if (!this.requiresGrad) throw new Error("This tensor does not require gradients");
    const order = [];
    const seen = new Set();
    const stack = [[this, 0]];
    seen.add(this);
    while (stack.length) {
      const frame = stack[stack.length - 1];
      const [node, i] = frame;
      if (i < node._parents.length) {
        frame[1]++;
        const p = node._parents[i];
        if (p.requiresGrad && !seen.has(p)) {
          seen.add(p);
          stack.push([p, 0]);
        }
      } else {
        order.push(node);
        stack.pop();
      }
    }
    this.grad = new Float64Array(1).fill(1);
    for (let i = order.length - 1; i >= 0; i--) {
      const t = order[i];
      if (t._backward && t.grad) t._backward(t.grad);
      if (!retain && t._parents.length) {
        t._backward = null;
        t._parents = [];
        t.grad = null;
      }
    }
  }

  // ---- operator sugar --------------------------------------------------------------------
  add(o) {
    return add(this, o);
  }
  sub(o) {
    return sub(this, o);
  }
  mul(o) {
    return mul(this, o);
  }
  div(o) {
    return div(this, o);
  }
  matmul(o) {
    return matmul(this, o);
  }
  neg() {
    return neg(this);
  }
  relu() {
    return relu(this);
  }
  tanh() {
    return tanh(this);
  }
  sigmoid() {
    return sigmoid(this);
  }
  exp() {
    return exp(this);
  }
  log() {
    return log(this);
  }
  sum(axis, keep) {
    return sum(this, axis, keep);
  }
  mean(axis, keep) {
    return mean(this, axis, keep);
  }
  reshape(...s) {
    return reshape(this, Array.isArray(s[0]) ? s[0] : s);
  }
  permute(...d) {
    return permute(this, Array.isArray(d[0]) ? d[0] : d);
  }
  softmax() {
    return softmax(this);
  }
}

// ---------------------------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------------------------
export const tensor = (data, shape, requiresGrad = false) =>
  new Tensor(data, shape || [data.length], { requiresGrad });

export function fromRows(rows, requiresGrad = false) {
  const n = rows.length;
  const m = n ? rows[0].length : 0;
  const d = new Float64Array(n * m);
  for (let i = 0; i < n; i++) d.set(rows[i], i * m);
  return new Tensor(d, [n, m], { requiresGrad });
}

export const scalar = (v) => new Tensor(Float64Array.of(v), [1]);
export const zerosT = (shape, requiresGrad = false) =>
  new Tensor(new Float64Array(prod(shape)), shape, { requiresGrad });
export const onesT = (shape, requiresGrad = false) =>
  new Tensor(new Float64Array(prod(shape)).fill(1), shape, { requiresGrad });

export function randn(shape, rng = new Rng("randn"), std = 1, requiresGrad = false) {
  const d = new Float64Array(prod(shape));
  for (let i = 0; i < d.length; i++) d[i] = rng.norm() * std;
  return new Tensor(d, shape, { requiresGrad });
}

export function uniformT(shape, lo, hi, rng = new Rng("uniform"), requiresGrad = false) {
  const d = new Float64Array(prod(shape));
  for (let i = 0; i < d.length; i++) d[i] = rng.uniform(lo, hi);
  return new Tensor(d, shape, { requiresGrad });
}

function make(data, shape, parents, backward, op) {
  const needs = gradEnabled && parents.some((p) => p.requiresGrad);
  return new Tensor(data, shape, needs ? { requiresGrad: true, parents, backward, op } : { op });
}

function acc(t, g) {
  if (!t.requiresGrad) return;
  if (!t.grad) t.grad = new Float64Array(t.size);
  const d = t.grad;
  for (let i = 0; i < d.length; i++) d[i] += g[i];
}

const ensureGrad = (t) => {
  if (!t.grad) t.grad = new Float64Array(t.size);
  return t.grad;
};

// ---------------------------------------------------------------------------------------------
// Broadcasting
// ---------------------------------------------------------------------------------------------
export function broadcastShape(a, b) {
  const n = Math.max(a.length, b.length);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const x = a[a.length - 1 - i] ?? 1;
    const y = b[b.length - 1 - i] ?? 1;
    if (x !== y && x !== 1 && y !== 1) throw new Error(`Cannot broadcast shapes [${a}] and [${b}]`);
    out[n - 1 - i] = Math.max(x, y);
  }
  return out;
}

function mapper(outShape, srcShape) {
  if (sameShape(outShape, srcShape)) return { kind: "id" };
  const stripped = srcShape.slice();
  while (stripped.length > 1 && stripped[0] === 1) stripped.shift();
  const suffix = outShape.slice(outShape.length - stripped.length);
  if (stripped.length <= outShape.length && sameShape(stripped, suffix))
    return { kind: "mod", n: prod(stripped) };
  const total = prod(outShape);
  const idx = new Int32Array(total);
  const nd = outShape.length;
  const srcStrides = new Array(nd).fill(0);
  let stride = 1;
  for (let d = nd - 1; d >= 0; d--) {
    const sd = srcShape[srcShape.length - nd + d] ?? 1;
    srcStrides[d] = sd === 1 ? 0 : stride;
    stride *= sd;
  }
  const counter = new Array(nd).fill(0);
  let cur = 0;
  for (let i = 0; i < total; i++) {
    idx[i] = cur;
    for (let d = nd - 1; d >= 0; d--) {
      counter[d]++;
      cur += srcStrides[d];
      if (counter[d] < outShape[d]) break;
      cur -= srcStrides[d] * outShape[d];
      counter[d] = 0;
    }
  }
  return { kind: "map", idx };
}

const at = (m, i) => (m.kind === "id" ? i : m.kind === "mod" ? i % m.n : m.idx[i]);

function binary(a, b, op, f, dfa, dfb) {
  a = asTensor(a);
  b = asTensor(b);
  const shape = broadcastShape(a.shape, b.shape);
  const n = prod(shape);
  const ma = mapper(shape, a.shape);
  const mb = mapper(shape, b.shape);
  const out = new Float64Array(n);
  const ad = a.data;
  const bd = b.data;
  for (let i = 0; i < n; i++) out[i] = f(ad[at(ma, i)], bd[at(mb, i)]);
  const res = make(out, shape, [a, b], null, op);
  if (res.requiresGrad) {
    res._backward = (g) => {
      if (a.requiresGrad) {
        const ga = ensureGrad(a);
        for (let i = 0; i < n; i++) {
          const ia = at(ma, i);
          ga[ia] += dfa(ad[ia], bd[at(mb, i)], out[i], g[i]);
        }
      }
      if (b.requiresGrad) {
        const gb = ensureGrad(b);
        for (let i = 0; i < n; i++) {
          const ib = at(mb, i);
          gb[ib] += dfb(ad[at(ma, i)], bd[ib], out[i], g[i]);
        }
      }
    };
  }
  return res;
}

export const asTensor = (x) => (x instanceof Tensor ? x : scalar(Number(x)));

export const add = (a, b) =>
  binary(
    a,
    b,
    "add",
    (x, y) => x + y,
    (x, y, o, g) => g,
    (x, y, o, g) => g,
  );
export const sub = (a, b) =>
  binary(
    a,
    b,
    "sub",
    (x, y) => x - y,
    (x, y, o, g) => g,
    (x, y, o, g) => -g,
  );
export const mul = (a, b) =>
  binary(
    a,
    b,
    "mul",
    (x, y) => x * y,
    (x, y, o, g) => g * y,
    (x, y, o, g) => g * x,
  );
export const div = (a, b) =>
  binary(
    a,
    b,
    "div",
    (x, y) => x / y,
    (x, y, o, g) => g / y,
    (x, y, o, g) => (-g * x) / (y * y),
  );
export const maximum = (a, b) =>
  binary(
    a,
    b,
    "maximum",
    (x, y) => (x > y ? x : y),
    (x, y, o, g) => (x >= y ? g : 0),
    (x, y, o, g) => (y > x ? g : 0),
  );

// ---------------------------------------------------------------------------------------------
// Element-wise unary functions
// ---------------------------------------------------------------------------------------------
function unary(a, op, f, df) {
  const n = a.size;
  const out = new Float64Array(n);
  const ad = a.data;
  for (let i = 0; i < n; i++) out[i] = f(ad[i]);
  const res = make(out, a.shape, [a], null, op);
  if (res.requiresGrad) {
    res._backward = (g) => {
      const ga = ensureGrad(a);
      for (let i = 0; i < n; i++) ga[i] += g[i] * df(ad[i], out[i]);
    };
  }
  return res;
}

export const neg = (a) =>
  unary(
    a,
    "neg",
    (x) => -x,
    () => -1,
  );
export const exp = (a) => unary(a, "exp", Math.exp, (x, y) => y);
export const log = (a) =>
  unary(
    a,
    "log",
    (x) => Math.log(Math.max(x, 1e-300)),
    (x) => 1 / Math.max(x, 1e-300),
  );
export const sqrt = (a) => unary(a, "sqrt", Math.sqrt, (x, y) => 0.5 / Math.max(y, 1e-150));
export const square = (a) =>
  unary(
    a,
    "square",
    (x) => x * x,
    (x) => 2 * x,
  );
export const abs = (a) => unary(a, "abs", Math.abs, (x) => (x > 0 ? 1 : x < 0 ? -1 : 0));
export const pow = (a, p) =>
  unary(
    a,
    "pow",
    (x) => x ** p,
    (x) => p * x ** (p - 1),
  );
export const relu = (a) =>
  unary(
    a,
    "relu",
    (x) => (x > 0 ? x : 0),
    (x) => (x > 0 ? 1 : 0),
  );
export const leakyRelu = (a, alpha = 0.01) =>
  unary(
    a,
    "leaky",
    (x) => (x > 0 ? x : alpha * x),
    (x) => (x > 0 ? 1 : alpha),
  );
export const elu = (a, alpha = 1) =>
  unary(
    a,
    "elu",
    (x) => (x > 0 ? x : alpha * (Math.exp(x) - 1)),
    (x, y) => (x > 0 ? 1 : y + alpha),
  );
export const tanh = (a) => unary(a, "tanh", Math.tanh, (x, y) => 1 - y * y);
export const sigmoid = (a) =>
  unary(
    a,
    "sigmoid",
    (x) => (x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x))),
    (x, y) => y * (1 - y),
  );
export const softplus = (a) =>
  unary(
    a,
    "softplus",
    (x) => (x > 30 ? x : Math.log1p(Math.exp(x))),
    (x) => (x > 30 ? 1 : 1 / (1 + Math.exp(-x))),
  );
export const silu = (a) =>
  unary(
    a,
    "silu",
    (x) => x / (1 + Math.exp(-x)),
    (x) => {
      const s = 1 / (1 + Math.exp(-x));
      return s * (1 + x * (1 - s));
    },
  );

const GELU_C = Math.sqrt(2 / Math.PI);
export const gelu = (a) =>
  unary(
    a,
    "gelu",
    (x) => 0.5 * x * (1 + Math.tanh(GELU_C * (x + 0.044715 * x * x * x))),
    (x) => {
      const u = GELU_C * (x + 0.044715 * x * x * x);
      const t = Math.tanh(u);
      return 0.5 * (1 + t) + 0.5 * x * (1 - t * t) * GELU_C * (1 + 3 * 0.044715 * x * x);
    },
  );

export const clamp = (a, lo, hi) =>
  unary(
    a,
    "clamp",
    (x) => (x < lo ? lo : x > hi ? hi : x),
    (x) => (x < lo || x > hi ? 0 : 1),
  );
export const scale = (a, s) =>
  unary(
    a,
    "scale",
    (x) => x * s,
    () => s,
  );
export const addScalar = (a, s) =>
  unary(
    a,
    "adds",
    (x) => x + s,
    () => 1,
  );

// ---------------------------------------------------------------------------------------------
// Reductions
// ---------------------------------------------------------------------------------------------
function axisSplit(shape, axis) {
  const outer = prod(shape.slice(0, axis));
  const n = shape[axis];
  const inner = prod(shape.slice(axis + 1));
  return { outer, n, inner };
}

export function sum(a, axis = null, keepdims = false) {
  if (axis === null || axis === undefined) {
    let s = 0;
    for (let i = 0; i < a.size; i++) s += a.data[i];
    const res = make(Float64Array.of(s), keepdims ? a.shape.map(() => 1) : [1], [a], null, "sum");
    if (res.requiresGrad)
      res._backward = (g) => {
        const ga = ensureGrad(a);
        for (let i = 0; i < a.size; i++) ga[i] += g[0];
      };
    return res;
  }
  if (axis < 0) axis += a.ndim;
  const { outer, n, inner } = axisSplit(a.shape, axis);
  const out = new Float64Array(outer * inner);
  for (let o = 0; o < outer; o++)
    for (let k = 0; k < n; k++) {
      const base = (o * n + k) * inner;
      for (let i = 0; i < inner; i++) out[o * inner + i] += a.data[base + i];
    }
  const shape = a.shape.slice();
  if (keepdims) shape[axis] = 1;
  else shape.splice(axis, 1);
  const res = make(out, shape.length ? shape : [1], [a], null, "sum");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const ga = ensureGrad(a);
      for (let o = 0; o < outer; o++)
        for (let k = 0; k < n; k++) {
          const base = (o * n + k) * inner;
          for (let i = 0; i < inner; i++) ga[base + i] += g[o * inner + i];
        }
    };
  }
  return res;
}

export function mean(a, axis = null, keepdims = false) {
  const count =
    axis === null || axis === undefined ? a.size : a.shape[axis < 0 ? axis + a.ndim : axis];
  return scale(sum(a, axis, keepdims), 1 / count);
}

export function maxAlong(a, axis = -1, keepdims = false) {
  if (axis < 0) axis += a.ndim;
  const { outer, n, inner } = axisSplit(a.shape, axis);
  const out = new Float64Array(outer * inner).fill(-Infinity);
  const arg = new Int32Array(outer * inner);
  for (let o = 0; o < outer; o++)
    for (let k = 0; k < n; k++) {
      const base = (o * n + k) * inner;
      for (let i = 0; i < inner; i++) {
        const v = a.data[base + i];
        if (v > out[o * inner + i]) {
          out[o * inner + i] = v;
          arg[o * inner + i] = k;
        }
      }
    }
  const shape = a.shape.slice();
  if (keepdims) shape[axis] = 1;
  else shape.splice(axis, 1);
  const res = make(out, shape.length ? shape : [1], [a], null, "max");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const ga = ensureGrad(a);
      for (let o = 0; o < outer; o++)
        for (let i = 0; i < inner; i++) {
          const k = arg[o * inner + i];
          ga[(o * n + k) * inner + i] += g[o * inner + i];
        }
    };
  }
  return res;
}

// ---------------------------------------------------------------------------------------------
// Shape manipulation
// ---------------------------------------------------------------------------------------------
export function reshape(a, shape) {
  const s = shape.slice();
  const neg1 = s.indexOf(-1);
  if (neg1 >= 0) {
    const rest = prod(s.filter((_, i) => i !== neg1));
    s[neg1] = a.size / rest;
  }
  if (prod(s) !== a.size) throw new Error(`Cannot reshape [${a.shape}] to [${shape}]`);
  const res = make(a.data, s, [a], null, "reshape");
  if (res.requiresGrad) res._backward = (g) => acc(a, g);
  return res;
}

export function permute(a, dims) {
  const nd = a.ndim;
  if (dims.length !== nd) throw new Error("permute needs one entry per dimension");
  const outShape = dims.map((d) => a.shape[d]);
  const srcStrides = new Array(nd);
  let st = 1;
  for (let d = nd - 1; d >= 0; d--) {
    srcStrides[d] = st;
    st *= a.shape[d];
  }
  const mapStrides = dims.map((d) => srcStrides[d]);
  const total = a.size;
  const idx = new Int32Array(total);
  const counter = new Array(nd).fill(0);
  let cur = 0;
  for (let i = 0; i < total; i++) {
    idx[i] = cur;
    for (let d = nd - 1; d >= 0; d--) {
      counter[d]++;
      cur += mapStrides[d];
      if (counter[d] < outShape[d]) break;
      cur -= mapStrides[d] * outShape[d];
      counter[d] = 0;
    }
  }
  const out = new Float64Array(total);
  for (let i = 0; i < total; i++) out[i] = a.data[idx[i]];
  const res = make(out, outShape, [a], null, "permute");
  if (res.requiresGrad)
    res._backward = (g) => {
      const ga = ensureGrad(a);
      for (let i = 0; i < total; i++) ga[idx[i]] += g[i];
    };
  return res;
}

export const transpose = (a) =>
  permute(
    a,
    a.shape.map((_, i) => (i === a.ndim - 2 ? a.ndim - 1 : i === a.ndim - 1 ? a.ndim - 2 : i)),
  );

export function concat(tensors, axis = 0) {
  const first = tensors[0];
  if (axis < 0) axis += first.ndim;
  const outer = prod(first.shape.slice(0, axis));
  const inner = prod(first.shape.slice(axis + 1));
  const lens = tensors.map((t) => t.shape[axis]);
  const total = lens.reduce((p, q) => p + q, 0);
  const out = new Float64Array(outer * total * inner);
  let offset = 0;
  tensors.forEach((t, ti) => {
    const chunk = lens[ti] * inner;
    for (let o = 0; o < outer; o++)
      out.set(t.data.subarray(o * chunk, (o + 1) * chunk), (o * total + offset) * inner);
    offset += lens[ti];
  });
  const shape = first.shape.slice();
  shape[axis] = total;
  const res = make(out, shape, tensors, null, "concat");
  if (res.requiresGrad) {
    res._backward = (g) => {
      let off = 0;
      tensors.forEach((t, ti) => {
        const chunk = lens[ti] * inner;
        if (t.requiresGrad) {
          const gt = ensureGrad(t);
          for (let o = 0; o < outer; o++) {
            const src = (o * total + off) * inner;
            for (let i = 0; i < chunk; i++) gt[o * chunk + i] += g[src + i];
          }
        }
        off += lens[ti];
      });
    };
  }
  return res;
}

export function slice(a, axis, start, end) {
  if (axis < 0) axis += a.ndim;
  const { outer, n, inner } = axisSplit(a.shape, axis);
  const len = end - start;
  const out = new Float64Array(outer * len * inner);
  for (let o = 0; o < outer; o++)
    out.set(a.data.subarray((o * n + start) * inner, (o * n + end) * inner), o * len * inner);
  const shape = a.shape.slice();
  shape[axis] = len;
  const res = make(out, shape, [a], null, "slice");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const ga = ensureGrad(a);
      for (let o = 0; o < outer; o++)
        for (let i = 0; i < len * inner; i++)
          ga[(o * n + start) * inner + i] += g[o * len * inner + i];
    };
  }
  return res;
}

// ---------------------------------------------------------------------------------------------
// Matrix multiplication (2-d, or batched with an optional shared right-hand matrix)
// ---------------------------------------------------------------------------------------------
export function matmul(a, b) {
  if (a.ndim < 2 || b.ndim < 2) throw new Error("matmul needs tensors with at least 2 dimensions");
  const m = a.shape[a.ndim - 2];
  const k = a.shape[a.ndim - 1];
  const n = b.shape[b.ndim - 1];
  if (b.shape[b.ndim - 2] !== k)
    throw new Error(`matmul shape mismatch [${a.shape}] x [${b.shape}]`);
  const batchShape = a.shape.slice(0, -2);
  const batch = prod(batchShape);
  const sharedB = b.ndim === 2;
  if (!sharedB && !sameShape(b.shape.slice(0, -2), batchShape))
    throw new Error("matmul batch dimensions must match");
  const out = new Float64Array(batch * m * n);
  const ad = a.data;
  const bd = b.data;
  for (let t = 0; t < batch; t++) {
    const ao = t * m * k;
    const bo = sharedB ? 0 : t * k * n;
    const oo = t * m * n;
    for (let i = 0; i < m; i++) {
      const orow = oo + i * n;
      for (let p = 0; p < k; p++) {
        const av = ad[ao + i * k + p];
        if (av === 0) continue;
        const brow = bo + p * n;
        for (let j = 0; j < n; j++) out[orow + j] += av * bd[brow + j];
      }
    }
  }
  const res = make(out, [...batchShape, m, n], [a, b], null, "matmul");
  if (res.requiresGrad) {
    res._backward = (g) => {
      if (a.requiresGrad) {
        const ga = ensureGrad(a);
        for (let t = 0; t < batch; t++) {
          const ao = t * m * k;
          const bo = sharedB ? 0 : t * k * n;
          const oo = t * m * n;
          for (let i = 0; i < m; i++)
            for (let p = 0; p < k; p++) {
              let s = 0;
              const brow = bo + p * n;
              const grow = oo + i * n;
              for (let j = 0; j < n; j++) s += g[grow + j] * bd[brow + j];
              ga[ao + i * k + p] += s;
            }
        }
      }
      if (b.requiresGrad) {
        const gb = ensureGrad(b);
        for (let t = 0; t < batch; t++) {
          const ao = t * m * k;
          const bo = sharedB ? 0 : t * k * n;
          const oo = t * m * n;
          for (let i = 0; i < m; i++)
            for (let p = 0; p < k; p++) {
              const av = ad[ao + i * k + p];
              if (av === 0) continue;
              const grow = oo + i * n;
              const brow = bo + p * n;
              for (let j = 0; j < n; j++) gb[brow + j] += av * g[grow + j];
            }
        }
      }
    };
  }
  return res;
}

// ---------------------------------------------------------------------------------------------
// Normalisation, probabilities and losses
// ---------------------------------------------------------------------------------------------
export function softmax(a) {
  const d = a.shape[a.ndim - 1];
  const rows = a.size / d;
  const out = new Float64Array(a.size);
  for (let r = 0; r < rows; r++) {
    const o = r * d;
    let mx = -Infinity;
    for (let j = 0; j < d; j++) if (a.data[o + j] > mx) mx = a.data[o + j];
    let s = 0;
    for (let j = 0; j < d; j++) {
      const e = Math.exp(a.data[o + j] - mx);
      out[o + j] = e;
      s += e;
    }
    for (let j = 0; j < d; j++) out[o + j] /= s;
  }
  const res = make(out, a.shape, [a], null, "softmax");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const ga = ensureGrad(a);
      for (let r = 0; r < rows; r++) {
        const o = r * d;
        let dotp = 0;
        for (let j = 0; j < d; j++) dotp += g[o + j] * out[o + j];
        for (let j = 0; j < d; j++) ga[o + j] += out[o + j] * (g[o + j] - dotp);
      }
    };
  }
  return res;
}

export function logSoftmax(a) {
  const d = a.shape[a.ndim - 1];
  const rows = a.size / d;
  const out = new Float64Array(a.size);
  for (let r = 0; r < rows; r++) {
    const o = r * d;
    let mx = -Infinity;
    for (let j = 0; j < d; j++) if (a.data[o + j] > mx) mx = a.data[o + j];
    let s = 0;
    for (let j = 0; j < d; j++) s += Math.exp(a.data[o + j] - mx);
    const lse = mx + Math.log(s);
    for (let j = 0; j < d; j++) out[o + j] = a.data[o + j] - lse;
  }
  const res = make(out, a.shape, [a], null, "logsoftmax");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const ga = ensureGrad(a);
      for (let r = 0; r < rows; r++) {
        const o = r * d;
        let gs = 0;
        for (let j = 0; j < d; j++) gs += g[o + j];
        for (let j = 0; j < d; j++) ga[o + j] += g[o + j] - Math.exp(out[o + j]) * gs;
      }
    };
  }
  return res;
}

// Mean cross-entropy of logits (N, C) against integer targets. Supports class weights, label smoothing
// and an ignore index (used for padded sequence positions).
export function crossEntropy(
  logits,
  targets,
  { weights = null, labelSmoothing = 0, ignoreIndex = -1 } = {},
) {
  const [N, C] = logits.shape;
  const probs = new Float64Array(N * C);
  let loss = 0;
  let norm = 0;
  const w = new Float64Array(N);
  for (let r = 0; r < N; r++) {
    const o = r * C;
    let mx = -Infinity;
    for (let j = 0; j < C; j++) if (logits.data[o + j] > mx) mx = logits.data[o + j];
    let s = 0;
    for (let j = 0; j < C; j++) {
      const e = Math.exp(logits.data[o + j] - mx);
      probs[o + j] = e;
      s += e;
    }
    for (let j = 0; j < C; j++) probs[o + j] /= s;
    const t = targets[r];
    if (t === ignoreIndex) continue;
    const wr = weights ? weights[t] : 1;
    w[r] = wr;
    norm += wr;
    const nll = -Math.log(Math.max(probs[o + t], 1e-300));
    if (labelSmoothing > 0) {
      let uniform = 0;
      for (let j = 0; j < C; j++) uniform -= Math.log(Math.max(probs[o + j], 1e-300));
      loss += wr * ((1 - labelSmoothing) * nll + (labelSmoothing * uniform) / C);
    } else {
      loss += wr * nll;
    }
  }
  const denom = norm || 1;
  const res = make(Float64Array.of(loss / denom), [1], [logits], null, "xent");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const gl = ensureGrad(logits);
      const gg = g[0] / denom;
      for (let r = 0; r < N; r++) {
        const t = targets[r];
        if (t === ignoreIndex) continue;
        const o = r * C;
        for (let j = 0; j < C; j++) {
          const target =
            labelSmoothing > 0
              ? (j === t ? 1 - labelSmoothing : 0) + labelSmoothing / C
              : j === t
                ? 1
                : 0;
          gl[o + j] += gg * w[r] * (probs[o + j] - target);
        }
      }
    };
  }
  return res;
}

export const mse = (pred, target) => mean(square(sub(pred, target)));
export const mae = (pred, target) => mean(abs(sub(pred, target)));

export function huber(pred, target, delta = 1) {
  const d = sub(pred, target);
  const n = d.size;
  let loss = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.abs(d.data[i]);
    loss += x <= delta ? 0.5 * x * x : delta * (x - 0.5 * delta);
  }
  const res = make(Float64Array.of(loss / n), [1], [d], null, "huber");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const gd = ensureGrad(d);
      for (let i = 0; i < n; i++) {
        const x = d.data[i];
        gd[i] += (g[0] / n) * (Math.abs(x) <= delta ? x : delta * Math.sign(x));
      }
    };
  }
  return res;
}

// Numerically stable binary cross-entropy on logits; targets in [0, 1] with the same shape.
export function bceWithLogits(logits, targets, posWeight = 1) {
  const n = logits.size;
  let loss = 0;
  for (let i = 0; i < n; i++) {
    const z = logits.data[i];
    const y = targets[i];
    const softplusNeg = z >= 0 ? Math.log1p(Math.exp(-z)) : -z + Math.log1p(Math.exp(z));
    const softplusPos = z >= 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z));
    loss += posWeight * y * softplusNeg + (1 - y) * softplusPos;
  }
  const res = make(Float64Array.of(loss / n), [1], [logits], null, "bce");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const gl = ensureGrad(logits);
      for (let i = 0; i < n; i++) {
        const p = 1 / (1 + Math.exp(-logits.data[i]));
        gl[i] +=
          (g[0] / n) * (p * (1 - targets[i] + posWeight * targets[i]) - posWeight * targets[i]);
      }
    };
  }
  return res;
}

export function layerNorm(x, gamma, beta, eps = 1e-5) {
  const D = x.shape[x.ndim - 1];
  const rows = x.size / D;
  const out = new Float64Array(x.size);
  const xhat = new Float64Array(x.size);
  const inv = new Float64Array(rows);
  for (let r = 0; r < rows; r++) {
    const o = r * D;
    let mu = 0;
    for (let j = 0; j < D; j++) mu += x.data[o + j];
    mu /= D;
    let v = 0;
    for (let j = 0; j < D; j++) {
      const d = x.data[o + j] - mu;
      v += d * d;
    }
    v /= D;
    const iv = 1 / Math.sqrt(v + eps);
    inv[r] = iv;
    for (let j = 0; j < D; j++) {
      const h = (x.data[o + j] - mu) * iv;
      xhat[o + j] = h;
      out[o + j] = h * gamma.data[j] + beta.data[j];
    }
  }
  const res = make(out, x.shape, [x, gamma, beta], null, "layernorm");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const gx = x.requiresGrad ? ensureGrad(x) : null;
      const gg = gamma.requiresGrad ? ensureGrad(gamma) : null;
      const gb = beta.requiresGrad ? ensureGrad(beta) : null;
      for (let r = 0; r < rows; r++) {
        const o = r * D;
        let s1 = 0;
        let s2 = 0;
        for (let j = 0; j < D; j++) {
          const dh = g[o + j] * gamma.data[j];
          s1 += dh;
          s2 += dh * xhat[o + j];
          if (gg) gg[j] += g[o + j] * xhat[o + j];
          if (gb) gb[j] += g[o + j];
        }
        if (gx) {
          for (let j = 0; j < D; j++) {
            const dh = g[o + j] * gamma.data[j];
            gx[o + j] += (inv[r] / D) * (D * dh - s1 - xhat[o + j] * s2);
          }
        }
      }
    };
  }
  return res;
}

// Row lookup: weight (V, D), indices -> (N, D).
export function embedding(weight, indices) {
  const D = weight.shape[1];
  const N = indices.length;
  const out = new Float64Array(N * D);
  for (let i = 0; i < N; i++) {
    const t = indices[i];
    if (t < 0 || t >= weight.shape[0])
      throw new Error(`embedding index ${t} out of range 0..${weight.shape[0] - 1}`);
    out.set(weight.data.subarray(t * D, (t + 1) * D), i * D);
  }
  const res = make(out, [N, D], [weight], null, "embedding");
  if (res.requiresGrad) {
    res._backward = (g) => {
      const gw = ensureGrad(weight);
      for (let i = 0; i < N; i++) {
        const t = indices[i];
        for (let j = 0; j < D; j++) gw[t * D + j] += g[i * D + j];
      }
    };
  }
  return res;
}

export function dropout(x, p, rng, training = true) {
  if (!training || p <= 0) return x;
  const keep = 1 - p;
  const mask = new Float64Array(x.size);
  for (let i = 0; i < x.size; i++) mask[i] = rng.random() < keep ? 1 / keep : 0;
  const out = new Float64Array(x.size);
  for (let i = 0; i < x.size; i++) out[i] = x.data[i] * mask[i];
  const res = make(out, x.shape, [x], null, "dropout");
  if (res.requiresGrad)
    res._backward = (g) => {
      const gx = ensureGrad(x);
      for (let i = 0; i < x.size; i++) gx[i] += g[i] * mask[i];
    };
  return res;
}

// ---------------------------------------------------------------------------------------------
// Verification helper
// ---------------------------------------------------------------------------------------------
// Compare analytic gradients with central finite differences. `fn` must build a fresh scalar loss from the
// given parameter tensors each time it is called. Returns the worst relative error across sampled entries.
export function gradCheck(
  fn,
  params,
  { eps = 1e-5, samples = 6, rng = new Rng("gradcheck") } = {},
) {
  params.forEach((p) => p.zeroGrad());
  const loss = fn();
  loss.backward();
  let worst = 0;
  for (const p of params) {
    const g = p.grad ? Float64Array.from(p.grad) : new Float64Array(p.size);
    const picks =
      p.size <= samples ? Array.from({ length: p.size }, (_, i) => i) : rng.sample(p.size, samples);
    for (const i of picks) {
      const orig = p.data[i];
      p.data[i] = orig + eps;
      const up = noGrad(() => fn().item());
      p.data[i] = orig - eps;
      const down = noGrad(() => fn().item());
      p.data[i] = orig;
      const numeric = (up - down) / (2 * eps);
      const denom = Math.max(1e-8, Math.abs(numeric) + Math.abs(g[i]));
      worst = Math.max(worst, Math.abs(numeric - g[i]) / denom);
    }
  }
  return worst;
}
