// A64 QA — changes that need sign-off: edits to a unit, an assessment or a course go through approval steps before they are applied.
// Real routes (under /registry-qa): PUT /change-approval/:id/requirement, GET /change-approval/waiting,
// POST|GET /units/:id/change-requests (+ /units/change-requests, /decide, /cancel, /apply), POST|GET /assessments/:id/change-requests (+ /assessments/change-requests, /decide, /cancel, /apply),
// POST|GET /courses/:id/revision-requests (+ /courses/revision-requests, /decide, /cancel, /apply).
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { dateTimeLocalToIso } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Toggle, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, RowGrid, Select, State } from "../ui60";
import { Choose1, useAssessmentOptions, useCourseList, useUnitOptions } from "../ui61";
import { Section } from "../ui62";
import { Q } from "./qaRoutes";
import { rowsOf } from "./qaShared";

export type Subject = "curriculum" | "assessment" | "course";

const FIELDS: Record<
  Subject,
  { id: string; label: string; kind: "text" | "number" | "date" | "lines" }[]
> = {
  curriculum: [
    { id: "title", label: "Title", kind: "text" },
    { id: "code", label: "Unit code", kind: "text" },
    { id: "semester", label: "Semester", kind: "number" },
    { id: "creditHours", label: "Credit hours", kind: "number" },
    {
      id: "prerequisiteUnitIds",
      label: "Prerequisite units (one reference per line)",
      kind: "lines",
    },
    { id: "learningOutcomes", label: "Learning outcomes (one per line)", kind: "lines" },
  ],
  assessment: [
    { id: "title", label: "Title", kind: "text" },
    { id: "totalMarks", label: "Total marks", kind: "number" },
    { id: "durationMinutes", label: "Duration in minutes", kind: "number" },
    { id: "maxAttempts", label: "Attempts allowed", kind: "number" },
    { id: "passMarkPercent", label: "Pass mark (%)", kind: "number" },
    { id: "scheduledAt", label: "Scheduled for", kind: "date" },
    { id: "opensAt", label: "Opens at", kind: "date" },
    { id: "closesAt", label: "Closes at", kind: "date" },
    { id: "instructions", label: "Instructions", kind: "text" },
    { id: "gradingMethod", label: "Grading method", kind: "text" },
    { id: "resultVisibility", label: "Who sees results", kind: "text" },
  ],
  course: [
    { id: "title", label: "Title", kind: "text" },
    { id: "description", label: "Description", kind: "text" },
    { id: "category", label: "Category", kind: "text" },
    { id: "deliveryMode", label: "Delivery mode", kind: "text" },
    { id: "workloadHours", label: "Workload in hours", kind: "number" },
    { id: "capacity", label: "Capacity", kind: "number" },
    { id: "startDate", label: "Start date", kind: "date" },
    { id: "endDate", label: "End date", kind: "date" },
    { id: "language", label: "Language", kind: "text" },
    { id: "policies", label: "Policies", kind: "text" },
    { id: "revision", label: "Revision note", kind: "text" },
  ],
};

const STEP_ROLES = [
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
];
const DEFAULT_STEPS: Record<Subject, string[]> = {
  curriculum: ["PROGRAMME_COORDINATOR", "QA_OFFICER", "PRINCIPAL"],
  assessment: ["QA_OFFICER", "PRINCIPAL"],
  course: ["DEPARTMENT_HEAD", "QA_OFFICER", "PRINCIPAL"],
};
const NAME: Record<Subject, { one: string; plural: string }> = {
  curriculum: { one: "unit", plural: "units" },
  assessment: { one: "assessment", plural: "assessments" },
  course: { one: "course", plural: "courses" },
};
const roleName = (r: string) => r.replace(/_/g, " ").toLowerCase();

const paths = {
  curriculum: {
    make: Q.postUnitsChangeRequests,
    list: Q.getUnitsChangeRequests,
    filter: "unitId",
    decide: Q.postUnitsChangeRequestsDecide,
    cancel: Q.postUnitsChangeRequestsCancel,
    apply: Q.postUnitsChangeRequestsApply,
  },
  assessment: {
    make: Q.postAssessmentsChangeRequests,
    list: Q.getAssessmentsChangeRequests,
    filter: "assessmentId",
    decide: Q.postAssessmentsChangeRequestsDecide,
    cancel: Q.postAssessmentsChangeRequestsCancel,
    apply: Q.postAssessmentsChangeRequestsApply,
  },
  course: {
    make: Q.postCoursesRevisionRequests,
    list: Q.getCoursesRevisionRequests,
    filter: "courseId",
    decide: Q.postCoursesRevisionRequestsDecide,
    cancel: Q.postCoursesRevisionRequestsCancel,
    apply: Q.postCoursesRevisionRequestsApply,
  },
} as const;

