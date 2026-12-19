// Batch 47: pure helpers for the screens built in view-batch47.js. No DOM, no network, so they can be run under `node` on their own.
// The server decides every rule (status, permissions, uniqueness, periods); these only choose what to offer and turn typed text into a request body.
// Sentences that reach a person are returned as {key, vars} pairs: the key is the English text, the view passes it through t() so it can be Kiswahili.
import { toMinor, isIsoDate } from "./format.js";
import { moneyProblem } from "./inputs.js";

const M = (key, vars) => ({ key, vars: vars || {} });

// ============================================================================================ FE-DASH-01: heatmap and recommendations
// Status comes from the server (derived, never written). Each one has a mark as well as a colour, so the map still reads in grey or to a screen reader.
export const STATUS_INFO = {
  COMPETENT: { text: "Competent", mark: "\u2714", cls: "COMPETENT" },
  PENDING_ASSESSMENT: { text: "Waiting for assessment", mark: "\u2026", cls: "PENDING_ASSESSMENT" },
  IN_PROGRESS: { text: "In progress", mark: "\u25D0", cls: "IN_PROGRESS" },
  NOT_YET_COMPETENT: { text: "Not yet competent", mark: "\u2716", cls: "NOT_YET_COMPETENT" },
  NOT_STARTED: { text: "Not started", mark: "\u2013", cls: "NONE" },
};
export const STATUS_ORDER = [
  "COMPETENT",
  "PENDING_ASSESSMENT",
  "IN_PROGRESS",
  "NOT_YET_COMPETENT",
  "NOT_STARTED",
];
export const statusInfo = (s) => STATUS_INFO[s] || STATUS_INFO.NOT_STARTED;
const statusOf = (statuses, id) =>
  (statuses && (statuses.get ? statuses.get(id) : statuses[id])) || "NOT_STARTED";
const byCode = (a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true });

// One row per unit, one cell per competency. Competencies whose unit is unknown go to a last "Other" row so nothing silently disappears.
export function heatmapModel(units, comps, statuses) {
  const rows = (units || []).map((u) => ({
    unit: u,
    comps: (comps || []).filter((c) => c.unit_id === u.id),
  }));
  const known = new Set((units || []).map((u) => u.id));
  const loose = (comps || []).filter((c) => !known.has(c.unit_id));
  if (loose.length)
    rows.push({ unit: { id: "other", code: "", name: "Other competencies" }, comps: loose });
  return rows
    .filter((r) => r.comps.length)
    .map((r) => {
      const cells = [...r.comps].sort(byCode).map((c) => {
        const status = statusOf(statuses, c.id);
        return { id: c.id, code: c.code, title: c.title, status, info: statusInfo(status) };
      });
      const count = (s) => cells.filter((c) => c.status === s).length;
      return {
        unit: r.unit,
        cells,
        total: cells.length,
        competent: count("COMPETENT"),
        counts: Object.fromEntries(STATUS_ORDER.map((s) => [s, count(s)])),
      };
    });
}

export function heatmapTotals(model) {
  const t = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]));
  for (const r of model) for (const s of STATUS_ORDER) t[s] += r.counts[s];
  const total = STATUS_ORDER.reduce((n, s) => n + t[s], 0);
  return { ...t, total, share: total ? Math.round((t.COMPETENT / total) * 100) : 0 };
}

