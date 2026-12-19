// Seeded pseudo-random number generator (xoshiro128**) with the distributions the lab needs.
// Every stochastic algorithm in AILAB takes an Rng so that a run is reproducible from its seed.
import crypto from "node:crypto";

const rotl = (x, k) => (x << k) | (x >>> (32 - k));

function seedWords(seed) {
  const key = typeof seed === "number" && Number.isFinite(seed) ? `n:${seed}` : String(seed);
  const h = crypto.createHash("sha256").update(key).digest();
  return [h.readInt32LE(0), h.readInt32LE(4), h.readInt32LE(8), h.readInt32LE(12)];
}

export class Rng {
  constructor(seed = "ailab") {
    this.seed = seed;
    const [a, b, c, d] = seedWords(seed);
    this.s0 = a;
    this.s1 = b;
    this.s2 = c;
    this.s3 = d;
    if (!(a | b | c | d)) this.s0 = 1;
    this.spare = null;
    for (let i = 0; i < 12; i++) this.next32();
  }

  next32() {
    const result = Math.imul(rotl(Math.imul(this.s1, 5), 7), 9) >>> 0;
    const t = this.s1 << 9;
    this.s2 ^= this.s0;
    this.s3 ^= this.s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;
    this.s2 ^= t;
    this.s3 = rotl(this.s3, 11);
    return result;
  }

  // Uniform in [0, 1) with 53 bits of resolution.
  random() {
    const hi = this.next32() >>> 5;
    const lo = this.next32() >>> 6;
    return (hi * 67108864 + lo) / 9007199254740992;
  }

  uniform(lo = 0, hi = 1) {
    return lo + (hi - lo) * this.random();
  }

  // Integer in [lo, hi] inclusive.
  int(lo, hi) {
    if (hi === undefined) {
      hi = lo - 1;
      lo = 0;
    }
    return lo + Math.floor(this.random() * (hi - lo + 1));
  }

  bernoulli(p) {
    return this.random() < p;
  }

  norm(mean = 0, sd = 1) {
    if (this.spare !== null) {
      const s = this.spare;
      this.spare = null;
      return mean + sd * s;
    }
    let u = 0;
    while (u === 0) u = this.random();
    const v = this.random();
    const r = Math.sqrt(-2 * Math.log(u));
    this.spare = r * Math.sin(2 * Math.PI * v);
    return mean + sd * r * Math.cos(2 * Math.PI * v);
  }

  exponential(rate = 1) {
    let u = 0;
    while (u === 0) u = this.random();
    return -Math.log(u) / rate;
  }

  // Marsaglia-Tsang gamma sampler, shape k > 0, scale theta.
  gamma(k, theta = 1) {
    if (k < 1) {
      const u = this.random();
      return this.gamma(k + 1, theta) * Math.pow(u === 0 ? 1e-300 : u, 1 / k);
    }
    const d = k - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x;
      let v;
      do {
        x = this.norm();
        v = 1 + c * x;
      } while (v <= 0);
      v = v * v * v;
      const u = this.random();
      if (u < 1 - 0.0331 * x * x * x * x) return d * v * theta;
      if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v * theta;
    }
  }

  beta(a, b) {
    const x = this.gamma(a);
    const y = this.gamma(b);
    return x / (x + y);
  }

  dirichlet(alphas) {
    const g = alphas.map((a) => this.gamma(a));
    const s = g.reduce((p, q) => p + q, 0);
    return g.map((v) => v / s);
  }

  poisson(lambda) {
    if (lambda <= 0) return 0;
    if (lambda >= 30) return Math.max(0, Math.round(this.norm(lambda, Math.sqrt(lambda))));
    const L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= this.random();
    } while (p > L);
    return k - 1;
  }

  // Index drawn with probability proportional to the (non-negative) weights.
  weighted(weights) {
    let total = 0;
    for (const w of weights) total += w;
    if (!(total > 0)) return this.int(0, weights.length - 1);
    let r = this.random() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  choice(arr) {
    return arr[this.int(0, arr.length - 1)];
  }

  // In-place Fisher-Yates shuffle (works for arrays and typed arrays).
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  permutation(n) {
    const p = new Int32Array(n);
    for (let i = 0; i < n; i++) p[i] = i;
    return this.shuffle(p);
  }

  // k distinct integers from [0, n), without building the whole permutation when k is small (Floyd).
  sample(n, k) {
    k = Math.min(k, n);
    if (k * 3 > n) return Array.from(this.permutation(n).subarray(0, k));
    const chosen = new Set();
    for (let j = n - k; j < n; j++) {
      const t = this.int(0, j);
      chosen.add(chosen.has(t) ? j : t);
    }
    return [...chosen];
  }

  // Bootstrap resample: n indices drawn with replacement from [0, n).
  bootstrap(n, size = n) {
    const idx = new Int32Array(size);
    for (let i = 0; i < size; i++) idx[i] = this.int(0, n - 1);
    return idx;
  }

  fork(label) {
    return new Rng(`${this.seed}/${label}/${this.next32()}`);
  }

  state() {
    return [this.s0, this.s1, this.s2, this.s3, this.spare];
  }

  setState(s) {
    [this.s0, this.s1, this.s2, this.s3, this.spare] = s;
    return this;
  }
}

export const makeRng = (seed) => (seed instanceof Rng ? seed : new Rng(seed ?? "ailab"));
