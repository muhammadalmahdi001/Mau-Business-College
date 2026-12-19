// Batch 46: pure helpers for the screens that use the batch 45 routes. No DOM, no network, so `node --test` can run them.
// The server decides every rule; these only choose what to offer and turn typed text into a request body.
import { money } from "./format.js";

export const STAFF_ROLES = ["institution_admin", "trainer", "assessor"];
export const isStaff = (me) => !!me && STAFF_ROLES.includes(me.role);

// ---- devices (FE-AUTH-11) -------------------------------------------------------------------------------------------
// A device is the label the person signed in with. A label with "/" cannot be put in an address, so the server cannot act on it.
export const canAddressDevice = (d) =>
  typeof d === "string" && d.trim() !== "" && !d.includes("/") && d !== "(unlabelled)";

export function deviceRows(devices) {
  return (Array.isArray(devices) ? devices : devices?.items || []).map((d) => ({
    ...d,
    address: canAddressDevice(d.device),
    trusted: !!d.trusted,
    live: Number(d.active || 0) > 0,
  }));
}

// ---- API keys (FE-ADM-06) -------------------------------------------------------------------------------------------
export const SCOPE_DOMAINS = [
  "student",
  "company",
  "accounting",
  "sales",
  "procurement",
  "inventory",
  "hr",
  "competency",
  "evidence",
  "assessment",
  "attachment",
  "scenario",
  "ai",
  "analytics",
  "webhook",
];

// Check-boxes named "scope-<domain>" with value "read" or "write" -> ["accounting:read", ...]. Read-only is the default pick.
export function scopesFromForm(data) {
  const out = [];
  for (const d of SCOPE_DOMAINS) {
    const v = String(data[`scope-${d}`] || "").trim();
    if (v === "read" || v === "write") out.push(`${d}:${v}`);
  }
  const extra = String(data.scopes_text || "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const s of extra) {
    const m = /^([a-z]+):(read|write)$/.exec(s);
    if (!m || !SCOPE_DOMAINS.includes(m[1]))
      throw new Error(
        `"${s}" is not a scope. Use a domain, a colon, then read or write, for example sales:read.`,
      );
    if (!out.includes(s)) out.push(s);
  }
  if (!out.length) throw new Error("Choose at least one scope.");
  return out;
}

export function keyState(k, nowMs = Date.now()) {
  if (k.revoked_at) return { id: "revoked", text: "Revoked", tone: "muted" };
  if (k.expires_at && Date.parse(k.expires_at) <= nowMs)
    return { id: "expired", text: "Expired", tone: "bad" };
  if (k.expires_at) {
    const days = Math.ceil((Date.parse(k.expires_at) - nowMs) / 864e5);
    if (days <= 7)
      return { id: "soon", text: `Expires in ${days} day${days === 1 ? "" : "s"}`, tone: "warn" };
  }
  return { id: "active", text: "Active", tone: "good" };
}

export const expiryDays = (v) => {
  const t = String(v ?? "").trim();
  if (!t) return undefined;
  if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > 3650)
    throw new Error(
      "Expires after: enter a whole number of days between 1 and 3650, or leave it empty.",
    );
  return Number(t);
};

// ---- shelf notes (FE-LRN-02) ----------------------------------------------------------------------------------------
export const NOTE_MAX = 300;
export function noteProblem(note) {
  return String(note ?? "").trim().length > NOTE_MAX
    ? `A note is at most ${NOTE_MAX} characters.`
    : "";
}

// ---- inventory (FE-INV-05) ------------------------------------------------------------------------------------------
export function transferNext(status) {
  if (status === "REQUESTED") return [["send", "Send"]];
  if (status === "IN_TRANSIT") return [["receive", "Receive"]];
  return [];
}
export function transferBody(data) {
  const out = {
    product: String(data.product || "").trim(),
    from_warehouse: String(data.from_warehouse || "").trim(),
    to_warehouse: String(data.to_warehouse || "").trim(),
  };
  if (!out.product) throw new Error("Choose a product.");
  if (!out.from_warehouse || !out.to_warehouse) throw new Error("Choose both warehouses.");
  if (out.from_warehouse === out.to_warehouse)
    throw new Error("The two warehouses must be different.");
  const q = String(data.qty ?? "").trim();
  if (!/^\d+$/.test(q) || Number(q) < 1)
    throw new Error("Quantity: enter a whole number above zero.");
  out.qty = Number(q);
  return out;
}
export function idleDaysProblem(v) {
  const t = String(v ?? "").trim();
  if (!t) return "";
  return /^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 3650
    ? ""
    : "Idle days: enter a whole number between 1 and 3650.";
}
export const obsoleteTotals = (r, currency = "KES") => ({
  items: (r?.items || []).length,
  provision: money(r?.total_provision_minor ?? 0, currency),
  value: money(
    (r?.items || []).reduce((s, x) => s + (x.value_minor || 0), 0),
    currency,
  ),
});
export const damageReady = (rows) => (rows || []).filter((r) => r.status === "ASSESSED");

