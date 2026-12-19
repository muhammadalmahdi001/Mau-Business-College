// Batch 44: pure helpers behind the new screens. No DOM, no API, so the Node tests import them directly.
import { toMinor, money } from "./format.js";
import { moneyProblem } from "./inputs.js";

// ---------------------------------------------------------------------------------------------------- FE-CO-04: organisation chart
// /org-structure gives departments (with parent_id) each holding positions (with reports_to). This turns it into a tree:
// departments nest under their parent; inside a department, a position nests under the position it reports to.
// A parent that does not exist, or a loop, is treated as "no parent" so a bad row can never hide a node or hang the page.
export function buildOrg(structure) {
  const depts = (structure || []).map((d) => ({ ...d, children: [], tree: [] }));
  const byId = new Map(depts.map((d) => [d.id, d]));
  for (const d of depts) {
    const ps = d.positions || [],
      pById = new Map(ps.map((p) => [p.id, { ...p, children: [] }]));
    for (const p of pById.values()) {
      const parent = p.reports_to && p.reports_to !== p.id ? pById.get(p.reports_to) : null;
      (parent && !reaches(pById, parent, p.id) ? parent.children : d.tree).push(p);
    }
  }
  const roots = [];
  for (const d of depts) {
    const parent = d.parent_id && d.parent_id !== d.id ? byId.get(d.parent_id) : null;
    if (parent && !deptReaches(byId, parent, d.id)) parent.children.push(d);
    else roots.push(d);
  }
  return roots;
}
function reaches(map, from, targetId) {
  const seen = new Set();
  let n = from;
  while (n && !seen.has(n.id)) {
    if (n.id === targetId) return true;
    seen.add(n.id);
    n = n.reports_to ? map.get(n.reports_to) : null;
  }
  return false;
}
function deptReaches(map, from, targetId) {
  const seen = new Set();
  let n = from;
  while (n && !seen.has(n.id)) {
    if (n.id === targetId) return true;
    seen.add(n.id);
    n = n.parent_id ? map.get(n.parent_id) : null;
  }
  return false;
}
export function countOrg(roots) {
  let d = 0,
    p = 0;
  const walkP = (ns) =>
    ns.forEach((n) => {
      p++;
      walkP(n.children || []);
    });
  const walk = (ns) =>
    ns.forEach((x) => {
      d++;
      walkP(x.tree || []);
      walk(x.children || []);
    });
  walk(roots || []);
  return { departments: d, positions: p };
}

// ---------------------------------------------------------------------------------------------------- FE-CO-05: what changed in a profile edit
const PROFILE_LABELS = {
  name: "Name",
  industry: "Industry",
  objectives: "Objectives",
  policies: "Policies",
  description: "Description",
  mission: "Mission",
  currency: "Currency",
  fiscal_year_start: "Financial year starts",
};
export const profileLabel = (k) =>
  PROFILE_LABELS[k] ||
  String(k)
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
const show = (v) =>
  v === null || v === undefined || v === ""
    ? "(empty)"
    : typeof v === "object"
      ? JSON.stringify(v)
      : String(v);
// An audit event's detail is JSON text (or already an object). Returns [{field, label, from, to}] for the fields that really changed.
export function diffProfile(detail) {
  let d = detail;
  if (typeof d === "string") {
    try {
      d = JSON.parse(d);
    } catch {
      return [];
    }
  }
  if (!d || typeof d !== "object") return [];
  const before = d.before || {},
    after = d.after || {};
  return Object.keys(after)
    .filter((k) => show(before[k]) !== show(after[k]))
    .map((k) => ({ field: k, label: profileLabel(k), from: show(before[k]), to: show(after[k]) }));
}