// What to do next, in a fixed order of importance. Rules only; nothing is predicted and nothing is hidden: each line says why it is there.
// input: { units, comps, statuses, coach (the /coach/.../recommendation answer, or null), companyCount }
export function recommendations(
  { units = [], comps = [], statuses, coach = null, companyCount = null } = {},
  limit = 6,
) {
  const out = [];
  const model = heatmapModel(units, comps, statuses);
  const cells = model.flatMap((r) => r.cells.map((c) => ({ ...c, unit: r.unit })));
  const named = (c) => `${c.code} ${c.title}`.trim();

  if (companyCount === 0)
    out.push({
      id: "company",
      priority: 0,
      tone: "info",
      text: M("Generate a company to practise in"),
      why: M(
        "Evidence comes from work in a company: entries, documents and reports. You have none yet.",
      ),
      href: "#/companies/new",
      cta: M("Generate a company"),
    });

  cells
    .filter((c) => c.status === "NOT_YET_COMPETENT")
    .slice(0, 2)
    .forEach((c) =>
      out.push({
        id: "retry-" + c.id,
        priority: 1,
        tone: "warn",
        text: M("Go back to {name}", { name: named(c) }),
        why: M(
          "The last attempt was marked not yet competent. Read the feedback, then add improved evidence.",
        ),
        href: "#/competencies/" + encodeURIComponent(c.id),
        cta: M("Open the competency"),
      }),
    );

  cells
    .filter((c) => c.status === "IN_PROGRESS")
    .slice(0, 2)
    .forEach((c) =>
      out.push({
        id: "finish-" + c.id,
        priority: 2,
        tone: "info",
        text: M("Finish your evidence for {name}", { name: named(c) }),
        why: M("You have started it but nothing has gone to an assessor yet."),
        href: "#/evidence/new?competency=" + encodeURIComponent(c.id),
        cta: M("Add evidence"),
      }),
    );

  // The unit that is closest to done (at least half competent, not all): finishing it is the quickest win.
  const near = model
    .filter((r) => r.total > 1 && r.competent < r.total && r.competent / r.total >= 0.5)
    .sort((a, b) => b.competent / b.total - a.competent / a.total)[0];
  if (near)
    out.push({
      id: "near-" + near.unit.id,
      priority: 3,
      tone: "good",
      text: M("{unit} is {share}% done", {
        unit: `${near.unit.code} ${near.unit.name}`.trim(),
        share: Math.round((near.competent / near.total) * 100),
      }),
      why: M("{n} more competencies finish this unit.", { n: near.total - near.competent }),
      href: "#/competencies",
      cta: M("See the unit"),
    });

  // First competency not started, preferring the unit you have made most progress in.
  const fresh = [...model]
    .sort((a, b) => b.competent / b.total - a.competent / a.total)
    .map((r) => r.cells.find((c) => c.status === "NOT_STARTED"))
    .find(Boolean);
  if (fresh)
    out.push({
      id: "start-" + fresh.id,
      priority: 4,
      tone: "info",
      text: M("Start {name}", { name: named(fresh) }),
      why: M("Nothing has been captured for it yet."),
      href: "#/evidence/new?competency=" + encodeURIComponent(fresh.id),
      cta: M("Add evidence"),
    });

  if (coach && typeof coach === "object") {
    const n = Array.isArray(coach.results) ? coach.results.length : 0;
    if (coach.change === "UP")
      out.push({
        id: "harder",
        priority: 4,
        tone: "good",
        text: M("Your scenario results are strong"),
        why: M("The average is {avg}%. Ask your trainer about harder scenarios.", {
          avg: coach.average_percent,
        }),
        href: "#/scenarios",
        cta: M("Open scenarios"),
      });
    else if (coach.change === "DOWN")
      out.push({
        id: "easier",
        priority: 3,
        tone: "warn",
        text: M("Scenarios are proving hard"),
        why: M("The average is {avg}%. Use the hints, and ask your trainer for support.", {
          avg: coach.average_percent,
        }),
        href: "#/scenarios",
        cta: M("Open scenarios"),
      });
    else if (n < 3)
      out.push({
        id: "runs",
        priority: 5,
        tone: "info",
        text: M("Finish a few more scenario runs"),
        why: M("{n} scored so far. Three are needed before the Lab can say how you are doing.", {
          n,
        }),
        href: "#/scenarios",
        cta: M("Open scenarios"),
      });
  }

  const waiting = cells.filter((c) => c.status === "PENDING_ASSESSMENT").length;
  if (waiting)
    out.push({
      id: "waiting",
      priority: 6,
      tone: "muted",
      text: M("{n} submission(s) are with an assessor", { n: waiting }),
      why: M("Nothing to do until they decide. Your portfolio shows where each one stands."),
      href: "#/portfolio",
      cta: M("Open portfolio"),
    });

  if (cells.length && cells.every((c) => c.status === "COMPETENT"))
    out.push({
      id: "done",
      priority: 0,
      tone: "good",
      text: M("Every competency is marked competent"),
      why: M("Nothing more to chase. Your portfolio holds the evidence."),
      href: "#/portfolio",
      cta: M("Open portfolio"),
    });

  return out.sort((a, b) => a.priority - b.priority).slice(0, limit);
}