// ---- periods (FE-ACC-04) --------------------------------------------------------------------------------------------
// GET /periods now returns `stage` (OPEN, CLOSED, LOCKED). Older answers had only `status`.
export const periodStage = (p) => p?.stage || (p?.status === "OPEN" ? "OPEN" : "CLOSED");
export function periodActions(p, { staff = false, canUnlock = false } = {}) {
  if (!staff) return [];
  const s = periodStage(p);
  if (s === "OPEN") return [{ act: "close", text: "Close", danger: false }];
  if (s === "CLOSED")
    return [
      { act: "reopen", text: "Reopen", danger: false },
      { act: "lock", text: "Lock", danger: true },
    ];
  if (s === "LOCKED") return canUnlock ? [{ act: "unlock", text: "Unlock", danger: true }] : [];
  return [];
}
export const lockableThrough = (periods, through) =>
  (periods || [])
    .filter((p) => periodStage(p) === "CLOSED" && String(p.end_date) <= String(through))
    .sort((a, b) => String(a.end_date).localeCompare(String(b.end_date)));
export const stageTone = (s) => ({ OPEN: "good", CLOSED: "warn", LOCKED: "bad" })[s] || "neutral";
export function reasonProblem(r, { required = true, max = 300 } = {}) {
  const t = String(r ?? "").trim();
  if (!t) return required ? "Give a reason." : "";
  return t.length > max ? `A reason is at most ${max} characters.` : "";
}

// ---- rename an account (FE-ACC-02) ----------------------------------------------------------------------------------
export const renameable = (accounts) =>
  (accounts || [])
    .filter((a) => !a.control)
    .sort((a, b) => String(a.code).localeCompare(String(b.code)));
export function renameProblem(account, name, accounts = []) {
  const n = String(name ?? "").trim();
  if (!n) return "Enter the new name.";
  if (n.length > 120) return "A name is at most 120 characters.";
  if (account && n === account.name) return "That is already the name.";
  if (
    (accounts || []).some(
      (a) => a.id !== account?.id && String(a.name).toLowerCase() === n.toLowerCase(),
    )
  )
    return "Another account already has that name.";
  return "";
}

// ---- change a user's role (FE-ADM-01) -------------------------------------------------------------------------------
export const ASSIGNABLE_ROLES = [
  "institution_admin",
  "trainer",
  "assessor",
  "qa",
  "student",
  "employer_supervisor",
];
export const roleChoices = (me) =>
  ASSIGNABLE_ROLES.filter((r) => r !== "institution_admin" || me?.role === "platform_admin");
export function roleChangeProblem({ me, user, role, reason }) {
  if (!user) return "Choose a person.";
  if (me && user.id === me.user_id) return "You cannot change your own role.";
  if (!role) return "Choose the new role.";
  if (user.role === role) return "That person already has this role.";
  if (role === "institution_admin" && me?.role !== "platform_admin")
    return "Only a platform administrator can make an institution administrator.";
  if (user.role === "platform_admin")
    return "A platform administrator's role cannot be changed here.";
  return reasonProblem(reason);
}

// ---- departments and positions (FE-CO-04) ---------------------------------------------------------------------------
// structure: [{id, name, parent_id, positions:[{id, title, reports_to}]}]
export function descendantDepartments(structure, id) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of structure || [])
      if (d.parent_id && out.has(d.parent_id) && !out.has(d.id)) {
        out.add(d.id);
        grew = true;
      }
  }
  return out;
}
export function reportingChain(structure, posId) {
  // the position itself and everyone who reports to it, directly or not
  const all = (structure || []).flatMap((d) => d.positions || []);
  const out = new Set([posId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of all)
      if (p.reports_to && out.has(p.reports_to) && !out.has(p.id)) {
        out.add(p.id);
        grew = true;
      }
  }
  return out;
}
export function parentChoices(structure, id) {
  const bad = descendantDepartments(structure, id);
  return (structure || []).filter((d) => !bad.has(d.id));
}
export function reportsToChoices(structure, posId) {
  const bad = reportingChain(structure, posId);
  return (structure || []).flatMap((d) =>
    (d.positions || []).filter((p) => !bad.has(p.id)).map((p) => ({ ...p, department: d.name })),
  );
}
// Only what changed is sent. An empty choice for a parent or a reporting line means "clear it" and is sent as null.
export function changedFields(original, next) {
  const out = {};
  for (const [k, v] of Object.entries(next)) {
    const was = original[k] ?? null,
      now = v === "" || v === undefined ? null : v;
    if (was !== now) out[k] = now;
  }
  return out;
}

