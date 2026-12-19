// Batch 51: pure helpers for the screens that put the batch 48-50 routes in front of people. No DOM, no network: the rules stay on the server,
// these only decide what to offer, how to word a state and how to turn typed text into a request body. Tested in tests/js/unit51.test.mjs.

// ---- privacy: consent, export, erasure, retention ------------------------------------------------------------------------
// The purposes the server honours today (batch 48/49). A purpose never answered is ON by default: only an explicit "no" switches a feature off.
export const CONSENT_PURPOSES = [
  {
    id: "ai_practice",
    title: "Practice conversations",
    text: "Role-plays, negotiation practice and the AI assistants. Withdraw it and they refuse to start for you.",
  },
  {
    id: "activity_sync",
    title: "Activity sent to the portal",
    text: "Lets the Lab report your learning activity to your institution's main portal. Withdraw it and the activity signal stops.",
  },
  {
    id: "email_notices",
    title: "Event e-mails",
    text: "E-mails about things that happen to you, such as a decision on your work. Withdraw it and none are queued for you.",
  },
];

export function consentState(consents, purpose) {
  const c = consents && consents[purpose];
  if (!c) return { state: "default", on: true, since: null };
  return { state: c.granted ? "granted" : "withdrawn", on: !!c.granted, since: c.since || null };
}
export const consentText = (s) =>
  ({ granted: "You said yes", withdrawn: "You withdrew", default: "Not answered: on by default" })[
    s.state
  ];
export const consentTone = (s) =>
  ({ granted: "good", withdrawn: "bad", default: "neutral" })[s.state];

export function reasonProblem(text, { max = 500, what = "a reason" } = {}) {
  const t = String(text ?? "").trim();
  if (!t) return `Give ${what}.`;
  return t.length > max ? `Keep it to ${max} characters or fewer (it is ${t.length}).` : "";
}

// What a person may do with a data-export request. The server is the judge; this only hides buttons that can never work.
export function exportMoves(req, me, isAdmin) {
  const out = [];
  if (!req || !me) return out;
  if (req.status === "REQUESTED" && isAdmin && req.requested_by !== meId(me)) out.push("decide");
  if (req.status === "APPROVED" && req.requested_by === meId(me)) out.push("fulfil");
  return out;
}
export function erasureMoves(req, me, isAdmin) {
  const out = [];
  if (!req || !me || !isAdmin) return out;
  if (req.status === "REQUESTED" && req.requested_by !== meId(me)) out.push("decide");
  if (req.status === "APPROVED") out.push("execute");
  return out;
}
export const requestTone = (s) =>
  ({ REQUESTED: "warn", APPROVED: "good", FULFILLED: "good", COMPLETED: "good", REJECTED: "bad" })[
    s
  ] || "neutral";
export const hasOpenErasure = (list, userId) =>
  (list || []).some(
    (r) => r.subject_user_id === userId && (r.status === "REQUESTED" || r.status === "APPROVED"),
  );

export function retentionBody(data) {
  const days = String(data.days ?? "").trim();
  if (!data.subject) throw new Error("Choose which records the rule is for.");
  if (!/^\d+$/.test(days) || Number(days) < 1)
    throw new Error("Days must be a whole number of 1 or more.");
  if (data.subject === "audit_events" && Number(days) < 365)
    throw new Error("Audit events must be kept at least 365 days.");
  return { subject: data.subject, days: Number(days) };
}
export const RETENTION_TEXT = {
  error_log: "Error log (resolved entries)",
  sec_events: "Security events",
  sec_uploads: "Upload scan results",
  sessions: "Sign-in sessions",
  print_log: "Print log",
  audit_events: "Audit trail",
};
export const retentionText = (s) => RETENTION_TEXT[s] || String(s || "").replace(/_/g, " ");

// A saved file name for a downloaded export, never taken from the server.
export const exportFileName = (id) =>
  `my-data-${
    String(id || "")
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(0, 8) || "export"
  }.json`;

// ---- role-play ---------------------------------------------------------------------------------------------------------------
export const SESSION_OPEN = (s) => s?.status === "OPEN";
export const sessionTone = (s) =>
  ({ OPEN: "warn", RESOLVED: "good", UNRESOLVED: "warn", WALKED_OUT: "bad", ABANDONED: "muted" })[
    s
  ] || "neutral";
