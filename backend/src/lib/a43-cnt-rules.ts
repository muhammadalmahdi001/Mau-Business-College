// A43 CNT — pure content rules (no database): sanitising, tables, maths, diff/merge, embeds, availability, accessibility audit, citations, glossary, exports, localisation.
export const stripTags = (h: string) =>
  h
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
export const words = (s: string) => (s.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length;
export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function fnv(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/* ---------- CNT009 rich text: allow-list sanitiser ---------- */
const TAGS: Record<string, string[]> = {
  p: [],
  br: [],
  strong: [],
  em: [],
  b: [],
  i: [],
  u: [],
  s: [],
  sub: [],
  sup: [],
  code: [],
  pre: [],
  blockquote: [],
  ul: [],
  ol: [],
  li: [],
  h1: [],
  h2: [],
  h3: [],
  h4: [],
  hr: [],
  a: ["href", "title"],
  img: ["src", "alt", "width", "height"],
  table: [],
  caption: [],
  thead: [],
  tbody: [],
  tfoot: [],
  tr: [],
  th: ["scope", "colspan", "rowspan", "style"],
  td: ["colspan", "rowspan", "style"],
  span: ["lang"],
  div: [],
  dfn: ["title"],
  abbr: ["title"],
  math: ["xmlns", "display"],
  mi: [],
  mn: [],
  mo: [],
  mrow: [],
  msup: [],
  msub: [],
  mfrac: [],
  msqrt: [],
  mtext: [],
  munderover: [],
  mover: [],
  munder: [],
  msubsup: [],
  figure: [],
  figcaption: [],
  mark: [],
};
const safeUrl = (u: string) =>
  /^(https?:|mailto:|\/|#|data:image\/(png|jpe?g|gif|webp);base64,)/i.test(u.trim());
export function sanitizeHtml(html: string): { html: string; removed: string[] } {
  const removed: string[] = [];
  let out = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /<(script|style|iframe|object|embed|form|link|meta)\b[\s\S]*?(<\/\1>|$)/gi,
      (_m, t) => {
        removed.push(`<${String(t).toLowerCase()}>`);
        return "";
      },
    );
  out = out.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (m, tag: string, attrs: string) => {
    const t = tag.toLowerCase();
    const closing = m.startsWith("</");
    if (!(t in TAGS)) {
      removed.push(`<${t}>`);
      return "";
    }
    if (closing) return `</${t}>`;
    const keep: string[] = [];
    for (const a of attrs.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      const name = a[1].toLowerCase(),
        val = a[3] ?? a[4] ?? a[5] ?? "";
      if (name.startsWith("on")) {
        removed.push(`${name}=`);
        continue;
      }
      if (!TAGS[t].includes(name)) continue;
      if (name === "style" && !/^\s*text-align:\s*(left|right|center)\s*;?\s*$/i.test(val)) {
        removed.push("style=");
        continue;
      }
      if ((name === "href" || name === "src") && !safeUrl(val)) {
        removed.push(`${name}=${val.slice(0, 20)}`);
        continue;
      }
      keep.push(`${name}="${escapeHtml(val)}"`);
    }
    if (t === "a" && keep.some((k) => k.startsWith("href"))) keep.push('rel="noopener noreferrer"');
    const selfClose = ["br", "hr", "img"].includes(t);
    return `<${t}${keep.length ? " " + keep.join(" ") : ""}${selfClose ? " /" : ""}>`;
  });
  return { html: out, removed: [...new Set(removed)] };
}
export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  let para: string[] = [];
  const inline = (s: string) =>
    escapeHtml(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  const flush = () => {
    if (para.length) {
      out.push(`<p>${inline(para.join(" "))}</p>`);
      para = [];
    }
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const h = /^(#{1,4})\s+(.*)$/.exec(ln);
    const li = /^\s*([-*]|\d+\.)\s+(.*)$/.exec(ln);
    if (!ln.trim()) {
      flush();
      continue;
    }
    if (/^\|.*\|\s*$/.test(ln) && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      flush();
      const rows: string[] = [ln, lines[i + 1]];
      i += 2;
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      i--;
      out.push(renderTable(parseTable(rows.join("\n"))));
      continue;
    }
    if (h) {
      flush();
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      continue;
    }
    if (li) {
      const kind = /\d/.test(li[1]) ? "ol" : "ul";
      if (para.length) flush();
      if (list && list !== kind) flush();
      if (!list) {
        list = kind;
        out.push(`<${kind}>`);
      }
      out.push(`<li>${inline(li[2])}</li>`);
      continue;
    }
    if (/^---+$/.test(ln.trim())) {
      flush();
      out.push("<hr />");
      continue;
    }
    if (list) flush();
    para.push(ln.trim());
  }
  flush();
  return out.join("\n");
}

/* ---------- CNT011 tables ---------- */
export type Table = {
  caption?: string;
  header: string[];
  rows: string[][];
  align: ("left" | "right" | "center")[];
};
export function parseTable(src: string): Table {
  const lines = src
    .trim()
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const cells = (l: string) =>
    l
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
  const header = cells(lines[0] ?? "");
  const sep = cells(lines[1] ?? "");
  const align = header.map((_, i) => {
    const s = sep[i] ?? "";
    return s.startsWith(":") && s.endsWith(":") ? "center" : s.endsWith(":") ? "right" : "left";
  }) as Table["align"];
  return { header, rows: lines.slice(2).map(cells), align };
}
export function validateTable(t: Table): { ok: boolean; problems: string[] } {
  const p: string[] = [];
  if (!t.header.length || t.header.every((h) => !h))
    p.push("The table has no header row; screen readers need column headings.");
  t.rows.forEach((r, i) => {
    if (r.length !== t.header.length)
      p.push(`Row ${i + 1} has ${r.length} cells but the header has ${t.header.length}.`);
  });
  if (t.rows.length > 200) p.push("More than 200 rows: split the table.");
  if (t.header.length > 12) p.push("More than 12 columns is hard to read on a phone.");
  if (!t.caption) p.push("Add a caption that says what the table shows.");
  return { ok: p.length === 0, problems: p };
}
export function renderTable(t: Table): string {
  const a = (i: number) =>
    t.align[i] && t.align[i] !== "left" ? ` style="text-align:${t.align[i]}"` : "";
  return `<table>${t.caption ? `<caption>${escapeHtml(t.caption)}</caption>` : ""}<thead><tr>${t.header.map((h, i) => `<th scope="col"${a(i)}>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${t.rows.map((r) => `<tr>${t.header.map((_, i) => `<td${a(i)}>${escapeHtml(r[i] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

/* ---------- CNT019 mathematics: small LaTeX subset -> MathML ---------- */
const GREEK: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  theta: "θ",
  lambda: "λ",
  mu: "μ",
  pi: "π",
  rho: "ρ",
  sigma: "σ",
  tau: "τ",
  phi: "φ",
  omega: "ω",
  Delta: "Δ",
  Sigma: "Σ",
  Omega: "Ω",
  infty: "∞",
  times: "×",
  cdot: "·",
  div: "÷",
  pm: "±",
  leq: "≤",
  geq: "≥",
  neq: "≠",
  approx: "≈",
  rightarrow: "→",
  sum: "∑",
  int: "∫",
  partial: "∂",
  degree: "°",
};
export function latexToMathML(src: string, display = false): { mathml: string; errors: string[] } {
  const errors: string[] = [];
  let i = 0;
  const peek = () => src[i];
  function group(): string {
    if (peek() === "{") {
      i++;
      const s = seq("}");
      if (peek() === "}") i++;
      else errors.push("Missing }");
      return s;
    }
    return atom();
  }
  function atom(): string {
    const c = src[i++];
    if (c === undefined) return "";
    if (c === "\\") {
      let n = "";
      while (/[a-zA-Z]/.test(peek() ?? "")) n += src[i++];
      if (!n) {
        n = src[i++] ?? "";
        return `<mo>${escapeHtml(n)}</mo>`;
      }
      if (n === "frac") {
        const a = group(),
          b = group();
        return `<mfrac><mrow>${a}</mrow><mrow>${b}</mrow></mfrac>`;
      }
      if (n === "sqrt") {
        return `<msqrt>${group()}</msqrt>`;
      }
      if (n === "text") {
        return `<mtext>${escapeHtml(stripTags(group()))}</mtext>`;
      }
      if (GREEK[n])
        return /^(times|cdot|div|pm|leq|geq|neq|approx|rightarrow|sum|int)$/.test(n)
          ? `<mo>${GREEK[n]}</mo>`
          : `<mi>${GREEK[n]}</mi>`;
      errors.push(`Unknown command \\${n}`);
      return `<mtext>\\${n}</mtext>`;
    }
    if (c === "{") {
      const s = seq("}");
      if (peek() === "}") i++;
      else errors.push("Missing }");
      return `<mrow>${s}</mrow>`;
    }
    if (/[0-9.]/.test(c)) {
      let n = c;
      while (/[0-9.]/.test(peek() ?? "")) n += src[i++];
      return `<mn>${n}</mn>`;
    }
    if (/[a-zA-Z]/.test(c)) return `<mi>${c}</mi>`;
    if (/\s/.test(c)) return "";
    return `<mo>${escapeHtml(c)}</mo>`;
  }
  function seq(stop?: string): string {
    let out = "";
    while (i < src.length && peek() !== stop) {
      let base = atom();
      if (!base) continue;
      while (peek() === "^" || peek() === "_") {
        const k = src[i++];
        const arg = group();
        const next = peek() === "^" || peek() === "_" ? src[i++] : "";
        if (next && next !== k) {
          const arg2 = group();
          base = `<msubsup>${base}<mrow>${k === "_" ? arg : arg2}</mrow><mrow>${k === "^" ? arg : arg2}</mrow></msubsup>`;
        } else {
          if (next) i--;
          base =
            k === "^"
              ? `<msup>${base}<mrow>${arg}</mrow></msup>`
              : `<msub>${base}<mrow>${arg}</mrow></msub>`;
        }
      }
      out += base;
    }
    return out;
  }
  const inner = seq();
  if (i < src.length) errors.push("Unbalanced braces");
  return {
    mathml: `<math xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ""}>${inner}</math>`,
    errors,
  };
}
export function renderMathInText(body: string): {
  html: string;
  formulas: number;
  errors: string[];
} {
  const errors: string[] = [];
  let n = 0;
  const html = body.replace(/\$\$([^$]+)\$\$|\$([^$\n]+)\$/g, (_m, d, s) => {
    const r = latexToMathML(String(d ?? s), d !== undefined);
    errors.push(...r.errors);
    n++;
    return r.mathml;
  });
  return { html, formulas: n, errors };
}

/* ---------- CNT032 diff, CNT034 three-way merge ---------- */
export type DiffOp = { op: "same" | "add" | "del"; text: string };
export function lineDiff(a: string, b: string): DiffOp[] {
  const x = a.split("\n"),
    y = b.split("\n");
  const n = x.length,
    m = y.length;
  if (n * m > 4_000_000)
    return [{ op: "del", text: "(content too large to compare line by line)" }];
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffOp[] = [];
  let i = 0,
    j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ op: "same", text: x[i] });
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: "del", text: x[i++] });
    else out.push({ op: "add", text: y[j++] });
  }
  while (i < n) out.push({ op: "del", text: x[i++] });
  while (j < m) out.push({ op: "add", text: y[j++] });
  return out;
}
export const diffStats = (d: DiffOp[]) => ({
  added: d.filter((x) => x.op === "add").length,
  removed: d.filter((x) => x.op === "del").length,
  unchanged: d.filter((x) => x.op === "same").length,
});
export function threeWayMerge(
  base: string,
  mine: string,
  theirs: string,
): { text: string; conflicts: number; clean: boolean } {
  if (mine === theirs) return { text: mine, conflicts: 0, clean: true };
  if (mine === base) return { text: theirs, conflicts: 0, clean: true };
  if (theirs === base) return { text: mine, conflicts: 0, clean: true };
  const bl = base.split("\n");
  const edits = (side: string) => {
    const m = new Map<number, { del: boolean; add: string[] }>();
    let pos = 0;
    const pending: string[] = [];
    for (const op of lineDiff(base, side)) {
      if (op.op === "same") {
        if (pending.length) {
          const e = m.get(pos - 0) ?? { del: false, add: [] };
          e.add.push(...pending);
          m.set(pos, e);
          pending.length = 0;
        }
        pos++;
      } else if (op.op === "del") {
        const e = m.get(pos) ?? { del: false, add: [] };
        e.del = true;
        if (pending.length) {
          e.add.push(...pending);
          pending.length = 0;
        }
        m.set(pos, e);
        pos++;
      } else pending.push(op.text);
    }
    if (pending.length) {
      const e = m.get(pos) ?? { del: false, add: [] };
      e.add.push(...pending);
      m.set(pos, e);
    }
    return m;
  };
  const em = edits(mine),
    et = edits(theirs);
  const out: string[] = [];
  let conflicts = 0;
  for (let k = 0; k <= bl.length; k++) {
    const a = em.get(k),
      b = et.get(k);
    if (a && b && (a.del !== b.del || a.add.join("\n") !== b.add.join("\n"))) {
      conflicts++;
      out.push(
        "<<<<<<< mine",
        ...a.add,
        ...(a.del || k >= bl.length ? [] : [bl[k]]),
        "=======",
        ...b.add,
        ...(b.del || k >= bl.length ? [] : [bl[k]]),
        ">>>>>>> theirs",
      );
      continue;
    }
    const e = a ?? b;
    if (e) out.push(...e.add);
    if (k < bl.length && !e?.del) out.push(bl[k]);
  }
  return { text: out.join("\n"), conflicts, clean: conflicts === 0 };
}

/* ---------- CNT015/016/018 embeds ---------- */
export type Embed = {
  kind: "document" | "presentation" | "interactive";
  provider: string;
  embedUrl: string;
  sandbox: string;
  width: number;
  height: number;
};
const SANDBOX = "allow-scripts allow-same-origin allow-popups allow-forms";
export function embedFor(kind: Embed["kind"], rawUrl: string): Embed {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error("That is not a valid link.");
  }
  if (u.protocol !== "https:") throw new Error("Embeds must use https.");
  const h = u.hostname.replace(/^www\./, "");
  const path = u.pathname;
  const mk = (provider: string, embedUrl: string, width = 960, height = 600): Embed => ({
    kind,
    provider,
    embedUrl,
    sandbox: SANDBOX,
    width,
    height,
  });
  if (kind === "document") {
    let m;
    if (h === "docs.google.com" && (m = /^\/(document|spreadsheets)\/d\/([\w-]+)/.exec(path)))
      return mk("google-" + m[1], `https://docs.google.com/${m[1]}/d/${m[2]}/preview`, 960, 720);
    if (h === "drive.google.com" && (m = /\/file\/d\/([\w-]+)/.exec(path)))
      return mk("google-drive", `https://drive.google.com/file/d/${m[1]}/preview`, 960, 720);
    if (/\.(docx?|xlsx?|pptx?)$/i.test(path))
      return mk(
        "office-online",
        `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(u.toString())}`,
        960,
        720,
      );
    if (/\.pdf$/i.test(path)) return mk("pdf", u.toString(), 960, 720);
    throw new Error(
      "Documents can be a Google Doc/Sheet/Drive file, an Office file link or a PDF.",
    );
  }
  if (kind === "presentation") {
    let m;
    if (h === "docs.google.com" && (m = /^\/presentation\/d\/([\w-]+)/.exec(path)))
      return mk(
        "google-slides",
        `https://docs.google.com/presentation/d/${m[1]}/embed?start=false&loop=false`,
        960,
        569,
      );
    if (h === "slideshare.net" && path.length > 3) return mk("slideshare", u.toString(), 960, 569);
    if (h === "canva.com" && /\/design\//.test(path))
      return mk(
        "canva",
        `${u.origin}${path.replace(/\/(view|edit)\/?$/, "")}/view?embed`,
        960,
        540,
      );
    if (/\.pptx?$/i.test(path))
      return mk(
        "office-online",
        `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(u.toString())}`,
        960,
        569,
      );
    throw new Error("Presentations can be Google Slides, SlideShare, Canva or a PowerPoint link.");
  }
  let m;
  if (h === "h5p.org" || h.endsWith(".h5p.com")) return mk("h5p", u.toString(), 960, 540);
  if (h === "geogebra.org" && (m = /\/m\/([\w]+)/.exec(path)))
    return mk("geogebra", `https://www.geogebra.org/material/iframe/id/${m[1]}`, 800, 600);
  if (h === "phet.colorado.edu") return mk("phet", u.toString(), 800, 600);
  if (h === "desmos.com") return mk("desmos", u.toString(), 800, 600);
  if (h === "wordwall.net")
    return mk("wordwall", u.toString().replace("/resource/", "/embed/"), 800, 600);
  if (h === "genial.ly" || h === "view.genial.ly") return mk("genially", u.toString(), 960, 600);
  if (h === "youtube.com" || h === "youtu.be") {
    const id = h === "youtu.be" ? path.slice(1) : u.searchParams.get("v");
    if (id) return mk("youtube", `https://www.youtube-nocookie.com/embed/${id}`, 960, 540);
  }
  throw new Error(
    "Interactive content can come from H5P, GeoGebra, PhET, Desmos, Wordwall, Genially or YouTube.",
  );
}
export const iframeHtml = (e: Embed, title: string) =>
  `<iframe src="${escapeHtml(e.embedUrl)}" title="${escapeHtml(title)}" width="${e.width}" height="${e.height}" loading="lazy" sandbox="${e.sandbox}" referrerpolicy="no-referrer" allowfullscreen></iframe>`;

/* ---------- CNT025 time estimate ---------- */
export function estimateMinutes(i: {
  text: string;
  wpm?: number;
  videoSeconds?: number;
  selfChecks?: number;
  images?: number;
  tables?: number;
  formulas?: number;
  explicit?: number | null;
}) {
  const wpm = i.wpm ?? 200;
  const reading = words(stripTags(i.text)) / wpm;
  const extras =
    (i.images ?? 0) * 0.2 +
    (i.tables ?? 0) * 0.75 +
    (i.formulas ?? 0) * 0.3 +
    (i.selfChecks ?? 0) * 1;
  const calc = Math.max(1, Math.ceil(reading + (i.videoSeconds ?? 0) / 60 + extras));
  const minutes = i.explicit && i.explicit > 0 ? i.explicit : calc;
  return {
    minutes,
    calculated: calc,
    source: i.explicit && i.explicit > 0 ? "set by the trainer" : "calculated",
    parts: {
      reading: Math.ceil(reading),
      video: Math.ceil((i.videoSeconds ?? 0) / 60),
      extras: Math.ceil(extras),
    },
  };
}

/* ---------- CNT023/037/038/039 availability ---------- */
export type Availability = {
  visibility: string;
  visibleGroups: string[];
  releaseAt: Date | null;
  releaseAfterDays: number | null;
  expiresAt: Date | null;
  expiryAction: string;
  archived: boolean;
  prerequisites: string[];
};
export type LearnerFacts = {
  role: string;
  groups: string[];
  completedLessonIds: string[];
  releaseAnchorCompletedAt: Date | null;
  enrolledAt: Date | null;
};
export function lessonAvailability(
  a: Availability,
  f: LearnerFacts,
  now = new Date(),
): { available: boolean; reasons: string[]; code: string } {
  const staff = f.role !== "STUDENT" && f.role !== "ALUMNUS" && f.role !== "APPLICANT";
  if (staff) return { available: true, reasons: [], code: "staff" };
  const r: string[] = [];
  let code = "ok";
  if (a.archived) {
    r.push("This lesson has been archived.");
    code = "archived";
  }
  if (a.visibility === "staff") {
    r.push("This lesson is for staff only.");
    code = "visibility";
  }
  if (a.visibility === "groups" && !a.visibleGroups.some((g) => f.groups.includes(g))) {
    r.push("This lesson is not shared with your group.");
    code = "visibility";
  }
  if (a.releaseAt && a.releaseAt > now) {
    r.push(`Opens ${a.releaseAt.toISOString().slice(0, 10)}.`);
    code = "release";
  }
  if (a.releaseAfterDays != null) {
    const anchor = f.releaseAnchorCompletedAt ?? f.enrolledAt;
    if (!anchor || anchor.getTime() + a.releaseAfterDays * 86_400_000 > now.getTime()) {
      r.push(`Opens ${a.releaseAfterDays} day(s) after the earlier step.`);
      code = "release";
    }
  }
  if (a.expiresAt && a.expiresAt <= now && a.expiryAction === "hide") {
    r.push("Access to this lesson has ended.");
    code = "expired";
  }
  const missing = a.prerequisites.filter((p) => !f.completedLessonIds.includes(p));
  if (missing.length) {
    r.push(`Finish ${missing.length} earlier lesson(s) first.`);
    code = "prerequisite";
  }
  return { available: r.length === 0, reasons: r, code };
}
export function prerequisiteCycle(
  graph: Record<string, string[]>,
  lessonId: string,
  proposed: string[],
): string[] | null {
  const g = { ...graph, [lessonId]: proposed };
  const seen = new Set<string>();
  const stack: string[] = [];
  const dfs = (n: string): string[] | null => {
    if (stack.includes(n)) return [...stack.slice(stack.indexOf(n)), n];
    if (seen.has(n)) return null;
    seen.add(n);
    stack.push(n);
    for (const m of g[n] ?? []) {
      const c = dfs(m);
      if (c) return c;
    }
    stack.pop();
    return null;
  };
  return dfs(lessonId);
}

/* ---------- CNT046 accessibility audit of lesson HTML ---------- */
export type A11yFinding = { rule: string; severity: "high" | "medium" | "low"; detail: string };
export function auditLessonHtml(html: string): { findings: A11yFinding[]; score: number } {
  const f: A11yFinding[] = [];
  for (const m of html.matchAll(/<img\b([^>]*)>/gi)) {
    const alt = /\balt\s*=\s*"([^"]*)"/i.exec(m[1]);
    if (!alt)
      f.push({ rule: "img-alt", severity: "high", detail: "An image has no alt attribute." });
    else if (/^\s*(image|photo|picture|img_?\d*|untitled)\s*$/i.test(alt[1]))
      f.push({
        rule: "img-alt-meaningless",
        severity: "medium",
        detail: `Alt text "${alt[1]}" does not describe the image.`,
      });
  }
  let prev = 0;
  for (const m of html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const lv = Number(m[1]);
    if (!stripTags(m[2]))
      f.push({ rule: "empty-heading", severity: "medium", detail: "A heading is empty." });
    if (prev && lv > prev + 1)
      f.push({
        rule: "heading-skip",
        severity: "medium",
        detail: `Heading jumps from h${prev} to h${lv}.`,
      });
    prev = lv;
  }
  for (const m of html.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    if (!/<th\b/i.test(m[0]))
      f.push({ rule: "table-header", severity: "high", detail: "A table has no header cells." });
    if (!/<caption\b/i.test(m[0]))
      f.push({ rule: "table-caption", severity: "low", detail: "A table has no caption." });
  }
  for (const m of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const t = stripTags(m[1]).toLowerCase();
    if (!t) f.push({ rule: "link-empty", severity: "high", detail: "A link has no text." });
    else if (/^(click here|here|read more|more|link)$/.test(t))
      f.push({
        rule: "link-text",
        severity: "medium",
        detail: `Link text "${t}" is not descriptive.`,
      });
  }
  for (const m of html.matchAll(/<iframe\b([^>]*)>/gi))
    if (!/\btitle\s*=\s*"[^"]+"/i.test(m[1]))
      f.push({ rule: "iframe-title", severity: "high", detail: "An embedded frame has no title." });
  for (const m of html.matchAll(/<(video|audio)\b[\s\S]*?(<\/\1>|\/>)/gi))
    if (m[1].toLowerCase() === "video" && !/<track\b[^>]*kind="(captions|subtitles)"/i.test(m[0]))
      f.push({
        rule: "video-captions",
        severity: "high",
        detail: "A video has no captions track.",
      });
  if (/style="[^"]*color\s*:\s*(#fff(fff)?|white)[^"]*"/i.test(html) && !/background/i.test(html))
    f.push({
      rule: "colour-contrast",
      severity: "medium",
      detail: "White text without a set background may be unreadable.",
    });
  if (/<(font|center|marquee|blink)\b/i.test(html))
    f.push({
      rule: "deprecated-markup",
      severity: "low",
      detail: "Presentational tags such as <font> or <center> are used.",
    });
  const weight = { high: 12, medium: 6, low: 2 };
  const score = Math.max(0, 100 - f.reduce((s, x) => s + weight[x.severity], 0));
  return { findings: f, score };
}