// ============================================================================================ FE-ADM-03: versions and mappings
export const EVIDENCE_TYPES = [
  ["SCENARIO_ACTIVITY", "Scenario activity"],
  ["TRANSACTION", "Transaction"],
  ["DOCUMENT", "Document"],
  ["SUBMISSION", "Submission"],
  ["WORKPLACE", "Workplace"],
];
export const VERSION_FIELDS = [
  ["title", "Title"],
  ["description", "Description"],
  ["learning_outcome", "Learning outcome"],
];

// Versions newest first; each says which fields it changed from the one before it (version 1 changes nothing: it is the start).
export function versionRows(versions) {
  const asc = [...(versions || [])].sort((a, b) => a.version - b.version);
  return asc
    .map((v, i) => {
      const changed =
        i === 0
          ? []
          : VERSION_FIELDS.map(([k]) => k).filter((k) => (asc[i - 1][k] ?? "") !== (v[k] ?? ""));
      return {
        ...v,
        changed,
        before: Object.fromEntries(changed.map((k) => [k, asc[i - 1][k] ?? ""])),
        first: i === 0,
      };
    })
    .reverse();
}

// Typed form -> the body of PUT /competencies/{id}. Only fields that really differ are sent; a reason is required either way.
export function reviseBody(current, data) {
  const reason = String(data.reason || "").trim();
  if (!reason) throw new Error("Reason: say why the competency is being revised.");
  if (reason.length > 500) throw new Error("Reason: keep it under 500 characters.");
  const body = { reason };
  for (const [k, l] of VERSION_FIELDS) {
    const v = String(data[k] ?? "").trim();
    if (k === "title" && !v) throw new Error("Title: enter a value.");
    if (v !== String(current?.[k] ?? "").trim()) body[k] = v;
  }
  if (Object.keys(body).length === 1)
    throw new Error("Nothing has changed. Edit the title, description or learning outcome first.");
  return body;
}

export function mappingBody(data) {
  const task = String(data.occupational_task || "").trim();
  if (!task) throw new Error("Occupational task: enter the workplace task this competency covers.");
  if (task.length > 300) throw new Error("Occupational task: keep it under 300 characters.");
  const type = String(data.evidence_type || "");
  if (!EVIDENCE_TYPES.some(([v]) => v === type)) throw new Error("Evidence type: choose one.");
  const body = { occupational_task: task, evidence_type: type };
  const req = String(data.assessment_requirement || "").trim(),
    ref = String(data.official_reference || "").trim();
  if (req) body.assessment_requirement = req;
  if (ref) body.official_reference = ref;
  return body;
}

// For every competency: how many tasks it is mapped to and by which kinds of evidence. A gap is a competency with no mapping at all.
export function mappingCoverage(comps, mapsById) {
  const rows = (comps || []).map((c) => {
    const maps = (mapsById.get ? mapsById.get(c.id) : mapsById[c.id]) || [];
    return {
      comp: c,
      count: maps.length,
      types: [...new Set(maps.map((m) => m.evidence_type))],
      gap: maps.length === 0,
    };
  });
  return {
    rows,
    gaps: rows.filter((r) => r.gap).length,
    mapped: rows.filter((r) => !r.gap).length,
  };
}