export function moodText(mood) {
  const m = Number(mood);
  if (!Number.isFinite(m)) return "";
  return m >= 8 ? "pleased" : m >= 6 ? "calm" : m >= 4 ? "impatient" : "upset";
}
export function sayProblem(text, { max = 1000 } = {}) {
  const t = String(text ?? "").trim();
  return !t
    ? "Write what you would say."
    : t.length > max
      ? `Keep it to ${max} characters or fewer.`
      : "";
}
// What the person may do next with a role-play. `who` = { role, canDecide, canReadAll } from the signed-in person's permissions.
export function roleplayMoves(session, endorsement, who = {}) {
  const out = [];
  if (!session) return out;
  if (SESSION_OPEN(session)) return ["say", "close"];
  if (!session.assessed) return out;
  if (who.canReadAll) out.push("observation");
  if (who.canDecide && endorsement?.status === "NOT_ENDORSED") out.push("endorse");
  if (who.role === "student" && endorsement?.status === "ENDORSED") out.push("promote");
  return out;
}
export function seedFrom(text) {
  const t = String(text ?? "").trim();
  if (!t) return undefined;
  if (!/^\d{1,9}$/.test(t)) throw new Error("A seed is a whole number, for example 7.");
  return Number(t);
}
export function directorBody(data) {
  const body = {};
  const seed = seedFrom(data.seed);
  if (seed !== undefined) body.seed = seed;
  for (const [k, lo, hi, name] of [
    ["events", 1, 20, "Events"],
    ["days", 1, 365, "Days"],
  ]) {
    const v = String(data[k] ?? "").trim();
    if (!v) continue;
    if (!/^\d+$/.test(v) || Number(v) < lo || Number(v) > hi)
      throw new Error(`${name} must be a whole number from ${lo} to ${hi}.`);
    body[k] = Number(v);
  }
  return body;
}

// ---- attendance and lending ----------------------------------------------------------------------------------------------------
export function attendanceTone(r) {
  return !r.present ? "bad" : r.late ? "warn" : "good";
}
export function attendanceText(r) {
  return !r.present ? "absent" : r.late ? "present, late" : "present";
}
export const attendanceShare = (rep) => {
  const n = (rep?.present || 0) + (rep?.absent || 0);
  return n ? Math.round((rep.present / n) * 100) : null;
};
// A live session can be checked into from 15 minutes before it starts until it ends; the server decides, this only decides whether to show the button.
export function checkInOffered(video, nowMs = Date.now()) {
  if (!video || !video.starts_at || video.status === "ARCHIVED") return false;
  const start = Date.parse(video.starts_at);
  if (!Number.isFinite(start)) return false;
  const end = video.ends_at ? Date.parse(video.ends_at) : start + 4 * 3600 * 1000;
  return nowMs >= start - 15 * 60 * 1000 && nowMs <= end;
}
export const isLive = (v) => !!(v && v.starts_at);

export function loanTone(l) {
  return l.overdue ? "bad" : l.renewals >= 2 ? "muted" : "good";
}
export function loanText(l) {
  return l.overdue ? `${l.days_overdue} day${l.days_overdue === 1 ? "" : "s"} overdue` : "on loan";
}
export const canRenew = (l, waiting = 0) => !!l && !l.overdue && l.renewals < 2 && !waiting;
export function copiesText(a) {
  if (!a) return "";
  if (!a.copies) return "No physical copies";
  return (
    `${a.can_borrow_now} of ${a.copies} can be borrowed now` +
    (a.holds_waiting ? `, ${a.holds_waiting} waiting` : "")
  );
}
export function checkoutBody(data) {
  if (!data.student_id) throw new Error("Choose a student.");
  const body = { student_id: data.student_id };
  const d = String(data.days ?? "").trim();
  if (d) {
    if (!/^\d+$/.test(d) || Number(d) < 1 || Number(d) > 60)
      throw new Error("Days must be a whole number from 1 to 60.");
    body.days = Number(d);
  }
  return body;
}
export function copiesBody(data) {
  const n = String(data.count ?? "1").trim() || "1";
  if (!/^\d+$/.test(n) || Number(n) < 1 || Number(n) > 50)
    throw new Error("Copies must be a whole number from 1 to 50.");
  return { count: Number(n) };
}

// ---- roster schedule and LMS grades ---------------------------------------------------------------------------------------------
export const ABSENT_POLICIES = [
  ["REPORT", "Report them only"],
  ["WITHDRAW", "Mark them withdrawn"],
];
export const LMS_LAYOUTS = [
  ["generic", "Generic (email or admission number, grade)"],
  ["moodle", "Moodle export"],
  ["canvas", "Canvas export"],
];
export const runTone = (s) =>
  ({ APPLIED: "good", UNCHANGED: "neutral", HELD: "warn", REJECTED: "bad" })[s] || "neutral";
