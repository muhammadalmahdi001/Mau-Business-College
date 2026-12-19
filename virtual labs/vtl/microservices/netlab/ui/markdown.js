// A small, safe Markdown renderer for the documents the lab service generates:
// headings, paragraphs, bullet and numbered lists, tables, fenced code, inline code and bold text.
// It builds DOM nodes directly, so nothing from the document is ever interpreted as HTML.
import { h } from "./kit.js";

function inline(text) {
  const out = [];
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("`")) out.push(h("code", null, token.slice(1, -1)));
    else out.push(h("b", null, token.slice(2, -2)));
    last = match.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function splitRow(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

const isTableSeparator = (line) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);

export function renderMarkdown(source) {
  const root = h("div", { class: "stack", style: { gap: "10px" } });
  const lines = String(source).split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (line.startsWith("```")) {
      const body = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith("```")) {
        body.push(lines[i]);
        i += 1;
      }
      i += 1;
      root.append(
        h(
          "pre",
          {
            class: "mono",
            style: {
              background: "var(--paper-2)",
              padding: "10px",
              borderRadius: "6px",
              overflow: "auto",
            },
          },
          body.join("\n"),
        ),
      );
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      root.append(
        h(
          `h${Math.min(4, level + 1)}`,
          { style: { marginTop: level <= 2 ? "10px" : "4px" } },
          inline(heading[2]),
        ),
      );
      i += 1;
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      root.append(
        h(
          "div",
          { class: "tbl-wrap card" },
          h(
            "table",
            { class: "tbl dense" },
            h(
              "thead",
              null,
              h(
                "tr",
                null,
                head.map((cell) => h("th", null, inline(cell))),
              ),
            ),
            h(
              "tbody",
              null,
              rows.map((row) =>
                h(
                  "tr",
                  null,
                  row.map((cell) => h("td", null, inline(cell))),
                ),
              ),
            ),
          ),
        ),
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i += 1;
      }
      root.append(
        h(
          "ul",
          { style: { margin: 0, paddingLeft: "20px" } },
          items.map((item) => h("li", null, inline(item))),
        ),
      );
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i += 1;
      }
      root.append(
        h(
          "ol",
          { style: { margin: 0, paddingLeft: "20px" } },
          items.map((item) => h("li", null, inline(item))),
        ),
      );
      continue;
    }

    const paragraph = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|```|\s*[-*]\s|\s*\d+\.\s)/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paragraph.push(lines[i]);
      i += 1;
    }
    root.append(h("p", { style: { margin: 0 } }, inline(paragraph.join(" "))));
  }
  return root;
}
