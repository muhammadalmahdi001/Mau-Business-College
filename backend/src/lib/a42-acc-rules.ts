// A42 ACC — pure rules for the accessibility features: a JSX tag scanner for source audits, WCAG contrast maths, text-spacing limits, media-alternative gaps, document checklist scoring, exam arrangements and conformance verdicts. No database imports.
export type Finding = {
  file: string;
  line: number;
  rule: string;
  detail: string;
  severity: "high" | "medium" | "low";
};
export type Tag = {
  tag: string;
  attrs: string;
  line: number;
  selfClose: boolean;
  end: number;
  start: number;
};
const lineOf = (s: string, i: number) => {
  let n = 1;
  for (let k = 0; k < i; k++) if (s.charCodeAt(k) === 10) n++;
  return n;
};
/** Scan JSX/HTML for opening tags of the given names. Handles `{...}` expressions and quoted strings inside attributes, so `onClick={() => x}` does not end the tag early. */
export function tags(src: string, names: string[]): Tag[] {
  const out: Tag[] = [];
  const want = new Set(names);
  const re = /<([A-Za-z][A-Za-z0-9]*)(?=[\s/>])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (!want.has(m[1])) continue;
    const ls = src.lastIndexOf("\n", m.index) + 1;
    if (/^\s*(\/\/|\*|\/\*)/.test(src.slice(ls, m.index))) continue;
    let i = m.index + m[0].length,
      depth = 0,
      q = "";
    const start = i;
    for (; i < src.length; i++) {
      const c = src[i];
      if (q) {
        if (c === q && src[i - 1] !== "\\") q = "";
        continue;
      }
      if (depth === 0 && (c === '"' || c === "'")) {
        q = c;
        continue;
      }
      if (c === "{") depth++;
      else if (c === "}") depth = Math.max(0, depth - 1);
      else if (depth === 0 && c === ">") break;
      if (depth > 0 && (c === '"' || c === "'" || c === "`")) {
        q = c;
      }
    }
    const attrs = src.slice(start, i);
    out.push({
      tag: m[1],
      attrs,
      start: m.index,
      line: lineOf(src, m.index),
      selfClose: attrs.trimEnd().endsWith("/"),
      end: i + 1,
    });
  }
  return out;
}
export const hasAttr = (a: string, name: string) =>
  new RegExp(`(^|\\s)${name}(\\s*=|\\s|/|$)`).test(a);
