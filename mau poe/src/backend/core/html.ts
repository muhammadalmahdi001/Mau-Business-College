/** Minimal tolerant HTML tokenizer for the accessibility auditors: elements, attributes, text. Not a browser; good enough for generated markup and templates. */
export interface El {
  tag: string;
  attrs: Record<string, string>;
  line: number;
  text: string;
  children: El[];
  parent: El | null;
  selfClosed: boolean;
}
const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);
export function parseHtml(src: string): { root: El; all: El[] } {
  const root: El = {
    tag: "#root",
    attrs: {},
    line: 1,
    text: "",
    children: [],
    parent: null,
    selfClosed: false,
  };
  const all: El[] = [];
  let cur = root;
  const re =
    /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  const lineAt = (i: number) => src.slice(0, i).split("\n").length;
  while ((m = re.exec(src))) {
    if (m[0].startsWith("<!--")) continue;
    if (m[5] !== undefined) {
      cur.text += m[5];
      continue;
    }
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (closing) {
      let p: El | null = cur;
      while (p && p.tag !== tag) p = p.parent;
      if (p && p.parent) cur = p.parent;
      continue;
    }
    const attrs: Record<string, string> = {};
    const ar = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let a: RegExpExecArray | null;
    while ((a = ar.exec(m[3] ?? ""))) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? "";
    const el: El = {
      tag,
      attrs,
      line: lineAt(m.index),
      text: "",
      children: [],
      parent: cur,
      selfClosed: !!m[4] || VOID.has(tag),
    };
    cur.children.push(el);
    all.push(el);
    if (!el.selfClosed) cur = el;
  }
  return { root, all };
}
export const textOf = (e: El): string =>
  (e.text + e.children.map(textOf).join(" ")).replace(/\s+/g, " ").trim();
export function accessibleName(e: El, all: El[]): string {
  const a = e.attrs;
  if (a["aria-label"]?.trim()) return a["aria-label"].trim();
  if (a["aria-labelledby"]) {
    const t = a["aria-labelledby"]
      .split(/\s+/)
      .map((id) => all.find((x) => x.attrs.id === id))
      .filter(Boolean)
      .map((x) => textOf(x!))
      .join(" ")
      .trim();
    if (t) return t;
  }
  if (e.tag === "img") return (a.alt ?? "").trim();
  if (["input", "select", "textarea"].includes(e.tag) && a.id) {
    const l = all.find((x) => x.tag === "label" && x.attrs.for === a.id);
    if (l && textOf(l)) return textOf(l);
  }
  if (["input", "select", "textarea"].includes(e.tag)) {
    let p = e.parent;
    while (p) {
      if (p.tag === "label") return textOf(p).replace(/\s+/g, " ").trim();
      p = p.parent;
    }
    if (a.title?.trim()) return a.title.trim();
    if (e.tag === "input" && ["button", "submit", "reset"].includes(a.type ?? "") && a.value)
      return a.value;
    return a.placeholder?.trim() ? "" : "";
  }
  const t = textOf(e);
  if (t) return t;
  const img = e.children.find((c) => c.tag === "img");
  return img ? (img.attrs.alt ?? "").trim() : (a.title ?? "").trim();
}
