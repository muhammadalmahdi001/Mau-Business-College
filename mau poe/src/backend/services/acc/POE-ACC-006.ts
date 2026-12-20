import { defineService } from "../../core/service";

export interface A11yFinding {
  rule:
    | "html-lang"
    | "single-h1"
    | "heading-order"
    | "img-alt"
    | "table-headers"
    | "link-text"
    | "form-labels"
    | "empty-title";
  detail: string;
}
export interface DocumentA11yOutput {
  findings: A11yFinding[];
  passed: boolean;
  counts: { headings: number; images: number; tables: number; links: number; inputs: number };
}

const VAGUE = new Set(["click here", "here", "read more", "more", "link", "this"]);

/** Rule-based accessibility check of an HTML preview: language, one h1, heading order, alt text, table headers, descriptive links and labelled form fields. */
export default defineService<{ html: string }, DocumentA11yOutput>(
  {
    code: "POE-ACC-006",
    name: "Support accessible document previews where feasible",
    roles: ["system_admin", "qa_officer", "trainer", "internal_assessor", "student"],
  },
  ({ html }) => {
    const f: A11yFinding[] = [];
    if (!/<html[^>]*\blang\s*=\s*["'][a-zA-Z-]{2,}["']/i.test(html))
      f.push({ rule: "html-lang", detail: "the <html> element has no lang attribute" });
    if (!/<title[^>]*>\s*\S[\s\S]*?<\/title>/i.test(html))
      f.push({ rule: "empty-title", detail: "the page has no title" });
    const heads = [...html.matchAll(/<h([1-6])\b[^>]*>/gi)].map((m) => +m[1]);
    if (heads.filter((h) => h === 1).length !== 1)
      f.push({
        rule: "single-h1",
        detail: `${heads.filter((h) => h === 1).length} <h1> elements; exactly one is expected`,
      });
    heads.forEach((h, i) => {
      if (i > 0 && h > heads[i - 1] + 1)
        f.push({
          rule: "heading-order",
          detail: `h${heads[i - 1]} is followed by h${h}; levels must not be skipped`,
        });
    });
    const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
    imgs
      .filter((t) => !/\balt\s*=\s*["'][^"']*["']/i.test(t))
      .forEach((t) =>
        f.push({ rule: "img-alt", detail: `image without alt text: ${t.slice(0, 40)}` }),
      );
    imgs
      .filter(
        (t) => /\balt\s*=\s*["']\s*["']/i.test(t) && !/role\s*=\s*["']presentation["']/i.test(t),
      )
      .forEach(() =>
        f.push({
          rule: "img-alt",
          detail: 'empty alt text on an image not marked decorative (role="presentation")',
        }),
      );
    const tables = [...html.matchAll(/<table\b[\s\S]*?<\/table>/gi)].map((m) => m[0]);
    tables
      .filter((t) => !/<th\b/i.test(t))
      .forEach(() => f.push({ rule: "table-headers", detail: "a table has no header cells" }));
    const links = [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((m) =>
      m[1]
        .replace(/<[^>]+>/g, "")
        .trim()
        .toLowerCase(),
    );
    links
      .filter((t) => t === "" || VAGUE.has(t))
      .forEach((t) =>
        f.push({
          rule: "link-text",
          detail: t ? `non-descriptive link text "${t}"` : "a link has no text",
        }),
      );
    const inputs = [...html.matchAll(/<(input|select|textarea)\b[^>]*>/gi)]
      .map((m) => m[0])
      .filter((t) => !/type\s*=\s*["'](hidden|submit|button)["']/i.test(t));
    inputs.forEach((t) => {
      const id = /\bid\s*=\s*["']([^"']+)["']/i.exec(t)?.[1];
      const labelled =
        /aria-label(?:ledby)?\s*=/i.test(t) ||
        (id && new RegExp(`<label[^>]*for\\s*=\\s*["']${id}["']`, "i").test(html));
      if (!labelled)
        f.push({ rule: "form-labels", detail: `form field without a label: ${t.slice(0, 40)}` });
    });
    return {
      findings: f,
      passed: f.length === 0,
      counts: {
        headings: heads.length,
        images: imgs.length,
        tables: tables.length,
        links: links.length,
        inputs: inputs.length,
      },
    };
  },
);
