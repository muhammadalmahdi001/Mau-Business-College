import { createHash } from "node:crypto";
import { C2 } from "../../runtime/collections";
import * as F from "./fields";
import { sum, yesNo, type Feature, type X } from "./kit";
import { SPECS_C3 } from "./specs-c3";

/* Folio view, sources, imports and reconciliation. Accessibility, data protection and exports are in specs-c3. */

const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const CO = ["coordinator", "admin"] as const;
const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const refPairs = (lines: string[] | undefined): Record<string, string> =>
  Object.fromEntries(
    (lines ?? []).map((l) => {
      const i = l.indexOf(":");
      return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : [l, ""];
    }),
  );
export const folioItems = (x: X, portfolioId: string) =>
  x
    .evidenceOf(portfolioId)
    .filter((e) => !["draft", "withdrawn"].includes(e.status))
    .map((e, i) => ({
      evidenceId: e.id,
      folioRef: `E${String(i + 1).padStart(3, "0")}`,
      title: e.title,
      status: e.status,
      kind: e.kind,
    }));
const contentHash = (x: X, portfolioId: string): string =>
  sha(
    folioItems(x, portfolioId)
      .map((i) => `${i.evidenceId}:${i.status}`)
      .join("|"),
  );

export const SPECS_C2: Feature[] = [
  {
    code: "POE-FOL-008",
    screen: "portfolios",
    group: "folio",
    title: "Stable evidence references",
    personas: [...ALL],
    purpose:
      "Look up the reference for a piece of evidence, or paste a reference and see what it points to. References never change when items are re-ordered.",
    fields: [
      F.text("ref", "Reference to look up", { required: false }),
      F.portfolio({ required: false }),
      F.evidence({ required: false }),
    ],
    build: (v) => (v.evidenceId ? { evidenceId: v.evidenceId } : { ref: v.ref }),
    sample: (s) => ({ portfolioId: s.portfolio, evidenceId: s.evidence }),
  },
  {
    code: "POE-FOL-009",
    screen: "portfolios",
    group: "folio",
    title: "Configure a folio template",
    personas: [...CO],
    purpose: "Sections in order, which are mandatory, and which kinds the awarding body requires.",
    fields: [
      F.text("id", "Template id"),
      F.many(
        "requiredKinds",
        "Kinds that must be present",
        ["cover", "toc", "unit", "index", "declaration", "appendix", "free"],
        { required: false },
      ),
      F.rows("sections", "Sections", [
        F.text("key", "Key"),
        F.text("title", "Title"),
        F.num("order", "Order", { min: 1, max: 99 }),
        F.yes("mandatory", "Mandatory"),
        F.pick("kind", "Kind", [
          "cover",
          "toc",
          "unit",
          "index",
          "declaration",
          "appendix",
          "free",
        ]),
      ]),
    ],
    build: (v) => ({
      template: {
        id: v.id,
        sections: v.sections.map((s: any) => ({ ...s, mandatory: !!s.mandatory })),
      },
      requiredKinds: v.requiredKinds,
    }),
    save: (o, v, x) => {
      if (o.valid) x.putRec("folio-template", v.id, { id: v.id, sections: v.sections });
    },
    sample: () => ({
      id: "default",
      requiredKinds: ["cover", "declaration"],
      sections: [
        { key: "cover", title: "Cover", order: 1, mandatory: true, kind: "cover" },
        { key: "decl", title: "Declaration", order: 2, mandatory: true, kind: "declaration" },
      ],
    }),
  },
  {
    code: "POE-FOL-010",
    screen: "portfolios",
    group: "folio",
    title: "Order the portfolio",
    personas: [...ALL],
    purpose:
      "By unit, criterion, date, assessment task or folio number. An item mapped twice appears under each, never lost.",
    fields: [
      F.portfolio(),
      F.pick("by", "Order by", ["unit", "criterion", "date", "task", "folio"]),
      F.pick("direction", "Direction", ["asc", "desc"]),
      F.yes("grouped", "Group the items"),
    ],
    build: (v) => ({
      portfolioId: v.portfolioId,
      by: v.by,
      direction: v.direction,
      grouped: !!v.grouped,
    }),
    summarise: (o) =>
      sum(
        `${o.total} item(s) ordered by ${o.by}.`,
        "neutral",
        undefined,
        o.groups.length
          ? [
              {
                title: "Groups",
                items: o.groups.map((g: any) => `${g.label}: ${g.evidenceIds.length} item(s)`),
              },
            ]
          : [],
      ),
    sample: (s) => ({ portfolioId: s.portfolio, by: "unit", direction: "asc", grouped: true }),
  },
  {
    code: "POE-FOL-013",
    screen: "portfolios",
    group: "folio",
    title: "Verifier annotations",
    personas: ["verifier", "coordinator", "admin"],
    purpose:
      "Private notes for the sample. The learner and the assessor being verified do not see them.",
    fields: [
      F.pick("op", "What to do", [
        ["add", "Add a note"],
        ["list", "Show notes"],
      ]),
      F.portfolio(),
      F.evidence({ required: false }),
      F.criterion({ required: false }),
      F.area("text", "Note", { required: false }),
    ],
    build: (v) =>
      v.op === "add"
        ? {
            op: "add",
            portfolioId: v.portfolioId,
            evidenceId: v.evidenceId,
            criterionId: v.criterionId,
            text: v.text,
            visibleToLearner: false,
          }
        : { op: "list", portfolioId: v.portfolioId, evidenceId: v.evidenceId },
    sample: (s) => ({ op: "list", portfolioId: s.portfolio }),
    expect: "refuse",
  },
  {
    code: "POE-FOL-014",
    screen: "portfolios",
    group: "folio",
    title: "List of abbreviations",
    personas: [...ALL],
    purpose:
      "Finds abbreviations used in your text, which have a meaning in the glossary and which do not.",
    fields: [
      F.area("texts", "Text to check"),
      F.lines("glossary", "Glossary (ABBR: meaning)", { required: false }),
    ],
    build: (v) => ({ texts: String(v.texts).split(/\n\n+/), glossary: refPairs(v.glossary) }),
    sample: () => ({
      texts: "The TVET college uses a PoE for every learner.",
      glossary: ["PoE: Portfolio of Evidence"],
    }),
  },
  {
    code: "POE-FOL-018",
    screen: "portfolios",
    group: "folio",
    title: "Preview the whole portfolio",
    personas: [...ALL],
    purpose:
      "See exactly what an assessor, a verifier or the owner would see, with confidential items hidden from those not allowed.",
    fields: [
      F.portfolio(),
      F.text("title", "Portfolio title", { initial: "Portfolio of Evidence" }),
    ],
    build: (v, x) => ({
      portfolioTitle: v.title,
      sections: [{ id: "all", title: "Evidence", order: 1, items: folioItems(x, v.portfolioId) }],
      viewerRole: x.c.actor.roles[0],
      viewerIsOwner: x.portfolio(v.portfolioId).learnerId === x.actorId,
    }),
    sample: (s) => ({ portfolioId: s.portfolio, title: "Portfolio of Evidence" }),
  },
  {
    code: "POE-FOL-021",
    screen: "portfolios",
    group: "folio",
    title: "Record the assembly version",
    personas: [...ALL],
    purpose:
      "The version goes up only when the content really changed. A submitted portfolio keeps its version.",
    fields: [F.portfolio()],
    build: (v, x) => {
      const cur = x.rec("assembly", v.portfolioId)?.doc ?? {
        assemblyVersion: 0,
        contentSha256: "",
      };
      const locked = ["submitted", "under_review", "verified"].includes(
        x.portfolio(v.portfolioId).state,
      );
      return {
        current: {
          assemblyVersion: cur.assemblyVersion,
          contentSha256: cur.contentSha256,
          lockedBySubmission: locked,
        },
        newContentSha256: contentHash(x, v.portfolioId),
      };
    },
    save: (o, v, x) => {
      x.putRec("assembly", v.portfolioId, {
        assemblyVersion: o.assemblyVersion,
        contentSha256: contentHash(x, v.portfolioId),
      });
    },
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-FOL-024",
    screen: "portfolios",
    group: "folio",
    title: "Digital and physical evidence index",
    personas: [...ALL],
    purpose:
      "One list per criterion combining files in the system and physical items (binder, page, shelf), flagging criteria covered only by uninspected physical items.",
    fields: [F.portfolio()],
    build: (v) => ({ portfolioId: v.portfolioId }),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-DOC-011",
    screen: "curriculum",
    group: "sources",
    title: "Trace requirements to features",
    personas: [...CO],
    purpose:
      "Record which feature satisfies each regulatory requirement, have it reviewed, and see what is still untraced.",
    fields: [
      F.pick("op", "What to do", [
        ["map", "Map a requirement"],
        ["review", "Review a mapping"],
      ]),
      F.text("standardId", "Standard", { required: false, initial: "TVETA" }),
      F.text("requirement", "Requirement", { required: false }),
      F.lines("featureCodes", "Feature codes", { required: false }),
      F.text("note", "Note", { required: false }),
      F.text("requirementKey", "Key to review", { required: false }),
    ],
    build: (v) =>
      v.op === "review"
        ? { op: "review", requirementKey: v.requirementKey }
        : {
            op: "map",
            standardId: v.standardId,
            requirement: v.requirement,
            featureCodes: v.featureCodes ?? [],
            note: v.note,
          },
    sample: () => ({
      op: "map",
      standardId: "TVETA",
      requirement: "Learners can upload evidence of practical work",
      featureCodes: ["POE-EVID-001"],
      note: "Covered by the upload flow",
    }),
  },
  {
    code: "POE-DOC-012",
    screen: "curriculum",
    group: "sources",
    title: "Official sources and editions",
    personas: [...CO],
    purpose:
      "Record where each rule came from, the edition used and when it was retrieved, and see which sources are due for a check.",
    fields: [
      F.pick("op", "What to do", [
        ["list", "List sources"],
        ["record", "Record a source"],
        ["review", "Review for age"],
      ]),
      F.text("id", "Source id", { required: false }),
      F.text("title", "Title", { required: false }),
      F.text("publisher", "Publisher", { required: false }),
      F.text("edition", "Edition", { required: false }),
      F.text("url", "Link", { required: false }),
      F.date("retrievedOn", "Retrieved on", { required: false }),
      F.num("maxAgeDays", "Review if older than (days)", {
        required: false,
        min: 30,
        max: 3650,
        initial: 365,
      }),
    ],
    build: (v) =>
      v.op === "record"
        ? {
            op: "record",
            id: v.id,
            title: v.title,
            publisher: v.publisher,
            edition: v.edition,
            url: v.url,
            retrievedOn: v.retrievedOn,
          }
        : v.op === "review"
          ? { op: "review", maxAgeDays: v.maxAgeDays }
          : { op: "list" },
    sample: () => ({ op: "list" }),
  },
  {
    code: "POE-INT-016",
    screen: "records",
    group: "connect",
    title: "Validated spreadsheet import",
    personas: [...CO],
    purpose: "Every row is checked against the columns you describe before anything is used.",
    fields: [
      F.area("csv", "CSV text", { max: 30000 }),
      F.num("maxRows", "Most rows", { required: false, min: 1, max: 5000, initial: 500 }),
      F.rows("schema", "Columns", [
        F.text("column", "Column"),
        F.pick("type", "Type", ["string", "number", "date", "boolean"]),
        F.yes("required", "Required"),
        F.text("pattern", "Pattern", { required: false }),
      ]),
    ],
    build: (v) => ({
      csv: v.csv,
      schema: v.schema.map((c: any) => ({
        column: c.column,
        type: c.type,
        required: !!c.required,
        pattern: c.pattern,
      })),
      maxRows: v.maxRows,
    }),
    summarise: (o) =>
      yesNo(
        !o.errors.length,
        `${o.rows.length} row(s) accepted.`,
        `${o.errors.length} problem(s) found.`,
        undefined,
        o.errors.length
          ? [
              {
                title: "Problems",
                items: o.errors.map((e: any) => `Line ${e.line}, ${e.column}: ${e.message}`),
              },
            ]
          : [],
      ),
    sample: () => ({
      csv: "name,score\nAmina,80\nBrian,72\n",
      schema: [
        { column: "name", type: "string", required: true },
        { column: "score", type: "number", required: true },
      ],
    }),
  },
  {
    code: "POE-INT-024",
    screen: "records",
    group: "connect",
    title: "Reconcile with an outside list",
    personas: [...CO],
    purpose:
      "Compares the evidence held here with a list from another system and shows what is only in one place or differs.",
    fields: [F.portfolio(), F.lines("remote", "Their list (id, sha256, status)")],
    build: (v, x) => ({
      local: x
        .evidenceOf(v.portfolioId)
        .map((e) => ({ sourceId: e.id, sha256: e.sha256, status: e.status })),
      remote: (v.remote as string[]).map((l) => {
        const [sourceId, sha256, status] = l.split(",").map((t) => t.trim());
        return { sourceId, sha256, status };
      }),
    }),
    summarise: (o) =>
      yesNo(
        !o.onlyLocal.length && !o.onlyRemote.length && !o.differing.length,
        `${o.inSync} record(s) agree.`,
        "The two lists differ.",
        [["In sync", String(o.inSync)]],
        [
          ...(o.onlyLocal.length ? [{ title: "Only here", items: o.onlyLocal }] : []),
          ...(o.onlyRemote.length ? [{ title: "Only there", items: o.onlyRemote }] : []),
          ...(o.differing.length
            ? [
                {
                  title: "Different",
                  items: o.differing.map((d: any) => `${d.sourceId}: ${d.fields.join(", ")}`),
                },
              ]
            : []),
        ],
      ),
    sample: (s) => ({ portfolioId: s.portfolio, remote: ["E-other,abc,accepted"] }),
  },
  ...SPECS_C3,
];
void C2;
