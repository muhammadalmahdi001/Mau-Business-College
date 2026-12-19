// @ts-check
// INT-149..INT-153: the views that make VBL, VTL and (later) the portal feel like ONE application. All of them are read-only projections
// over what the integration layer already holds (records exchanged by contract); none of them copies lab data, touches a lab, or
// invents an official result. Access is exactly the access `list()` already enforces: a learner sees only their own records, staff see
// their institution, a platform administrator sees everything.
import { list } from "../data-exchange/exchange.mjs";
import { HttpError } from "../sso/sso.mjs";

const num = (n) => (Number.isFinite(n) ? n : 0);
const ts = (s) => {
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
};
const own = (store, p, kind, limit = 500) =>
  list(store, p, kind, { unified_id: p.unified_id, limit });
// latest version of each piece of evidence (the contract keeps every version; a learner's view only needs the current one)
export function latestEvidence(rows) {
  const best = new Map();
  for (const r of rows) {
    const k = `${r.source}:${r.data.source_evidence_id}`,
      cur = best.get(k);
    if (!cur || r.data.version > cur.data.version) best.set(k, r);
  }
  return [...best.values()];
}
const STAFF = new Set(["trainer", "assessor", "institution_admin", "platform_admin", "qa"]);
export const isStaff = (p) => STAFF.has(p.role);

// ---- INT-149: unified learner dashboard ------------------------------------------------------------------------------------------------
export function dashboard(store, p, { labs = null, services = null, now = Date.now() } = {}) {
  const results = own(store, p, "assessment"),
    evRows = own(store, p, "evidence"),
    att = own(store, p, "attendance"),
    notes = own(store, p, "notification");
  const official = results.filter((r) => r.data.official),
    lab = results.filter((r) => !r.data.official),
    ev = latestEvidence(evRows);
  const byDecision = { pending: 0, accepted: 0, rejected: 0, resubmit: 0 };
  for (const e of ev) byDecision[e.data.decision || "pending"]++;
  const att_by = { present: 0, absent: 0, late: 0, excused: 0 };
  for (const a of att) att_by[a.data.status]++;
  const counted = att_by.present + att_by.absent + att_by.late,
    sev = { info: 0, warning: 0, critical: 0 };
  for (const n of notes) sev[n.data.severity || "info"]++;
  const upcoming = list(store, p, "timetable", { limit: 500 })
    .filter((t) => t.data.status !== "cancelled" && ts(t.data.ends_at) > now)
    .sort((a, b) => ts(a.data.starts_at) - ts(b.data.starts_at))
    .slice(0, 5)
    .map((t) => ({
      id: t.data.timetable_id,
      title: t.data.title,
      starts_at: t.data.starts_at,
      ends_at: t.data.ends_at,
      lab: t.data.lab ?? null,
      unit_ref: t.data.unit_ref ?? null,
      location: t.data.location ?? null,
      status: t.data.status,
    }));
  const competent = new Set(),
    notYet = new Set();
  for (const r of results)
    if (r.data.result_kind === "competency_decision" && r.data.competency_ref)
      (r.data.outcome === "competent" ? competent : notYet).add(r.data.competency_ref);
  for (const c of competent) notYet.delete(c); // a later competent decision supersedes an earlier not-yet-competent one
  return {
    generated_at: new Date(now).toISOString(),
    subject: {
      unified_id: p.unified_id,
      role: p.role,
      institution_code: p.institution_code,
      cohort_id: p.identity?.cohort_id ?? null,
      programme_id: p.identity?.programme_id ?? null,
    },
    labs,
    services,
    results: {
      official: official.length,
      lab: lab.length,
      latest: results
        .slice(-5)
        .reverse()
        .map((r) => ({
          key: r.key,
          official: !!r.data.official,
          kind: r.data.result_kind,
          outcome: r.data.outcome ?? null,
          score: r.data.score ?? null,
          max_score: r.data.max_score ?? null,
          unit_ref: r.data.unit_ref ?? null,
          at: r.data.decided_at ?? r.created_at,
        })),
    },
    competencies: {
      competent: competent.size,
      not_yet_competent: notYet.size,
      note: "Counts lab assessor decisions; only the portal issues official results.",
    },
    evidence: { items: ev.length, versions: evRows.length, by_decision: byDecision },
    attendance: {
      ...att_by,
      records: att.length,
      rate_pct: counted ? Math.round((100 * (att_by.present + att_by.late)) / counted) : null,
    },
    notifications: {
      total: notes.length,
      by_severity: sev,
      latest: notes
        .slice(-5)
        .reverse()
        .map((n) => ({
          title: n.data.title,
          severity: n.data.severity || "info",
          link: n.data.link ?? null,
        })),
    },
    timetable: { upcoming },
  };
}

