// Line diff (LCS), unified diff text, patch apply and 3-way merge.
import { need } from "../util.mjs";
export const lines = (s) => (s === "" ? [] : String(s).replace(/\r\n/g, "\n").split("\n"));
export function diffOps(a, b) {
  need(a.length <= 2500 && b.length <= 2500, "inputs limited to 2500 lines");
  const n = a.length,
    m = b.length,
    L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = [];
  let i = 0,
    j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ t: "=", a: i, b: j });
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) ops.push({ t: "-", a: i++ });
    else ops.push({ t: "+", b: j++ });
  }
  while (i < n) ops.push({ t: "-", a: i++ });
  while (j < m) ops.push({ t: "+", b: j++ });
  return ops;
}
export function unified(a, b, ctx = 3, nameA = "a", nameB = "b") {
  const ops = diffOps(a, b);
  if (!ops.some((o) => o.t !== "=")) return "";
  const keep = new Set();
  ops.forEach((o, k) => {
    if (o.t !== "=") for (let d = -ctx; d <= ctx; d++) if (ops[k + d]) keep.add(k + d);
  });
  const out = [`--- ${nameA}`, `+++ ${nameB}`];
  let k = 0;
  while (k < ops.length) {
    if (!keep.has(k)) {
      k++;
      continue;
    }
    let e = k;
    while (e < ops.length && keep.has(e)) e++;
    const seg = ops.slice(k, e),
      aStart = seg.find((o) => o.a !== undefined)?.a ?? 0,
      bStart = seg.find((o) => o.b !== undefined)?.b ?? 0,
      aN = seg.filter((o) => o.t !== "+").length,
      bN = seg.filter((o) => o.t !== "-").length;
    out.push(`@@ -${aN ? aStart + 1 : aStart},${aN} +${bN ? bStart + 1 : bStart},${bN} @@`);
    for (const o of seg)
      out.push(o.t === "=" ? " " + a[o.a] : o.t === "-" ? "-" + a[o.a] : "+" + b[o.b]);
    k = e;
  }
  return out.join("\n");
}
export function applyUnified(a, patch) {
  const L = patch.split("\n"),
    res = [];
  let pos = 0,
    k = 0;
  while (k < L.length && !L[k].startsWith("@@")) k++;
  for (; k < L.length; k++) {
    const l = L[k];
    if (l.startsWith("@@")) {
      const m = l.match(/^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/);
      need(m, "bad hunk header");
      const start = +m[2] === 0 ? +m[1] : +m[1] - 1;
      while (pos < start) res.push(a[pos++]);
      continue;
    }
    if (l.startsWith("+")) res.push(l.slice(1));
    else if (l.startsWith("-")) {
      need(a[pos] === l.slice(1), `patch does not apply at base line ${pos + 1}`);
      pos++;
    } else if (l.startsWith(" ")) {
      need(a[pos] === l.slice(1), `context mismatch at base line ${pos + 1}`);
      res.push(a[pos++]);
    }
  }
  while (pos < a.length) res.push(a[pos++]);
  return res;
}
const hunksOf = (base, side) => {
  const ops = diffOps(base, side),
    out = [];
  let bi = 0,
    cur = null;
  for (const o of ops) {
    if (o.t === "=") {
      cur = null;
      bi = o.a + 1;
      continue;
    }
    if (!cur) {
      cur = { start: bi, end: bi, text: [] };
      out.push(cur);
    }
    if (o.t === "-") {
      cur.end = o.a + 1;
      bi = o.a + 1;
    } else cur.text.push(side[o.b]);
  }
  return out;
};
export function merge3(base, ours, theirs) {
  const H = [
    ...hunksOf(base, ours).map((h) => ({ ...h, side: "ours" })),
    ...hunksOf(base, theirs).map((h) => ({ ...h, side: "theirs" })),
  ].sort((x, y) => x.start - y.start || x.end - y.end);
  const out = [];
  let pos = 0,
    i = 0,
    conflicts = 0,
    autoMerged = 0;
  const apply = (gs, ge, hs) => {
    const r = [];
    let p = gs;
    for (const h of hs.sort((x, y) => x.start - y.start)) {
      while (p < h.start) r.push(base[p++]);
      r.push(...h.text);
      p = h.end;
    }
    while (p < ge) r.push(base[p++]);
    return r;
  };
  while (i < H.length) {
    const g = [H[i]];
    let gs = H[i].start,
      ge = H[i].end,
      j = i + 1;
    while (j < H.length && (H[j].start < ge || H[j].start === gs)) {
      g.push(H[j]);
      ge = Math.max(ge, H[j].end);
      j++;
    }
    while (pos < gs) out.push(base[pos++]);
    const sides = new Set(g.map((h) => h.side));
    if (sides.size === 1) {
      out.push(...apply(gs, ge, g));
      autoMerged++;
    } else {
      const o = apply(
          gs,
          ge,
          g.filter((h) => h.side === "ours"),
        ),
        t = apply(
          gs,
          ge,
          g.filter((h) => h.side === "theirs"),
        );
      if (JSON.stringify(o) === JSON.stringify(t)) {
        out.push(...o);
        autoMerged++;
      } else {
        conflicts++;
        out.push("<<<<<<< ours", ...o, "=======", ...t, ">>>>>>> theirs");
      }
    }
    pos = ge;
    i = j;
  }
  while (pos < base.length) out.push(base[pos++]);
  return { merged: out, conflicts, autoMerged };
}