// ---- reviewer sign-off (FE-ACC-13) ----------------------------------------------------------------------------------
export function signoffBody({ from_date, to_date, decision, note }) {
  if (!from_date || !to_date) throw new Error("Choose the period the checks cover.");
  if (from_date > to_date) throw new Error("The period must not end before it starts.");
  if (!["APPROVED", "CHANGES_REQUESTED"].includes(decision))
    throw new Error("Choose approve or request changes.");
  const n = String(note ?? "").trim();
  if (decision === "CHANGES_REQUESTED" && !n) throw new Error("Say what needs to change.");
  return { from_date, to_date, decision, ...(n ? { note: n } : {}) };
}
export const failingChecks = (review) =>
  (review?.checks || []).filter(
    (c) => c.ok === false || c.passed === false || c.status === "FAIL" || c.status === "FAILED",
  );
export const signoffTone = (d) =>
  d === "APPROVED" ? "good" : d === "CHANGES_REQUESTED" ? "warn" : "neutral";

// ---- AI (FE-AI-02, FE-AI-04) ----------------------------------------------------------------------------------------
export function killBody(enabled, reason) {
  const r = String(reason ?? "").trim();
  if (!enabled && !r) throw new Error("Give a reason for switching the assistants off.");
  return enabled ? { enabled: true } : { enabled: false, reason: r };
}
export function flagProblem(reason) {
  const t = String(reason ?? "").trim();
  return !t
    ? "Say what was wrong with the answer."
    : t.length > 500
      ? "A reason is at most 500 characters."
      : "";
}

// ---- industrial attachment (FE-ATT-01, FE-ATT-02) -------------------------------------------------------------------
export const PLACEMENT_STATUSES = ["PROPOSED", "APPROVED", "ACTIVE", "COMPLETED", "CANCELLED"];
export function placementActions(status, role) {
  const staff = STAFF_ROLES.includes(role),
    mine = role === "student";
  const out = [];
  if (status === "PROPOSED" && staff)
    out.push({ act: "approve", text: "Approve", reason: false, danger: false });
  if (status === "APPROVED" && staff)
    out.push({ act: "activate", text: "Start placement", reason: false, danger: false });
  if (status === "ACTIVE" && staff)
    out.push({ act: "complete", text: "Complete placement", reason: false, danger: false });
  if (
    ["PROPOSED", "APPROVED", "ACTIVE"].includes(status) &&
    (staff || (mine && status === "PROPOSED"))
  )
    out.push({ act: "cancel", text: "Cancel placement", reason: true, danger: true });
  return out;
}

// What a person may do to one record on a placement. Follows the register flows; the server still refuses anyone it should.
export function recordMoves(kind, status, role) {
  const staff = STAFF_ROLES.includes(role),
    sup = role === "employer_supervisor",
    stu = role === "student";
  const m = [];
  const add = (path, text, reason = false, danger = false) =>
    m.push({ path, text, reason, danger });
  if (kind === "attendance_log" && status === "LOGGED" && (staff || sup))
    add("attendance/{id}/verify", "Verify");
  if (kind === "logbook_entry") {
    if (status === "DRAFT" && (stu || staff)) add("logbook/{id}/submit", "Submit for sign-off");
    if (status === "SUBMITTED" && (staff || sup)) {
      add("logbook/{id}/sign-off", "Sign off");
      add("logbook/{id}/return", "Return for changes");
    }
  }
  if (kind === "placement_task") {
    if ((status === "ASSIGNED" || status === "REJECTED") && (stu || staff))
      add("tasks/{id}/submit", "Submit as done");
    if (status === "SUBMITTED" && (staff || sup)) {
      add("tasks/{id}/verify", "Verify");
      add("tasks/{id}/reject", "Reject", true, true);
    }
  }
  if (kind === "placement_incident" && status === "INVESTIGATING" && (staff || sup))
    add("incidents/{id}/resolve", "Resolve", true);
  return m;
}
export const movePath = (path, id) => path.replace("{id}", encodeURIComponent(id));

// "Date, hours" lines are easier to type than a form row each, but the form below uses fields; this is for the ratings box.
export function parseRatings(text) {
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length)
    throw new Error(
      "Add at least one criterion, one per line: the criterion, a comma, then a rating from 1 to 5.",
    );
  return lines.map((l, i) => {
    const m = /^(.*?)[,;:\t]\s*([1-5])$/.exec(l);
    if (!m || !m[1].trim())
      throw new Error(`Line ${i + 1}: write the criterion, a comma, then a rating from 1 to 5.`);
    return { criterion: m[1].trim(), rating: Number(m[2]) };
  });
}
export function hoursProblem(v) {
  const t = String(v ?? "").trim(),
    n = Number(t);
  return t && Number.isFinite(n) && n > 0 && n <= 24
    ? ""
    : "Hours: enter a number above 0 and up to 24.";
}