// ============================================================================================ FE-SAL-08 / FE-ENT-03..05: hubs
// Each hub is a set of record kinds seen together. The kinds come from the server's own catalogue; what a hub adds is grouping and a first look.
export const AREAS = {
  crm: {
    title: "Customer relationships",
    sub: "Leads, opportunities, targets and the people who sell. Each card opens the records of that kind.",
    nav: "crm",
    kinds: [
      ["lead", "People and businesses who might buy"],
      ["opportunity", "Deals being worked, with value and chance of winning"],
      ["sales_rep", "Who sells, and in which territory"],
      ["territory", "Areas a sales rep covers"],
      ["sales_target", "What each rep aims to sell in a period"],
      ["customer_contract", "Agreements with customers and when they end"],
      ["discount_request", "Discounts waiting for approval"],
      ["complaint", "What customers are unhappy about"],
      ["campaign", "Marketing pushes and their budgets"],
    ],
  },
  projects: {
    title: "Project records",
    sub: "The pieces of a project: members, tasks, milestones, expenses, risks and status reports. The Projects screen shows how healthy each project is.",
    nav: "projects",
    kinds: [
      ["project", "The projects themselves"],
      ["project_member", "Who is on which project"],
      ["project_task", "Work to do, with owner and due date"],
      ["milestone", "Dates the project is judged by"],
      ["project_expense", "Money spent against a project"],
      ["risk", "What could go wrong, and what is being done"],
      ["project_status_report", "Reports already issued"],
    ],
  },
  documents: {
    title: "Document records",
    sub: "The company's documents, how they are filed and who has approved them. Anything past its expiry date is listed first.",
    nav: "documents",
    kinds: [
      ["doc_category", "Filing categories and how long to keep documents"],
      ["document", "Documents, from draft to approved to archived"],
    ],
  },
  writing: {
    title: "Workplace writing",
    sub: "Emails, letters, memos, reports, minutes and presentations. Drafts stay editable until you send or submit them.",
    nav: "writing",
    kinds: [
      ["business_email", "Emails to a person or a group"],
      ["business_letter", "Formal letters"],
      ["memo", "Short notes inside the business"],
      ["report_doc", "Reports with findings and recommendations"],
      ["meeting", "Meetings, agendas and minutes"],
      ["action_item", "What was agreed, who owns it, by when"],
      ["presentation", "Slides and speaker notes"],
    ],
  },
};
export const AREA_IDS = Object.keys(AREAS);
export const isArea = (id) => Object.prototype.hasOwnProperty.call(AREAS, id);

// Records of one kind -> {total, byStatus: {STATUS: n}, newest}. `statuses` (from the catalogue) fixes the order so cards line up.
export function kindSummary(records, statuses = []) {
  const by = {};
  for (const s of statuses) by[s] = 0;
  for (const r of records || []) by[r.status] = (by[r.status] || 0) + 1;
  const newest =
    [...(records || [])].sort((a, b) =>
      String(b.updated_at || "").localeCompare(String(a.updated_at || "")),
    )[0] || null;
  return { total: (records || []).length, byStatus: by, newest };
}

// The first text value of a record: what to call it in a list.
export function recordTitle(r) {
  const d = r?.data || {};
  for (const k of ["title", "name", "subject", "description"])
    if (typeof d[k] === "string" && d[k])
      return d[k].length > 80 ? d[k].slice(0, 77) + "\u2026" : d[k];
  const first = Object.values(d).find((v) => typeof v === "string" && v);
  return first ? String(first).slice(0, 80) : String(r?.id || "").slice(0, 8);
}

// Most recently touched records across several kinds.
export function recentRecords(byKind, n = 8) {
  return Object.entries(byKind || {})
    .flatMap(([kind, rows]) =>
      (rows || []).map((r) => ({
        kind,
        id: r.id,
        title: recordTitle(r),
        status: r.status,
        updated_at: r.updated_at || r.created_at || "",
      })),
    )
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, n);
}

// Documents past their expiry date, or expiring soon. Archived and disposed ones are finished with.
export function expiringDocuments(docs, todayIso, days = 30) {
  if (!isIsoDate(todayIso)) return [];
  const limit = new Date(new Date(todayIso + "T00:00:00Z").getTime() + days * 86400000)
    .toISOString()
    .slice(0, 10);
  return (docs || [])
    .filter(
      (d) =>
        d.data?.expiry_date &&
        !["ARCHIVED", "DISPOSED"].includes(d.status) &&
        d.data.expiry_date <= limit,
    )
    .map((d) => ({
      id: d.id,
      title: recordTitle(d),
      expiry: d.data.expiry_date,
      expired: d.data.expiry_date < todayIso,
      status: d.status,
    }))
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
}

