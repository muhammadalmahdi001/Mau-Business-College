// A64 VBL — what happens to Lab work once it arrives: trainers approve results, everyone can follow activity, and learners see their own progress.
// Real routes (under /integration/v1): GET /lab-results, POST /lab-results/:id/approve, POST /lab-results/:id/reject, POST /lab-results/:id/reverse,
// GET /activity, GET /units/:unitId/lab-report, GET|POST /units/:unitId/lab-task, GET /lab-catalogue, GET /my-units,
// GET /me/lab-results, GET /me/lab-activity, GET /me/lab-progress, GET /my-lab-tasks.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Meter, StatusPill, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable } from "../ui61";
import { ResultView, Section, Stat, Stats } from "../ui62";
import { UnitPick, useMyUnits } from "./vblShared";
import { V } from "./vblRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const who = (r: Rec) =>
  str(r.studentName ?? rec(r.student).fullName ?? r.fullName ?? rec(r.student).name, "A learner");
const unitName = (r: Rec) =>
  str(r.unitTitle ?? rec(r.unit).title ?? r.unitCode ?? rec(r.unit).code);

type Stage = "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "REVERSED";

export function ApprovalsPanel({ canReverse }: { canReverse: boolean }) {
  const [stage, setStage] = useState<Stage>("PENDING_APPROVAL");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${V.getLabResults}?status=${stage}`, [stage, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [mode, setMode] = useState<"approve" | "reject" | "reverse">("approve");
  const [note, setNote] = useState("");
  const rows = rowsOf(q.data, "items", "results");
  const needReason = mode === "reverse";
  const problem =
    needReason && !note.trim() ? "A reason is required to reverse an approved result." : "";

  async function decide(id: string) {
    const path =
      mode === "approve"
        ? V.postLabResultsApprove(id)
        : mode === "reject"
          ? V.postLabResultsReject(id)
          : V.postLabResultsReverse(id);
    const body =
      mode === "reverse" ? { reason: note.trim() } : note.trim() ? { note: note.trim() } : {};
    const ok = await act.run(
      path,
      "POST",
      body,
      mode === "approve"
        ? "Approved. The mark goes to the gradebook."
        : mode === "reject"
          ? "Rejected. The learner is told."
          : "Reversed. The mark was taken back.",
    );
    if (ok) {
      setOpen("");
      setNote("");
    }
  }

  return (
    <div className="space-y-4">
      <Banner>
        When a learner finishes a task in the Lab, the result arrives here. Look at what they did,
        then approve it (the mark and outcome are recorded) or reject it (nothing is recorded). An
        approved result can be reversed later, with a reason.
      </Banner>
      <Segmented<Stage>
        name="lab-stage"
        value={stage}
        onChange={setStage}
        options={[
          { id: "PENDING_APPROVAL", label: "Waiting" },
          { id: "APPROVED", label: "Approved" },
          { id: "REJECTED", label: "Rejected" },
          { id: "REVERSED", label: "Reversed" },
        ]}
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No results in this list.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => {
                const id = str(r.id);
                const isOpen = open === id;
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">{who(r)}</p>
                        <p className="text-xs text-ink/60">
                          {[
                            unitName(r),
                            str(r.activityType ?? r.activity),
                            stamp(str(r.completedAt ?? r.createdAt)),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <StatusPill status={str(r.status)} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-4 text-sm">
                      {r.score !== undefined && r.score !== null && (
                        <span>
                          Score: <strong>{num(r.score)}</strong>
                        </span>
                      )}
                      {str(r.outcome ?? r.result ?? r.verdict) && (
                        <span>
                          Result:{" "}
                          <strong>
                            {str(r.outcome ?? r.result ?? r.verdict)
                              .replace(/_/g, " ")
                              .toLowerCase()}
                          </strong>
                        </span>
                      )}
                      {str(r.competencyCode ?? r.labCompetencyCode) && (
                        <span>Competency: {str(r.competencyCode ?? r.labCompetencyCode)}</span>
                      )}
                    </div>
                    {str(r.decisionNote ?? r.note) && (
                      <p className="mt-1 text-xs text-ink/70">
                        Note: {str(r.decisionNote ?? r.note)}
                      </p>
                    )}
                    {stage === "PENDING_APPROVAL" && !isOpen && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Go
                          onClick={() => {
                            setOpen(id);
                            setMode("approve");
                            setNote("");
                          }}
                        >
                          Approve
                        </Go>
                        <Go
                          quiet
                          onClick={() => {
                            setOpen(id);
                            setMode("reject");
                            setNote("");
                          }}
                        >
                          Reject
                        </Go>
                      </div>
                    )}
                    {stage === "APPROVED" && canReverse && !isOpen && (
                      <div className="mt-2">
                        <Go
                          quiet
                          danger
                          onClick={() => {
                            setOpen(id);
                            setMode("reverse");
                            setNote("");
                          }}
                        >
                          Reverse this approval
                        </Go>
                      </div>
                    )}
                    {isOpen && (
                      <div className="mt-3 space-y-2 border-t border-line pt-3">
                        <Field
                          label={
                            needReason
                              ? "Why is it being reversed? (required)"
                              : "Note to the learner (optional)"
                          }
                          value={note}
                          onChange={setNote}
                          area
                          rows={2}
                        />
                        {problem && (
                          <p className="text-xs text-ink/60">Confirm is off because: {problem}</p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Go
                            danger={mode !== "approve"}
                            busy={act.busy}
                            disabled={!!problem}
                            onClick={() => void decide(id)}
                          >
                            {mode === "approve"
                              ? "Confirm approval"
                              : mode === "reject"
                                ? "Confirm rejection"
                                : "Confirm reversal"}
                          </Go>
                          <Go quiet onClick={() => setOpen("")}>
                            Cancel
                          </Go>
                        </div>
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
    </div>
  );
}

export function ActivityPanel() {
  const units = useMyUnits();
  const [unitId, setUnitId] = useState("");
  const [type, setType] = useState("");
  const [take, setTake] = useState("50");
  const catalogue = useGet<unknown>(V.getLabCatalogue);
  const qs = new URLSearchParams();
  if (unitId) qs.set("unitId", unitId);
  if (type) qs.set("activityType", type);
  qs.set("take", take);
  const q = useGet<unknown>(`${V.getActivity}?${qs.toString()}`, [unitId, type, take]);
  const kinds = rowsOf(catalogue.data, "items", "types", "catalogue");
  const rows = rowsOf(q.data, "items", "activity", "rows");
  return (
    <div className="space-y-4">
      <Banner>
        The latest things learners did in the Lab, newest first. Narrow it to one unit or one kind
        of activity.
      </Banner>
      <div className="grid gap-3 sm:grid-cols-3">
        <UnitPick
          units={units.units}
          busy={units.busy}
          err={units.err}
          value={unitId}
          onChange={setUnitId}
          label="Unit"
        />
        <Select
          label="Kind of activity"
          value={type}
          onChange={setType}
          none="All kinds"
          options={kinds.map((k) => ({
            id: str(k.activityType ?? k.type ?? k.name),
            label: `${str(k.activityType ?? k.type ?? k.name).replace(/_/g, " ")}${k.count !== undefined ? ` (${num(k.count)})` : ""}`,
          }))}
        />
        <Select
          label="How many"
          value={take}
          onChange={setTake}
          options={[
            { id: "25", label: "25" },
            { id: "50", label: "50" },
            { id: "100", label: "100" },
            { id: "250", label: "250" },
          ]}
        />
      </div>
      <Loaded q={q}>
        {() => (
          <AutoTable
            caption="Lab activity"
            rows={rows.map((r) => ({
              When: stamp(str(r.occurredAt ?? r.createdAt)),
              Learner: who(r),
              Activity: str(r.activityType).replace(/_/g, " "),
              Detail: str(r.summary ?? r.title ?? r.detail).slice(0, 100),
            }))}
            empty="No activity matches."
            max={6}
          />
        )}
      </Loaded>
    </div>
  );
}

export function UnitReportPanel() {
  const units = useMyUnits();
  const [unitId, setUnitId] = useState("");
  const q = useGet<unknown>(unitId ? V.getUnitsLabReport(unitId) : null, [unitId]);
  const r = rec(q.data);
  const students = rowsOf(r.students ?? r.rows ?? r.cohort, "students", "rows");
  return (
    <div className="space-y-4">
      <Banner>
        How a whole class is doing in the Lab: who has started, who has finished, and who has not
        touched it.
      </Banner>
      <UnitPick
        units={units.units}
        busy={units.busy}
        err={units.err}
        value={unitId}
        onChange={setUnitId}
      />
      {unitId && (
        <Loaded q={q}>
          {() => (
            <div className="space-y-3">
              <Stats>
                <Stat label="Learners" value={num(r.total ?? r.learners ?? students.length)} />
                <Stat label="Finished" value={num(r.completed ?? r.finished)} tone="ok" />
                <Stat label="Started" value={num(r.started ?? r.inProgress)} />
                <Stat
                  label="Not started"
                  value={num(r.notStarted)}
                  tone={num(r.notStarted) ? "warn" : "ok"}
                />
              </Stats>
              {students.length ? (
                <AutoTable
                  caption="Class progress"
                  rows={students.map((s) => ({
                    Learner: who(s),
                    Progress:
                      s.percent !== undefined ? `${Math.round(num(s.percent))}%` : str(s.status),
                    Attempts: num(s.attempts),
                    "Last in the Lab": stamp(str(s.lastActivityAt)),
                  }))}
                />
              ) : (
                <ResultView data={q.data} caption="Unit report" />
              )}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function LabTaskPanel() {
  const units = useMyUnits();
  const [unitId, setUnitId] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(unitId ? V.getUnitsLabTask(unitId) : null, [unitId, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [pick, setPick] = useState("");
  const o = rec(q.data);
  const options = rowsOf(o.assessments ?? o.options ?? q.data, "assessments", "options");
  const current = str(o.assessmentId ?? rec(o.current).id ?? rec(o.labTask).assessmentId);
  return (
    <div className="space-y-4">
      <Banner>
        Choose which of your assessments is the Lab task for a unit. Learners then see it in “My Lab
        tasks” with a button that opens the Lab.
      </Banner>
      <UnitPick
        units={units.units}
        busy={units.busy}
        err={units.err}
        value={unitId}
        onChange={(v) => {
          setUnitId(v);
          setPick("");
        }}
      />
      {unitId && (
        <Loaded q={q}>
          {() => (
            <FormCard
              title="The Lab task for this unit"
              submit="Make this the Lab task"
              busy={act.busy}
              msg={act.msg}
              err={act.err}
              disabled={!pick || pick === current}
              onSubmit={() =>
                act.run(V.postUnitsLabTask(unitId), "POST", { assessmentId: pick }, "Lab task set.")
              }
            >
              {current && (
                <p className="text-sm">
                  Now:{" "}
                  <strong>
                    {options.find((a) => str(a.id) === current)?.title
                      ? str(options.find((a) => str(a.id) === current)?.title)
                      : "an assessment is set"}
                  </strong>
                </p>
              )}
              {!pick && <p className="text-xs text-ink/60">Choose an assessment to change it.</p>}
              <Select
                label="Assessment"
                value={pick}
                onChange={setPick}
                options={options.map((a) => ({
                  id: str(a.id),
                  label: `${str(a.title)}${str(a.id) === current ? " (current)" : ""}`,
                }))}
                none="Choose an assessment…"
              />
            </FormCard>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function CataloguePanel() {
  const q = useGet<unknown>(V.getLabCatalogue);
  const rows = rowsOf(q.data, "items", "types", "catalogue");
  return (
    <div className="space-y-4">
      <Banner>
        The kinds of activity learners have done in the Lab so far, and how many of each.
      </Banner>
      <Loaded q={q}>
        {() => (
          <AutoTable
            caption="Activity types in use"
            rows={rows}
            empty="No Lab activity has arrived yet."
          />
        )}
      </Loaded>
    </div>
  );
}

/* ---------- learner screens ---------- */

export function MyLabProgress() {
  const prog = useGet<unknown>(V.getMeLabProgress);
  const res = useGet<unknown>(V.getMeLabResults);
  const act = useGet<unknown>(V.getMeLabActivity);
  const p = rec(prog.data);
  const units = rowsOf(p.units ?? p.courses ?? prog.data, "units", "courses");
  const results = rowsOf(res.data, "items", "results");
  const activity = rowsOf(act.data, "items", "activity");
  return (
    <div className="space-y-4">
      <Loaded q={prog}>
        {() => (
          <div className="space-y-3">
            <Stats>
              <Stat
                label="Overall"
                value={p.percent !== undefined ? `${Math.round(num(p.percent))}%` : "—"}
              />
              <Stat label="Tasks finished" value={num(p.completed ?? p.finished)} tone="ok" />
              <Stat label="Tasks started" value={num(p.started)} />
            </Stats>
            {units.map((u, i) => (
              <Panel key={i} title={str(u.unitTitle ?? u.title ?? u.name, "Unit")}>
                <Meter
                  value={num(u.percent)}
                  max={100}
                  label={`${Math.round(num(u.percent))}% of the Lab work done`}
                />
              </Panel>
            ))}
          </div>
        )}
      </Loaded>
      <Section title="My results">
        <Loaded q={res}>
          {() =>
            results.length === 0 ? (
              <Empty>No Lab results yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {results.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">
                        {unitName(r) || str(r.activityType, "Lab task")}
                      </span>
                      <span className="block text-xs text-ink/60">
                        {stamp(str(r.completedAt ?? r.createdAt))}
                        {r.score !== undefined && r.score !== null
                          ? ` · score ${num(r.score)}`
                          : ""}
                      </span>
                    </span>
                    <StatusPill status={str(r.status)} />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="What I did in the Lab">
        <Loaded q={act}>
          {() => (
            <AutoTable
              caption="My Lab activity"
              rows={activity.map((a) => ({
                When: stamp(str(a.occurredAt ?? a.createdAt)),
                Activity: str(a.activityType).replace(/_/g, " "),
                Detail: str(a.summary ?? a.title).slice(0, 100),
              }))}
              empty="Nothing yet."
              max={5}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function MyLabTasks() {
  const q = useGet<unknown>(V.getMyLabTasks);
  const rows = rowsOf(q.data, "items", "tasks");
  return (
    <div className="space-y-4">
      <Banner>
        These are the tasks your trainers have set in the Virtual Business Lab. Open the task from
        its unit page to sign in to the Lab without a separate password.
      </Banner>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No Lab tasks are set for you.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((t, i) => (
                <li
                  key={str(t.assessmentId ?? t.id) || i}
                  className="rounded border border-line bg-white p-3 text-sm"
                >
                  <p className="font-medium">{str(t.title ?? t.assessmentTitle)}</p>
                  <p className="text-xs text-ink/60">
                    {str(t.unitTitle ?? rec(t.unit).title)}
                    {str(t.dueAt) && ` · due ${stamp(str(t.dueAt))}`}
                  </p>
                  {bool(t.completed) && <StatusPill status="completed" />}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Tally items={[{ k: "Tasks", v: rows.length }]} />
    </div>
  );
}