// ---- INT-150: unified activity timeline --------------------------------------------------------------------------------------------------
export function timeline(store, p, { limit = 50, before = null, kinds = null } = {}) {
  const want = kinds ? new Set(String(kinds).split(",")) : null,
    items = [];
  const add = (kind, at, title, detail, source, extra = {}) => {
    if (!want || want.has(kind))
      items.push({
        kind,
        at: new Date(ts(at) || Date.now()).toISOString(),
        title,
        detail,
        source,
        ...extra,
      });
  };
  for (const r of own(store, p, "assessment"))
    add(
      "result",
      r.data.decided_at ?? r.created_at,
      r.data.official ? "Official result" : "Lab assessment",
      [
        r.data.unit_ref || r.data.competency_ref,
        r.data.outcome ??
          (r.data.score != null ? `${r.data.score}/${r.data.max_score}` : r.data.result_kind),
      ]
        .filter(Boolean)
        .join(": "),
      r.source,
      { official: !!r.data.official },
    );
  for (const r of own(store, p, "evidence"))
    add(
      "evidence",
      r.data.submitted_at,
      `Evidence v${r.data.version}`,
      [r.data.competency_ref || r.data.unit_ref, r.data.decision].filter(Boolean).join(": "),
      r.source,
    );
  for (const r of own(store, p, "attendance"))
    add(
      "attendance",
      r.data.recorded_at,
      `Attendance: ${r.data.status}`,
      r.data.session_ref,
      r.source,
    );
  for (const r of own(store, p, "notification"))
    add("notification", r.created_at, r.data.title, r.data.body ?? "", r.source, {
      severity: r.data.severity || "info",
      link: r.data.link ?? null,
    });
  for (const r of list(store, p, "timetable", { limit: 500 }))
    add(
      "timetable",
      r.data.starts_at,
      r.data.title,
      `${r.data.status}${r.data.location ? ` · ${r.data.location}` : ""}`,
      r.source,
      { ends_at: r.data.ends_at },
    );
  const cut = before ? ts(before) : Infinity;
  return items
    .filter((i) => ts(i.at) < cut)
    .sort((a, b) => ts(b.at) - ts(a.at))
    .slice(0, Math.min(200, Math.max(1, +limit || 50)));
}

// ---- INT-151: unified search --------------------------------------------------------------------------------------------------------------
const hay = (d, keys) =>
  keys
    .map((k) => (d[k] == null ? "" : String(d[k])))
    .join(" \u0001 ")
    .toLowerCase();
export function search(store, p, q, { limit = 30 } = {}) {
  const term = String(q || "")
    .trim()
    .toLowerCase();
  if (term.length < 2 || term.length > 80) throw new HttpError(400, "q must be 2 to 80 characters");
  const out = [],
    push = (kind, key, title, snippet, text, extra = {}) => {
      const i = text.indexOf(term);
      if (i < 0) return;
      const t = String(title || "").toLowerCase();
      out.push({
        kind,
        key,
        title,
        snippet,
        score: t === term ? 4 : t.startsWith(term) ? 3 : t.includes(term) ? 2 : 1,
        ...extra,
      });
    };
  for (const r of list(store, p, "reference", { limit: 500 })) {
    const d = r.data,
      kind = d.labs ? "unit" : d.cohort_codes ? "programme" : "cohort";
    push(
      kind,
      d.code,
      `${d.code}${d.title ? " · " + d.title : ""}`,
      d.programme_code ? `programme ${d.programme_code}` : "",
      hay(d, ["code", "title", "programme_code"]),
      { labs: d.labs ?? undefined },
    );
  }
  for (const r of list(store, p, "competency", { limit: 500 })) {
    const d = r.data;
    push(
      "competency",
      d.competency_ref.code,
      `${d.competency_ref.code}${d.competency_ref.title ? " · " + d.competency_ref.title : ""}`,
      `${d.source_system}:${d.source_code}`,
      `${d.competency_ref.code} ${d.competency_ref.title ?? ""} ${d.source_code}`.toLowerCase(),
    );
  }
  for (const r of list(store, p, "timetable", { limit: 500 })) {
    const d = r.data;
    push(
      "timetable",
      d.timetable_id,
      d.title,
      `${d.starts_at}${d.location ? " · " + d.location : ""}`,
      hay(d, ["title", "unit_ref", "location"]),
      { at: d.starts_at },
    );
  }
  for (const r of own(store, p, "notification")) {
    const d = r.data;
    push("notification", r.key, d.title, (d.body || "").slice(0, 120), hay(d, ["title", "body"]));
  }
  for (const r of own(store, p, "assessment")) {
    const d = r.data;
    push(
      "result",
      r.key,
      `${d.unit_ref || d.competency_ref || d.result_kind}: ${d.outcome ?? ""}`,
      d.official ? "official" : "lab",
      hay(d, ["unit_ref", "competency_ref", "outcome", "result_kind"]),
    );
  }
  return out.sort((a, b) => b.score - a.score).slice(0, Math.min(100, Math.max(1, +limit || 30)));
}