/* ---------- CNT048 quality checklist ---------- */
export const QUALITY_ITEMS = [
  { key: "objectives", label: "Learning objectives are stated and match the unit", weight: 3 },
  { key: "accuracy", label: "Content is factually accurate and current", weight: 3 },
  { key: "alignment", label: "Content aligns with the approved unit standard", weight: 3 },
  { key: "accessible", label: "Accessibility audit passes", weight: 2 },
  { key: "language", label: "Language is clear and at the right level", weight: 2 },
  { key: "sources", label: "Sources, licences and attributions are recorded", weight: 2 },
  { key: "activities", label: "Contains at least one self-check or activity", weight: 1 },
  { key: "assessment", label: "Links to an assessment or practice task", weight: 1 },
  { key: "media", label: "Media has captions or transcripts", weight: 2 },
  { key: "inclusive", label: "Examples are inclusive and locally relevant", weight: 1 },
] as const;
export function scoreChecklist(items: Record<string, boolean | undefined>) {
  const total = QUALITY_ITEMS.reduce((s, i) => s + i.weight, 0);
  const got = QUALITY_ITEMS.reduce((s, i) => s + (items[i.key] ? i.weight : 0), 0);
  const answered = QUALITY_ITEMS.filter((i) => items[i.key] !== undefined).length;
  const mustPass = ["accuracy", "alignment"].filter((k) => items[k] === false);
  const score = Math.round((got / total) * 100);
  const verdict =
    answered < QUALITY_ITEMS.length
      ? "incomplete"
      : mustPass.length
        ? "fail"
        : score >= 80
          ? "pass"
          : score >= 60
            ? "changes_requested"
            : "fail";
  return {
    score,
    verdict,
    failedCritical: mustPass,
    missing: QUALITY_ITEMS.filter((i) => items[i.key] === undefined).map((i) => i.key),
  };
}