// Tasks and milestones past their date and not finished.
export function overdueItems(byKind, todayIso) {
  if (!isIsoDate(todayIso)) return [];
  const late = (rows, done, why) =>
    (rows || [])
      .filter((r) => r.data?.due_date && r.data.due_date < todayIso && !done.includes(r.status))
      .map((r) => ({ id: r.id, title: recordTitle(r), due: r.data.due_date, why }));
  return [
    ...late(byKind.project_task, ["DONE"], "task"),
    ...late(byKind.milestone, ["ACHIEVED", "MISSED"], "milestone"),
  ].sort((a, b) => a.due.localeCompare(b.due));
}

// What deserves a look first in each hub: plain rules over the records already loaded, each with the reason it is listed.
export function attentionItems(areaId, byKind, todayIso, limit = 8) {
  const out = [],
    of = (kind, status) => (byKind[kind] || []).filter((r) => r.status === status);
  const add = (kind, rows, why) =>
    rows.forEach((r) => out.push({ kind, id: r.id, title: recordTitle(r), why }));
  if (areaId === "crm") {
    add(
      "discount_request",
      of("discount_request", "PENDING"),
      M("A discount is waiting for approval"),
    );
    add("complaint", of("complaint", "RECEIVED"), M("A complaint has not been looked at"));
    add("lead", of("lead", "NEW"), M("A new lead nobody has contacted"));
    add("opportunity", of("opportunity", "NEGOTIATION"), M("In negotiation: decide it"));
  } else if (areaId === "projects") {
    for (const o of overdueItems(byKind, todayIso))
      out.push({
        kind: o.why === "task" ? "project_task" : "milestone",
        id: o.id,
        title: o.title,
        why: M("Due {date} and not finished", { date: o.due }),
      });
    add("risk", of("risk", "IDENTIFIED"), M("A risk with no plan yet"));
    add("project", of("project", "ON_HOLD"), M("A project on hold"));
  } else if (areaId === "documents") {
    for (const d of expiringDocuments(byKind.document, todayIso))
      out.push({
        kind: "document",
        id: d.id,
        title: d.title,
        why: d.expired
          ? M("Expired on {date}", { date: d.expiry })
          : M("Expires on {date}", { date: d.expiry }),
      });
    add("document", of("document", "IN_REVIEW"), M("Waiting for review"));
  } else if (areaId === "writing") {
    for (const k of ["business_email", "business_letter", "memo", "report_doc", "presentation"])
      add(k, of(k, "DRAFT"), M("A draft not yet finished"));
    add("meeting", of("meeting", "SCHEDULED"), M("Held? Add the minutes"));
  }
  return out.slice(0, limit);
}

export const LEAD_STAGES = ["NEW", "CONTACTED", "QUALIFIED", "CONVERTED", "DISQUALIFIED"];
export const OPP_STAGES = ["PROSPECT", "PROPOSAL", "NEGOTIATION", "WON", "LOST"];

// Leads by stage, how many reached QUALIFIED or beyond, and how many of the finished ones became customers.
export function leadFunnel(leads) {
  const counts = Object.fromEntries(LEAD_STAGES.map((s) => [s, 0]));
  for (const l of leads || []) counts[l.status] = (counts[l.status] || 0) + 1;
  const total = (leads || []).length,
    closed = counts.CONVERTED + counts.DISQUALIFIED;
  return {
    counts,
    total,
    converted: counts.CONVERTED,
    conversion: closed ? Math.round((counts.CONVERTED / closed) * 100) : null,
  };
}

// Won / (won + lost), and the value of what was won. Null when nothing has been decided yet.
export function winRate(opps) {
  const won = (opps || []).filter((o) => o.status === "WON"),
    lost = (opps || []).filter((o) => o.status === "LOST");
  const sum = (a) => a.reduce((n, o) => n + (Number(o.data?.value_minor) || 0), 0);
  return {
    won: won.length,
    lost: lost.length,
    rate:
      won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : null,
    wonMinor: sum(won),
    lostMinor: sum(lost),
  };
}

