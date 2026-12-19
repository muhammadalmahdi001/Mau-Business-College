// A small, safe Markdown renderer for journal notes. Output is built from DOM nodes only.
// Supported: # headings, paragraphs, **bold**, *italic*, ~~strike~~, `code`, fenced code, > quotes,
// - / 1. lists, --- rules, [links](https://…), and simple pipe tables.
import { h } from "./dom.mjs";

const SAFE_URL = /^(https?:\/\/|mailto:|#\/)/i;

function inline(text) {
  const out = [];
  const re =
    /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(~~[^~\n]+~~)|(\*[^*\n]+\*)|(_[^_\n]+_)|(\[[^\]\n]+\]\([^)\s]+\))/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (m[1]) out.push(h("code", null, tok.slice(1, -1)));
    else if (m[2]) out.push(h("strong", null, inline(tok.slice(2, -2))));
    else if (m[3]) out.push(h("del", null, inline(tok.slice(2, -2))));
    else if (m[4] || m[5]) out.push(h("em", null, inline(tok.slice(1, -1))));
    else if (m[6]) {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      if (mm && SAFE_URL.test(mm[2])) {
        const external = /^https?:/i.test(mm[2]);
        out.push(
          h(
            "a",
            { href: mm[2], ...(external ? { target: "_blank", rel: "noopener noreferrer" } : {}) },
            mm[1],
          ),
        );
      } else out.push(tok);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l) =>
  l
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

export function renderMarkdown(src) {
  const root = h("div", { class: "md" });
  const lines = String(src || "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^```(\w*)\s*$/.exec(line);
    if (fence) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      root.append(h("pre", null, h("code", null, buf.join("\n"))));
      continue;
    }
    const hd = /^(#{1,3})\s+(.*)$/.exec(line);
    if (hd) {
      root.append(h(`h${hd[1].length}`, null, inline(hd[2])));
      i++;
      continue;
    }
    if (/^\s*([-*_])\1\1+\s*$/.test(line)) {
      root.append(h("hr"));
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ""));
      root.append(h("blockquote", null, inline(buf.join(" "))));
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim())
        rows.push(cells(lines[i++]));
      root.append(
        h(
          "table",
          null,
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              head.map((c) => h("th", null, inline(c))),
            ),
          ),
          h(
            "tbody",
            null,
            rows.map((r) =>
              h(
                "tr",
                null,
                head.map((_, k) => h("td", null, inline(r[k] ?? ""))),
              ),
            ),
          ),
        ),
      );
      continue;
    }
    const ul = /^\s*[-*+]\s+/.test(line);
    const ol = /^\s*\d+[.)]\s+/.test(line);
    if (ul || ol) {
      const re = ul ? /^\s*[-*+]\s+(.*)$/ : /^\s*\d+[.)]\s+(.*)$/;
      const items = [];
      while (i < lines.length && re.test(lines[i])) items.push(re.exec(lines[i++])[1]);
      root.append(
        h(
          ul ? "ul" : "ol",
          null,
          items.map((t) => h("li", null, inline(t))),
        ),
      );
      continue;
    }
    const buf = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,3}\s|>\s?|```|\s*[-*+]\s+|\s*\d+[.)]\s+)/.test(lines[i])
    )
      buf.push(lines[i++]);
    if (!buf.length) {
      buf.push(lines[i++]);
    }
    root.append(h("p", null, inline(buf.join(" "))));
  }
  return root;
}

/** First non-empty line, stripped of markdown marks — used for note previews. */
export function plainPreview(src, n = 140) {
  const t = String(src || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~[\]()-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}