export const runNeedsConfirm = (r) => r?.status === "HELD";
export const flagTone = (f) =>
  ({ MATCH: "good", LMS_HIGHER: "warn", LAB_HIGHER: "warn" })[f] || "neutral";
export const flagText = (f) =>
  ({ MATCH: "Agree", LMS_HIGHER: "LMS is higher", LAB_HIGHER: "Lab is higher" })[f] || f;
export function lmsImportBody(data) {
  const csv = String(data.csv ?? "");
  if (!csv.trim()) throw new Error("Paste the grades file, or choose one.");
  if (csv.length > 2_000_000) throw new Error("The file is larger than 2 MB.");
  const body = { csv, layout: data.layout || "generic" };
  if (String(data.grade_column ?? "").trim()) body.grade_column = String(data.grade_column).trim();
  return body;
}
export function mismatchRows(rec) {
  return (rec?.items || []).filter((r) => r.flag !== "MATCH");
}

// ---- backups, security, AI governance --------------------------------------------------------------------------------------------
export const backupTone = (b) =>
  b.status === "VERIFIED" || b.status === "OK"
    ? "good"
    : b.status === "FAILED" || b.status === "CORRUPT"
      ? "bad"
      : "neutral";
export function secretBody(data) {
  const name = String(data.name ?? "").trim(),
    value = String(data.value ?? "");
  if (!name) throw new Error("Name the secret.");
  if (!value)
    throw new Error("Enter the secret's current value. Only a short fingerprint is kept.");
  const body = { name, value };
  const d = String(data.rotate_every_days ?? "").trim();
  if (d) {
    if (!/^\d+$/.test(d) || Number(d) < 1)
      throw new Error("Rotate every must be a whole number of days.");
    body.rotate_every_days = Number(d);
  }
  if (String(data.owner ?? "").trim()) body.owner = String(data.owner).trim();
  return body;
}
export function scanBody(data) {
  const body = {};
  for (const [k, name] of [
    ["window_minutes", "Window"],
    ["device_threshold", "Devices"],
    ["session_threshold", "Sessions"],
  ]) {
    const v = String(data[k] ?? "").trim();
    if (!v) continue;
    if (!/^\d+$/.test(v) || Number(v) < 1)
      throw new Error(`${name} must be a whole number of 1 or more.`);
    body[k] = Number(v);
  }
  return body;
}
export const alertOpen = (a) => !a.acknowledged;
export const promptTone = (s) =>
  ({ ACTIVE: "good", APPROVED: "warn", DRAFT: "neutral", RETIRED: "muted", SUPERSEDED: "muted" })[
    s
  ] || "neutral";