// ============================================================================================ FE-BUD-01: cash budgets
// The server's rule: a cash budget's lines are non-control ASSET accounts with a non-negative amount, and the actual is the account's net movement in the period.
const CASHLIKE = /cash|bank|m-?pesa|mobile money|till|petty|float/i;
export function splitCashAccounts(accounts) {
  const eligible = (accounts || []).filter(
    (a) => a.type === "ASSET" && !a.control && a.active !== false && Number(a.active ?? 1) !== 0,
  );
  const cash = eligible.filter(
    (a) => CASHLIKE.test(a.name || "") || /^1[01]\d\d$/.test(String(a.code)),
  );
  const other = eligible.filter((a) => !cash.includes(a));
  return { cash, other };
}

export function openingBalances(trialBalanceRows) {
  const m = {};
  for (const r of trialBalanceRows || [])
    m[r.code] = (Number(r.debit_minor) || 0) - (Number(r.credit_minor) || 0);
  return m;
}

// Typed inputs -> the body of POST /budgets. `amounts` maps account code -> typed text; blanks are left out, zero is allowed.
export function cashBudgetBody({ name, period_start, period_end, amounts }, currency = "KES") {
  const n = String(name || "").trim();
  if (!n) throw new Error("Name: enter a name for the budget.");
  if (!isIsoDate(period_start)) throw new Error("From: enter a real date.");
  if (!isIsoDate(period_end)) throw new Error("To: enter a real date.");
  if (period_start > period_end) throw new Error("From must not be after To.");
  const lines = [];
  for (const [code, text] of Object.entries(amounts || {})) {
    const v = String(text ?? "").trim();
    if (!v) continue;
    const p = moneyProblem(v, currency);
    if (p) throw new Error(`Account ${code}: ${p}`);
    const minor = toMinor(v, currency);
    if (minor === null || minor < 0)
      throw new Error(
        `Account ${code}: a cash budget plans the amount cash is expected to grow by, so enter 0 or more.`,
      );
    lines.push({ account: code, amount_minor: minor });
  }
  if (!lines.length) throw new Error("Plan at least one account: type an amount against it.");
  return { type: "CASH", name: n, period_start, period_end, lines };
}

// Opening position + planned movement = expected closing. `opening` is {code: minor} as at the day before the period starts.
export function cashProjection(lines, opening = {}) {
  const rows = (lines || []).map((l) => {
    const o = Number(opening[l.account]) || 0,
      p = Number(l.amount_minor) || 0;
    return {
      account: l.account,
      name: l.account_name || l.name || "",
      opening_minor: o,
      planned_minor: p,
      closing_minor: o + p,
    };
  });
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  return {
    rows,
    opening_minor: sum("opening_minor"),
    planned_minor: sum("planned_minor"),
    closing_minor: sum("closing_minor"),
  };
}

export function dayBefore(iso) {
  if (!isIsoDate(iso)) return "";
  return new Date(new Date(iso + "T00:00:00Z").getTime() - 86400000).toISOString().slice(0, 10);
}

// Where the actual landed against the plan: a plain sentence for each line of a cash budget variance.
export function cashVerdict(row) {
  if (row.variance_minor === 0) return M("On plan");
  return row.variance_minor > 0 ? M("More cash than planned") : M("Less cash than planned");
}

// ============================================================================================ FE-ANL-04: report builder
export const DASHBOARD_SOURCES = [
  ["ENTERPRISE", "Enterprise", "Management view of the whole company"],
  ["FINANCIAL", "Financial", "Profit, receivables, payables and whether the books balance"],
  ["SALES", "Sales", "Revenue, customers and the pipeline"],
  ["PROCUREMENT", "Procurement", "Spend, suppliers and open orders"],
  ["INVENTORY", "Inventory", "Stock by warehouse and movement"],
  ["HR", "People", "Headcount and payroll"],
];
export const FREQUENCIES = [
  ["DAILY", "Every day"],
  ["WEEKLY", "Every week"],
  ["MONTHLY", "Every month"],
];

const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// The top-level sections of a dashboard answer, each with what kind of thing it is, so the builder can show a preview of the shape.
export function sectionOutline(data) {
  if (!isPlain(data)) return [];
  return Object.entries(data).map(([key, v]) => {
    let kind = "text",
      detail = "";
    if (typeof v === "number") {
      kind = key.endsWith("_minor") ? "money" : "number";
    } else if (typeof v === "boolean") kind = "flag";
    else if (Array.isArray(v)) {
      kind = "table";
      detail = `${v.length} row${v.length === 1 ? "" : "s"}`;
    } else if (isPlain(v)) {
      kind = "group";
      detail = `${Object.keys(v).length} item${Object.keys(v).length === 1 ? "" : "s"}`;
    } else if (v === null || v === undefined) kind = "empty";
    return { key, kind, detail };
  });
}