// ---------------------------------------------------------------------------------------------------- FE-DASH-04: ageing of the assessment queue
export const AGE_BANDS = [
  { id: 0, text: "Under 2 days", max: 2 },
  { id: 1, text: "2 to 7 days", max: 7 },
  { id: 2, text: "Over 7 days", max: Infinity },
];
export function ageBuckets(items, nowMs = Date.now()) {
  const out = AGE_BANDS.map((b) => ({ ...b, count: 0 }));
  let oldest = null;
  for (const it of items || []) {
    const t = Date.parse(it.submitted_at);
    if (!Number.isFinite(t)) continue;
    const days = Math.max(0, (nowMs - t) / 86400000);
    if (oldest === null || days > oldest) oldest = days;
    out.find((b) => days < b.max).count++;
  }
  const total = out.reduce((s, b) => s + b.count, 0);
  return {
    bands: out,
    total,
    oldestDays: oldest === null ? null : Math.floor(oldest),
    overdue: out[2].count,
  };
}

// ---------------------------------------------------------------------------------------------------- FE-ADM-10: map the columns of a file to the columns the Lab wants
// First line of a CSV -> its column names (quotes and doubled quotes handled). Only the header is read here; the server parses the whole file.
export function csvHeader(text) {
  const line =
    String(text || "")
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .find((l) => l.trim()) || "";
  const out = [];
  let cur = "",
    q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  out.push(cur.trim());
  return out.filter((h) => h !== "");
}
const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/_minor$/, "")
    .replace(/[^a-z0-9]/g, "");
const ALIASES = {
  name: [
    "fullname",
    "customername",
    "suppliername",
    "productname",
    "employeename",
    "description",
    "title",
  ],
  sku: ["code", "productcode", "itemcode", "partno", "partnumber"],
  price: ["unitprice", "sellingprice", "saleprice", "rate"],
  cost: ["unitcost", "buyingprice", "purchaseprice"],
  salary: ["pay", "monthlysalary", "grosspay", "basicsalary", "wage"],
  creditlimit: ["limit", "credit"],
  paymentterms: ["terms", "termsdays", "paymentdays"],
  leadtime: ["leadtimedays", "delivery"],
  stockqty: ["quantity", "qty", "stock", "onhand", "opening"],
};
// spec: [{name, required}] from /import/templates. Returns {field: header} for every field it can match; an exact name wins over an alias, and a header is used once.
export function guessMapping(headers, fields) {
  const used = new Set(),
    out = {};
  const take = (f, test) => {
    const h = headers.find((x) => !used.has(x) && test(norm(x)));
    if (h) {
      out[f] = h;
      used.add(h);
      return true;
    }
    return false;
  };
  for (const f of fields) take(f, (n) => n === norm(f));
  for (const f of fields) if (!(f in out)) take(f, (n) => (ALIASES[norm(f)] || []).includes(n));
  return out;
}
// What the form sends: only fields mapped to a header that differs from the Lab's own column name (the server defaults the rest).
export function mappingBody(chosen, fields) {
  const out = {};
  for (const f of fields) {
    const h = String(chosen[f] || "").trim();
    if (h && h !== f) out[f] = h;
  }
  return out;
}
export function missingRequired(chosen, required) {
  return (required || []).filter((f) => !String(chosen[f] || "").trim());
}

// ---------------------------------------------------------------------------------------------------- FE-SCN-06: scenario editor
export const STARTER_DEFINITION = {
  variables: { cash_pressure: { min: 1, max: 5 } },
  stages: [
    {
      id: "s1",
      title: "The first decision",
      narrative: "Write what the student is told here.",
      choices: [
        { id: "c1", text: "A careful option", score: 3, goto: "s2" },
        {
          id: "c2",
          text: "A quick option",
          score: 1,
          goto: "s2",
          effects: [{ var: "cash_pressure", delta: 1 }],
        },
      ],
    },
    { id: "s2", title: "What happened next", narrative: "Write the consequence here.", end: true },
  ],
};
export function definitionFromText(text) {
  let v;
  try {
    v = JSON.parse(String(text || "").trim());
  } catch (e) {
    throw new Error("That is not valid JSON: " + String(e.message || e).slice(0, 120));
  }
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error("The scenario definition must be a JSON object with a list of stages.");
  return v;
}
// Next legal step of an institution template (the server checks who may do it; a second person publishes).
export const NEXT_STEP = {
  DRAFT: [["IN_REVIEW", "Send for review"]],
  IN_REVIEW: [
    ["PUBLISHED", "Publish"],
    ["DRAFT", "Send back to draft"],
  ],
  PUBLISHED: [["RETIRED", "Retire"]],
  RETIRED: [],
};
export const nextSteps = (status) => NEXT_STEP[String(status || "").toUpperCase()] || [];
export function analysisSummary(a) {
  if (!a) return [];
  const rows = [
    ["Stages", a.stages],
    ["Paths through it", a.paths],
    ["Lowest score", a.score_min],
    ["Highest score", a.score_max],
    ["Shortest path", a.shortest],
    ["Longest path", a.longest],
    ["Has a loop", a.has_loop ? "Yes" : "No"],
  ];
  return rows.filter(([, v]) => v !== null && v !== undefined);
}