const F = (
  file: string,
  line: number,
  rule: string,
  detail: string,
  severity: Finding["severity"] = "medium",
): Finding => ({ file, line, rule, detail, severity });
const isSpread = (a: string) => /\{\s*\.\.\./.test(a);

/** ACC001 — click handlers on non-interactive elements need role, tabIndex and a key handler; positive tabIndex breaks order. */
export function keyboardFindings(file: string, src: string): Finding[] {
  const o: Finding[] = [];
  for (const t of tags(src, ["div", "span", "li", "td", "tr", "p", "img", "section", "article"])) {
    if (!hasAttr(t.attrs, "onClick") || isSpread(t.attrs)) continue;
    if (
      /role\s*=\s*["{]\s*["']?(dialog|alertdialog|presentation|none)/.test(t.attrs) ||
      /onClick\s*=\s*\{\s*\(?\s*\w*\s*\)?\s*=>\s*\w+\.stopPropagation\(\)\s*\}/.test(t.attrs)
    )
      continue;
    const role = /role\s*=\s*["{]?\s*["']?(button|link|menuitem|tab|option|checkbox|switch)/.test(
      t.attrs,
    );
    if (
      !role ||
      !hasAttr(t.attrs, "tabIndex") ||
      !(
        hasAttr(t.attrs, "onKeyDown") ||
        hasAttr(t.attrs, "onKeyUp") ||
        hasAttr(t.attrs, "onKeyPress")
      )
    )
      o.push(
        F(
          file,
          t.line,
          "keyboard-operable",
          `<${t.tag}> has onClick but is missing ${[!role && "a button/link role", !hasAttr(t.attrs, "tabIndex") && "tabIndex", !(hasAttr(t.attrs, "onKeyDown") || hasAttr(t.attrs, "onKeyUp")) && "a key handler"].filter(Boolean).join(", ")}`,
          "high",
        ),
      );
  }
  for (const t of tags(src, ["div", "span", "button", "a", "input"])) {
    const m = /tabIndex\s*=\s*\{?\s*["']?(-?\d+)/.exec(t.attrs);
    if (m && Number(m[1]) > 0)
      o.push(
        F(
          file,
          t.line,
          "tabindex-order",
          `tabIndex=${m[1]} overrides the natural tab order`,
          "medium",
        ),
      );
  }
  return o;
}
/** ACC002/ACC003 — landmarks, headings and screen-reader names. */
export function semanticFindings(file: string, src: string, isPage: boolean): Finding[] {
  const o: Finding[] = [];
  const h = tags(src, ["h1", "h2", "h3", "h4", "h5", "h6"]);
  const levels = h.map((x) => Number(x.tag[1]));
  if (isPage && levels.length && !levels.includes(1) && !/<(PageHeader|PageTitle|Hero)\b/.test(src))
    o.push(F(file, h[0].line, "page-heading", "page has headings but no h1", "low"));
  for (let i = 1; i < levels.length; i++)
    if (levels[i] - levels[i - 1] > 1)
      o.push(
        F(
          file,
          h[i].line,
          "heading-skip",
          `heading jumps from h${levels[i - 1]} to h${levels[i]}`,
          "low",
        ),
      );
  for (const t of tags(src, ["button"]))
    if (
      !isSpread(t.attrs) &&
      !t.selfClose &&
      !hasAttr(t.attrs, "aria-label") &&
      !hasAttr(t.attrs, "aria-labelledby") &&
      !hasAttr(t.attrs, "title")
    ) {
      const close = src.indexOf("</button>", t.end);
      const body = src.slice(t.end, close < 0 ? t.end + 80 : close);
      if (
        !body
          .replace(/<[^>]*>/g, "")
          .replace(/\{[^}]*\}/g, "x")
          .trim()
      )
        o.push(
          F(
            file,
            t.line,
            "button-name",
            "button has no text or accessible name (icon-only)",
            "high",
          ),
        );
    }
  for (const t of tags(src, ["a"]))
    if (/target\s*=\s*["']_blank["']/.test(t.attrs) && !/rel\s*=/.test(t.attrs))
      o.push(F(file, t.line, "link-rel", "target=_blank without rel=noopener", "low"));
  for (const t of tags(src, ["iframe"]))
    if (!hasAttr(t.attrs, "title"))
      o.push(F(file, t.line, "iframe-title", "iframe has no title", "medium"));
  return o;
}
/** ACC004 — images need alt (empty alt allowed only when marked decorative). */
export function altFindings(file: string, src: string): Finding[] {
  return tags(src, ["img"])
    .filter((t) => !hasAttr(t.attrs, "alt") && !isSpread(t.attrs))
    .map((t) => F(file, t.line, "img-alt", "<img> has no alt attribute", "high"));
}
/** ACC005 — form controls need a programmatic label. */
export function labelFindings(file: string, src: string): Finding[] {
  const o: Finding[] = [];
  const labelFor = new Set(
    [...src.matchAll(/<label\b[^>]*\bhtmlFor\s*=\s*["{']+([^"'}]+)/g)].map((m) => m[1]),
  );
  const wrapped = [...src.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)].map((m) => m[1]);
  for (const t of tags(src, ["input", "select", "textarea"])) {
    if (isSpread(t.attrs)) continue;
    const type = /type\s*=\s*["']([a-z]+)/.exec(t.attrs)?.[1] ?? "text";
    if (["hidden", "submit", "button", "reset", "image"].includes(type)) continue;
    const id = /\bid\s*=\s*["{']+([^"'}]+)/.exec(t.attrs)?.[1];
    const before = src.slice(Math.max(0, t.start - 1500), t.start);
    const lastOpen = Math.max(
      before.lastIndexOf("<label"),
      before.lastIndexOf("<L "),
      before.lastIndexOf("<Field"),
      before.lastIndexOf("<FormField"),
      before.lastIndexOf("<Labeled"),
      before.lastIndexOf("<FieldLabel"),
    );
    const lastClose = Math.max(
      before.lastIndexOf("</label>"),
      before.lastIndexOf("</L>"),
      before.lastIndexOf("</Field>"),
      before.lastIndexOf("</FormField>"),
      before.lastIndexOf("</Labeled>"),
      before.lastIndexOf("</FieldLabel>"),
    );
    const inWrapper = lastOpen > lastClose;
    const ok =
      inWrapper ||
      hasAttr(t.attrs, "aria-label") ||
      hasAttr(t.attrs, "aria-labelledby") ||
      (id && labelFor.has(id)) ||
      wrapped.some(
        (w) =>
          w.includes(`<${t.tag}`) && w.includes(t.attrs.slice(0, Math.min(30, t.attrs.length))),
      );
    if (!ok)
      o.push(
        F(
          file,
          t.line,
          "form-label",
          `<${t.tag}${type !== "text" ? ` type=${type}` : ""}> has no label, aria-label or aria-labelledby${hasAttr(t.attrs, "placeholder") ? " (placeholder alone is not a label)" : ""}`,
          "high",
        ),
      );
  }
  return o;
}
/** ACC006 — outline removed with no replacement indicator. */
export function focusFindings(file: string, src: string): Finding[] {
  const o: Finding[] = [];
  const lines = src.split("\n");
  lines.forEach((l, i) => {
    if (/outline\s*:\s*(none|0)\b/.test(l) && !/focus-visible/.test(l)) {
      const near = [
        l.replace(/outline\s*:\s*(none|0)[^;]*;?/, ""),
        ...lines.slice(Math.max(0, i - 2), i),
        ...lines.slice(i + 1, i + 3),
      ].join(" ");
      if (!/(box-shadow|border|ring|outline\s*:\s*[1-9])/.test(near))
        o.push(
          F(file, i + 1, "focus-removed", "outline removed without a visible replacement", "high"),
        );
    }
    if (
      /\b(focus:outline-none)\b/.test(l) &&
      !/(focus:ring|focus-visible:ring|focus:border|focus:shadow|focus-visible:outline)/.test(l)
    )
      o.push(
        F(
          file,
          i + 1,
          "focus-removed",
          "focus:outline-none without ring/border replacement",
          "medium",
        ),
      );
  });
  return o;
}
/** ACC013 — animation without a reduced-motion path. */
export function motionFindings(file: string, src: string): Finding[] {
  const o: Finding[] = [];
  const anim = /(@keyframes|animation\s*:|animate-(spin|pulse|bounce|ping)|transition)/.test(src);
  const guarded = /(prefers-reduced-motion|motion-reduce:|a11y-reduce-motion|reducedMotion)/.test(
    src,
  );
  if (/\.css$/.test(file) && anim && !guarded)
    o.push(
      F(
        file,
        1,
        "reduced-motion",
        "animation or transition with no prefers-reduced-motion rule in this file",
        "medium",
      ),
    );
  for (const t of tags(src, ["video", "audio"]))
    if (
      /(^|\s)(autoPlay|autoplay)(\s*=|\s|\/|$)/.test(t.attrs) &&
      !/(^|\s)muted(\s*=|\s|\/|$)/.test(t.attrs)
    )
      o.push(F(file, t.line, "autoplay", "media autoplays with sound", "high"));
  return o;
}
/** ACC028 — tables need header cells; charts need a text alternative. */
export function tableFindings(file: string, src: string): Finding[] {
  const o: Finding[] = [];
  for (const t of tags(src, ["table"])) {
    const close = src.indexOf("</table>", t.end),
      rest = src.slice(t.end, close < 0 ? src.length : close);
    if (!/<th[\s>]/.test(rest) && !/<(Th|TableHead|HeaderCell)\b/.test(rest))
      o.push(F(file, t.line, "table-headers", "<table> has no <th> header cells", "high"));
  }
  for (const t of tags(src, ["svg", "canvas"]))
    if (
      !/aria-hidden|role\s*=\s*["']img["']|aria-label|<title/.test(
        t.attrs + src.slice(t.end, t.end + 160),
      )
    )
      o.push(
        F(file, t.line, "chart-alt", `<${t.tag}> graphic has no role="img" with a label`, "low"),
      );
  return o;
}
/** ACC027 — media elements. */
export function mediaFindings(file: string, src: string): Finding[] {
  const o: Finding[] = [];
  for (const t of tags(src, ["video"])) {
    if (!hasAttr(t.attrs, "controls") && !isSpread(t.attrs))
      o.push(F(file, t.line, "video-controls", "<video> has no controls", "high"));
    const close = src.indexOf("</video>", t.end),
      rest = src.slice(t.end, close < 0 ? t.end + 400 : close);
    if (!/<track\b/.test(rest) && !/CaptionTrack|captions/i.test(rest))
      o.push(F(file, t.line, "video-captions", "<video> has no <track kind=captions>", "high"));
  }
  for (const t of tags(src, ["audio"]))
    if (!hasAttr(t.attrs, "controls") && !isSpread(t.attrs))
      o.push(F(file, t.line, "audio-controls", "<audio> has no controls", "high"));
  return o;
}
/** ACC029 — notification surfaces announce changes. */
export function notificationFindings(file: string, src: string): Finding[] {
  const o: Finding[] = [];
  if (!/(notif|toast|alert|snackbar|banner)/i.test(file)) return o;
  if (
    !/(aria-live|role\s*=\s*(["'](status|alert|log)["']|\{[^}]*["'](status|alert|log)["']))/.test(
      src,
    )
  )
    o.push(
      F(
        file,
        1,
        "live-region",
        "notification surface has no aria-live or role=status/alert",
        "high",
      ),
    );
  if (
    /\b(red|green)-\d{3}\b/.test(src) &&
    !/(Error|Success|Warning|Info|error|success|warning)\b[^\n]{0,40}</.test(src)
  )
    o.push(F(file, 1, "colour-only", "state may be shown by colour alone", "low"));
  return o;
}
/** ACC014 — authentication must not need memory/cognitive tests or block paste. */
export function authFindings(file: string, src: string): Finding[] {
  const o: Finding[] = [];
  if (/onPaste\s*=\s*\{[^}]*preventDefault/.test(src))
    o.push(F(file, 1, "paste-blocked", "paste is blocked on a sign-in field", "high"));
  for (const t of tags(src, ["input"])) {
    const type = /type\s*=\s*["']([a-z]+)/.exec(t.attrs)?.[1];
    if (type === "password" && !/autoComplete\s*=/.test(t.attrs))
      o.push(
        F(
          file,
          t.line,
          "autocomplete",
          "password field has no autoComplete hint (current-password / new-password / one-time-code)",
          "medium",
        ),
      );
    if (
      (type === "email" || /name\s*=\s*["'](email|username)/.test(t.attrs)) &&
      !/autoComplete\s*=/.test(t.attrs)
    )
      o.push(F(file, t.line, "autocomplete", "identifier field has no autoComplete hint", "low"));
  }
  if (/(captcha|recaptcha|hcaptcha)/i.test(src) && !/(audio|alternative|fallback)/i.test(src))
    o.push(F(file, 1, "captcha", "CAPTCHA without a non-visual alternative", "high"));
  return o;
}
/** ACC024 — mobile: viewport, text zoom, target sizes. */
export function mobileFindings(file: string, src: string): Finding[] {
  const o: Finding[] = [];
  if (/index\.html$/.test(file)) {
    if (!/name=["']viewport["']/.test(src))
      o.push(F(file, 1, "viewport", "no viewport meta tag", "high"));
    if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/.test(src))
      o.push(F(file, 1, "zoom-blocked", "pinch zoom is disabled", "high"));
  }
  if (/\.css$/.test(file)) {
    if (/pointer\s*:\s*coarse/.test(src) && !/min-height\s*:\s*(4[4-9]|[5-9]\d)px/.test(src))
      o.push(
        F(file, 1, "target-size", "coarse-pointer rule without a 44px minimum target", "medium"),
      );
    if (/-webkit-text-size-adjust\s*:\s*\d/.test(src))
      o.push(F(file, 1, "text-size-adjust", "fixed text-size-adjust blocks text scaling", "low"));
  }
  for (const t of tags(src, ["div", "section", "main"]))
    if (/style\s*=\s*\{\{[^}]*width\s*:\s*["']?\d{4,}px/.test(t.attrs))
      o.push(
        F(
          file,
          t.line,
          "fixed-width",
          "fixed pixel width over 999px forces horizontal scrolling on phones",
          "medium",
        ),
      );
  return o;
}
export const AUDITS = {
  keyboard: keyboardFindings,
  alt: altFindings,
  labels: labelFindings,
  focus: focusFindings,
  motion: motionFindings,
  tables: tableFindings,
  media: mediaFindings,
  notifications: notificationFindings,
  auth: authFindings,
  mobile: mobileFindings,
} as const;
export const summarise = (f: Finding[], scanned: number) => {
  const byRule: Record<string, number> = {},
    byFile: Record<string, number> = {};
  for (const x of f) {
    byRule[x.rule] = (byRule[x.rule] ?? 0) + 1;
    byFile[x.file] = (byFile[x.file] ?? 0) + 1;
  }
  return {
    scanned,
    findings: f.length,
    high: f.filter((x) => x.severity === "high").length,
    byRule,
    worstFiles: Object.entries(byFile)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([file, count]) => ({ file, count })),
  };
};

/* ---- ACC007 contrast ---- */
export function parseColour(s: string): [number, number, number] | null {
  const h = s.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(h);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16)) as [number, number, number];
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(h);
  if (m)
    return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as [number, number, number];
  m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(h);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}
export const luminance = ([r, g, b]: [number, number, number]) => {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
export function contrastRatio(a: string, b: string): number | null {
  const x = parseColour(a),
    y = parseColour(b);
  if (!x || !y) return null;
  const [l1, l2] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100;
}
export const contrastLevel = (ratio: number, large = false) =>
  ratio >= (large ? 4.5 : 7) ? "AAA" : ratio >= (large ? 3 : 4.5) ? "AA" : "fail";
/** Blend a foreground with opacity (0-1) over a background; used for Tailwind `text-ink/60`. */
export function blend(fg: string, bg: string, alpha: number): string | null {
  const f = parseColour(fg),
    b = parseColour(bg);
  if (!f || !b) return null;
  const c = f.map((v, i) => Math.round(v * alpha + b[i] * (1 - alpha)));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
export type Pair = { name: string; fg: string; bg: string; alpha?: number; large?: boolean };
export function checkPairs(pairs: Pair[]) {
  return pairs.map((p) => {
    const fg = p.alpha != null && p.alpha < 1 ? blend(p.fg, p.bg, p.alpha) : p.fg;
    const r = fg ? contrastRatio(fg, p.bg) : null;
    return {
      name: p.name,
      fg: fg ?? p.fg,
      bg: p.bg,
      ratio: r,
      level: r == null ? "unreadable colour" : contrastLevel(r, p.large),
      passesAA: r != null && r >= (p.large ? 3 : 4.5),
    };
  });
}
/** Pull `name: #hex` colour pairs out of a tailwind config object literal's `colors` block. */
export function tailwindColours(src: string): Record<string, string> {
  const o: Record<string, string> = {};
  for (const m of src.matchAll(/["']?([A-Za-z][\w-]*)["']?\s*:\s*["'](#[0-9a-fA-F]{3,8})["']/g))
    o[m[1]] = m[2];
  for (const m of src.matchAll(/DEFAULT\s*:\s*["'](#[0-9a-fA-F]{3,8})["']/g)) o.DEFAULT = m[1];
  return o;
}

/* ---- ACC012 text presentation (WCAG 1.4.12 floors) ---- */
export type TextPresentation = {
  letterSpacing: number;
  wordSpacing: number;
  paragraphSpacing: number;
  lineHeight: number;
  maxLineChars: number;
  fontFamily: string;
  textAlign: string;
};
export const FONT_CHOICES = ["default", "readable", "dyslexia", "serif", "mono"] as const;
export const ALIGN_CHOICES = ["start", "left"] as const;
export const TEXT_DEFAULTS: TextPresentation = {
  letterSpacing: 0,
  wordSpacing: 0,
  paragraphSpacing: 1,
  lineHeight: 1.5,
  maxLineChars: 0,
  fontFamily: "default",
  textAlign: "start",
};
export function textProblem(t: Partial<TextPresentation>): string | null {
  if (t.letterSpacing != null && !(t.letterSpacing >= 0 && t.letterSpacing <= 0.3))
    return "Letter spacing is 0 to 0.3 em.";
  if (t.wordSpacing != null && !(t.wordSpacing >= 0 && t.wordSpacing <= 0.6))
    return "Word spacing is 0 to 0.6 em.";
  if (t.paragraphSpacing != null && !(t.paragraphSpacing >= 1 && t.paragraphSpacing <= 3))
    return "Paragraph spacing is 1 to 3 em.";
  if (t.lineHeight != null && !(t.lineHeight >= 1.2 && t.lineHeight <= 2.5))
    return "Line height is 1.2 to 2.5.";
  if (
    t.maxLineChars != null &&
    !(t.maxLineChars === 0 || (t.maxLineChars >= 40 && t.maxLineChars <= 120))
  )
    return "Line length is 0 (off) or 40 to 120 characters.";
  if (t.fontFamily != null && !(FONT_CHOICES as readonly string[]).includes(t.fontFamily))
    return `Fonts: ${FONT_CHOICES.join(", ")}.`;
  if (t.textAlign != null && !(ALIGN_CHOICES as readonly string[]).includes(t.textAlign))
    return "Text alignment is start or left (never justified).";
  return null;
}
export const meetsWcag1412 = (t: TextPresentation) =>
  t.lineHeight >= 1.5 &&
  t.paragraphSpacing >= 2 &&
  t.letterSpacing >= 0.12 &&
  t.wordSpacing >= 0.16;
export const FONT_STACKS: Record<string, string> = {
  default: "",
  readable: '"Atkinson Hyperlegible", Verdana, sans-serif',
  dyslexia: '"OpenDyslexic", "Atkinson Hyperlegible", "Comic Sans MS", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"Courier New", monospace',
};
export function cssVars(t: TextPresentation): Record<string, string> {
  const v: Record<string, string> = {
    "--a11y-letter-spacing": `${t.letterSpacing}em`,
    "--a11y-word-spacing": `${t.wordSpacing}em`,
    "--a11y-paragraph-spacing": `${t.paragraphSpacing}em`,
    "--a11y-line-height": String(t.lineHeight),
    "--a11y-text-align": t.textAlign,
  };
  if (t.maxLineChars) v["--a11y-max-line"] = `${t.maxLineChars}ch`;
  if (FONT_STACKS[t.fontFamily]) v["--a11y-font"] = FONT_STACKS[t.fontFamily];
  return v;
}

/* ---- ACC008/009/010/022 media alternatives ---- */
export const ALT_KINDS = [
  "caption",
  "transcript",
  "audio_description",
  "sign_language",
  "alt_text",
  "plain_text",
] as const;
export const REQUIRED_ALTS: Record<string, string[]> = {
  video: ["caption", "transcript", "audio_description"],
  audio: ["transcript"],
  interactive: ["plain_text"],
  reading: [],
  scorm: ["plain_text"],
};
export function altProblem(a: {
  kind: string;
  language?: string;
  body?: string | null;
  url?: string | null;
  mediaAssetId?: string | null;
}): string | null {
  if (!(ALT_KINDS as readonly string[]).includes(a.kind)) return `Kinds: ${ALT_KINDS.join(", ")}.`;
  if (a.language && !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(a.language))
    return "Language is a code such as en or sw.";
  if (!a.body?.trim() && !a.url && !a.mediaAssetId)
    return "Give the text, a link or an uploaded file.";
  if (a.kind === "caption" && a.body && !captionCuesOk(a.body) && !a.url && !a.mediaAssetId)
    return "Captions need WebVTT or SRT timing lines (00:00:01.000 --> 00:00:04.000).";
  return null;
}
export const captionCuesOk = (b: string) =>
  /\d{1,2}:\d{2}(:\d{2})?[.,]\d{3}\s*-->\s*\d{1,2}:\d{2}(:\d{2})?[.,]\d{3}/.test(b);
export function parseCues(b: string) {
  const cues: { start: number; end: number; text: string }[] = [];
  const sec = (t: string) => {
    const p = t.replace(",", ".").split(":").map(Number);
    return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
  };
  for (const blk of b.replace(/\r/g, "").split(/\n\s*\n/)) {
    const m =
      /(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})/.exec(blk);
    if (!m) continue;
    cues.push({
      start: sec(m[1]),
      end: sec(m[2]),
      text: blk
        .slice(blk.indexOf(m[0]) + m[0].length)
        .replace(/<[^>]+>/g, "")
        .trim(),
    });
  }
  return cues;
}
export function captionQuality(b: string, durationMins?: number | null) {
  const c = parseCues(b);
  const issues: string[] = [];
  if (!c.length) issues.push("no cues");
  for (let i = 0; i < c.length; i++) {
    if (c[i].end <= c[i].start) issues.push(`cue ${i + 1} ends before it starts`);
    if (i && c[i].start < c[i - 1].end - 0.001)
      issues.push(`cue ${i + 1} overlaps the previous cue`);
    if (c[i].text.length > 84) issues.push(`cue ${i + 1} is longer than two lines`);
  }
  const last = c.length ? c[c.length - 1].end : 0;
  const coverage = durationMins ? Math.min(1, last / (durationMins * 60)) : null;
  if (coverage != null && coverage < 0.8)
    issues.push(`captions cover only ${Math.round(coverage * 100)}% of the lesson`);
  return {
    cues: c.length,
    lastEndSec: last,
    coveragePct: coverage == null ? null : Math.round(coverage * 100),
    issues,
  };
}
export type LessonFact = {
  id: string;
  title: string;
  courseTitle?: string;
  contentType: string;
  hasMedia: boolean;
  durationMins?: number | null;
  alts: { kind: string; language: string; status: string }[];
  blocks?: unknown;
};
export function mediaGaps(lessons: LessonFact[], language = "en") {
  return lessons.flatMap((l) => {
    const need = REQUIRED_ALTS[l.contentType] ?? [];
    if (!need.length || (!l.hasMedia && l.contentType !== "video")) return [];
    const have = new Set(
      l.alts.filter((a) => a.status === "published" && a.language === language).map((a) => a.kind),
    );
    const missing = need.filter((k) => !have.has(k));
    const draft = need.filter(
      (k) => !have.has(k) && l.alts.some((a) => a.kind === k && a.language === language),
    );
    return missing.length
      ? [
          {
            lessonId: l.id,
            lesson: l.title,
            course: l.courseTitle ?? "",
            contentType: l.contentType,
            missing,
            inDraft: draft,
          },
        ]
      : [];
  });
}
export function imagesMissingAlt(blocks: unknown): number {
  if (!Array.isArray(blocks)) return 0;
  return blocks.filter(
    (b) =>
      b &&
      typeof b === "object" &&
      (b as { type?: string }).type === "image" &&
      !String((b as { alt?: string }).alt ?? "").trim(),
  ).length;
}
export const languagesOf = (alts: { language: string; status: string }[]) =>
  [...new Set(alts.filter((a) => a.status === "published").map((a) => a.language))].sort();
export function pickAlternatives<T extends { kind: string; language: string; status: string }>(
  alts: T[],
  prefs: { captions?: boolean; transcript?: boolean; language?: string },
) {
  const pub = alts.filter((a) => a.status === "published");
  const lang = prefs.language ?? "en";
  const pref = (k: string) =>
    pub.find((a) => a.kind === k && a.language === lang) ??
    pub.find((a) => a.kind === k && a.language === "en") ??
    pub.find((a) => a.kind === k);
  const out: T[] = [];
  for (const [k, on] of [
    ["caption", prefs.captions],
    ["transcript", prefs.transcript],
    ["audio_description", true],
    ["alt_text", true],
    ["plain_text", true],
  ] as [string, boolean | undefined][]) {
    const a = on ? pref(k) : undefined;
    if (a) out.push(a);
  }
  return out;
}

/* ---- ACC011 documents ---- */
export const DOC_CHECKS = [
  {
    key: "headings",
    label: "Headings are real heading styles in order (no bold text pretending to be a heading)",
    weight: 3,
  },
  { key: "alt", label: "Every informative image or chart has alternative text", weight: 3 },
  {
    key: "tags",
    label: "PDF is tagged (or the source Word/Slides file used built-in styles)",
    weight: 3,
  },
  { key: "contrast", label: "Text and background meet a 4.5:1 contrast ratio", weight: 2 },
  { key: "tables", label: "Tables have header rows and are not used for layout", weight: 2 },
  { key: "links", label: 'Links say where they go (not "click here")', weight: 1 },
  { key: "language", label: "Document language is set", weight: 1 },
  { key: "title", label: "Document has a title property", weight: 1 },
  { key: "scan", label: "It is real text, not a scan of a page image", weight: 3 },
  { key: "colour", label: "Meaning is never carried by colour alone", weight: 1 },
] as const;
export function docScore(answers: Record<string, boolean | "na">) {
  let got = 0,
    max = 0;
  const issues: { key: string; label: string; weight: number }[] = [];
  for (const c of DOC_CHECKS) {
    const a = answers[c.key];
    if (a === "na") continue;
    max += c.weight;
    if (a === true) got += c.weight;
    else issues.push({ key: c.key, label: c.label, weight: c.weight });
  }
  const score = max ? Math.round((got / max) * 100) : 0;
  return {
    score,
    issues: issues.sort((x, y) => y.weight - x.weight),
    verdict: !issues.length
      ? "accessible"
      : issues.some((i) => i.weight === 3)
        ? "blocked"
        : "needs-fixes",
  };
}
export const GUIDANCE = [
  {
    topic: "Headings",
    do: "Use the heading styles in Word, Docs or Slides; keep one title and nest levels in order.",
    why: "Screen-reader users jump between headings to scan a document.",
  },
  {
    topic: "Images",
    do: "Describe what the image says in context in one or two sentences; mark pure decoration as decorative.",
    why: "Blind and low-vision readers cannot see the picture.",
  },
  {
    topic: "Tables",
    do: "Mark the first row as header, keep cells simple and avoid merged cells.",
    why: "Header cells let assistive technology announce the column for every cell.",
  },
  {
    topic: "Links",
    do: 'Write link text that makes sense alone, e.g. "Assessment policy (PDF)".',
    why: "Users list links out of context.",
  },
  {
    topic: "Colour and contrast",
    do: "Aim for 4.5:1 for body text and add a label or pattern next to any colour meaning.",
    why: "Low vision and colour blindness.",
  },
  {
    topic: "PDF",
    do: "Export from the source document with tags on; never scan paper to PDF without OCR.",
    why: "A scanned page is a picture; it cannot be read aloud or resized.",
  },
  {
    topic: "Video and audio",
    do: "Provide captions, a transcript and, where visuals carry meaning, an audio description.",
    why: "Deaf, hard-of-hearing and blind learners.",
  },
] as const;

/* ---- ACC015/017/030/019/021 workflows ---- */
export const ARRANGEMENT_STATUS = ["requested", "approved", "declined", "applied"] as const;
export function arrangementProblem(a: {
  restBreakMinutes?: number;
  paperFormat?: string;
  assistiveTech?: string[];
}): string | null {
  if (
    a.restBreakMinutes != null &&
    !(Number.isInteger(a.restBreakMinutes) && a.restBreakMinutes >= 0 && a.restBreakMinutes <= 120)
  )
    return "Rest breaks total 0 to 120 minutes.";
  if (
    a.paperFormat &&
    !["standard", "large_print", "braille", "coloured_overlay", "screen_reader"].includes(
      a.paperFormat,
    )
  )
    return "Paper formats: standard, large_print, braille, coloured_overlay, screen_reader.";
  if ((a.assistiveTech?.length ?? 0) > 10) return "At most 10 assistive tools.";
  return null;
}
export function examTiming(durationMins: number, extraMinutes: number, restBreakMinutes: number) {
  const extra = Math.max(0, extraMinutes);
  const total = durationMins + extra;
  return {
    standardMins: durationMins,
    extraMins: extra,
    restBreakMins: restBreakMinutes,
    workingMins: total,
    finishAfterMins: total + restBreakMinutes,
    note: restBreakMinutes ? "Rest breaks are not counted in working time." : "",
  };
}
export function examChecklist(
  a: {
    reader?: boolean;
    scribe?: boolean;
    separateRoom?: boolean;
    paperFormat?: string;
    assistiveTech?: string[];
    restBreakMinutes?: number;
  },
  extra: number,
) {
  const l: string[] = [];
  if (extra) l.push(`Extra time ${extra} min`);
  if (a.restBreakMinutes) l.push(`Rest breaks ${a.restBreakMinutes} min`);
  if (a.reader) l.push("Book a reader");
  if (a.scribe) l.push("Book a scribe");
  if (a.separateRoom) l.push("Allocate a separate room");
  if (a.paperFormat && a.paperFormat !== "standard")
    l.push(`Prepare ${a.paperFormat.replace("_", " ")} paper`);
  for (const t of a.assistiveTech ?? []) l.push(`Check ${t} is installed and allowed`);
  return l;
}
export const ALT_FORMATS = [
  "oral",
  "recorded",
  "written",
  "practical",
  "portfolio",
  "extended_deadline",
  "split_sittings",
] as const;
export const BARRIERS = [
  "visual",
  "hearing",
  "motor",
  "cognitive",
  "speech",
  "medical",
  "other",
] as const;
export function altFormatProblem(a: {
  format: string;
  barrier: string;
  reason: string;
}): string | null {
  if (!(ALT_FORMATS as readonly string[]).includes(a.format))
    return `Formats: ${ALT_FORMATS.join(", ")}.`;
  if (!(BARRIERS as readonly string[]).includes(a.barrier))
    return `Barriers: ${BARRIERS.join(", ")}.`;
  if (a.reason.trim().length < 10)
    return "Say in at least 10 characters why the standard format is a barrier.";
  return null;
}
export const ACCOMMODATION_VIEWERS = [
  "SUPER_ADMIN",
  "COUNSELLOR",
  "REGISTRAR",
  "PRINCIPAL",
] as const;
export const EXAM_VIEWERS = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "TRAINER",
  "PROGRAMME_COORDINATOR",
  "COUNSELLOR",
] as const;
/** Staff outside the support team see only what they need to deliver the arrangement, never the reason or the barrier. */
export function redactAccommodation<T extends Record<string, unknown>>(
  role: string,
  isOwner: boolean,
  row: T,
  secret: string[] = ["barrier", "reason", "notes", "decisionNote", "customNotes"],
): Partial<T> {
  if (isOwner || (ACCOMMODATION_VIEWERS as readonly string[]).includes(role)) return row;
  const o: Record<string, unknown> = { ...row };
  for (const k of secret) if (k in o) o[k] = null;
  return o as Partial<T>;
}
export const ISSUE_CATEGORIES = [
  "keyboard",
  "screen_reader",
  "contrast",
  "captions",
  "text_size",
  "motion",
  "forms",
  "document",
  "other",
] as const;
export function issueProblem(i: {
  page: string;
  category: string;
  description: string;
  severity?: string;
}): string | null {
  if (!i.page.trim()) return "Say which page or lesson the problem is on.";
  if (!(ISSUE_CATEGORIES as readonly string[]).includes(i.category))
    return `Categories: ${ISSUE_CATEGORIES.join(", ")}.`;
  if (i.description.trim().length < 10) return "Describe the problem in at least 10 characters.";
  if (i.severity && !["low", "medium", "high", "critical"].includes(i.severity))
    return "Severity: low, medium, high or critical.";
  return null;
}
export const triage = (i: {
  category: string;
  description: string;
  assistiveTech?: string | null;
}) => {
  const d = `${i.description} ${i.assistiveTech ?? ""}`.toLowerCase();
  if (
    /(cannot|can't|unable|blocked|trapped|no way).{0,40}(submit|log ?in|sign ?in|exam|quiz|pay)/.test(
      d,
    )
  )
    return "critical";
  if (["keyboard", "screen_reader", "captions"].includes(i.category)) return "high";
  if (/(cannot|can't|unable|blocked)/.test(d)) return "high";
  return i.category === "other" ? "low" : "medium";
};
export const SEVERITY_DAYS: Record<string, number> = { critical: 2, high: 7, medium: 30, low: 90 };
export const remediationDue = (sev: string, now: Date) =>
  new Date(now.getTime() + (SEVERITY_DAYS[sev] ?? 30) * 86_400_000);
export const ISSUE_FLOW: Record<string, string[]> = {
  open: ["triaged", "in_progress", "wont_fix"],
  triaged: ["in_progress", "wont_fix", "fixed"],
  in_progress: ["fixed", "wont_fix"],
  fixed: ["open"],
  wont_fix: ["open"],
};
export const issueMove = (from: string, to: string) => (ISSUE_FLOW[from] ?? []).includes(to);
export const TASK_FLOW: Record<string, string[]> = {
  open: ["in_progress", "done"],
  in_progress: ["done", "open"],
  done: ["verified", "open"],
  verified: [],
};
export function remediationSummary(
  t: { status: string; dueAt: Date | null; createdAt: Date; verifiedAt: Date | null }[],
  now: Date,
) {
  const open = t.filter((x) => x.status !== "verified");
  const verified = t.filter((x) => x.status === "verified" && x.verifiedAt);
  return {
    total: t.length,
    open: open.length,
    overdue: open.filter((x) => x.dueAt && x.dueAt < now && x.status !== "done").length,
    awaitingVerification: t.filter((x) => x.status === "done").length,
    verified: verified.length,
    verifiedPct: t.length ? Math.round((verified.length / t.length) * 1000) / 10 : 0,
    avgDaysToVerify: verified.length
      ? Math.round(
          (verified.reduce((s, x) => s + (x.verifiedAt!.getTime() - x.createdAt.getTime()), 0) /
            verified.length /
            86_400_000) *
            10,
        ) / 10
      : 0,
  };
}

/* ---- ACC025/026 ---- */
export const AT_TOOLS = [
  "NVDA",
  "JAWS",
  "VoiceOver",
  "TalkBack",
  "Narrator",
  "Orca",
  "Dragon",
  "ZoomText",
  "Switch Control",
  "Keyboard only",
  "Other",
] as const;
export const AT_OUTCOMES = ["pass", "pass_with_issues", "fail", "blocked"] as const;
export function atProblem(r: {
  tool: string;
  platform: string;
  page: string;
  task: string;
  outcome: string;
}): string | null {
  if (!(AT_TOOLS as readonly string[]).includes(r.tool)) return `Tools: ${AT_TOOLS.join(", ")}.`;
  if (!(AT_OUTCOMES as readonly string[]).includes(r.outcome))
    return `Outcomes: ${AT_OUTCOMES.join(", ")}.`;
  if (!r.platform.trim() || !r.page.trim() || !r.task.trim())
    return "Give the platform, the page and the task tried.";
  return null;
}
export const AT_MATRIX = [
  ["NVDA", "Windows + Firefox/Chrome"],
  ["JAWS", "Windows + Chrome"],
  ["VoiceOver", "macOS + Safari"],
  ["VoiceOver", "iOS + Safari"],
  ["TalkBack", "Android + Chrome"],
  ["Keyboard only", "Windows + Chrome"],
] as const;
export const CORE_PAGES = [
  "Sign in",
  "Student dashboard",
  "Course content",
  "Assignment submission",
  "Quiz attempt",
  "Support request",
] as const;
export function atCoverage(
  rows: { tool: string; platform: string; page: string; outcome: string; testedAt: Date }[],
  now: Date,
  staleDays = 180,
) {
  const cell = (tool: string, plat: string) =>
    rows.filter(
      (r) =>
        r.tool === tool && r.platform.toLowerCase().includes(plat.split(" + ")[0].toLowerCase()),
    );
  const matrix = AT_MATRIX.map(([tool, platform]) => {
    const rs = cell(tool, platform);
    const last = rs.length ? new Date(Math.max(...rs.map((r) => r.testedAt.getTime()))) : null;
    const pagesTested = new Set(rs.map((r) => r.page));
    return {
      tool,
      platform,
      tests: rs.length,
      passing: rs.filter((r) => r.outcome === "pass").length,
      failing: rs.filter((r) => r.outcome === "fail" || r.outcome === "blocked").length,
      lastTested: last,
      stale: !last || (now.getTime() - last.getTime()) / 86_400_000 > staleDays,
      corePagesNotTested: CORE_PAGES.filter((p) => !pagesTested.has(p)),
    };
  });
  return {
    matrix,
    untestedCombinations: matrix.filter((m) => !m.tests).length,
    failing: matrix.filter((m) => m.failing).length,
  };
}
export const WCAG_CRITERIA = [
  { id: "1.1.1", name: "Non-text content", auto: "alt" },
  { id: "1.2.2", name: "Captions (prerecorded)", auto: "media" },
  { id: "1.3.1", name: "Info and relationships", auto: "tables" },
  { id: "1.4.3", name: "Contrast (minimum)", auto: "contrast" },
  { id: "1.4.4", name: "Resize text", auto: "mobile" },
  { id: "1.4.12", name: "Text spacing", auto: "text" },
  { id: "2.1.1", name: "Keyboard", auto: "keyboard" },
  { id: "2.1.2", name: "No keyboard trap", auto: null },
  { id: "2.2.2", name: "Pause, stop, hide", auto: "motion" },
  { id: "2.4.1", name: "Bypass blocks", auto: "skip" },
  { id: "2.4.3", name: "Focus order", auto: "keyboard" },
  { id: "2.4.7", name: "Focus visible", auto: "focus" },
  { id: "3.1.1", name: "Language of page", auto: "lang" },
  { id: "3.3.2", name: "Labels or instructions", auto: "labels" },
  { id: "3.3.8", name: "Accessible authentication", auto: "auth" },
  { id: "4.1.2", name: "Name, role, value", auto: "semantic" },
  { id: "4.1.3", name: "Status messages", auto: "notifications" },
] as const;
export function conformanceVerdict(
  results: { id: string; result: "pass" | "fail" | "manual" | "not_run" }[],
) {
  const c = (k: string) => results.filter((r) => r.result === k).length;
  const fail = c("fail"),
    manual = c("manual") + c("not_run");
  return {
    pass: c("pass"),
    fail,
    manual,
    verdict: fail ? "does-not-conform" : manual ? "partial" : "conforms",
    note: "Source checks cannot prove conformance; criteria marked manual need a person with a browser and assistive technology.",
  };
}
export const criterionResult = (
  findingsHigh: number,
  findingsAny: number,
  auto: string | null,
): "pass" | "fail" | "manual" =>
  !auto ? "manual" : findingsHigh ? "fail" : findingsAny ? "fail" : "pass";

/** Read `--c-name: R G B` custom properties from a CSS block (`:root { ... }` or `.dark { ... }`) as hex colours. */
export function cssColourTokens(css: string, selector = ":root"): Record<string, string> {
  const i = css.indexOf(selector + " {");
  if (i < 0) return {};
  const block = css.slice(i, css.indexOf("}", i));
  const o: Record<string, string> = {};
  for (const m of block.matchAll(/--c-([a-z-]+)\s*:\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/g))
    o[m[1]] = `#${[m[2], m[3], m[4]].map((v) => Number(v).toString(16).padStart(2, "0")).join("")}`;
  return o;
}