// The same trim the server applies when a saved report runs: keep the chosen top-level sections, or everything when none are chosen.
export function trimSections(data, sections) {
  if (!isPlain(data)) return data;
  if (!sections || !sections.length) return data;
  return Object.fromEntries(Object.entries(data).filter(([k]) => sections.includes(k)));
}

// The sections ticked in the form (check-boxes named "sec-<key>") that really exist in the dashboard answer.
export function pickedSections(data, available) {
  const keys = new Set((available || []).map((s) => s.key));
  return Object.keys(data || {})
    .filter((k) => k.startsWith("sec-") && data[k] && keys.has(k.slice(4)))
    .map((k) => k.slice(4));
}

export function reportBody({ name, source, sections }) {
  const n = String(name || "").trim();
  if (!n) throw new Error("Name: give the report a name.");
  if (n.length > 120) throw new Error("Name: keep it under 120 characters.");
  if (!DASHBOARD_SOURCES.some(([v]) => v === source))
    throw new Error("Source: choose a dashboard.");
  if (!sections || !sections.length) throw new Error("Choose at least one section to keep.");
  return { name: n, source, sections };
}

export function splitRecipients(text) {
  return String(text || "")
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
export function scheduleBody({ report, frequency, next_run, recipients }) {
  if (!report) throw new Error("Save the report first.");
  if (!FREQUENCIES.some(([v]) => v === frequency)) throw new Error("How often: choose one.");
  if (!isIsoDate(next_run)) throw new Error("First run: enter a real date.");
  const list = splitRecipients(recipients);
  const bad = list.find((r) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r));
  if (bad) throw new Error(`Recipients: "${bad}" is not an email address.`);
  const body = { report, frequency, next_run };
  if (list.length) body.recipients = list;
  return body;
}

// ============================================================================================ FE-FND-25: text held in tables
// Words that reach the screen through t(variable) rather than as a quoted string. tools/i18n_todo.mjs reads this so a translator sees them too.
const STATUS_WORDS = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "DISQUALIFIED",
  "CONVERTED",
  "PROSPECT",
  "PROPOSAL",
  "NEGOTIATION",
  "WON",
  "LOST",
  "PENDING",
  "APPROVED",
  "REJECTED",
  "RECEIVED",
  "INVESTIGATING",
  "RESOLVED",
  "CLOSED",
  "DRAFT",
  "RUNNING",
  "COMPLETED",
  "PLANNING",
  "ACTIVE",
  "INACTIVE",
  "ON_HOLD",
  "CANCELLED",
  "TODO",
  "IN_PROGRESS",
  "DONE",
  "ACHIEVED",
  "MISSED",
  "RECORDED",
  "ISSUED",
  "IDENTIFIED",
  "MITIGATING",
  "ACCEPTED",
  "IN_REVIEW",
  "ARCHIVED",
  "DISPOSED",
  "SENT",
  "SUBMITTED",
  "SCHEDULED",
  "HELD",
  "DAILY",
  "WEEKLY",
  "MONTHLY",
];
const words = (code) => {
  const s = String(code).replace(/[._]/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}; // the same rule as format.js label()
export const TEXTS = [
  ...new Set([
    ...Object.values(STATUS_INFO).map((i) => i.text),
    ...EVIDENCE_TYPES.map(([, l]) => l),
    ...VERSION_FIELDS.map(([, l]) => l),
    ...FREQUENCIES.map(([, l]) => l),
    ...DASHBOARD_SOURCES.flatMap(([, l, d]) => [l, d]),
    ...Object.values(AREAS).flatMap((a) => [
      a.title,
      a.sub,
      ...a.kinds.flatMap(([k, b]) => [words(k), b]),
    ]),
    ...STATUS_WORDS.map(words),
    ...EVIDENCE_TYPES.map(([v]) => words(v)),
  ]),
];