// Why a placement cannot be completed yet, in plain words, from GET .../summary.
export function summaryGaps(s) {
  if (!s) return [];
  const gaps = [],
    n = (o, k) => Number((o || {})[k] || 0),
    total = (o) => Object.values(o || {}).reduce((a, b) => a + Number(b), 0);
  if (!s.assessment_submitted) gaps.push("The supervisor has not submitted an assessment.");
  const openInc = total(s.incidents) - n(s.incidents, "RESOLVED");
  if (openInc > 0) gaps.push(`${openInc} incident${openInc === 1 ? " is" : "s are"} not resolved.`);
  const unverified = total(s.tasks) - n(s.tasks, "VERIFIED");
  if (unverified > 0)
    gaps.push(`${unverified} task${unverified === 1 ? " is" : "s are"} not verified.`);
  const unsigned = total(s.logbook) - n(s.logbook, "SIGNED_OFF");
  if (unsigned > 0 || total(s.logbook) === 0)
    gaps.push(
      total(s.logbook) === 0
        ? "There are no logbook entries."
        : `${unsigned} logbook entr${unsigned === 1 ? "y is" : "ies are"} not signed off.`,
    );
  if (!s.feedback_submitted)
    gaps.push("No employer feedback yet (advice only; it does not block completion).");
  return gaps;
}
export const verifiedShare = (s) =>
  s && s.hours_logged > 0 ? Math.round((s.hours_verified / s.hours_logged) * 100) : null;

export function placementTitle(p, { employers = [], students = [] } = {}) {
  const d = p?.data || {},
    e = employers.find((x) => x.id === d.employer),
    st = students.find((x) => x.id === d.student);
  return `${st ? st.name : d.student ? String(d.student).slice(0, 8) : "Student"} at ${e ? e.data?.name || e.name : d.employer ? String(d.employer).slice(0, 8) : "employer"}`;
}
export function groupPending(inbox) {
  const by = new Map();
  for (const r of inbox?.pending || []) {
    const k = r.placement || "(none)";
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  return [...by.entries()].map(([placement, rows]) => ({
    placement,
    rows: rows.sort((a, b) => String(a.date || "").localeCompare(String(b.date || ""))),
  }));
}
export const KIND_TEXT = {
  attendance_log: "Attendance",
  logbook_entry: "Logbook entry",
  placement_task: "Task",
  placement_incident: "Incident",
  workplace_evidence: "Workplace evidence",
  supervisor_assessment: "Assessment",
  employer_feedback: "Employer feedback",
};
export const kindText = (k) => KIND_TEXT[k] || String(k || "").replace(/_/g, " ");
export function placementBody(data) {
  const need = (k, t) => {
    if (!String(data[k] ?? "").trim()) throw new Error(`${t}: choose or enter a value.`);
    return String(data[k]).trim();
  };
  const body = {
    student: need("student", "Student"),
    employer: need("employer", "Employer"),
    start_date: need("start_date", "Start date"),
    end_date: need("end_date", "End date"),
  };
  if (body.start_date > body.end_date)
    throw new Error("The placement cannot end before it starts.");
  for (const k of ["supervisor", "opportunity"])
    if (String(data[k] ?? "").trim()) body[k] = String(data[k]).trim();
  const h = String(data.hours_per_week ?? "").trim();
  if (h) {
    const n = Number(h);
    if (!Number.isFinite(n) || n <= 0 || n > 80)
      throw new Error("Hours per week: enter a number above 0 and up to 80.");
    body.hours_per_week = n;
  }
  return body;
}
export function passwordProblem(p) {
  const s = String(p ?? "");
  return s.length >= 10 && /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s)
    ? ""
    : "Use at least 10 characters with an upper case letter, a lower case letter and a digit.";
}

// The supervisor's inbox says which statuses a record can move to; this turns each into the named route and its button text.
const INBOX_MOVES = {
  attendance_log: { VERIFIED: ["attendance/{id}/verify", "Verify", false, false] },
  logbook_entry: {
    SIGNED_OFF: ["logbook/{id}/sign-off", "Sign off", false, false],
    DRAFT: ["logbook/{id}/return", "Return for changes", false, false],
  },
  placement_task: {
    VERIFIED: ["tasks/{id}/verify", "Verify", false, false],
    REJECTED: ["tasks/{id}/reject", "Reject", true, true],
  },
  placement_incident: { RESOLVED: ["incidents/{id}/resolve", "Resolve", true, false] },
};
export function pendingMoves(row) {
  const table = INBOX_MOVES[row?.kind] || {};
  return (row?.can_move_to || [])
    .filter((to) => table[to])
    .map((to) => {
      const [path, text, reason, danger] = table[to];
      return { path, text, reason, danger, to };
    });
}