// ---- INT-152: timetable as an iCalendar feed ------------------------------------------------------------------------------------------------
const esc = (s) =>
  String(s ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
const utc = (iso) =>
  new Date(ts(iso))
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
function fold(line) {
  const out = [];
  let b = Buffer.from(line);
  while (b.length > 75) {
    let n = 75;
    while ((b[n] & 0xc0) === 0x80) n--;
    out.push(b.subarray(0, n).toString());
    b = Buffer.concat([Buffer.from(" "), b.subarray(n)]);
  }
  out.push(b.toString());
  return out.join("\r\n");
}
export function timetableIcs(store, p, { now = Date.now() } = {}) {
  const L = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MAU//Virtual Practical Platform//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:MAU timetable",
  ];
  for (const r of list(store, p, "timetable", { limit: 500 })) {
    const d = r.data;
    L.push(
      "BEGIN:VEVENT",
      `UID:${r.key}@mau.platform`,
      `DTSTAMP:${utc(new Date(now).toISOString())}`,
      `DTSTART:${utc(d.starts_at)}`,
      `DTEND:${utc(d.ends_at)}`,
      `SUMMARY:${esc(d.title)}`,
      ...(d.location ? [`LOCATION:${esc(d.location)}`] : []),
      ...(d.unit_ref ? [`CATEGORIES:${esc(d.unit_ref)}`] : []),
      `STATUS:${d.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
      ...(d.lab
        ? [
            `DESCRIPTION:${esc(`Practical session in the ${d.lab === "vtl" ? "Virtual Technology Lab" : "Virtual Business Lab"}`)}`,
          ]
        : []),
      "END:VEVENT",
    );
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}

// ---- INT-153: staff worklist ----------------------------------------------------------------------------------------------------------------
export function worklist(store, p, { staleDays = 7, now = Date.now() } = {}) {
  if (!isStaff(p)) throw new HttpError(403, "the worklist is for staff");
  const ev = latestEvidence(list(store, p, "evidence", { limit: 500 })),
    awaiting = ev.filter((e) => !e.data.decision || e.data.decision === "pending");
  const row = (e) => ({
    evidence: e.data.source_evidence_id,
    version: e.data.version,
    learner: e.data.unified_id,
    unit_ref: e.data.unit_ref ?? null,
    competency_ref: e.data.competency_ref ?? null,
    submitted_at: e.data.submitted_at,
    age_days: Math.floor((now - ts(e.data.submitted_at)) / 86400000),
    lab: e.source,
  });
  const awaitingRows = awaiting.map(row).sort((a, b) => b.age_days - a.age_days),
    resubmit = ev.filter((e) => e.data.decision === "resubmit").map(row);
  const perUnit = {};
  for (const r of awaitingRows) {
    const k = r.unit_ref || r.competency_ref || "unassigned";
    perUnit[k] = (perUnit[k] || 0) + 1;
  }
  const decisions = list(store, p, "assessment", { limit: 500 })
    .filter((r) => r.data.result_kind === "competency_decision")
    .slice(-10)
    .reverse()
    .map((r) => ({
      key: r.key,
      learner: r.data.unified_id,
      outcome: r.data.outcome,
      assessor: r.data.assessor_unified_id ?? null,
      at: r.data.decided_at ?? r.created_at,
      official: !!r.data.official,
    }));
  return {
    generated_at: new Date(now).toISOString(),
    awaiting_decision: awaitingRows,
    stale: awaitingRows.filter((r) => r.age_days >= staleDays).length,
    stale_after_days: staleDays,
    awaiting_resubmission: resubmit,
    per_unit: perUnit,
    recent_decisions: decisions,
  };
}
