import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { barChart } from "../../core/svg.mjs";
// Instrumented sorting algorithms: counts comparisons/writes exactly, checks stability and correctness, and compares growth.
const ALGOS = {
  bubble: (a, c) => {
    let n = a.length,
      sw = true;
    while (sw) {
      sw = false;
      for (let i = 1; i < n; i++) {
        c.cmp++;
        if (a[i - 1].v > a[i].v) {
          [a[i - 1], a[i]] = [a[i], a[i - 1]];
          c.swap++;
          sw = true;
        }
      }
      n--;
    }
  },
  insertion: (a, c) => {
    for (let i = 1; i < a.length; i++) {
      const x = a[i];
      let j = i - 1;
      while (j >= 0) {
        c.cmp++;
        if (a[j].v > x.v) {
          a[j + 1] = a[j];
          c.swap++;
          j--;
        } else break;
      }
      a[j + 1] = x;
    }
  },
  selection: (a, c) => {
    for (let i = 0; i < a.length - 1; i++) {
      let m = i;
      for (let j = i + 1; j < a.length; j++) {
        c.cmp++;
        if (a[j].v < a[m].v) m = j;
      }
      if (m !== i) {
        [a[i], a[m]] = [a[m], a[i]];
        c.swap++;
      }
    }
  },
  merge: (a, c) => {
    const ms = (x) => {
      if (x.length < 2) return x;
      const m = x.length >> 1,
        l = ms(x.slice(0, m)),
        r = ms(x.slice(m)),
        o = [];
      let i = 0,
        j = 0;
      while (i < l.length && j < r.length) {
        c.cmp++;
        o.push(l[i].v <= r[j].v ? l[i++] : r[j++]);
        c.swap++;
      }
      while (i < l.length) {
        o.push(l[i++]);
        c.swap++;
      }
      while (j < r.length) {
        o.push(r[j++]);
        c.swap++;
      }
      return o;
    };
    const s = ms(a);
    s.forEach((x, k) => (a[k] = x));
  },
  quick: (a, c) => {
    const qs = (lo, hi) => {
      if (lo >= hi) return;
      const p = a[hi].v;
      let i = lo;
      for (let j = lo; j < hi; j++) {
        c.cmp++;
        if (a[j].v < p) {
          [a[i], a[j]] = [a[j], a[i]];
          c.swap++;
          i++;
        }
      }
      [a[i], a[hi]] = [a[hi], a[i]];
      c.swap++;
      qs(lo, i - 1);
      qs(i + 1, hi);
    };
    qs(0, a.length - 1);
  },
};
export default svc({
  id: "SDL-102",
  lab: "SDLAB",
  title: "Sorting algorithm lab: exact operation counts, stability & growth",
  summary:
    "Runs bubble, insertion, selection, merge and quick sort on your data or seeded random/sorted/reversed inputs, counting comparisons and moves exactly, verifying correctness and stability, and showing how cost grows with n.",
  fields: [
    f("data", "json", []),
    f("shape", "text", "random", "used when data is empty", [
      "random",
      "sorted",
      "reversed",
      "few-unique",
    ]),
    f("n", "number", 200),
    f("seed", "text", "sdl-102"),
  ],
  run(i) {
    let v = i.data;
    if (!Array.isArray(v) || !v.length) {
      need(i.n >= 2 && i.n <= 3000, "n 2-3000");
      const r = rng(i.seed);
      v = Array.from({ length: i.n }, () =>
        r.int(0, i.shape === "few-unique" ? 4 : Math.max(10, Math.floor(i.n / 5))),
      );
      if (i.shape === "sorted") v.sort((a, b) => a - b);
      if (i.shape === "reversed") v.sort((a, b) => b - a);
    }
    need(v.length <= 3000 && v.every(Number.isFinite), "data must be <= 3000 finite numbers");
    const sorted = [...v].sort((a, b) => a - b),
      res = Object.entries(ALGOS).map(([name, fn]) => {
        const arr = v.map((x, k) => ({ v: x, k })),
          c = { cmp: 0, swap: 0 };
        fn(arr, c);
        const ok = arr.every((x, k) => x.v === sorted[k]),
          stable = arr.every((x, k) => k === 0 || arr[k - 1].v !== x.v || arr[k - 1].k < x.k);
        return { algorithm: name, comparisons: c.cmp, moves: c.swap, correct: ok, stable };
      }),
      n = v.length;
    return {
      n,
      input: i.data?.length ? "supplied" : i.shape,
      results: res,
      theory: { "n log2 n": Math.round(n * Math.log2(n)), "n^2/2": Math.round((n * n) / 2) },
      fastest: [...res].sort((a, b) => a.comparisons + a.moves - (b.comparisons + b.moves))[0]
        .algorithm,
      observation:
        res.find((r) => r.algorithm === "insertion").comparisons <
        res.find((r) => r.algorithm === "merge").comparisons
          ? "Insertion sort wins on this nearly-sorted/small input: adaptive algorithms exploit existing order."
          : "O(n log n) algorithms win as n grows; compare with the n^2/2 theory line.",
      svg: barChart({
        title: "Comparisons by algorithm",
        labels: res.map((r) => r.algorithm),
        series: [{ name: "comparisons", values: res.map((r) => r.comparisons) }],
      }),
    };
  },
});
