// Comparison helpers: object/JSON diff (for comparing two runs) and LCS line diff (for text).
import { h } from "./dom.mjs";
import { isObj } from "./util.mjs";

const show = (v) => (v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v));

/** Flat list of {path, kind: same|added|removed|changed, a, b} across two JSON-like values. */
export function diffObjects(a, b, path = "") {
  if (isObj(a) && isObj(b)) {
    const out = [];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const p = path ? `${path}.${k}` : k;
      if (!(k in a)) out.push({ path: p, kind: "added", b: b[k] });
      else if (!(k in b)) out.push({ path: p, kind: "removed", a: a[k] });
      else out.push(...diffObjects(a[k], b[k], p));
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const out = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const p = `${path}[${i}]`;
      if (i >= a.length) out.push({ path: p, kind: "added", b: b[i] });
      else if (i >= b.length) out.push({ path: p, kind: "removed", a: a[i] });
      else out.push(...diffObjects(a[i], b[i], p));
    }
    return out;
  }
  return [{ path: path || "(value)", kind: show(a) === show(b) ? "same" : "changed", a, b }];
}

export const changedOnly = (d) => d.filter((x) => x.kind !== "same");

/** Classic LCS line diff. Returns [{op:' '|'+'|'-', text}]. Inputs are capped to keep it O(n·m) safe. */
export function diffLines(aText, bText, cap = 1500) {
  const a = String(aText).split("\n").slice(0, cap);
  const b = String(bText).split("\n").slice(0, cap);
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ op: " ", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ op: "-", text: a[i++] });
    else out.push({ op: "+", text: b[j++] });
  }
  while (i < n) out.push({ op: "-", text: a[i++] });
  while (j < m) out.push({ op: "+", text: b[j++] });
  return out;
}

export function renderObjectDiff(changes, { labelA = "A", labelB = "B" } = {}) {
  const rows = changedOnly(changes);
  if (!rows.length) return h("div", { class: "callout ok" }, "These two are identical.");
  return h(
    "div",
    { class: "table-wrap" },
    h(
      "table",
      { class: "diff-table" },
      h(
        "thead",
        null,
        h("tr", null, h("th", null, "Field"), h("th", null, labelA), h("th", null, labelB)),
      ),
      h(
        "tbody",
        null,
        rows.map((r) =>
          h(
            "tr",
            null,
            h("td", null, r.path),
            h(
              "td",
              { class: r.kind === "removed" || r.kind === "changed" ? "diff-del" : "" },
              show(r.a),
            ),
            h(
              "td",
              { class: r.kind === "added" || r.kind === "changed" ? "diff-add" : "" },
              show(r.b),
            ),
          ),
        ),
      ),
    ),
  );
}

export function renderLineDiff(lines) {
  return h(
    "pre",
    null,
    lines.map((l) =>
      h(
        "div",
        { class: l.op === "+" ? "diff-add" : l.op === "-" ? "diff-del" : "" },
        `${l.op} ${l.text}`,
      ),
    ),
  );
}

export const stats = (lines) => ({
  added: lines.filter((l) => l.op === "+").length,
  removed: lines.filter((l) => l.op === "-").length,
  same: lines.filter((l) => l.op === " ").length,
});
