// A38 LIB / FIL / QBN — pure rules: citations, licences, guide progress, media jobs, translations.
export type Source = {
  kind: "book" | "journal" | "web";
  authors: string[];
  year: number;
  title: string;
  publisher?: string;
  journal?: string;
  volume?: string;
  pages?: string;
  url?: string;
  accessed?: string;
  city?: string;
  edition?: string;
};
const initials = (g: string) =>
  g
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + ".")
    .join(" ");
export function splitName(n: string) {
  const t = n.trim();
  if (t.includes(",")) {
    const [last, first = ""] = t.split(",").map((x) => x.trim());
    return { last, first };
  }
  const parts = t.split(/\s+/);
  return { last: parts[parts.length - 1], first: parts.slice(0, -1).join(" ") };
}
export function citeProblem(s: Source): string | null {
  if (!s.authors.length || s.authors.some((a) => a.trim().length < 2))
    return "Give at least one author (or the organisation).";
  if (!Number.isInteger(s.year) || s.year < 1500 || s.year > new Date().getUTCFullYear() + 1)
    return "Give a sensible year.";
  if (s.title.trim().length < 2) return "Give the title.";
  if (s.kind === "journal" && !s.journal) return "Give the journal name.";
  if (s.kind === "web" && !/^https?:\/\//.test(s.url ?? ""))
    return "Give the web address (https://…).";
  if (s.kind === "book" && !s.publisher) return "Give the publisher.";
  return null;
}
const apaAuthors = (a: string[]) => {
  const f = a.map((n) => {
    const { last, first } = splitName(n);
    return first ? `${last}, ${initials(first)}` : last;
  });
  return f.length === 1
    ? f[0]
    : f.length <= 20
      ? `${f.slice(0, -1).join(", ")}, & ${f[f.length - 1]}`
      : `${f.slice(0, 19).join(", ")}, … ${f[f.length - 1]}`;
};
const harvardAuthors = (a: string[]) => {
  const f = a.map((n) => {
    const { last, first } = splitName(n);
    return first ? `${last}, ${initials(first).replace(/\s/g, "")}` : last;
  });
  return f.length === 1 ? f[0] : `${f.slice(0, -1).join(", ")} and ${f[f.length - 1]}`;
};
export function format(style: "apa" | "harvard" | "ieee", s: Source): string {
  if (style === "apa") {
    const base = `${apaAuthors(s.authors)} (${s.year}). `;
    if (s.kind === "book")
      return `${base}${s.title}${s.edition ? ` (${s.edition} ed.)` : ""}. ${s.publisher}.`;
    if (s.kind === "journal")
      return `${base}${s.title}. ${s.journal}${s.volume ? `, ${s.volume}` : ""}${s.pages ? `, ${s.pages}` : ""}.`;
    return `${base}${s.title}. ${s.url}`;
  }
  if (style === "harvard") {
    const base = `${harvardAuthors(s.authors)} (${s.year}) `;
    if (s.kind === "book")
      return `${base}${s.title}. ${s.city ? `${s.city}: ` : ""}${s.publisher}.`;
    if (s.kind === "journal")
      return `${base}'${s.title}', ${s.journal}${s.volume ? `, ${s.volume}` : ""}${s.pages ? `, pp. ${s.pages}` : ""}.`;
    return `${base}${s.title}. Available at: ${s.url}${s.accessed ? ` (Accessed: ${s.accessed})` : ""}.`;
  }
  const au = s.authors
    .map((n) => {
      const { last, first } = splitName(n);
      return first ? `${initials(first)} ${last}` : last;
    })
    .join(", ");
  if (s.kind === "book")
    return `${au}, ${s.title}. ${s.city ? `${s.city}: ` : ""}${s.publisher}, ${s.year}.`;
  if (s.kind === "journal")
    return `${au}, "${s.title}," ${s.journal}${s.volume ? `, vol. ${s.volume}` : ""}${s.pages ? `, pp. ${s.pages}` : ""}, ${s.year}.`;
  return `${au}, "${s.title}," ${s.year}. [Online]. Available: ${s.url}`;
}
export const inText = (style: "apa" | "harvard" | "ieee", s: Source, n = 1) =>
  style === "ieee"
    ? `[${n}]`
    : `(${s.authors.length > 2 ? splitName(s.authors[0]).last + " et al." : s.authors.map((a) => splitName(a).last).join(style === "apa" ? " & " : " and ")}${style === "apa" ? ", " : " "}${s.year})`;
export const STYLES = ["apa", "harvard", "ieee"];
/** LIB033: plagiarism awareness. */
export const SIMILARITY_BANDS = [
  { max: 15, band: "low", advice: "Normal overlap from quotations and references." },
  {
    max: 30,
    band: "moderate",
    advice: "Check that every borrowed idea is cited and quotations are marked.",
  },
  {
    max: 100,
    band: "high",
    advice: "Rewrite in your own words and cite; speak to your trainer before submitting.",
  },
];
export const similarityBand = (pct: number) => SIMILARITY_BANDS.find((b) => pct <= b.max)!;
/** LIB042: open licences. */
export const OPEN_LICENCES = [
  "public-domain",
  "cc0",
  "cc-by",
  "cc-by-sa",
  "cc-by-nc",
  "open-government",
];
export const licenceProblem = (l: string, url: string, title: string) =>
  !OPEN_LICENCES.includes(l)
    ? `Licence must be one of ${OPEN_LICENCES.join(", ")}.`
    : !/^https:\/\/[^\s]+\.[^\s]+$/.test(url)
      ? "Give the https source address."
      : title.trim().length < 3
        ? "Give the title."
        : null;
export const needsAttribution = (l: string) => l.startsWith("cc-by") || l === "open-government";
/** LIB032 */
export const GUIDE_KINDS = ["skills", "referencing", "public_domain"];
export const guideProblem = (
  kind: string,
  slug: string,
  title: string,
  body: string,
  steps: string[],
) =>
  !GUIDE_KINDS.includes(kind)
    ? `Kind is one of ${GUIDE_KINDS.join(", ")}.`
    : !/^[a-z0-9-]{3,60}$/.test(slug)
      ? "Slugs are lowercase letters, digits and dashes."
      : title.trim().length < 3
        ? "Give the guide a title."
        : body.trim().length < 50
          ? "Write the guide (at least a few sentences)."
          : kind === "skills" && steps.length < 2
            ? "A skills guide needs at least two steps."
            : null;
export const progressPct = (done: number[], total: number) =>
  total ? Math.round((new Set(done.filter((i) => i >= 0 && i < total)).size / total) * 100) : 0;
/** FIL009 / FIL033 */
export const INLINE_MIME =
  /^(image\/(png|jpeg|gif|webp)|application\/pdf|audio\/|video\/(mp4|webm))/;
export const TEXT_MIME = /^text\/plain$/;
export const previewMode = (mime: string): "inline" | "text" | "download" =>
  INLINE_MIME.test(mime) ? "inline" : TEXT_MIME.test(mime) ? "text" : "download";
export const ttlProblem = (s: number) =>
  !Number.isInteger(s) || s < 30 || s > 3600 ? "Links last 30 seconds to 1 hour." : null;
export const safeText = (s: string) =>
  s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").slice(0, 20_000);
/** FIL015 */
export const FOLDER = /^[A-Za-z0-9 _.-]{1,40}$/;
export const shareProblem = (folder: string, title: string, vis: string) =>
  !FOLDER.test(folder)
    ? "Folder names are letters, digits, spaces, dots, dashes."
    : title.trim().length < 2
      ? "Give the file a title."
      : !["students", "trainers"].includes(vis)
        ? "Visible to students or trainers."
        : null;
/** FIL029-031 */
export const JOB_KINDS: Record<string, { mimes: RegExp; max: number }> = {
  image_optimize: { mimes: /^image\/(png|jpeg|webp)$/, max: 4 },
  video_transcode: { mimes: /^video\//, max: 2 },
  doc_convert: {
    mimes:
      /^application\/(msword|vnd\.(openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.presentation|spreadsheetml\.sheet)|ms-(powerpoint|excel)))$/,
    max: 2,
  },
};
export const jobProblem = (kind: string, mime: string) =>
  !JOB_KINDS[kind]
    ? `Job kinds: ${Object.keys(JOB_KINDS).join(", ")}.`
    : !JOB_KINDS[kind].mimes.test(mime)
      ? "That file type cannot be processed this way."
      : null;
export const MAX_ATTEMPTS = 3;
export const nextStatus = (attempts: number, ok: boolean) =>
  ok ? "done" : attempts >= MAX_ATTEMPTS ? "failed" : "queued";
export const fitWithin = (w: number, h: number, max: number) => {
  const r = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * r), height: Math.round(h * r) };
};
export const ffmpegArgs = (input: string, output: string, height: number) => [
  "-y",
  "-i",
  input,
  "-vf",
  `scale=-2:${height}`,
  "-c:v",
  "libx264",
  "-preset",
  "veryfast",
  "-crf",
  "26",
  "-c:a",
  "aac",
  "-b:a",
  "128k",
  "-movflags",
  "+faststart",
  output,
];
/** QBN023 / QBN024 */
export const TRANSLATION_FLOW: Record<string, string[]> = {
  draft: ["review"],
  review: ["approved", "draft"],
  approved: ["draft"],
};
export const translationProblem = (prompt: string, options: string[], sourceOptions: number) =>
  prompt.trim().length < 3
    ? "Translate the question text."
    : sourceOptions && options.length !== sourceOptions
      ? `Translate all ${sourceOptions} options (got ${options.length}).`
      : options.some((o) => !o.trim())
        ? "Options cannot be blank."
        : null;
export const sameShape = (a: unknown[] | null | undefined, b: unknown[]) =>
  Array.isArray(a) && a.length === b.length;
export const localiseNumbers = (
  text: string,
  f: { decimalSeparator: string; thousandSeparator: string },
) =>
  text
    .replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+\.\d+\b/g, (m) =>
      m.replace(/[,.]/g, (c) => (c === "," ? "\u0001" : "\u0002")),
    )
    .replace(/\u0001/g, f.thousandSeparator)
    .replace(/\u0002/g, f.decimalSeparator);