/* ---------- CNT043/044/045 licence, attribution, citations ---------- */
export const LICENCES: Record<
  string,
  {
    name: string;
    attribution: boolean;
    commercial: boolean;
    derivatives: boolean;
    shareAlike: boolean;
    url: string;
  }
> = {
  "CC0-1.0": {
    name: "CC0 Public Domain",
    attribution: false,
    commercial: true,
    derivatives: true,
    shareAlike: false,
    url: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  "CC-BY-4.0": {
    name: "CC BY 4.0",
    attribution: true,
    commercial: true,
    derivatives: true,
    shareAlike: false,
    url: "https://creativecommons.org/licenses/by/4.0/",
  },
  "CC-BY-SA-4.0": {
    name: "CC BY-SA 4.0",
    attribution: true,
    commercial: true,
    derivatives: true,
    shareAlike: true,
    url: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  "CC-BY-NC-4.0": {
    name: "CC BY-NC 4.0",
    attribution: true,
    commercial: false,
    derivatives: true,
    shareAlike: false,
    url: "https://creativecommons.org/licenses/by-nc/4.0/",
  },
  "CC-BY-ND-4.0": {
    name: "CC BY-ND 4.0",
    attribution: true,
    commercial: true,
    derivatives: false,
    shareAlike: false,
    url: "https://creativecommons.org/licenses/by-nd/4.0/",
  },
  "ALL-RIGHTS-RESERVED": {
    name: "All rights reserved",
    attribution: true,
    commercial: false,
    derivatives: false,
    shareAlike: false,
    url: "",
  },
  "INSTITUTION-OWNED": {
    name: "Owned by the institution",
    attribution: false,
    commercial: true,
    derivatives: true,
    shareAlike: false,
    url: "",
  },
  "LICENSED-INTERNAL": {
    name: "Licensed for internal teaching only",
    attribution: true,
    commercial: false,
    derivatives: false,
    shareAlike: false,
    url: "",
  },
};
export function licenceCheck(
  code: string | null,
  use: { reuseInOtherCourse?: boolean; modify?: boolean; commercial?: boolean },
) {
  const l = code ? LICENCES[code] : undefined;
  const issues: string[] = [];
  if (!l)
    return { known: false, allowed: false, issues: ["Licence is not recorded or not recognised."] };
  if (use.modify && !l.derivatives) issues.push(`${l.name} does not allow changes.`);
  if (use.commercial && !l.commercial) issues.push(`${l.name} does not allow commercial use.`);
  if (use.reuseInOtherCourse && code === "LICENSED-INTERNAL")
    issues.push("Internal licence: reuse is allowed only inside the institution.");
  return {
    known: true,
    allowed: issues.length === 0,
    issues,
    shareAlike: l.shareAlike,
    attributionRequired: l.attribution,
  };
}
export function attributionLine(i: {
  title: string;
  author?: string | null;
  sourceUrl?: string | null;
  licence?: string | null;
  licenceUrl?: string | null;
  changed?: boolean;
}) {
  const l = i.licence ? LICENCES[i.licence] : undefined;
  return [
    `“${i.title}”`,
    i.author ? `by ${i.author}` : "",
    i.sourceUrl ? `(${i.sourceUrl})` : "",
    l
      ? `is licensed under ${l.name}${i.licenceUrl || l.url ? ` (${i.licenceUrl || l.url})` : ""}.`
      : "",
    i.changed ? "Changes were made." : "",
  ]
    .filter(Boolean)
    .join(" ");
}
export type CiteInput = {
  kind: string;
  authors: string[];
  title: string;
  year?: number | null;
  publisher?: string | null;
  url?: string | null;
  accessedAt?: Date | null;
};
const initials = (n: string) => {
  const p = n.trim().split(/\s+/);
  const last = p.pop() ?? "";
  return { last, init: p.map((x) => x[0]?.toUpperCase() + ".").join(" ") };
};
export function formatCitation(
  c: CiteInput,
  style: "apa" | "harvard" | "ieee" = "apa",
  n = 1,
): string {
  const a = c.authors.map(initials);
  const au = !a.length
    ? ""
    : style === "ieee"
      ? a.map((x) => `${x.init} ${x.last}`.trim()).join(", ")
      : a.length > 2
        ? `${a[0].last}, ${a[0].init} et al.`
        : a.map((x) => `${x.last}, ${x.init}`.trim()).join(style === "apa" ? " & " : " and ");
  const yr = c.year ?? "n.d.";
  const acc = c.accessedAt ? ` Accessed ${c.accessedAt.toISOString().slice(0, 10)}.` : "";
  if (style === "ieee")
    return `[${n}] ${au ? au + ", " : ""}"${c.title},"${c.publisher ? " " + c.publisher + "," : ""} ${yr}.${c.url ? " [Online]. Available: " + c.url : ""}`;
  if (style === "harvard")
    return `${au || c.title} (${yr}) ${au ? c.title + "." : ""}${c.publisher ? " " + c.publisher + "." : ""}${c.url ? " Available at: " + c.url + "." : ""}${acc}`
      .replace(/\s+/g, " ")
      .trim();
  return `${au || c.title} (${yr}). ${au ? c.title + "." : ""}${c.publisher ? " " + c.publisher + "." : ""}${c.url ? " " + c.url : ""}${acc}`
    .replace(/\s+/g, " ")
    .trim();
}
export function citationProblems(c: CiteInput): string[] {
  const p: string[] = [];
  if (!c.title.trim()) p.push("A title is needed.");
  if (!c.authors.length && !c.publisher) p.push("Give an author or a publisher.");
  if (c.year && (c.year < 1400 || c.year > new Date().getFullYear() + 1))
    p.push("The year looks wrong.");
  if (c.kind === "web" && !c.url) p.push("A web source needs its link.");
  if (c.url && !/^https?:\/\//.test(c.url)) p.push("The link must start with http or https.");
  return p;
}

/* ---------- CNT056 glossary, CNT057 summary, CNT058 further reading, CNT059 objectives ---------- */
export function linkGlossary(
  html: string,
  terms: { term: string; definition: string; aliases?: string[] }[],
) {
  const sorted = [...terms].sort((a, b) => b.term.length - a.term.length);
  let count = 0;
  const used = new Set<string>();
  const parts = html.split(/(<[^>]+>)/);
  let inAnchor = 0,
    inDfn = 0;
  const out = parts.map((p) => {
    if (p.startsWith("<")) {
      if (/^<a\b/i.test(p)) inAnchor++;
      else if (/^<\/a>/i.test(p)) inAnchor--;
      if (/^<(dfn|abbr)\b/i.test(p)) inDfn++;
      else if (/^<\/(dfn|abbr)>/i.test(p)) inDfn--;
      return p;
    }
    if (inAnchor > 0 || inDfn > 0) return p;
    let seg = p;
    for (const t of sorted) {
      if (used.has(t.term.toLowerCase())) continue;
      for (const name of [t.term, ...(t.aliases ?? [])]) {
        const re = new RegExp(`\\b(${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "i");
        if (re.test(seg)) {
          seg = seg.replace(re, `<dfn title="${escapeHtml(t.definition)}">$1</dfn>`);
          used.add(t.term.toLowerCase());
          count++;
          break;
        }
      }
    }
    return seg;
  });
  return { html: out.join(""), linked: count, terms: [...used] };
}
export function summarise(text: string, maxSentences = 3): string {
  const clean = stripTags(text);
  const sentences = clean.match(/[^.!?]+[.!?]+/g)?.map((s) => s.trim()) ?? (clean ? [clean] : []);
  if (sentences.length <= maxSentences) return sentences.join(" ");
  const freq = new Map<string, number>();
  const stop = new Set(
    "the a an and or of to in on for is are was were be by with as at it this that from which can will".split(
      " ",
    ),
  );
  for (const w of clean.toLowerCase().match(/[a-z']{3,}/g) ?? [])
    if (!stop.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
  const scored = sentences.map((s, i) => ({
    s,
    i,
    sc:
      ((s.toLowerCase().match(/[a-z']{3,}/g) ?? []).reduce((t, w) => t + (freq.get(w) ?? 0), 0) /
        Math.max(8, words(s))) *
      (i === 0 ? 1.3 : 1),
  }));
  return scored
    .sort((a, b) => b.sc - a.sc)
    .slice(0, maxSentences)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s)
    .join(" ");
}
export function readingItemProblems(i: { title: string; url?: string | null; kind?: string }) {
  const p: string[] = [];
  if (!i.title.trim()) p.push("Title is needed.");
  if (i.url && !/^https?:\/\//.test(i.url)) p.push("Link must be http(s).");
  if (i.kind && !["book", "article", "video", "website", "standard", "report"].includes(i.kind))
    p.push("Kind must be book, article, video, website, standard or report.");
  return p;
}
export function objectivesCoverage(
  unitOutcomes: string[],
  lessonObjectives: string[],
  covered: string[],
) {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const objs = lessonObjectives.map(norm);
  const matched = unitOutcomes.filter(
    (o) =>
      covered.includes(o) ||
      objs.some(
        (x) =>
          x === norm(o) || (norm(o).length > 12 && (x.includes(norm(o)) || norm(o).includes(x))),
      ),
  );
  const startsWithVerb = lessonObjectives.filter((o) =>
    /^(identify|describe|explain|apply|calculate|demonstrate|prepare|analy[sz]e|evaluate|create|compare|list|define|construct|perform|use|state|distinguish|interpret|solve|design|assess)\b/i.test(
      o.trim(),
    ),
  );
  return {
    unitOutcomes: unitOutcomes.length,
    matched,
    unmatched: unitOutcomes.filter((o) => !matched.includes(o)),
    measurable: startsWithVerb.length,
    notMeasurable: lessonObjectives.filter((o) => !startsWithVerb.includes(o)),
  };
}

/* ---------- CNT054/055 activities and self-checks ---------- */
export type Activity = {
  kind: "match" | "order" | "hotspot" | "flow";
  pairs?: { left: string; right: string }[];
  items?: string[];
  spots?: { id: string; x: number; y: number; r: number; label: string }[];
  nodes?: { id: string; label: string; next?: string[] }[];
};
export function validateActivity(a: Activity): string[] {
  const p: string[] = [];
  if (a.kind === "match") {
    if ((a.pairs?.length ?? 0) < 2) p.push("Matching needs at least 2 pairs.");
    const l = a.pairs?.map((x) => x.left) ?? [];
    if (new Set(l).size !== l.length) p.push("Left items must be unique.");
  }
  if (a.kind === "order" && (a.items?.length ?? 0) < 3) p.push("Ordering needs at least 3 items.");
  if (a.kind === "hotspot") {
    if (!a.spots?.length) p.push("Add at least one hotspot.");
    for (const s of a.spots ?? [])
      if (s.r <= 0 || s.x < 0 || s.y < 0 || s.x > 100 || s.y > 100)
        p.push(`Hotspot ${s.id} must sit inside the picture (0-100%).`);
  }
  if (a.kind === "flow") {
    const ids = new Set((a.nodes ?? []).map((n) => n.id));
    if (!ids.size) p.push("Add at least one step.");
    for (const n of a.nodes ?? [])
      for (const x of n.next ?? [])
        if (!ids.has(x)) p.push(`Step ${n.id} points to missing step ${x}.`);
  }
  return p;
}
export function gradeActivity(
  a: Activity,
  r: Record<string, unknown>,
): { score: number; max: number; detail: string[] } {
  if (a.kind === "match") {
    const m = (r.matches ?? {}) as Record<string, string>;
    const d: string[] = [];
    let s = 0;
    for (const p of a.pairs ?? []) {
      if (m[p.left] === p.right) s++;
      else d.push(`${p.left} is not matched correctly.`);
    }
    return { score: s, max: a.pairs?.length ?? 0, detail: d };
  }
  if (a.kind === "order") {
    const ord = (r.order ?? []) as string[];
    const want = a.items ?? [];
    let s = 0;
    want.forEach((x, i) => {
      if (ord[i] === x) s++;
    });
    return {
      score: s,
      max: want.length,
      detail: want.filter((x, i) => ord[i] !== x).map((x) => `"${x}" is in the wrong place.`),
    };
  }
  if (a.kind === "hotspot") {
    const clicks = (r.clicks ?? []) as { x: number; y: number }[];
    let s = 0;
    const d: string[] = [];
    for (const sp of a.spots ?? []) {
      if (clicks.some((c) => Math.hypot(c.x - sp.x, c.y - sp.y) <= sp.r)) s++;
      else d.push(`Missed: ${sp.label}`);
    }
    return { score: s, max: a.spots?.length ?? 0, detail: d };
  }
  const path = (r.path ?? []) as string[];
  const nodes = a.nodes ?? [];
  let ok = 0;
  for (let i = 0; i < path.length - 1; i++)
    if (nodes.find((n) => n.id === path[i])?.next?.includes(path[i + 1])) ok++;
  return { score: ok, max: Math.max(0, nodes.length - 1), detail: [] };
}
export type SelfCheck = {
  kind: "single" | "multi" | "truefalse" | "short";
  options: string[];
  answer: unknown;
};
export function gradeSelfCheck(
  c: SelfCheck,
  response: unknown,
): { correct: boolean; partial: number } {
  if (c.kind === "single" || c.kind === "truefalse")
    return { correct: response === c.answer, partial: response === c.answer ? 1 : 0 };
  if (c.kind === "multi") {
    const want = new Set((c.answer as number[]) ?? []);
    const got = new Set((response as number[]) ?? []);
    const hit = [...got].filter((x) => want.has(x)).length,
      wrong = [...got].filter((x) => !want.has(x)).length;
    const part = Math.max(0, (hit - wrong) / Math.max(1, want.size));
    return { correct: hit === want.size && wrong === 0, partial: Math.round(part * 100) / 100 };
  }
  const norm = (s: unknown) =>
    String(s ?? "")
      .toLowerCase()
      .trim()
      .replace(/\s+/g, " ");
  const answers = (Array.isArray(c.answer) ? c.answer : [c.answer]).map(norm);
  const ok = answers.includes(norm(response));
  return { correct: ok, partial: ok ? 1 : 0 };
}
export function selfCheckProblems(c: {
  kind: string;
  prompt: string;
  options: string[];
  answer: unknown;
}): string[] {
  const p: string[] = [];
  if (!c.prompt.trim()) p.push("Write the question.");
  if ((c.kind === "single" || c.kind === "multi") && c.options.length < 2)
    p.push("Give at least 2 options.");
  if (
    c.kind === "single" &&
    (typeof c.answer !== "number" || c.answer < 0 || c.answer >= c.options.length)
  )
    p.push("The answer must be one of the options.");
  if (c.kind === "multi" && (!Array.isArray(c.answer) || !c.answer.length))
    p.push("Pick the correct options.");
  if (c.kind === "truefalse" && typeof c.answer !== "boolean")
    p.push("True/false needs true or false as the answer.");
  if (
    c.kind === "short" &&
    !String(Array.isArray(c.answer) ? c.answer[0] : (c.answer ?? "")).trim()
  )
    p.push("Give the expected answer.");
  return p;
}

/* ---------- CNT050/051 export and print ---------- */
export type ExportLesson = {
  id: string;
  title: string;
  body: string;
  html: string;
  objectives: string[];
  summary?: string | null;
  glossary: { term: string; definition: string }[];
  citations: string[];
  further: { title: string; url?: string | null }[];
  licence?: string | null;
  attribution?: string | null;
  minutes?: number | null;
};
export function exportLesson(l: ExportLesson, format: "html" | "markdown" | "json" | "text") {
  if (format === "json")
    return {
      type: "application/json",
      ext: "json",
      body: JSON.stringify(
        { schema: "measur.lesson.v1", ...l, exportedAt: new Date().toISOString() },
        null,
        2,
      ),
    };
  if (format === "markdown")
    return {
      type: "text/markdown",
      ext: "md",
      body: [
        `# ${l.title}`,
        l.minutes ? `*About ${l.minutes} minutes*` : "",
        l.objectives.length ? "## Objectives\n" + l.objectives.map((o) => `- ${o}`).join("\n") : "",
        l.summary ? `> ${l.summary}` : "",
        l.body,
        l.glossary.length
          ? "## Key terms\n" + l.glossary.map((g) => `- **${g.term}**: ${g.definition}`).join("\n")
          : "",
        l.further.length
          ? "## Further reading\n" +
            l.further.map((f) => `- ${f.url ? `[${f.title}](${f.url})` : f.title}`).join("\n")
          : "",
        l.citations.length ? "## References\n" + l.citations.map((c) => `- ${c}`).join("\n") : "",
        l.attribution ? `---\n${l.attribution}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  if (format === "text")
    return {
      type: "text/plain",
      ext: "txt",
      body: `${l.title}\n${"=".repeat(l.title.length)}\n\n${stripTags(l.html || l.body)}\n`,
    };
  return { type: "text/html", ext: "html", body: printableHtml(l) };
}
export function printableHtml(l: ExportLesson): string {
  const css =
    'body{font:12pt/1.5 Georgia,serif;max-width:42em;margin:2em auto;color:#000}h1{font-size:20pt}h2{font-size:15pt;margin-top:1.5em}img{max-width:100%}table{border-collapse:collapse;width:100%}th,td{border:1px solid #000;padding:4px 6px;text-align:left}a{color:#000}a[href^=http]::after{content:" (" attr(href) ")";font-size:9pt}iframe,video,audio,.no-print{display:none}@page{margin:2cm}footer{margin-top:2em;font-size:9pt;border-top:1px solid #000;padding-top:.5em}';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(l.title)}</title><style>${css}</style></head><body><h1>${escapeHtml(l.title)}</h1>${l.minutes ? `<p><em>About ${l.minutes} minutes</em></p>` : ""}${l.objectives.length ? `<h2>Objectives</h2><ul>${l.objectives.map((o) => `<li>${escapeHtml(o)}</li>`).join("")}</ul>` : ""}${l.summary ? `<p><strong>Summary:</strong> ${escapeHtml(l.summary)}</p>` : ""}<main>${sanitizeHtml(l.html).html}</main>${l.glossary.length ? `<h2>Key terms</h2><dl>${l.glossary.map((g) => `<dt>${escapeHtml(g.term)}</dt><dd>${escapeHtml(g.definition)}</dd>`).join("")}</dl>` : ""}${l.further.length ? `<h2>Further reading</h2><ul>${l.further.map((f) => `<li>${escapeHtml(f.title)}${f.url ? ` — ${escapeHtml(f.url)}` : ""}</li>`).join("")}</ul>` : ""}${l.citations.length ? `<h2>References</h2><ol>${l.citations.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}</ol>` : ""}<footer>${escapeHtml(l.attribution ?? l.licence ?? "")}</footer></body></html>`;
}

/* ---------- CNT052/053 translation and localisation ---------- */
export const LOCALES: Record<
  string,
  { name: string; rtl: boolean; currency: string; decimal: string; date: string }
> = {
  en: { name: "English", rtl: false, currency: "KES", decimal: ".", date: "dd/MM/yyyy" },
  "en-KE": {
    name: "English (Kenya)",
    rtl: false,
    currency: "KES",
    decimal: ".",
    date: "dd/MM/yyyy",
  },
  sw: { name: "Kiswahili", rtl: false, currency: "KES", decimal: ".", date: "dd/MM/yyyy" },
  fr: { name: "Français", rtl: false, currency: "EUR", decimal: ",", date: "dd/MM/yyyy" },
  ar: { name: "العربية", rtl: true, currency: "SAR", decimal: ".", date: "dd/MM/yyyy" },
  so: { name: "Soomaali", rtl: false, currency: "SOS", decimal: ".", date: "dd/MM/yyyy" },
};
export function translationStatus(
  sourceHashNow: string,
  t: { sourceHash: string; status: string },
) {
  return t.sourceHash === sourceHashNow
    ? t.status === "published"
      ? "current"
      : "draft"
    : "outdated";
}
export function translationProblems(src: string, dst: string): string[] {
  const p: string[] = [];
  if (!dst.trim()) p.push("Translation is empty.");
  const tags = (s: string) =>
    (s.match(/<\/?[a-z][a-z0-9]*/gi) ?? [])
      .map((x) => x.toLowerCase())
      .sort()
      .join(",");
  if (tags(src) !== tags(dst)) p.push("The HTML structure differs from the source.");
  const nums = (s: string) => (stripTags(s).match(/\d+(?:[.,]\d+)?/g) ?? []).sort().join(",");
  if (nums(src) !== nums(dst)) p.push("Numbers differ from the source: check figures and units.");
  if (src.length > 200 && dst.length < src.length * 0.3)
    p.push("The translation is much shorter than the source.");
  return p;
}
export function localise(text: string, locale: string): string {
  const l = LOCALES[locale] ?? LOCALES.en;
  const loc = locale === "en" ? "en-KE" : locale;
  return text
    .replace(/\{currency:([A-Z]{3}):(-?[\d.]+)\}/g, (_m, c, n) =>
      new Intl.NumberFormat(loc, { style: "currency", currency: c || l.currency }).format(
        Number(n),
      ),
    )
    .replace(/\{number:(-?[\d.]+)\}/g, (_m, n) => new Intl.NumberFormat(loc).format(Number(n)))
    .replace(/\{date:(\d{4}-\d{2}-\d{2})\}/g, (_m, d) =>
      new Intl.DateTimeFormat(loc, { dateStyle: "long", timeZone: "UTC" }).format(
        new Date(d + "T00:00:00Z"),
      ),
    )
    .replace(/\{percent:(-?[\d.]+)\}/g, (_m, n) =>
      new Intl.NumberFormat(loc, { style: "percent", maximumFractionDigits: 1 }).format(
        Number(n) / 100,
      ),
    );
}

/* ---------- CNT060 change notifications ---------- */
export function changeDigest(oldBody: string, newBody: string) {
  const d = lineDiff(stripTags(oldBody), stripTags(newBody));
  const s = diffStats(d);
  const size = s.added + s.removed;
  const level = size === 0 ? "none" : size <= 2 ? "minor" : size <= 12 ? "moderate" : "major";
  const heads = d
    .filter((x) => x.op === "add")
    .map((x) => x.text.trim())
    .filter(Boolean)
    .slice(0, 2);
  return { level, ...s, preview: heads.map((h) => h.slice(0, 80)).join(" · ") };
}