// The signed-in person's id: /auth/me answers with user_id (an older shape used id), so accept both.
export const meId = (me) => (me ? me.user_id || me.id : undefined);
export function promptMoves(p, me) {
  const out = [];
  if (p.status === "DRAFT" && p.created_by !== meId(me)) out.push("approve");
  if (p.status === "APPROVED") out.push("activate");
  return out;
}
export function promptBody(data) {
  const key = String(data.key ?? "").trim(),
    body = String(data.body ?? "").trim();
  if (!key) throw new Error("Give the prompt a key, for example tutor_feedback.");
  if (!/^[a-z0-9_]+$/.test(key))
    throw new Error(
      "A key uses lower-case letters, digits and underscores only, for example tutor_feedback.",
    );
  if (!body) throw new Error("Write the prompt text.");
  const vars = String(data.variables ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return { key, body, variables: vars };
}
export function evalCaseBody(data) {
  for (const [k, m] of [
    ["name", "Name the case."],
    ["actor_key", "Say which AI actor it tests."],
    ["input_text", "Write the input the actor receives."],
  ])
    if (!String(data[k] ?? "").trim()) throw new Error(m);
  let checks;
  try {
    checks = JSON.parse(String(data.checks || "{}"));
  } catch {
    throw new Error('Checks must be valid JSON, for example {"must_contain":["refund"]}.');
  }
  if (!checks || typeof checks !== "object" || Array.isArray(checks))
    throw new Error("Checks must be a JSON object.");
  return {
    name: data.name.trim(),
    actor_key: data.actor_key.trim(),
    input_text: data.input_text,
    checks,
  };
}
export function memoryBody(data) {
  for (const [k, m] of [
    ["scope", "Choose a scope."],
    ["subject_id", "Give the id the memory belongs to."],
    ["actor_key", "Say which AI actor it is for."],
    ["fact", "Write the fact to store."],
  ])
    if (!String(data[k] ?? "").trim()) throw new Error(m);
  if (String(data.fact).length > 300)
    throw new Error("A memory is one short fact: at most 300 characters.");
  return {
    scope: data.scope,
    subject_id: data.subject_id.trim(),
    actor_key: data.actor_key.trim(),
    fact: data.fact.trim(),
  };
}

// ---- ledger tools ------------------------------------------------------------------------------------------------------------------
export const exportFormats = [
  ["json", "JSON"],
  ["csv", "CSV"],
];

// ---- assessment events ------------------------------------------------------------------------------------------------------------
export const EVENT_TYPES = [
  ["FORMATIVE", "Formative"],
  ["SUMMATIVE", "Summative"],
  ["PRACTICAL", "Practical"],
  ["INDIVIDUAL", "Individual"],
  ["ORAL", "Oral (needs questions)"],
  ["OBSERVATION", "Observation (needs a checklist)"],
  ["PORTFOLIO", "Portfolio (needs an evidence count)"],
  ["GROUP", "Group (needs two or more students)"],
];
const lines = (t) =>
  String(t ?? "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
export function eventBody(d) {
  if (!d.competency) throw new Error("Choose a competency.");
  if (!EVENT_TYPES.some(([v]) => v === d.assessment_type))
    throw new Error("Choose the kind of assessment.");
  if (!String(d.title ?? "").trim()) throw new Error("Give the assessment a title.");
  const data = {
    competency: d.competency,
    assessment_type: d.assessment_type,
    title: d.title.trim(),
  };
  if (d.scheduled_at) {
    const t = Date.parse(d.scheduled_at);
    if (!Number.isFinite(t)) throw new Error("Choose a real date and time.");
    data.scheduled_at = new Date(t).toISOString();
  }
  if (d.cohort) data.cohort = d.cohort;
  const ms = String(d.max_score ?? "").trim();
  if (ms) {
    if (!/^\d+$/.test(ms) || Number(ms) < 1)
      throw new Error("Maximum score must be a whole number of 1 or more.");
    data.max_score = Number(ms);
  }
  const q = lines(d.questions),
    c = lines(d.checklist),
    g = lines(d.students);
  if (d.assessment_type === "ORAL") {
    if (!q.length) throw new Error("An oral assessment needs at least one question.");
    data.questions = q;
  }
  if (d.assessment_type === "OBSERVATION") {
    if (!c.length) throw new Error("An observation needs a checklist, one item per line.");
    data.checklist = c;
  }
  if (d.assessment_type === "PORTFOLIO") {
    const n = String(d.evidence_required ?? "").trim();
    if (!/^\d+$/.test(n) || Number(n) < 1)
      throw new Error("A portfolio assessment needs the number of evidence items required.");
    data.evidence_required = Number(n);
  }
  if (d.assessment_type === "GROUP") {
    if (g.length < 2)
      throw new Error("A group assessment needs at least two student ids, one per line.");
    data.students = g;
  }
  return data;
}
export const eventTone = (s) =>
  ({ PLANNED: "warn", COMPLETED: "good", CANCELLED: "muted" })[s] || "neutral";
export function allocateBody(d) {
  if (!d.assessor_id) throw new Error("Choose an assessor.");
  const body = { assessor_id: d.assessor_id };
  const m = String(d.max_open ?? "").trim();
  if (m) {
    if (!/^\d+$/.test(m) || Number(m) < 1)
      throw new Error("The most open assessments must be a whole number of 1 or more.");
    body.max_open = Number(m);
  }
  return body;
}

// ---- feedback release ---------------------------------------------------------------------------------------------------------------------
export function releaseBody(d, attemptId) {
  const text = String(d.text ?? "").trim();
  if (!d.output_id) throw new Error("Choose a draft to start from, or make one first.");
  if (text.length < 10 || text.length > 4000)
    throw new Error("The feedback must be 10 to 4000 characters.");
  return { attempt_id: attemptId, text, reviewed: d.reviewed === "yes" };
}
export const draftsFor = (outputs, evidenceId) =>
  (outputs || []).filter(
    (o) => o.subject_id === evidenceId && (o.status === "PROPOSED" || o.status === "ACCEPTED"),
  );
