import { defineService } from "../../core/service";
import { parseHtml } from "../../core/html";
const FILE = /\.(png|jpe?g|gif|webp|svg|bmp|heic)$/i;
const REDUNDANT = /^(image|picture|photo|graphic|icon|screenshot)( of)?\b/i;
const GENERIC = /^(image|photo|picture|img|screenshot|untitled|banner|logo|\d+)$/i;
/** Alternative text review: missing alt, alt that is a file name, generic ("image"), redundant prefix ("image of"), too long (>150 chars), duplicated next to a caption, and decorative images that should have empty alt. Evidence photos are held to a stricter rule: they must describe the work shown, so single-word alt text fails. */
export default defineService<
  {
    html?: string;
    items?: Array<{
      id: string;
      alt?: string;
      caption?: string;
      decorative?: boolean;
      isEvidence?: boolean;
      filename?: string;
    }>;
  },
  {
    passed: boolean;
    findings: Array<{ id: string; rule: string; message: string; suggestion?: string }>;
  }
>(
  { code: "POE-ACC-004", name: "Support alternative text for images", roles: "any" },
  ({ html, items = [] }) => {
    const all = [...items];
    if (html) {
      const { all: els } = parseHtml(html);
      els
        .filter((e) => e.tag === "img")
        .forEach((e, k) =>
          all.push({
            id: e.attrs.id ?? `img@${e.line}.${k}`,
            alt: e.attrs.alt,
            decorative: e.attrs.role === "presentation" || e.attrs.role === "none",
            isEvidence: e.attrs["data-evidence"] !== undefined,
            filename: e.attrs.src?.split("/").pop(),
          }),
        );
    }
    const f: Array<{ id: string; rule: string; message: string; suggestion?: string }> = [];
    for (const it of all) {
      const a = it.alt;
      const add = (rule: string, message: string, suggestion?: string) =>
        f.push({ id: it.id, rule, message, suggestion });
      if (it.decorative) {
        if (a && a.trim()) add("decorative-alt", "decorative image should have empty alt text");
        continue;
      }
      if (a === undefined) {
        add(
          "missing",
          "no alt attribute",
          it.isEvidence
            ? "describe what the photo shows about the task being evidenced"
            : undefined,
        );
        continue;
      }
      const t = a.trim();
      if (!t) {
        add("empty-informative", "informative image has empty alt text");
        continue;
      }
      if (FILE.test(t) || (it.filename && t.toLowerCase() === it.filename.toLowerCase()))
        add("filename", "alt text is a file name");
      else if (GENERIC.test(t)) add("generic", `alt text "${t}" says nothing about the image`);
      else if (REDUNDANT.test(t))
        add(
          "redundant-prefix",
          'screen readers already announce "image"; start with the content',
          t.replace(REDUNDANT, "").trim(),
        );
      if (t.length > 150)
        add(
          "too-long",
          `alt text is ${t.length} characters; keep it under 150 and put detail in a caption`,
        );
      if (it.caption && it.caption.trim().toLowerCase() === t.toLowerCase())
        add("duplicate-caption", "alt text repeats the caption exactly");
      if (it.isEvidence && t.split(/\s+/).length < 4)
        add(
          "evidence-too-short",
          "evidence photos need a description of at least 4 words: what is shown and which task step it supports",
        );
    }
    return { passed: !f.length, findings: f };
  },
);