// ---------------------------------------------------------------------------------------------------- FE-AI-04: the stop switch is a monthly limit of zero
export const isStopped = (budget) =>
  !!budget && Number(budget.monthly_cap_micro ?? budget.cap_micro ?? NaN) === 0;

// ---------------------------------------------------------------------------------------------------- FE-ACC-ERR: resolve an accounting error
// What the server's suggestion route needs for each kind of error that has a single correcting entry (see correction_lines in the service).
// Kinds not listed (compensating, single entry, transposition, casting) have no single entry: they are fixed by hand-written lines or written off.
const DR = ["debit_account", "Account to debit", "account"],
  CR = ["credit_account", "Account to credit", "account"];
const WRONG = [
  ["wrong_account", "Account the amount was wrongly posted to", "account"],
  ["right_account", "Account it should have gone to", "account"],
  ["side", "Side it was wrongly posted on", "side"],
];
export const ERROR_SUGGEST = {
  OMISSION: [DR, CR],
  COMMISSION: WRONG,
  PRINCIPLE: WRONG,
  ORIGINAL_ENTRY: [
    DR,
    CR,
    ["recorded_minor", "Amount recorded", "money"],
    ["correct_minor", "Amount it should have been", "money"],
  ],
  REVERSAL: [
    ["debit_account", "Account that should be debited", "account"],
    ["credit_account", "Account that should be credited", "account"],
  ],
};
export const hasSingleEntry = (kind) => Object.prototype.hasOwnProperty.call(ERROR_SUGGEST, kind);
export const suggestFields = (kind) =>
  hasSingleEntry(kind)
    ? ERROR_SUGGEST[kind].map(([name, label, type]) => ({ name, label, type }))
    : [];
// "5200, D, 1500.00" per line -> posting lines {account, debit, credit} in minor units. Must have two lines and balance exactly.
export function parseCorrectionLines(text, currency = "KES") {
  const out = [];
  let dr = 0,
    cr = 0;
  String(text || "")
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const l = raw.trim();
      if (!l) return;
      const m =
        /^([A-Za-z0-9._-]+)\s*[,;\t]\s*(D|C|DR|CR|debit|credit)\s*[,;\t]\s*([\d,]+(?:\.\d+)?)\s*$/i.exec(
          l,
        );
      if (!m)
        throw new Error(
          `Line ${i + 1}: write the account code, D or C, then the amount, for example 5200, D, 1500.00`,
        );
      const txt = m[3].replace(/,/g, ""),
        pr = moneyProblem(txt, currency);
      if (pr) throw new Error(`Line ${i + 1}: ${pr}`);
      const minor = toMinor(txt, currency);
      if (!minor || minor <= 0) throw new Error(`Line ${i + 1}: the amount must be above zero.`);
      if (/^d/i.test(m[2])) {
        out.push({ account: m[1], debit: minor, credit: 0 });
        dr += minor;
      } else {
        out.push({ account: m[1], debit: 0, credit: minor });
        cr += minor;
      }
    });
  if (out.length < 2) throw new Error("A correcting entry needs at least two lines.");
  if (dr !== cr)
    throw new Error(
      `Debits (${money(dr, currency)}) and credits (${money(cr, currency)}) must be equal.`,
    );
  return out;
}
// The server's suggested lines back into the text box, so the person can read, change and post them.
export const correctionLinesToText = (lines, currency = "KES") =>
  (lines || [])
    .map((l) =>
      l.debit
        ? `${l.account}, D, ${money(l.debit, currency)}`
        : `${l.account}, C, ${money(l.credit, currency)}`,
    )
    .join("\n");
