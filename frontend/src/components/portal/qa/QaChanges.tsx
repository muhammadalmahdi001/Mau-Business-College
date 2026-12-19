// A61 QA027-QA029 — change approval: a change to a unit, an assessment or a course is proposed with a reason, approved or rejected by the right people, and only then applied.
// Real routes (under /registry-qa): PUT /change-approval/:kind/requirement, GET /change-approval/waiting,
// POST|GET /units/:id/change-requests and /units/change-requests, POST /units/change-requests/:id/decide|cancel|apply, and the same under /assessments and /courses (revision-requests).
import { useState } from "react";
import { Loaded, Tabs, useAction, useGet } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, Toggle, clip, label as words, rec, str, type Rec } from "../ui57";
import { Go, ItemList, Panel, idOf, stampOf } from "../ui59";
import { Aside, FormCard, RowGrid, Select } from "../ui60";
import { Choose1, rowsIn, tx, useAssessmentOptions, useCourseList, useUnitOptions } from "../ui61";
import { QA } from "./QaReviews";

type Kind = "units" | "assessments" | "courses";
const KIND_LABEL: Record<Kind, string> = {
  units: "Units",
  assessments: "Assessments",
  courses: "Courses",
};
const REQ: Record<Kind, string> = {
  units: "curriculum",
  assessments: "assessment",
  courses: "course",
};
const LIST: Record<Kind, string> = {
  units: "units/change-requests",
  assessments: "assessments/change-requests",
  courses: "courses/revision-requests",
};
const STEP_ROLES = [
  { id: "", label: "—" },
  { id: "QA_OFFICER", label: "Quality assurance officer" },
  { id: "DEPARTMENT_HEAD", label: "Head of department" },
  { id: "PROGRAMME_COORDINATOR", label: "Programme coordinator" },
  { id: "PRINCIPAL", label: "Principal" },
];

function Request({ kind, onDone }: { kind: Kind; onDone: () => void }) {
  const units = useUnitOptions();
  const assess = useAssessmentOptions();
  const courses = useCourseList();
  const [subject, setSubject] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [changes, setChanges] = useState<Record<string, string>[]>([{ field: "", value: "" }]);
  const [steps, setSteps] = useState<string[]>(["", "", ""]);
  const act = useAction(onDone);
  const opts =
    kind === "units" ? units.options : kind === "assessments" ? assess.options : courses.options;
  const path =
    kind === "units"
      ? `units/${subject}/change-requests`
      : kind === "assessments"
        ? `assessments/${subject}/change-requests`
        : `courses/${subject}/revision-requests`;
  const good = changes.filter((c) => c.field.trim() && c.value.trim());
  const proposal = Object.fromEntries(good.map((c) => [c.field.trim(), c.value.trim()]));
  const chain = steps.filter(Boolean);
  const problem = !subject
    ? "Choose what the change is for."
    : title.trim().length < 3
      ? "Give the request a title."
      : summary.trim().length < 10
        ? "Explain the change and why (at least 10 characters)."
        : !good.length
          ? "List at least one thing that will change."
          : new Set(chain).size !== chain.length
            ? "Each approver can appear once."
            : "";
  return (
    <FormCard
      title="Propose a change"
      note="Nothing changes until the approvers agree and someone applies it."
      submit="Send for approval"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        if (
          await act.run(
            `${QA}/${path}`,
            "POST",
            {
              title: title.trim(),
              summary: summary.trim(),
              proposal,
              ...(chain.length ? { steps: chain } : {}),
            },
            "Sent for approval.",
          )
        ) {
          setTitle("");
          setSummary("");
          setChanges([{ field: "", value: "" }]);
        }
      }}
    >
      <Choose1
        label={kind === "units" ? "Unit" : kind === "assessments" ? "Assessment" : "Course"}
        value={subject}
        onChange={setSubject}
        options={opts}
        wide
      />
      <Field label="Title" value={title} onChange={setTitle} max={120} />
      <Field
        label="What is changing and why"
        area
        rows={3}
        value={summary}
        onChange={setSummary}
        max={2000}
      />
      <RowGrid
        label="What will change"
        hint="One row for each thing: the name of what changes, and what it will become."
        rows={changes}
        onChange={setChanges}
        blank={{ field: "", value: "" }}
        max={20}
        addLabel="Add a row"
        columns={[
          { key: "field", head: "What changes", placeholder: "e.g. Pass mark" },
          { key: "value", head: "New value", placeholder: "e.g. 60" },
        ]}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Select
            key={i}
            label={`Approver ${i + 1} (optional)`}
            value={steps[i] ?? ""}
            onChange={(v) => setSteps(steps.map((s, k) => (k === i ? v : s)))}
            options={STEP_ROLES}
          />
        ))}
      </div>
      <p className="text-xs text-ink/60">
        Leave approvers empty to use the usual chain for this kind of change.
      </p>
      {problem && <p className="text-xs text-red-700">{problem}</p>}
    </FormCard>
  );
}

