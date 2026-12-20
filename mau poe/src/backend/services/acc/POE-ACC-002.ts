import { defineService } from "../../core/service";
import { accessibleName, parseHtml } from "../../core/html";
const ROLES = new Set([
  "alert",
  "alertdialog",
  "application",
  "article",
  "banner",
  "button",
  "cell",
  "checkbox",
  "columnheader",
  "combobox",
  "complementary",
  "contentinfo",
  "dialog",
  "document",
  "form",
  "grid",
  "gridcell",
  "group",
  "heading",
  "img",
  "link",
  "list",
  "listbox",
  "listitem",
  "log",
  "main",
  "menu",
  "menubar",
  "menuitem",
  "navigation",
  "none",
  "option",
  "presentation",
  "progressbar",
  "radio",
  "radiogroup",
  "region",
  "row",
  "rowgroup",
  "rowheader",
  "search",
  "searchbox",
  "separator",
  "slider",
  "status",
  "switch",
  "tab",
  "table",
  "tablist",
  "tabpanel",
  "textbox",
  "timer",
  "toolbar",
  "tooltip",
  "tree",
  "treeitem",
]);
/** Screen-reader audit: every control and link has an accessible name; form fields are labelled (placeholder is not a label); ARIA roles exist; aria-labelledby/describedby point at real ids; ids are unique; headings do not skip levels; one h1; tables have headers; buttons that are icon-only are named. */
export default defineService<
  { html: string },
  {
    passed: boolean;
    findings: Array<{ rule: string; line: number; message: string }>;
    headings: Array<{ level: number; text: string }>;
  }
>(
  { code: "POE-ACC-002", name: "Support screen-reader-compatible controls", roles: "any" },
  ({ html }) => {
    const { all } = parseHtml(html);
    const f: Array<{ rule: string; line: number; message: string }> = [];
    const ids = new Map<string, number>();
    const headings: Array<{ level: number; text: string }> = [];
    let lastLevel = 0;
    for (const e of all) {
      if (e.attrs.id) ids.set(e.attrs.id, (ids.get(e.attrs.id) ?? 0) + 1);
    }
    for (const e of all) {
      const role = e.attrs.role;
      if (role && !ROLES.has(role))
        f.push({
          rule: "valid-role",
          line: e.line,
          message: `role="${role}" is not a recognised ARIA role`,
        });
      for (const attr of ["aria-labelledby", "aria-describedby", "aria-controls"])
        if (e.attrs[attr])
          for (const id of e.attrs[attr].split(/\s+/))
            if (!ids.has(id))
              f.push({
                rule: "aria-ref",
                line: e.line,
                message: `${attr} points at #${id}, which does not exist`,
              });
      const interactive =
        e.tag === "button" ||
        (e.tag === "a" && e.attrs.href !== undefined) ||
        role === "button" ||
        role === "link" ||
        (e.tag === "input" && e.attrs.type !== "hidden") ||
        ["select", "textarea"].includes(e.tag);
      if (interactive && !accessibleName(e, all))
        f.push({
          rule:
            e.tag === "input" || e.tag === "select" || e.tag === "textarea"
              ? "field-label"
              : "control-name",
          line: e.line,
          message: `<${e.tag}${e.attrs.type ? ` type=${e.attrs.type}` : ""}> has no accessible name${e.attrs.placeholder ? " (a placeholder is not a label)" : ""}`,
        });
      if (/^h[1-6]$/.test(e.tag)) {
        const lv = Number(e.tag[1]);
        headings.push({ level: lv, text: accessibleName(e, all) || e.text.trim() });
        if (lastLevel && lv > lastLevel + 1)
          f.push({
            rule: "heading-order",
            line: e.line,
            message: `heading jumps from h${lastLevel} to h${lv}`,
          });
        if (!e.text.trim() && !e.children.length)
          f.push({ rule: "empty-heading", line: e.line, message: "empty heading" });
        lastLevel = lv;
      }
      if (
        e.tag === "table" &&
        !e.children.some((c) => c.tag === "th") &&
        !(function walk(x: typeof e): boolean {
          return x.children.some((c) => c.tag === "th" || walk(c));
        })(e)
      )
        f.push({ rule: "table-headers", line: e.line, message: "data table has no header cells" });
      if (
        e.tag === "img" &&
        e.attrs.alt === undefined &&
        role !== "presentation" &&
        role !== "none"
      )
        f.push({ rule: "img-alt", line: e.line, message: "image has no alt attribute" });
      if (e.tag === "iframe" && !e.attrs.title)
        f.push({ rule: "iframe-title", line: e.line, message: "iframe has no title" });
    }
    for (const [id, n] of ids)
      if (n > 1) f.push({ rule: "unique-id", line: 1, message: `id "${id}" used ${n} times` });
    if (headings.filter((h) => h.level === 1).length !== 1)
      f.push({
        rule: "one-h1",
        line: 1,
        message: `page has ${headings.filter((h) => h.level === 1).length} h1 headings; expected 1`,
      });
    return { passed: !f.length, findings: f, headings };
  },
);
