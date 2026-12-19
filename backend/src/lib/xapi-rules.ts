// A29 (INTG019, INTG030) — pure rules for exchanging learning records with an external LRS / analytics tool.
// The stored statement is a minimal subset; this maps it to the standard xAPI 1.0.3 statement shape for export and
// decides which statements a trainer may read. No database here.
export const XAPI_VERB_BASE = "http://adlnet.gov/expub/verbs/";
const KNOWN: Record<string, string> = {
  experienced: "http://adlnet.gov/expapi/verbs/experienced",
  completed: "http://adlnet.gov/expapi/verbs/completed",
  answered: "http://adlnet.gov/expapi/verbs/answered",
  attempted: "http://adlnet.gov/expapi/verbs/attempted",
  passed: "http://adlnet.gov/expapi/verbs/passed",
  failed: "http://adlnet.gov/expapi/verbs/failed",
  progressed: "http://adlnet.gov/expapi/verbs/progressed",
};
export const verbIri = (verb: string) =>
  KNOWN[verb.toLowerCase()] ??
  (/^https?:\/\//.test(verb)
    ? verb
    : `http://adlnet.gov/expapi/verbs/${encodeURIComponent(verb.toLowerCase())}`);

export type StoredStatement = {
  id: string;
  actorUserId: string;
  verb: string;
  objectId: string;
  objectName: string | null;
  result: unknown;
  context: unknown;
  recordedAt: Date;
};

/** Standard statement. The actor is the account id under the portal's home page: no name or email leaves the building. */
export function toXapiStatement(s: StoredStatement, homePage: string) {
  const r = (s.result ?? undefined) as Record<string, unknown> | undefined;
  return {
    id: s.id, // a cuid, stable across exports so the receiver can de-duplicate
    actor: { objectType: "Agent", account: { homePage, name: s.actorUserId } },
    verb: { id: verbIri(s.verb), display: { "en-US": s.verb } },
    object: {
      objectType: "Activity",
      id: /^https?:\/\//.test(s.objectId)
        ? s.objectId
        : `${homePage.replace(/\/$/, "")}/xapi/activities/${encodeURIComponent(s.objectId)}`,
      definition: { name: { "en-US": s.objectName ?? s.objectId } },
    },
    ...(r ? { result: r } : {}),
    ...(s.context
      ? { context: { extensions: { [`${homePage.replace(/\/$/, "")}/xapi/context`]: s.context } } }
      : {}),
    timestamp: s.recordedAt.toISOString(),
  };
}

export const MAX_EXPORT_STATEMENTS = 1000;
export function exportWindowProblem(
  since: string | undefined,
  until: string | undefined,
): string | null {
  for (const [n, v] of [
    ["since", since],
    ["until", until],
  ] as const)
    if (v && Number.isNaN(Date.parse(v))) return `${n} must be a date such as 2026-10-01.`;
  if (since && until && Date.parse(since) > Date.parse(until)) return "since must be before until.";
  return null;
}

/** "lesson:<id>" and "course:<id>" can be tied to a course; anything else (scorm:, quiz:) needs a lookup the caller does. */
export function objectKind(objectId: string): {
  kind: "lesson" | "scorm" | "course" | "other";
  id: string;
} {
  const m = /^(lesson|scorm|course):(.+)$/.exec(objectId);
  return m
    ? { kind: m[1] as "lesson" | "scorm" | "course", id: m[2] }
    : { kind: "other", id: objectId };
}

/** A trainer reads statements only about content of courses they teach; staff roles other than trainers read all. */
export function aboutReadProblem(
  role: string,
  kind: string,
  mayTeach: boolean | null,
): string | null {
  if (role !== "TRAINER") return null;
  if (kind === "other")
    return "Trainers can read statements only about lessons, SCORM packages and courses they teach.";
  return mayTeach ? null : "You do not teach the course this content belongs to.";
}
