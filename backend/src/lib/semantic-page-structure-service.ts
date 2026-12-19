// A42 ACC003 — semantic page structure per page: how many h1, main and nav landmarks and headings each page declares, and where heading levels skip or a page has no top heading.
import { walk, read } from "./ui-source-kit.js";
import { semanticFindings, tags } from "./a42-acc-rules.js";
import { sourceAvailable, mustViewA11y, type Actor } from "./a42-kit.js";
export function audit(actor: Actor, o: { page?: string } = {}) {
  mustViewA11y(actor);
  if (!sourceAvailable())
    return {
      available: false,
      pages: [],
      note: "The React source is not deployed beside the API here.",
    };
  const files = walk("pages", [".tsx"]).filter(
    (f) => !o.page || f.toLowerCase().includes(o.page.toLowerCase()),
  );
  const pages = files.map((f) => {
    const s = read(f) ?? "";
    const h = tags(s, ["h1", "h2", "h3", "h4"]);
    const f2 = semanticFindings(f, s, true);
    return {
      page: f,
      h1: h.filter((x) => x.tag === "h1").length,
      headings: h.length,
      usesMainLandmark: /<main\b/.test(s),
      problems: f2
        .filter((x) => x.rule === "page-heading" || x.rule === "heading-skip")
        .map((x) => ({ line: x.line, rule: x.rule, detail: x.detail })),
    };
  });
  return {
    available: true,
    pages: pages.filter((p) => p.problems.length),
    pagesChecked: pages.length,
    pagesWithMultipleH1: pages.filter((p) => p.h1 > 1).map((p) => p.page),
    note: "Source audit of heading structure; the app shell supplies the main landmark.",
  };
}
