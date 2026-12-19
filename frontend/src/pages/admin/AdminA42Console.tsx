// A42 — one staff console that gives every A42 staff-side action a form: media alternatives, document checks, exam arrangements, remediation tasks, assistive-technology tests, path unlock rules, remedial/enrichment paths, assignments, diagnostics, referrals, practice authoring and grading, code runners, prediction model, monitoring and fairness. Each entry shows the feature code, the fields it needs and the raw result; report endpoints offer csv/pdf/xlsx downloads.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { apiFetch, apiFetchBlob, openOrDownloadBlob, useCurrentUserName } from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";

type F = {
  name: string;
  label: string;
  kind?: "text" | "number" | "bool" | "json" | "area" | "datetime";
  at?: "path" | "query" | "body";
  ph?: string;
};
type Op = {
  code: string;
  label: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  fields: F[];
  dl?: boolean;
  group: string;
};
const id = (name: string, label: string): F => ({ name, label, at: "path" });
const OPS: Op[] = [
  {
    group: "Accessibility",
    code: "ACC008",
    label: "Save captions (WebVTT/SRT)",
    method: "PUT",
    path: "/registry-acc42/lessons/:id/captions",
    fields: [
      id("id", "Lesson id"),
      { name: "language", label: "Language (en)" },
      { name: "body", label: "Caption text", kind: "area" },
      { name: "publish", label: "Publish", kind: "bool" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC009",
    label: "Save transcript",
    method: "PUT",
    path: "/registry-acc42/lessons/:id/transcript",
    fields: [
      id("id", "Lesson id"),
      { name: "language", label: "Language (en)" },
      { name: "body", label: "Transcript", kind: "area" },
      { name: "publish", label: "Publish", kind: "bool" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC010",
    label: "Save audio description",
    method: "PUT",
    path: "/registry-acc42/lessons/:id/audio-description",
    fields: [
      id("id", "Lesson id"),
      { name: "body", label: "Text description", kind: "area" },
      { name: "url", label: "Or link to described version" },
      { name: "publish", label: "Publish", kind: "bool" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC022",
    label: "Add a language version",
    method: "PUT",
    path: "/registry-acc42/lessons/:id/language",
    fields: [
      id("id", "Lesson id"),
      { name: "kind", label: "caption | transcript | audio_description" },
      { name: "language", label: "Language code (sw)" },
      { name: "body", label: "Text", kind: "area" },
      { name: "publish", label: "Publish", kind: "bool" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC004",
    label: "Add missing image description",
    method: "PUT",
    path: "/registry-acc42/alt-text/:id/:blockId",
    fields: [
      id("id", "Lesson id"),
      id("blockId", "Image block id"),
      { name: "alt", label: "Description" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC011",
    label: "Check an accessible document",
    method: "POST",
    path: "/registry-acc42/documents/check",
    fields: [
      { name: "title", label: "Document title" },
      { name: "lessonId", label: "Lesson id (optional)" },
      {
        name: "answers",
        label:
          "Answers {headings:true,alt:true,tags:true,contrast:true,tables:true,links:true,language:true,title:true,scan:true,colour:true}",
        kind: "json",
      },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC015",
    label: "Request exam arrangements",
    method: "POST",
    path: "/registry-acc42/exams/:id/arrangements/:studentUserId",
    fields: [
      id("id", "Assessment id"),
      id("studentUserId", "Learner user id"),
      { name: "restBreakMinutes", label: "Rest break minutes", kind: "number" },
      { name: "reader", label: "Reader", kind: "bool" },
      { name: "scribe", label: "Scribe", kind: "bool" },
      { name: "separateRoom", label: "Separate room", kind: "bool" },
      { name: "paperFormat", label: "Paper format" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC015",
    label: "Decide an arrangement",
    method: "POST",
    path: "/registry-acc42/arrangements/:id/decide",
    fields: [
      id("id", "Arrangement id"),
      { name: "status", label: "approved | declined | applied" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC015",
    label: "Invigilator roster and checklist",
    method: "GET",
    path: "/registry-acc42/exams/:id/arrangement-roster",
    fields: [id("id", "Assessment id")],
  },
  {
    group: "Accessibility",
    code: "ACC017",
    label: "Pending alternative-format requests",
    method: "GET",
    path: "/registry-acc42/alternative-format/pending",
    fields: [],
  },
  {
    group: "Accessibility",
    code: "ACC017",
    label: "Decide an alternative-format request",
    method: "POST",
    path: "/registry-acc42/alternative-format/:id/decide",
    fields: [
      id("id", "Request id"),
      { name: "status", label: "approved | declined" },
      { name: "note", label: "Note" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC021",
    label: "Add a remediation task",
    method: "POST",
    path: "/registry-acc42/issues/:id/tasks",
    fields: [
      id("id", "Issue id"),
      { name: "action", label: "Fix to make" },
      { name: "ownerId", label: "Owner user id" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC021",
    label: "Move a remediation task",
    method: "POST",
    path: "/registry-acc42/tasks/:id/advance",
    fields: [
      id("id", "Task id"),
      { name: "to", label: "in_progress | done | verified | open" },
      { name: "note", label: "Note" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC025",
    label: "Record an assistive-technology test",
    method: "POST",
    path: "/registry-acc42/at/results",
    fields: [
      { name: "tool", label: "NVDA | JAWS | VoiceOver | TalkBack | Keyboard only …" },
      { name: "platform", label: "Platform" },
      { name: "page", label: "Page" },
      { name: "task", label: "Task tried" },
      { name: "outcome", label: "pass | pass_with_issues | fail | blocked" },
      { name: "notes", label: "Notes" },
    ],
  },
  {
    group: "Accessibility",
    code: "ACC030",
    label: "Accommodation access log",
    method: "GET",
    path: "/registry-acc42/accommodations/access-log",
    fields: [{ name: "subject", label: "Learner user id (optional)", at: "query" }],
  },
  {
    group: "Accessibility",
    code: "ACC030",
    label: "Access summary",
    method: "GET",
    path: "/registry-acc42/accommodations/access-summary",
    fields: [{ name: "days", label: "Days", kind: "number", at: "query" }],
  },
  {
    group: "Paths",
    code: "PATH002",
    label: "Set prerequisites for a step",
    method: "PUT",
    path: "/registry-path42/steps/:id/prerequisites",
    fields: [
      id("id", "Step id"),
      { name: "unitIds", label: "Unit ids (JSON array)", kind: "json" },
    ],
  },
  {
    group: "Paths",
    code: "PATH003",
    label: "Turn lesson sequencing on/off",
    method: "PUT",
    path: "/registry-path42/courses/:id/sequential",
    fields: [id("id", "Course id"), { name: "sequential", label: "Sequential", kind: "bool" }],
  },
  {
    group: "Paths",
    code: "PATH004",
    label: "Mark a step optional/mandatory",
    method: "PUT",
    path: "/registry-path42/steps/:id/optional",
    fields: [id("id", "Step id"), { name: "optional", label: "Optional", kind: "bool" }],
  },
  {
    group: "Paths",
    code: "PATH006",
    label: "Set release conditions",
    method: "PUT",
    path: "/registry-path42/paths/:id/steps/:stepId/release",
    fields: [
      id("id", "Path id"),
      id("stepId", "Step id"),
      { name: "releaseAt", label: "Opens on", kind: "datetime" },
      { name: "releaseAfterStepId", label: "…or after step id" },
      { name: "releaseAfterDays", label: "Days after", kind: "number" },
      { name: "minAttendancePct", label: "Minimum attendance %", kind: "number" },
    ],
  },
  {
    group: "Paths",
    code: "PATH007",
    label: "Set completion-based unlocking",
    method: "PUT",
    path: "/registry-path42/paths/:id/steps/:stepId/completion-rule",
    fields: [
      id("id", "Path id"),
      id("stepId", "Step id"),
      { name: "mode", label: "free | sequential" },
      { name: "requirePreviousComplete", label: "Require previous complete", kind: "bool" },
    ],
  },
  {
    group: "Paths",
    code: "PATH008",
    label: "Set a score gate",
    method: "PUT",
    path: "/registry-path42/paths/:id/steps/:stepId/score-gate",
    fields: [
      id("id", "Path id"),
      id("stepId", "Step id"),
      { name: "minScore", label: "Minimum score %", kind: "number" },
      { name: "scoreUnitId", label: "Score unit id" },
    ],
  },
  {
    group: "Paths",
    code: "PATH009",
    label: "Set a competency gate",
    method: "PUT",
    path: "/registry-path42/paths/:id/steps/:stepId/competency-gate",
    fields: [
      id("id", "Path id"),
      id("stepId", "Step id"),
      { name: "competencyIds", label: "Competency ids (JSON array)", kind: "json" },
      { name: "minLevel", label: "Minimum level" },
    ],
  },
  {
    group: "Paths",
    code: "PATH010",
    label: "Make a path remedial",
    method: "PUT",
    path: "/registry-path42/paths/:id/remedial",
    fields: [
      id("id", "Path id"),
      { name: "triggerUnitId", label: "Trigger unit id" },
      { name: "belowPct", label: "Below %", kind: "number" },
    ],
  },
  {
    group: "Paths",
    code: "PATH010",
    label: "Remedial candidates",
    method: "GET",
    path: "/registry-path42/paths/:id/remedial/candidates",
    fields: [id("id", "Path id")],
  },
  {
    group: "Paths",
    code: "PATH011",
    label: "Make a path enrichment",
    method: "PUT",
    path: "/registry-path42/paths/:id/enrichment",
    fields: [
      id("id", "Path id"),
      { name: "triggerUnitId", label: "Trigger unit id" },
      { name: "atOrAbovePct", label: "At or above %", kind: "number" },
    ],
  },
  {
    group: "Paths",
    code: "PATH017",
    label: "Award a certificate on completion",
    method: "PUT",
    path: "/registry-path42/paths/:id/certificate",
    fields: [id("id", "Path id"), { name: "awarded", label: "Awarded", kind: "bool" }],
  },
  {
    group: "Paths",
    code: "PATH018",
    label: "Record a path revision",
    method: "POST",
    path: "/registry-path42/paths/:id/revisions",
    fields: [id("id", "Path id"), { name: "reason", label: "Reason" }],
  },
  {
    group: "Paths",
    code: "PATH018",
    label: "Compare revisions",
    method: "GET",
    path: "/registry-path42/paths/:id/revisions/compare",
    fields: [
      id("id", "Path id"),
      { name: "from", label: "From version", kind: "number", at: "query" },
      { name: "to", label: "To version", kind: "number", at: "query" },
    ],
  },
  {
    group: "Paths",
    code: "PATH019",
    label: "Assign a path to a learner",
    method: "POST",
    path: "/registry-path42/paths/:id/assign/:studentId",
    fields: [
      id("id", "Path id"),
      id("studentId", "Student id"),
      { name: "reason", label: "Reason" },
    ],
  },
  {
    group: "Paths",
    code: "PATH020",
    label: "Path analytics",
    method: "GET",
    path: "/registry-path42/paths/:id/analytics",
    fields: [id("id", "Path id")],
    dl: true,
  },
  {
    group: "Paths",
    code: "PATH021",
    label: "Set the diagnostic",
    method: "PUT",
    path: "/registry-path42/paths/:id/diagnostic",
    fields: [
      id("id", "Path id"),
      { name: "questions", label: "Questions [{id,unitId,prompt,options,answer}]", kind: "json" },
    ],
  },
  {
    group: "Paths",
    code: "PATH022",
    label: "RPL credit for a learner",
    method: "GET",
    path: "/registry-path42/paths/:id/rpl/:studentId",
    fields: [id("id", "Path id"), id("studentId", "Student id")],
  },
  {
    group: "Paths",
    code: "PATH023",
    label: "Scan for support referrals",
    method: "POST",
    path: "/registry-path42/referrals/scan",
    fields: [],
  },
  {
    group: "Paths",
    code: "PATH023",
    label: "Open referrals",
    method: "GET",
    path: "/registry-path42/referrals",
    fields: [],
  },
  {
    group: "Paths",
    code: "PATH024",
    label: "Path accessibility options",
    method: "PUT",
    path: "/registry-path42/paths/:id/access-options",
    fields: [
      id("id", "Path id"),
      { name: "extraTimeMultiplier", label: "Extra time multiplier (1-3)", kind: "number" },
      { name: "captionsRequired", label: "Captions required", kind: "bool" },
      { name: "textOnly", label: "Text only", kind: "bool" },
    ],
  },
  {
    group: "Paths",
    code: "PATH025",
    label: "Export a path",
    method: "GET",
    path: "/registry-path42/paths/:id/export",
    fields: [id("id", "Path id"), { name: "what", label: "structure | progress", at: "query" }],
    dl: true,
  },
  {
    group: "Practice",
    code: "SKL001-013",
    label: "Create a practice activity",
    method: "POST",
    path: "/registry-skl42/activities/:id",
    fields: [
      id(
        "id",
        "Kind (multiple_choice, matching, ordering, fill_blank, referencing, source_evaluation, spreadsheet, word_processing, presentation, accounting, business_plan, data_analysis, programming)",
      ),
      { name: "title", label: "Title" },
      { name: "instructions", label: "Instructions", kind: "area" },
      { name: "courseId", label: "Course id (optional)" },
      { name: "config", label: "Config with answer key (JSON)", kind: "json" },
      { name: "publish", label: "Publish", kind: "bool" },
    ],
  },
  {
    group: "Practice",
    code: "SKL018",
    label: "Override a practice score",
    method: "POST",
    path: "/registry-skl42/attempts/:id/grade",
    fields: [
      id("id", "Attempt id"),
      { name: "score", label: "Score", kind: "number" },
      { name: "feedback", label: "Feedback" },
    ],
  },
  {
    group: "Practice",
    code: "SKL020",
    label: "Practice report",
    method: "GET",
    path: "/registry-skl42/report",
    fields: [{ name: "courseId", label: "Course id (optional)", at: "query" }],
    dl: true,
  },
  {
    group: "Practice",
    code: "SKL013",
    label: "Register a code runner",
    method: "POST",
    path: "/registry-skl42/runners",
    fields: [
      { name: "name", label: "Name" },
      { name: "endpoint", label: "https endpoint" },
      { name: "languages", label: "Languages (JSON array)", kind: "json" },
      { name: "secretRef", label: "Env var name holding the secret" },
    ],
  },
  {
    group: "Analytics",
    code: "ANA012",
    label: "Train the completion model",
    method: "POST",
    path: "/registry-ana42/model/train",
    fields: [],
  },
  {
    group: "Analytics",
    code: "ANA012",
    label: "Score active learners",
    method: "GET",
    path: "/registry-ana42/scores",
    fields: [{ name: "programmeId", label: "Programme id (optional)", at: "query" }],
  },
  {
    group: "Analytics",
    code: "ANA039",
    label: "Model monitoring",
    method: "GET",
    path: "/registry-ana42/monitoring",
    fields: [],
  },
  {
    group: "Analytics",
    code: "ANA040",
    label: "Fairness review",
    method: "POST",
    path: "/registry-ana42/fairness",
    fields: [{ name: "groupBy", label: "programme | intake | studyMode" }],
  },
  {
    group: "Analytics",
    code: "ANA040",
    label: "Record a fairness decision",
    method: "POST",
    path: "/registry-ana42/fairness/:id/decision",
    fields: [
      id("id", "Review id"),
      { name: "decision", label: "accepted | needs_work | retire_model" },
      { name: "note", label: "Note" },
    ],
  },
];

export default function AdminA42Console() {
  const userName = useCurrentUserName();
  const groups = useMemo(() => [...new Set(OPS.map((o) => o.group))], []);
  const [group, setGroup] = useState(groups[0]);
  const [sel, setSel] = useState(0);
  const [vals, setVals] = useState<Record<string, string | boolean>>({});
  const [out, setOut] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const list = OPS.map((o, i) => ({ o, i })).filter((x) => x.o.group === group);
  const op = OPS[sel];
  const val = (f: F) => vals[`${sel}.${f.name}`];
  async function run(format?: string) {
    setErr("");
    setOut("");
    setBusy(true);
    try {
      let path = op.path;
      const body: Record<string, unknown> = {};
      const q: string[] = [];
      for (const f of op.fields) {
        const v = val(f);
        const empty = v === undefined || v === "";
        if (f.at === "path") {
          if (empty) throw new Error(`${f.label} is required.`);
          path = path.replace(`:${f.name}`, encodeURIComponent(String(v)));
          continue;
        }
        if (empty && f.kind !== "bool") continue;
        let x: unknown = v;
        if (f.kind === "number") x = Number(v);
        else if (f.kind === "bool") x = !!v;
        else if (f.kind === "json") {
          try {
            x = JSON.parse(String(v));
          } catch {
            throw new Error(`${f.label} is not valid JSON.`);
          }
        } else if (f.kind === "datetime") x = new Date(String(v)).toISOString();
        if (f.at === "query") q.push(`${f.name}=${encodeURIComponent(String(x))}`);
        else body[f.name] = x;
      }
      if (format) q.push(`format=${format}`);
      const url = path + (q.length ? `?${q.join("&")}` : "");
      if (format) {
        const b = await apiFetchBlob(url);
        openOrDownloadBlob(b.blob, b.filename);
        setOut("Downloaded.");
        return;
      }
      const r = await apiFetch<unknown>(
        url,
        op.method === "GET" ? undefined : { method: op.method, body: JSON.stringify(body) },
      );
      setOut(JSON.stringify(r, null, 2));
    } catch (e) {
      setErr((e as Error).message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <PortalShell
      role="Admin portal"
      links={[
        ...A18_LINKS,
        { to: "/admin/a42-console", label: "Paths, Practice & Analytics Console" },
      ]}
      userName={userName}
    >
      <h1 className="font-display text-2xl">
        Paths, practice, accessibility and analytics: staff console
      </h1>
      <p className="mt-1 text-sm text-ink/70">
        Pick an action, fill in the fields and run it. What you may do depends on your role; the
        server refuses the rest.
      </p>
      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Areas">
        {groups.map((g) => (
          <button
            key={g}
            role="tab"
            aria-selected={g === group}
            type="button"
            onClick={() => {
              setGroup(g);
              setSel(OPS.findIndex((o) => o.group === g));
              setOut("");
              setErr("");
            }}
            className={`rounded-full border px-4 py-1.5 text-sm ${g === group ? "border-navy bg-navy text-white" : "border-line hover:bg-cream"}`}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[18rem_1fr]">
        <nav aria-label="Actions">
          <ul className="divide-y divide-line border border-line text-sm">
            {list.map(({ o, i }) => (
              <li key={i}>
                <button
                  type="button"
                  aria-current={i === sel}
                  onClick={() => {
                    setSel(i);
                    setOut("");
                    setErr("");
                  }}
                  className={`block w-full px-3 py-2 text-left ${i === sel ? "bg-cream font-medium" : "hover:bg-cream"}`}
                >
                  <span className="text-xs text-ink/70">{o.code}</span>
                  <br />
                  {o.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <PortalSection title={`${op.code} · ${op.label}`}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run();
            }}
            className="space-y-3"
          >
            {op.fields.map((f) => (
              <label key={f.name} className="block text-sm font-medium">
                {f.label}
                {f.kind === "bool" ? (
                  <input
                    type="checkbox"
                    checked={!!val(f)}
                    onChange={(e) =>
                      setVals((v) => ({ ...v, [`${sel}.${f.name}`]: e.target.checked }))
                    }
                    className="ml-2"
                  />
                ) : f.kind === "area" || f.kind === "json" ? (
                  <textarea
                    rows={f.kind === "json" ? 5 : 8}
                    value={String(val(f) ?? "")}
                    onChange={(e) =>
                      setVals((v) => ({ ...v, [`${sel}.${f.name}`]: e.target.value }))
                    }
                    className="input mt-1 font-mono text-xs"
                  />
                ) : (
                  <input
                    type={
                      f.kind === "number"
                        ? "number"
                        : f.kind === "datetime"
                          ? "datetime-local"
                          : "text"
                    }
                    value={String(val(f) ?? "")}
                    onChange={(e) =>
                      setVals((v) => ({ ...v, [`${sel}.${f.name}`]: e.target.value }))
                    }
                    className="input mt-1"
                  />
                )}
              </label>
            ))}
            <div className="flex flex-wrap gap-3">
              <button disabled={busy} className="btn-primary disabled:opacity-50">
                {busy ? "Working…" : "Run"}
              </button>
              {op.dl &&
                ["csv", "pdf", "xlsx"].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => run(f)}
                    className="underline text-sm"
                  >
                    Download {f.toUpperCase()}
                  </button>
                ))}
            </div>
          </form>
          {err && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {err}
            </p>
          )}
          {out && (
            <pre
              aria-label="Result"
              tabIndex={0}
              className="mt-3 max-h-96 overflow-auto bg-cream p-3 text-xs"
            >
              {out}
            </pre>
          )}
        </PortalSection>
      </div>
    </PortalShell>
  );
}
