// Line diff for configuration text: longest common subsequence, grouped into context hunks.
import { h } from "./kit.js";

/** Returns [{op: 'same'|'add'|'del', text}] turning `a` into `b`. */
export function diffLines(a, b) {
  const x = a.split("\n");
  const y = b.split("\n");
  const n = x.length;
  const m = y.length;
  // Longest common subsequence table, filled from the end so the walk below goes forwards.
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] =
        x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ op: "same", text: x[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      out.push({ op: "del", text: x[i] });
      i += 1;
    } else {
      out.push({ op: "add", text: y[j] });
      j += 1;
    }
  }
  while (i < n) {
    out.push({ op: "del", text: x[i] });
    i += 1;
  }
  while (j < m) {
    out.push({ op: "add", text: y[j] });
    j += 1;
  }
  return out;
}

/** Keep only changed lines and `context` lines around them; collapsed runs become {op:'skip', count}. */
export function hunks(lines, context = 2) {
  const keep = new Array(lines.length).fill(false);
  lines.forEach((l, i) => {
    if (l.op === "same") return;
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k += 1)
      keep[k] = true;
  });
  const out = [];
  let skipped = 0;
  lines.forEach((l, i) => {
    if (keep[i]) {
      if (skipped) {
        out.push({ op: "skip", count: skipped });
        skipped = 0;
      }
      out.push(l);
    } else skipped += 1;
  });
  if (skipped) out.push({ op: "skip", count: skipped });
  return out;
}

export function summarise(lines) {
  return {
    added: lines.filter((l) => l.op === "add").length,
    removed: lines.filter((l) => l.op === "del").length,
  };
}

export function renderDiff(lines, context = 2) {
  const rows = hunks(lines, context);
  return h(
    "pre",
    {
      class: "mono",
      style: {
        margin: 0,
        background: "var(--paper)",
        border: "1px solid var(--line)",
        borderRadius: "6px",
        overflow: "auto",
        maxHeight: "340px",
      },
    },
    rows.map((l) => {
      if (l.op === "skip")
        return h(
          "div",
          { class: "muted", style: { padding: "1px 10px", background: "var(--paper-2)" } },
          `… ${l.count} unchanged line${l.count === 1 ? "" : "s"}`,
        );
      return h(
        "div",
        {
          class: l.op === "add" ? "diff-add" : l.op === "del" ? "diff-del" : "",
          style: { padding: "0 10px" },
        },
        `${l.op === "add" ? "+" : l.op === "del" ? "−" : " "} ${l.text}`,
      );
    }),
  );
}