function Decide({ kind, r, onDone }: { kind: Kind; r: Rec; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(onDone);
  const base = `${QA}/${LIST[kind]}/${idOf(r)}`;
  return (
    <div className="space-y-2 border-t border-line pt-2">
      <Field label="Your note" area rows={2} value={note} onChange={setNote} max={1000} />
      <div className="flex flex-wrap gap-2">
        <Go
          busy={act.busy}
          onClick={() =>
            act.run(
              `${base}/decide`,
              "POST",
              { outcome: "approved", note: note.trim() || null },
              "Approved.",
            )
          }
        >
          Approve
        </Go>
        <Go
          danger
          busy={act.busy}
          disabled={note.trim().length < 5}
          onClick={() =>
            act.run(
              `${base}/decide`,
              "POST",
              { outcome: "rejected", note: note.trim() },
              "Rejected.",
            )
          }
        >
          Reject
        </Go>
      </div>
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
    </div>
  );
}

function Requests({ kind }: { kind: Kind }) {
  const [status, setStatus] = useState("");
  const q = useGet<unknown>(`${QA}/${LIST[kind]}${status ? `?status=${status}` : ""}`, [
    kind,
    status,
  ]);
  const [open, setOpen] = useState("");
  const act = useAction(() => {
    q.reload();
    setOpen("");
  });
  const rows = rowsIn(q.data, "requests", "items");
  return (
    <div className="space-y-4">
      <Panel title={`${KIND_LABEL[kind]}: change requests`}>
        <Select
          label="Show"
          value={status}
          onChange={setStatus}
          options={[
            { id: "", label: "All requests" },
            { id: "pending", label: "Waiting for a decision" },
            { id: "approved", label: "Approved, not yet applied" },
            { id: "applied", label: "Applied" },
            { id: "rejected", label: "Rejected" },
          ]}
        />
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No change requests."
              title={(r) => str(r.title)}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "About", v: tx(r, "subjectTitle", "subject") },
                { k: "Asked", v: stampOf(r.createdAt) },
                { k: "Why", v: clip(str(r.summary), 160) },
                { k: "Next approver", v: words(tx(r, "currentStep", "awaiting")) },
              ]}
              body={(r) => (
                <>
                  {Object.keys(rec(r.proposal)).length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-sm">
                      {Object.entries(rec(r.proposal)).map(([k, v]) => (
                        <li key={k}>
                          {words(k)}: <strong>{String(v)}</strong>
                        </li>
                      ))}
                    </ul>
                  )}
                  {open === idOf(r) && (
                    <Decide
                      kind={kind}
                      r={r}
                      onDone={() => {
                        q.reload();
                        setOpen("");
                      }}
                    />
                  )}
                </>
              )}
              actions={(r) => {
                const s = str(r.status);
                return (
                  <>
                    {s === "pending" && (
                      <button
                        type="button"
                        className="text-sm text-navy underline"
                        onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                      >
                        Decide
                      </button>
                    )}
                    {s === "approved" && (
                      <Go
                        busy={act.busy}
                        onClick={() =>
                          act.run(
                            `${QA}/${LIST[kind]}/${idOf(r)}/apply`,
                            "POST",
                            undefined,
                            "The change was applied.",
                          )
                        }
                      >
                        Apply it
                      </Go>
                    )}
                    {(s === "pending" || s === "approved") && (
                      <TwoStep
                        danger
                        label="Cancel the request"
                        sure="Yes, cancel"
                        onYes={() =>
                          act.run(
                            `${QA}/${LIST[kind]}/${idOf(r)}/cancel`,
                            "POST",
                            undefined,
                            "Request cancelled.",
                          )
                        }
                      />
                    )}
                  </>
                );
              }}
            />
          )}
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Panel>
      <Request kind={kind} onDone={q.reload} />
    </div>
  );
}

function Requirement({ kind }: { kind: Kind }) {
  const [on, setOn] = useState(true);
  const act = useAction();
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border border-line p-3">
      <Toggle
        label={`Changes to ${KIND_LABEL[kind].toLowerCase()} need approval`}
        on={on}
        onChange={setOn}
        hint="Only quality and office staff can change this rule."
      />
      <Go
        quiet
        busy={act.busy}
        onClick={() =>
          act.run(
            `${QA}/change-approval/${REQ[kind]}/requirement`,
            "PUT",
            { required: on },
            "Rule saved.",
          )
        }
      >
        Save the rule
      </Go>
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
    </div>
  );
}

export default function QaChanges({ manage }: { manage: boolean }) {
  const [kind, setKind] = useState<Kind>("courses");
  const waiting = useGet<unknown>(`${QA}/change-approval/waiting`);
  const rows = rowsIn(waiting.data, "requests", "items");
  return (
    <div className="space-y-5">
      <Aside>
        A change request records who wanted what, why, and who agreed. Use it for anything that
        affects learners who are already enrolled: a new pass mark, a replaced assessment, a
        rewritten unit.
      </Aside>
      <Loaded q={waiting}>
        {() =>
          rows.length ? (
            <Banner
              tone="warn"
              title={`${rows.length} change${rows.length === 1 ? " is" : "s are"} waiting for you`}
            >
              {rows
                .slice(0, 5)
                .map((r) => clip(tx(r, "title"), 60))
                .join(" · ")}
            </Banner>
          ) : (
            <Banner tone="ok">No changes are waiting for your decision.</Banner>
          )
        }
      </Loaded>
      <Tabs
        tabs={(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({ id: k, label: KIND_LABEL[k] }))}
        value={kind}
        onChange={(k) => setKind(k as Kind)}
        label="Kind of change"
      />
      {manage && <Requirement kind={kind} />}
      <Requests kind={kind} />
    </div>
  );
}