function useSubjectOptions(subject: Subject) {
  const units = useUnitOptions();
  const assessments = useAssessmentOptions();
  const courses = useCourseList();
  return subject === "curriculum" ? units : subject === "assessment" ? assessments : courses;
}

type Status = "" | "pending" | "approved" | "rejected" | "applied" | "cancelled";

export function ChangeRequestsPanel({
  subject,
  canDecide,
}: {
  subject: Subject;
  canDecide: boolean;
}) {
  const p = paths[subject];
  const nm = NAME[subject];
  const opts = useSubjectOptions(subject);
  const [target, setTarget] = useState("");
  const [status, setStatus] = useState<Status>("");
  const [n, setN] = useState(0);
  const qs = new URLSearchParams();
  if (target) qs.set(p.filter, target);
  if (status) qs.set("status", status);
  const list = useGet<unknown>(`${p.list}?${qs.toString()}`, [target, status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(list.data, "items", "requests");
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState<"approved" | "rejected">("approved");

  return (
    <div className="space-y-4">
      <Banner>
        A change to{" "}
        {nm.one === "unit"
          ? "a unit’s syllabus"
          : nm.one === "assessment"
            ? "an assessment’s settings"
            : "a course"}{" "}
        is proposed here, approved step by step by the people named, and only then applied. Nothing
        changes until the last approver agrees and someone presses “Apply”. An approval is valid for
        30 days.
      </Banner>
      <NewRequest subject={subject} onSaved={() => setN((x) => x + 1)} />
      <Section title="Requests">
        <div className="grid gap-3 sm:grid-cols-2">
          <Choose1
            label={`Only this ${nm.one}`}
            value={target}
            onChange={setTarget}
            options={opts.options}
            none={`All ${nm.plural}`}
            wide
          />
          <Select
            label="State"
            value={status}
            onChange={(v) => setStatus(v as Status)}
            none="Any"
            options={["pending", "approved", "rejected", "applied", "cancelled"].map((s) => ({
              id: s,
              label: s,
            }))}
          />
        </div>
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No change requests match.</Empty>
            ) : (
              <ul className="space-y-3">
                {rows.map((r) => {
                  const id = str(r.id);
                  const steps = asArr<Rec>(r.steps);
                  const done = steps.filter((s) => str(s.outcome) === "approved").length;
                  const st = str(r.status);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">{str(r.title)}</p>
                          <p className="text-xs text-ink/60">
                            {str(r.subjectTitle ?? r.subjectName)} · by{" "}
                            {str(r.requesterName ?? r.requestedById).slice(0, 30)} ·{" "}
                            {stamp(str(r.createdAt))}
                          </p>
                        </div>
                        <StatusPill status={st} />
                      </div>
                      <p className="mt-2 whitespace-pre-wrap">{str(r.summary)}</p>
                      {Object.keys(rec(r.proposal)).length > 0 && (
                        <dl className="mt-2 grid gap-x-4 text-xs sm:grid-cols-2">
                          {Object.entries(rec(r.proposal)).map(([k, v]) => (
                            <div key={k}>
                              <dt className="inline font-medium">
                                {FIELDS[subject].find((f) => f.id === k)?.label ?? k}:{" "}
                              </dt>
                              <dd className="inline">
                                {Array.isArray(v) ? v.join(", ") : String(v)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {steps.length > 0 && (
                        <ol className="mt-2 flex flex-wrap gap-2 text-xs">
                          {steps.map((s, i) => (
                            <li
                              key={i}
                              className={`rounded px-2 py-1 ${str(s.outcome) === "approved" ? "bg-green-100" : str(s.outcome) === "rejected" ? "bg-red-100" : "bg-sand"}`}
                            >
                              {i + 1}. {roleName(str(s.role))}
                              {str(s.outcome) && ` — ${str(s.outcome)}`}
                            </li>
                          ))}
                        </ol>
                      )}
                      {steps.length > 0 && (
                        <p className="mt-1 text-xs text-ink/60">
                          {done} of {steps.length} steps approved
                        </p>
                      )}
                      {str(r.decisionNote) && (
                        <p className="mt-1 text-xs">Last note: {str(r.decisionNote)}</p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-2">
                        {st === "pending" && canDecide && (
                          <Go
                            quiet
                            onClick={() => {
                              setOpen(open === id ? "" : id);
                              setNote("");
                              setOutcome("approved");
                            }}
                          >
                            Decide
                          </Go>
                        )}
                        {st === "approved" && (
                          <Go
                            busy={act.busy}
                            onClick={async () => {
                              if (
                                await confirmAction(
                                  "Apply this change now? It will change the live record.",
                                )
                              )
                                void act.run(
                                  p.apply(id),
                                  "POST",
                                  undefined,
                                  "The change was applied.",
                                );
                            }}
                          >
                            Apply the change
                          </Go>
                        )}
                        {(st === "pending" || st === "approved") && (
                          <TwoStep
                            label="Cancel the request"
                            sure="Yes, cancel"
                            danger
                            onYes={() =>
                              void act.run(p.cancel(id), "POST", undefined, "Request cancelled.")
                            }
                          />
                        )}
                      </div>
                      {open === id && (
                        <div className="mt-3 space-y-2 border-t border-line pt-3">
                          <Select
                            label="Your decision"
                            value={outcome}
                            onChange={(v) => setOutcome(v as "approved" | "rejected")}
                            options={[
                              { id: "approved", label: "Approve this step" },
                              { id: "rejected", label: "Reject it" },
                            ]}
                          />
                          <Field
                            label={
                              outcome === "rejected"
                                ? "Why? (the requester will read this)"
                                : "A note (optional)"
                            }
                            value={note}
                            onChange={setNote}
                            area
                            rows={2}
                            max={1000}
                          />
                          <Go
                            danger={outcome === "rejected"}
                            busy={act.busy}
                            disabled={outcome === "rejected" && note.trim().length < 3}
                            onClick={async () => {
                              if (
                                await act.run(
                                  p.decide(id),
                                  "POST",
                                  { outcome, note: note.trim() || null },
                                  outcome === "approved" ? "Step approved." : "Rejected.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Save my decision
                          </Go>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
        {act.err && <State tone="danger">{act.err}</State>}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Section>
    </div>
  );
}

function NewRequest({ subject, onSaved }: { subject: Subject; onSaved: () => void }) {
  const p = paths[subject];
  const nm = NAME[subject];
  const opts = useSubjectOptions(subject);
  const [target, setTarget] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [custom, setCustom] = useState(false);
  const [steps, setSteps] = useState<string[]>(DEFAULT_STEPS[subject]);
  const act = useAction(onSaved);
  const fields = FIELDS[subject];
  const used = rows.map((r) => r.field).filter(Boolean);
  const proposal: Record<string, unknown> = {};
  let rowProblem = "";
  for (const r of rows) {
    const f = fields.find((x) => x.id === r.field);
    if (!f) {
      rowProblem = "Choose the field for every row.";
      break;
    }
    const v = (r.value ?? "").trim();
    if (!v) {
      rowProblem = `Give a new value for “${f.label}”.`;
      break;
    }
    if (f.kind === "number") {
      if (!Number.isFinite(Number(v)) || Number(v) < 0) {
        rowProblem = `“${f.label}” must be a number.`;
        break;
      }
      proposal[f.id] = Number(v);
    } else if (f.kind === "date") proposal[f.id] = dateTimeLocalToIso(v);
    else if (f.kind === "lines")
      proposal[f.id] = v
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
    else proposal[f.id] = v;
  }
  const dup = used.length !== new Set(used).size;
  const problem = !target
    ? `Choose the ${nm.one}.`
    : title.trim().length < 3
      ? "Give the request a short title."
      : title.length > 120
        ? "The title is over 120 letters."
        : summary.trim().length < 10
          ? "Explain why the change is needed (at least 10 letters)."
          : summary.length > 2000
            ? "The summary is over 2000 letters."
            : rows.length === 0
              ? "Add at least one field to change."
              : dup
                ? "A field is listed twice."
                : rowProblem ||
                  (custom && steps.length === 0
                    ? "Choose at least one approver."
                    : steps.length > 4
                      ? "At most four approval steps."
                      : "");
  return (
    <FormCard
      title="Propose a change"
      submit="Send it for approval"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const ok = await act.run(
          p.make(target),
          "POST",
          { title: title.trim(), summary: summary.trim(), proposal, steps: custom ? steps : null },
          "Request sent. The first approver has been told.",
        );
        if (ok) {
          setTitle("");
          setSummary("");
          setRows([]);
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
      <Choose1
        label={`Which ${nm.one}?`}
        value={target}
        onChange={setTarget}
        options={opts.options}
        none={opts.busy ? "Loading…" : `Choose a ${nm.one}…`}
        wide
      />
      <Field label="Short title" value={title} onChange={setTitle} max={120} />
      <Field
        label="Why is this change needed?"
        value={summary}
        onChange={setSummary}
        area
        rows={4}
        max={2000}
      />
      <div className="space-y-2">
        <p className="text-sm font-medium">What should change</p>
        {rows.map((r, i) => {
          const f = fields.find((x) => x.id === r.field);
          return (
            <div
              key={i}
              className="grid gap-2 rounded border border-line bg-white p-2 sm:grid-cols-[1fr_2fr_auto]"
            >
              <Select
                label="Field"
                value={r.field ?? ""}
                onChange={(v) =>
                  setRows(rows.map((x, j) => (j === i ? { field: v, value: "" } : x)))
                }
                none="Choose…"
                options={fields
                  .filter((x) => x.id === r.field || !used.includes(x.id))
                  .map((x) => ({ id: x.id, label: x.label }))}
              />
              {f?.kind === "lines" ? (
                <Field
                  label="New value"
                  value={r.value ?? ""}
                  onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, value: v } : x)))}
                  area
                  rows={3}
                />
              ) : f?.kind === "date" ? (
                <label className="block text-sm font-medium">
                  New value
                  <input
                    type="datetime-local"
                    value={r.value ?? ""}
                    onChange={(e) =>
                      setRows(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))
                    }
                    className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
                  />
                </label>
              ) : (
                <Field
                  label="New value"
                  value={r.value ?? ""}
                  onChange={(v) =>
                    setRows(
                      rows.map((x, j) =>
                        j === i
                          ? { ...x, value: f?.kind === "number" ? v.replace(/[^0-9.]/g, "") : v }
                          : x,
                      ),
                    )
                  }
                />
              )}
              <button
                type="button"
                className="min-h-[44px] self-end text-sm underline"
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            </div>
          );
        })}
        <Go
          quiet
          disabled={rows.length >= fields.length}
          onClick={() => setRows([...rows, { field: "", value: "" }])}
        >
          Add a field to change
        </Go>
      </div>
      <Toggle
        label="Choose the approvers myself"
        on={custom}
        onChange={setCustom}
        hint={`Normally: ${DEFAULT_STEPS[subject].map(roleName).join(" → ")}.`}
      />
      {custom && (
        <RowGrid
          label="Approval steps, in order (up to 4)"
          columns={[
            {
              key: "role",
              head: `Role (${STEP_ROLES.map(roleName).join(", ")})`,
              placeholder: "QA_OFFICER",
            },
          ]}
          rows={steps.map((s) => ({ role: s }))}
          onChange={(v) =>
            setSteps(
              v.map((r) => (r.role ?? "").trim().toUpperCase().replace(/ /g, "_")).filter(Boolean),
            )
          }
          blank={{ role: "" }}
          max={4}
          addLabel="Add a step"
        />
      )}
    </FormCard>
  );
}

export function ApprovalSettingsPanel() {
  const waiting = useGet<unknown>(Q.getChangeApprovalWaiting);
  const act = useAction(waiting.reload);
  const [on, setOn] = useState<Record<Subject, boolean>>({
    curriculum: true,
    assessment: true,
    course: true,
  });
  const rows = rowsOf(waiting.data, "items", "waiting");
  return (
    <div className="space-y-4">
      <Banner>
        Choose which kinds of change must be approved before they take effect. Switching a kind off
        lets editors change it directly. Switching it off is recorded.
      </Banner>
      <Panel title="Which changes need approval?">
        {(["curriculum", "assessment", "course"] as Subject[]).map((s) => (
          <Toggle
            key={s}
            label={
              s === "curriculum"
                ? "Changes to units and syllabus"
                : s === "assessment"
                  ? "Changes to assessment settings"
                  : "Changes to courses"
            }
            on={on[s]}
            disabled={act.busy}
            hint="This screen does not show the saved state, so check the result below after changing it."
            onChange={async (v) => {
              const ok = await act.run(
                Q.putChangeApprovalRequirement(s),
                "PUT",
                { required: v },
                v ? "Approval is now required." : "Approval is no longer required.",
              );
              if (ok) setOn({ ...on, [s]: v });
            }}
          />
        ))}
        {act.err && <State tone="danger">{act.err}</State>}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Panel>
      <Section title={`Waiting for my decision (${rows.length})`}>
        <Loaded q={waiting}>
          {() =>
            rows.length === 0 ? (
              <Empty>Nothing is waiting for you.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <p className="font-medium">{str(r.title)}</p>
                    <p className="text-xs text-ink/60">
                      {str(r.subject ?? r.kind)} ·{" "}
                      {str(r.requesterName ?? r.requestedById).slice(0, 30)} · step {num(r.step, 1)}{" "}
                      · {stamp(str(r.createdAt))}
                    </p>
                    <p className="mt-1">{str(r.summary)}</p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Tally
        items={[
          { k: "Waiting for me", v: rows.length, tone: rows.length ? "warn" : "ok" },
          { k: "Required now", v: Object.values(on).filter(Boolean).length },
        ]}
      />
    </div>
  );
}
