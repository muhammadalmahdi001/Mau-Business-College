import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "OFF-104",
  lab: "OFFLAB",
  title: "Business-document format audit: letter, memo and report conformance",
  summary:
    "Checks a document's structural metadata against house-style rules for the chosen type (required parts, order, date format, reference number pattern, salutation/closing pairing, page numbering, line spacing) and returns each failed rule with the fix.",
  fields: [
    f("type", "text", "letter", "letter | memo | report"),
    f("doc", "json", {
      parts: [
        "letterhead",
        "ref",
        "date",
        "inside address",
        "salutation",
        "subject",
        "body",
        "complimentary close",
        "signature",
      ],
      ref: "ABC/ADM/12/2026",
      date: "5 November 2026",
      salutation: "Dear Sir",
      close: "Yours faithfully",
      pageNumbers: false,
      lineSpacing: 1.15,
      fontPt: 12,
      pages: 1,
    }),
    f("refPattern", "text", "^[A-Z]{2,5}/[A-Z]{2,5}/\\d{1,4}/\\d{4}$"),
  ],
  run(i) {
    const d = i.doc,
      req = {
        letter: [
          "letterhead",
          "ref",
          "date",
          "inside address",
          "salutation",
          "subject",
          "body",
          "complimentary close",
          "signature",
        ],
        memo: ["to", "from", "date", "subject", "body"],
        report: [
          "title page",
          "abstract",
          "contents",
          "introduction",
          "body",
          "conclusion",
          "recommendations",
          "references",
        ],
      }[i.type];
    need(req, "type letter|memo|report");
    let rx;
    try {
      rx = new RegExp(i.refPattern);
    } catch {
      need(false, "refPattern invalid");
    }
    const fails = [],
      miss = req.filter((p) => !d.parts.includes(p));
    if (miss.length)
      fails.push({
        rule: "required parts",
        problem: `missing: ${miss.join(", ")}`,
        fix: "add the missing sections",
      });
    const order = d.parts.filter((p) => req.includes(p));
    if (!miss.length && order.join("|") !== req.join("|"))
      fails.push({
        rule: "part order",
        problem: `order is ${order.join(" > ")}`,
        fix: `use ${req.join(" > ")}`,
      });
    if (i.type === "letter") {
      if (d.ref && !rx.test(d.ref))
        fails.push({
          rule: "reference number",
          problem: `"${d.ref}" does not match the house pattern`,
          fix: "format as DEPT/SECTION/serial/year",
        });
      if (
        !/^\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}$/.test(
          d.date,
        )
      )
        fails.push({
          rule: "date format",
          problem: `"${d.date}"`,
          fix: "write the date as 5 November 2026",
        });
      const named = /Dear (Mr|Mrs|Ms|Dr|Prof)\b/.test(d.salutation || ""),
        sirs = /Dear (Sir|Madam|Sir\/Madam|Sirs)/.test(d.salutation || "");
      const closeOk =
        (named && /Yours sincerely/i.test(d.close)) || (sirs && /Yours faithfully/i.test(d.close));
      if (!closeOk)
        fails.push({
          rule: "salutation/close pairing",
          problem: `"${d.salutation}" with "${d.close}"`,
          fix: "Dear <Name> -> Yours sincerely; Dear Sir/Madam -> Yours faithfully",
        });
    }
    if (i.type === "report" && d.pages > 1 && !d.pageNumbers)
      fails.push({
        rule: "page numbers",
        problem: "multi-page report without page numbers",
        fix: "number pages (roman for front matter, arabic for body)",
      });
    if (d.fontPt < 11 || d.fontPt > 12)
      fails.push({ rule: "font size", problem: `${d.fontPt}pt`, fix: "use 11-12pt body text" });
    if (d.lineSpacing < 1 || d.lineSpacing > 1.5)
      fails.push({ rule: "line spacing", problem: `${d.lineSpacing}`, fix: "use 1.0-1.5" });
    return {
      type: i.type,
      checks: req.length + 4,
      failed: fails.length,
      compliant: !fails.length,
      findings: fails,
    };
  },
});
