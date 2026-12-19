// A57 — the learning-path desk, used by trainers (assign paths, see who is stuck, hand-off referrals) and by programme leads (step rules, analytics, revisions).
// Real routes: GET /curriculum/programmes, GET /learning-paths/programme/:id; under /registry-path42: GET /paths/:id/analytics|export|revisions|revisions/compare|revisions/impact,
// PUT /steps/:id/optional|prerequisites, PUT /paths/:id/steps/:stepId/release|completion-rule|score-gate|competency-gate, PUT /paths/:id/remedial|enrichment|certificate,
// GET /paths/:id/remedial/candidates, PUT /courses/:id/sequential, POST /paths/:id/assign/:studentId, POST /assignments/:id/withdraw, GET /students/:id/assignments,
// GET /referrals, POST /referrals/scan, POST /referrals/:id/handle, POST /paths/:id/revisions. Learners for assignment come from GET /trainer-self/roster/:courseId.
// The server decides who may do what; a refusal is shown as a plain message next to the action.
import { useEffect, useMemo, useState } from "react";
import PortalShell, { type PortalLink } from "./PortalShell";
import { PortalSection } from "./Primitives";
import { EmptyState } from "./StateViews";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "./ui51";
import {
  Card,
  CourseSelect,
  Field,
  Figure,
  FigureRow,
  Meter,
  SearchBox,
  StatusPill,
  SubHead,
  TwoStep,
  dateIso,
  dayOnly,
  plural,
  stamp,
  useCall,
  useFilter,
  useTrainerCourseOptions,
} from "./ui56";
import { Pick, type Opt } from "./ui52";
import {
  Banner,
  Cols,
  ColumnChart,
  DataTable,
  Empty,
  Hint,
  NumberField,
  PageHeader,
  Toggle,
  ToneBadge,
  asArr,
  bool,
  clip,
  downloadFrom,
  first,
  label,
  num,
  rec,
  saveCsv,
  str,
  usePersisted,
  type Rec,
} from "./ui57";
import { useCurrentUserName } from "../../lib/api";

const B = "/registry-path42";
type Programme = { id: string; name?: string; title?: string; code?: string };
type PStep = {
  id: string;
  unitId: string;
  order: number;
  isOptional?: boolean;
  unit?: { id: string; code?: string; title: string; semester?: number };
};
type LPath = {
  id: string;
  title: string;
  description?: string | null;
  isPublished?: boolean;
  steps: PStep[];
};
type Roster = {
  studentId?: string;
  id?: string;
  name?: string;
  fullName?: string;
  admissionNo?: string;
};

type Props = { portal: "trainer" | "admin"; links: PortalLink[]; roleName: string };

const TABS_ALL = [
  { id: "paths", label: "Paths" },
  { id: "analytics", label: "How learners are doing" },
  { id: "assign", label: "Assign to learners" },
  { id: "rules", label: "Step rules" },
  { id: "adapt", label: "Remedial and enrichment" },
  { id: "revisions", label: "Revisions" },
  { id: "referrals", label: "Support referrals" },
];
const stepName = (s: PStep) => s.unit?.title ?? `Step ${s.order}`;
const stepOpts = (p: LPath | null): Opt[] =>
  (p?.steps ?? []).map((s) => ({ id: s.id, label: `${s.order}. ${stepName(s)}` }));
const unitOpts = (p: LPath | null): Opt[] =>
  (p?.steps ?? []).map((s) => ({ id: s.unitId, label: `${s.order}. ${stepName(s)}` }));

/* ---------- paths overview ---------- */
function PathsTab({
  paths,
  picked,
  onPick,
}: {
  paths: LPath[];
  picked: string;
  onPick: (id: string) => void;
}) {
  if (!paths.length)
    return (
      <Empty>
        No learning paths for this programme yet. Programme leads build them under Learning Paths.
      </Empty>
    );
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {paths.map((p) => (
        <li
          key={p.id}
          className={`border p-3 ${p.id === picked ? "border-navy bg-navy/5" : "border-line bg-white"}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="font-medium">{p.title}</p>
            <ToneBadge
              text={p.isPublished ? "published" : "draft"}
              tone={p.isPublished ? "ok" : "warn"}
            />
          </div>
          {p.description && <p className="mt-1 text-sm text-ink/70">{clip(p.description, 120)}</p>}
          <p className="mt-2 text-xs text-ink/60">
            {plural(p.steps.length, "step")} · {p.steps.filter((s) => s.isOptional).length} optional
          </p>
          <ol className="mt-2 space-y-0.5 text-sm">
            {p.steps.slice(0, 6).map((s) => (
              <li key={s.id} className="truncate">
                {s.order}. {stepName(s)}
                {s.isOptional ? " (optional)" : ""}
              </li>
            ))}
            {p.steps.length > 6 && (
              <li className="text-xs text-ink/60">and {p.steps.length - 6} more</li>
            )}
          </ol>
          <button
            type="button"
            className="btn-secondary mt-3"
            aria-pressed={p.id === picked}
            onClick={() => onPick(p.id)}
          >
            {p.id === picked ? "Selected" : "Work with this path"}
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ---------- analytics ---------- */
function AnalyticsTab({ path }: { path: LPath }) {
  const q = useGet<Rec>(`${B}/paths/${path.id}/analytics`);
  const names = new Map(path.steps.map((s) => [s.id, stepName(s)]));
  const dl = useCall();
  return (
    <Loaded q={q}>
      {(d) => {
        const steps = asArr<Rec>(d, "steps");
        const worst = [...steps].sort(
          (a, b) => num(b.dropOffFromPrevious) - num(a.dropOffFromPrevious),
        )[0];
        return (
          <div className="space-y-4">
            <FigureRow>
              <Figure label="Learners on this path" value={num(d.learners)} />
              <Figure
                label="Finished"
                value={`${num(d.completionPct)}%`}
                tone={num(d.completionPct) >= 60 ? "ok" : "warn"}
              />
              <Figure
                label="Stalled"
                value={num(d.stalled)}
                tone={num(d.stalled) ? "warn" : "ok"}
                hint="No progress for a while"
              />
              <Figure
                label="Biggest drop-off"
                value={
                  worst && num(worst.dropOffFromPrevious) > 0
                    ? `−${num(worst.dropOffFromPrevious)}`
                    : "—"
                }
                hint={worst ? names.get(str(worst.stepId)) : undefined}
              />
            </FigureRow>
            <Card title="How many learners finished each step">
              <ColumnChart
                label="Learners who completed each step"
                items={steps.map((s, i) => ({ label: `${i + 1}`, value: num(s.completed) }))}
              />
              <Hint>
                Step numbers match the path order. A tall drop between two bars is where learners
                get stuck.
              </Hint>
            </Card>
            <DataTable
              caption="Completion by step"
              rows={steps}
              rowKey={(r, i) => str(r.stepId, String(i))}
              columns={[
                {
                  key: "o",
                  head: "#",
                  cell: (r) => num(r.order),
                  sort: (r) => num(r.order),
                  align: "right",
                },
                { key: "u", head: "Step", cell: (r) => names.get(str(r.stepId)) ?? str(r.unitId) },
                {
                  key: "m",
                  head: "Type",
                  cell: (r) => (bool(r.mandatory) ? "Required" : "Optional"),
                },
                {
                  key: "c",
                  head: "Finished",
                  cell: (r) => (
                    <div className="flex min-w-[9rem] items-center gap-2">
                      <Meter
                        value={num(r.completionPct)}
                        label={`${names.get(str(r.stepId))} ${num(r.completionPct)}%`}
                      />
                      <span className="w-12 text-right tabular-nums">{num(r.completionPct)}%</span>
                    </div>
                  ),
                  sort: (r) => num(r.completionPct),
                },
                {
                  key: "d",
                  head: "Lost since previous",
                  cell: (r) =>
                    num(r.dropOffFromPrevious) ? (
                      <ToneBadge text={`−${num(r.dropOffFromPrevious)}`} tone="warn" />
                    ) : (
                      "—"
                    ),
                  sort: (r) => num(r.dropOffFromPrevious),
                  align: "right",
                },
              ]}
            />
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  saveCsv(
                    `path-${path.title.replace(/\W+/g, "-").toLowerCase()}.csv`,
                    ["Step", "Required", "Finished", "Finished %", "Lost since previous"],
                    steps.map((s) => [
                      names.get(str(s.stepId)) ?? "",
                      bool(s.mandatory) ? "Yes" : "No",
                      num(s.completed),
                      num(s.completionPct),
                      num(s.dropOffFromPrevious),
                    ]),
                  )
                }
              >
                Download CSV
              </button>
              <button
                type="button"
                className="btn-secondary disabled:opacity-50"
                disabled={dl.busy}
                onClick={() => void downloadFrom(`${B}/paths/${path.id}/export`, "path-analytics")}
              >
                Download the formal report
              </button>
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- assign ---------- */
function AssignTab({ path }: { path: LPath }) {
  const courses = useTrainerCourseOptions();
  const [courseId, setCourseId] = useState("");
  const roster = useGet<Roster[]>(courseId ? `/trainer-self/roster/${courseId}` : null);
  const f = useFilter(
    roster.data ?? [],
    (r) => `${r.name ?? r.fullName ?? ""} ${r.admissionNo ?? ""}`,
  );
  const [chosen, setChosen] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [due, setDue] = useState("");
  const [source, setSource] = useState("trainer");
  const [done, setDone] = useState<{ ok: number; failed: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState("");
  const theirs = useGet<Rec[]>(viewing ? `${B}/students/${viewing}/assignments` : null);
  const withdraw = useAction(() => theirs.reload());
  const call = useCall();
  const idOf = (r: Roster) => r.studentId ?? r.id ?? "";
  const nameOf = (r: Roster) => r.name ?? r.fullName ?? "Learner";
  async function assign() {
    setBusy(true);
    setDone(null);
    let ok = 0;
    const failed: string[] = [];
    for (const id of chosen) {
      const r = await call.call(`${B}/paths/${path.id}/assign/${id}`, "POST", {
        source,
        reason: reason.trim() || undefined,
        dueAt: due ? dateIso(due) : undefined,
      });
      const nm = nameOf((roster.data ?? []).find((x) => idOf(x) === id) ?? {});
      if (r) ok++;
      else failed.push(nm);
    }
    setDone({ ok, failed });
    setChosen([]);
    setBusy(false);
  }
  return (
    <div className="space-y-4">
      <Cols>
        <Card title={`Assign “${path.title}”`}>
          <div className="space-y-3">
            <CourseSelect
              options={courses.options}
              value={courseId}
              onChange={(v) => {
                setCourseId(v);
                setChosen([]);
              }}
              label="Learners from course"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Pick
                label="Why"
                value={source}
                onChange={setSource}
                options={[
                  { id: "trainer", label: "My choice" },
                  { id: "remedial", label: "Extra help" },
                  { id: "enrichment", label: "Extension" },
                  { id: "support", label: "Support plan" },
                ]}
              />
              <Field label="Due date" type="date" value={due} onChange={setDue} />
            </div>
            <Field
              label="Note to the learners"
              value={reason}
              onChange={setReason}
              max={300}
              area
              rows={2}
              hint="They see this on their path coach."
            />
            <button
              type="button"
              className="btn-primary disabled:opacity-50"
              disabled={busy || chosen.length === 0}
              onClick={assign}
            >
              {busy ? "Assigning…" : `Assign to ${plural(chosen.length, "learner")}`}
            </button>
            {done && (
              <Banner
                tone={done.failed.length ? "warn" : "ok"}
                title={`Assigned to ${plural(done.ok, "learner")}`}
              >
                {done.failed.length > 0 &&
                  `Could not assign: ${done.failed.join(", ")}. ${call.err}`}
              </Banner>
            )}
          </div>
        </Card>
        <Card
          title="Choose learners"
          action={
            chosen.length ? (
              <button type="button" className="text-xs underline" onClick={() => setChosen([])}>
                Clear
              </button>
            ) : undefined
          }
        >
          {!courseId ? (
            <Hint>Choose a course first.</Hint>
          ) : (
            <Loaded q={roster}>
              {() => (
                <div className="space-y-2">
                  <SearchBox
                    value={f.query}
                    onChange={f.setQuery}
                    label="Find a learner"
                    placeholder="Find a learner"
                  />
                  <ul className="max-h-72 divide-y divide-line overflow-y-auto border border-line text-sm">
                    {f.shown.map((r) => (
                      <li
                        key={idOf(r)}
                        className="flex items-center justify-between gap-2 px-2 py-1.5"
                      >
                        <label className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={chosen.includes(idOf(r))}
                            onChange={(e) =>
                              setChosen(
                                e.target.checked
                                  ? [...chosen, idOf(r)]
                                  : chosen.filter((x) => x !== idOf(r)),
                              )
                            }
                          />
                          <span className="truncate">{nameOf(r)}</span>
                        </label>
                        <button
                          type="button"
                          className="shrink-0 text-xs text-navy underline"
                          onClick={() => setViewing(idOf(r))}
                        >
                          Their paths
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="text-sm text-navy underline"
                    onClick={() => setChosen(f.shown.map(idOf))}
                  >
                    Select everyone shown
                  </button>
                </div>
              )}
            </Loaded>
          )}
        </Card>
      </Cols>
      {viewing && (
        <Card
          title="Paths assigned to this learner"
          action={
            <button type="button" className="text-xs underline" onClick={() => setViewing("")}>
              Close
            </button>
          }
        >
          <Loaded q={theirs}>
            {() => {
              const rows = theirs.data ?? [];
              return rows.length === 0 ? (
                <Hint>No paths assigned.</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {rows.map((r) => (
                    <li
                      key={str(r.id)}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <span>
                        {first(r.title, r.pathTitle, "Learning path")}{" "}
                        <span className="text-xs text-ink/60">
                          · {label(first(r.source))} · due {dayOnly(first(r.dueAt) || null)}
                        </span>
                      </span>
                      <span className="flex items-center gap-3">
                        <StatusPill status={first(r.status, "active")} />
                        {first(r.status, "active") === "active" && (
                          <TwoStep
                            label="Withdraw"
                            sure="Yes, withdraw"
                            danger
                            onYes={() =>
                              withdraw.run(
                                `${B}/assignments/${str(r.id)}/withdraw`,
                                "POST",
                                {},
                                "Withdrawn.",
                              )
                            }
                          />
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              );
            }}
          </Loaded>
          <Notice msg={withdraw.msg} err={withdraw.err} />
        </Card>
      )}
    </div>
  );
}

/* ---------- step rules ---------- */
function StepRules({
  path,
  step,
  others,
  onSaved,
}: {
  path: LPath;
  step: PStep;
  others: PStep[];
  onSaved: () => void;
}) {
  const act = useAction(onSaved);
  const [optional, setOptional] = useState(!!step.isOptional);
  const [prereq, setPrereq] = useState<string[]>([]);
  const [minScore, setMinScore] = useState("");
  const [scoreUnit, setScoreUnit] = useState("");
  const [mode, setMode] = useState("free");
  const [releaseAt, setReleaseAt] = useState("");
  const [afterStep, setAfterStep] = useState("");
  const [afterDays, setAfterDays] = useState("");
  const [attendance, setAttendance] = useState("");
  const earlier = others.filter((o) => o.order < step.order);
  const U = unitOpts({ ...path, steps: earlier });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <Toggle
          label="Optional step"
          on={optional}
          onChange={(v) => {
            setOptional(v);
            void act.run(
              `${B}/steps/${step.id}/optional`,
              "PUT",
              { optional: v },
              v ? "Now optional." : "Now required.",
            );
          }}
          hint="Optional steps never block the path certificate."
        />
        <fieldset>
          <legend className="text-sm font-medium">Must finish first (prerequisites)</legend>
          <ul className="mt-1 space-y-1">
            {earlier.length === 0 && (
              <li className="text-sm text-ink/60">This is the first step.</li>
            )}
            {earlier.map((o) => (
              <li key={o.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={prereq.includes(o.unitId)}
                    onChange={(e) =>
                      setPrereq(
                        e.target.checked
                          ? [...prereq, o.unitId]
                          : prereq.filter((x) => x !== o.unitId),
                      )
                    }
                  />
                  {stepName(o)}
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn-secondary mt-2 disabled:opacity-50"
            disabled={act.busy}
            onClick={() =>
              act.run(
                `${B}/steps/${step.id}/prerequisites`,
                "PUT",
                { unitIds: prereq },
                "Prerequisites saved.",
              )
            }
          >
            Save prerequisites
          </button>
        </fieldset>
        <div className="space-y-2">
          <Pick
            label="Order of work"
            value={mode}
            onChange={setMode}
            options={[
              { id: "free", label: "Any order" },
              { id: "sequential", label: "After the step before it" },
            ]}
          />
          <button
            type="button"
            className="btn-secondary disabled:opacity-50"
            disabled={act.busy}
            onClick={() =>
              act.run(
                `${B}/paths/${path.id}/steps/${step.id}/completion-rule`,
                "PUT",
                { mode, requirePreviousComplete: mode === "sequential" },
                "Order rule saved.",
              )
            }
          >
            Save order rule
          </button>
        </div>
      </div>
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <NumberField
            label="Minimum score"
            value={minScore}
            onChange={setMinScore}
            min={1}
            max={100}
            suffix="%"
            hint="Leave empty for no gate."
          />
          <Pick
            label="Score is from"
            value={scoreUnit}
            onChange={setScoreUnit}
            options={U}
            none="Choose a unit…"
          />
        </div>
        <button
          type="button"
          className="btn-secondary disabled:opacity-50"
          disabled={act.busy || (!!minScore && !scoreUnit)}
          onClick={() =>
            act.run(
              `${B}/paths/${path.id}/steps/${step.id}/score-gate`,
              "PUT",
              minScore
                ? { minScore: Number(minScore), scoreUnitId: scoreUnit }
                : { minScore: null, scoreUnitId: null },
              minScore ? "Score gate saved." : "Score gate removed.",
            )
          }
        >
          {minScore ? "Save score gate" : "Remove score gate"}
        </button>
        <div className="space-y-2 border-t border-line pt-3">
          <SubHead
            title="When it opens"
            hint="Pick a date, or a number of days after another step."
          />
          <Field label="Opens on" type="date" value={releaseAt} onChange={setReleaseAt} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Pick
              label="Or after this step"
              value={afterStep}
              onChange={setAfterStep}
              options={stepOpts({ ...path, steps: earlier })}
              none="No step"
            />
            <NumberField
              label="…this many days"
              value={afterDays}
              onChange={setAfterDays}
              min={0}
              max={365}
              suffix="days"
            />
          </div>
          <NumberField
            label="Attendance needed"
            value={attendance}
            onChange={setAttendance}
            min={1}
            max={100}
            suffix="%"
            hint="Optional."
          />
          <button
            type="button"
            className="btn-secondary disabled:opacity-50"
            disabled={act.busy || (!!afterStep && afterDays === "")}
            onClick={() =>
              act.run(
                `${B}/paths/${path.id}/steps/${step.id}/release`,
                "PUT",
                {
                  releaseAt: releaseAt ? dateIso(releaseAt) : null,
                  releaseAfterStepId: afterStep || null,
                  releaseAfterDays: afterStep ? Number(afterDays) : null,
                  minAttendancePct: attendance ? Number(attendance) : null,
                },
                "Release rule saved.",
              )
            }
          >
            Save release rule
          </button>
        </div>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </div>
  );
}

function RulesTab({ path, reload }: { path: LPath; reload: () => void }) {
  const [stepId, setStepId] = useState(path.steps[0]?.id ?? "");
  const courses = useTrainerCourseOptions();
  const [courseId, setCourseId] = useState("");
  const [seq, setSeq] = useState(false);
  const seqAct = useAction();
  const step = path.steps.find((s) => s.id === stepId) ?? null;
  useEffect(() => setStepId(path.steps[0]?.id ?? ""), [path.id, path.steps]);
  return (
    <div className="space-y-4">
      <Card title="Rules for one step">
        <div className="max-w-sm">
          <Pick label="Step" value={stepId} onChange={setStepId} options={stepOpts(path)} />
        </div>
        {step ? (
          <div className="mt-3">
            <StepRules key={step.id} path={path} step={step} others={path.steps} onSaved={reload} />
          </div>
        ) : (
          <Hint>This path has no steps.</Hint>
        )}
      </Card>
      <Card title="Lessons inside a course, in order">
        <p className="text-sm text-ink/70">
          When this is on, learners must finish a lesson before the next one opens.
        </p>
        <div className="mt-2 grid items-end gap-3 sm:grid-cols-2">
          <CourseSelect options={courses.options} value={courseId} onChange={setCourseId} />
          <Toggle label="Lessons in order" on={seq} onChange={setSeq} />
        </div>
        <button
          type="button"
          className="btn-secondary mt-2 disabled:opacity-50"
          disabled={seqAct.busy || !courseId}
          onClick={() =>
            seqAct.run(`${B}/courses/${courseId}/sequential`, "PUT", { sequential: seq }, "Saved.")
          }
        >
          Save for this course
        </button>
        <Notice msg={seqAct.msg} err={seqAct.err} />
      </Card>
    </div>
  );
}

/* ---------- remedial and enrichment ---------- */
function AdaptTab({ path }: { path: LPath }) {
  const [rUnit, setRUnit] = useState("");
  const [below, setBelow] = useState("50");
  const [eUnit, setEUnit] = useState("");
  const [atOr, setAtOr] = useState("80");
  const [cert, setCert] = useState(false);
  const act = useAction();
  const cand = useGet<Rec[]>(`${B}/paths/${path.id}/remedial/candidates`);
  const rows = asArr<Rec>(cand.data);
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Make this a remedial path">
          <p className="text-sm text-ink/70">
            Learners who score under the mark in the trigger unit are offered this path as extra
            help.
          </p>
          <div className="mt-2 space-y-2">
            <Pick
              label="Trigger unit"
              value={rUnit}
              onChange={setRUnit}
              options={unitOpts(path)}
              none="Choose a unit…"
            />
            <NumberField
              label="Offer when score is below"
              value={below}
              onChange={setBelow}
              min={1}
              max={100}
              suffix="%"
            />
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy || !rUnit}
              onClick={() =>
                act
                  .run(
                    `${B}/paths/${path.id}/remedial`,
                    "PUT",
                    { triggerUnitId: rUnit, belowPct: Number(below) },
                    "Remedial rule saved.",
                  )
                  .then(() => cand.reload())
              }
            >
              Save remedial rule
            </button>
          </div>
        </Card>
        <Card title="Make this an enrichment path">
          <p className="text-sm text-ink/70">
            Strong learners are offered this path as an extension.
          </p>
          <div className="mt-2 space-y-2">
            <Pick
              label="Trigger unit"
              value={eUnit}
              onChange={setEUnit}
              options={unitOpts(path)}
              none="Choose a unit…"
            />
            <NumberField
              label="Offer when score is at or above"
              value={atOr}
              onChange={setAtOr}
              min={50}
              max={100}
              suffix="%"
            />
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy || !eUnit}
              onClick={() =>
                act.run(
                  `${B}/paths/${path.id}/enrichment`,
                  "PUT",
                  { triggerUnitId: eUnit, atOrAbovePct: Number(atOr) },
                  "Enrichment rule saved.",
                )
              }
            >
              Save enrichment rule
            </button>
          </div>
        </Card>
      </Cols>
      <Card title="Path certificate">
        <Toggle
          label="Award a certificate when every required step is done"
          on={cert}
          onChange={setCert}
        />
        <button
          type="button"
          className="btn-secondary mt-2 disabled:opacity-50"
          disabled={act.busy}
          onClick={() =>
            act.run(
              `${B}/paths/${path.id}/certificate`,
              "PUT",
              { awarded: cert },
              cert ? "Certificates will be awarded." : "No certificate for this path.",
            )
          }
        >
          Save
        </button>
      </Card>
      <Notice msg={act.msg} err={act.err} />
      <Card title="Learners who qualify for the remedial path now">
        <Loaded q={cand}>
          {() =>
            rows.length === 0 ? (
              <Hint>No learner is below the mark, or no remedial rule is set on this path.</Hint>
            ) : (
              <DataTable
                caption="Remedial candidates"
                rows={rows}
                rowKey={(r, i) => str(r.studentId, String(i))}
                columns={[
                  {
                    key: "n",
                    head: "Learner",
                    cell: (r) => first(r.name),
                    sort: (r) => first(r.name),
                  },
                  {
                    key: "s",
                    head: "Score",
                    cell: (r) => `${num(r.scorePct)}%`,
                    sort: (r) => num(r.scorePct),
                    align: "right",
                  },
                ]}
              />
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- revisions ---------- */
function RevisionsTab({ path }: { path: LPath }) {
  const q = useGet<Rec[]>(`${B}/paths/${path.id}/revisions`);
  const [reason, setReason] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const cmp = useCall<Rec>();
  const imp = useCall<Rec>();
  const rec2 = useAction(() => {
    setReason("");
    q.reload();
  });
  const rows = asArr<Rec>(q.data);
  const opts: Opt[] = rows.map((r) => ({
    id: String(num(r.version)),
    label: `Version ${num(r.version)} · ${dayOnly(first(r.createdAt) || null)}`,
  }));
  const diff = cmp.data;
  const impact = imp.data;
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Save a revision of this path">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void rec2.run(
                `${B}/paths/${path.id}/revisions`,
                "POST",
                { reason: reason.trim() },
                "Revision saved.",
              );
            }}
          >
            <Field
              label="What changed and why"
              value={reason}
              onChange={setReason}
              max={300}
              required
              area
              rows={2}
              hint="At least 5 characters. Learners on the path are not told."
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={rec2.busy || reason.trim().length < 5}
            >
              Save revision
            </button>
            <Notice msg={rec2.msg} err={rec2.err} />
          </form>
        </Card>
        <Card title="Compare versions">
          <div className="grid gap-2 sm:grid-cols-2">
            <Pick label="From" value={from} onChange={setFrom} options={opts} none="Choose…" />
            <Pick label="To (optional)" value={to} onChange={setTo} options={opts} none="Now" />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={cmp.busy || !from}
              onClick={() =>
                cmp.call(
                  `${B}/paths/${path.id}/revisions/compare?from=${from}${to ? `&to=${to}` : ""}`,
                )
              }
            >
              Show what changed
            </button>
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={imp.busy || !from}
              onClick={() => imp.call(`${B}/paths/${path.id}/revisions/impact?from=${from}`)}
            >
              Who is affected
            </button>
          </div>
          {(cmp.err || imp.err) && (
            <p role="alert" className="mt-1 text-sm text-red-700">
              {cmp.err || imp.err}
            </p>
          )}
        </Card>
      </Cols>
      {diff && (
        <Card title="What changed">
          <Changes data={diff} />
        </Card>
      )}
      {impact && (
        <Card title="Learners affected">
          <Changes data={impact} />
        </Card>
      )}
      <Card title="History">
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Hint>No revisions saved yet.</Hint>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {rows.map((r) => (
                  <li key={num(r.version)} className="py-2">
                    <span className="font-medium">Version {num(r.version)}</span>{" "}
                    <span className="text-xs text-ink/60">· {stamp(first(r.createdAt))}</span>
                    <p className="text-ink/80">{first(r.reason)}</p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

function Changes({ data }: { data: Rec }) {
  const groups = Object.entries(data).filter(
    ([, v]) => Array.isArray(v) && (v as unknown[]).length > 0,
  );
  const scalars = Object.entries(data).filter(
    ([, v]) => typeof v === "number" || typeof v === "string",
  );
  if (!groups.length && !scalars.length) return <Hint>No difference.</Hint>;
  return (
    <div className="space-y-2 text-sm">
      {scalars.length > 0 && (
        <p className="text-ink/70">
          {scalars.map(([k, v]) => `${label(k)}: ${String(v)}`).join(" · ")}
        </p>
      )}
      {groups.map(([k, v]) => (
        <div key={k}>
          <p className="font-medium">{label(k)}</p>
          <ul className="list-disc pl-5">
            {(v as unknown[]).slice(0, 30).map((x, i) => (
              <li key={i}>
                {typeof x === "string"
                  ? x
                  : first(
                      rec(x).unit,
                      rec(x).title,
                      rec(x).name,
                      rec(x).studentId,
                      JSON.stringify(x),
                    )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/* ---------- referrals ---------- */
function ReferralsTab() {
  const q = useGet<Rec[]>(`${B}/referrals`);
  const scan = useAction(() => q.reload());
  const handle = useAction(() => q.reload());
  const [note, setNote] = useState<Record<string, string>>({});
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-secondary disabled:opacity-50"
          disabled={scan.busy}
          onClick={() => scan.run(`${B}/referrals/scan`, "POST", {}, "Scan finished.")}
        >
          Look for learners who need support now
        </button>
        <Hint>
          Checks low scores, long silences, repeated prerequisite failures and low attendance on
          assigned paths.
        </Hint>
      </div>
      <Notice msg={scan.msg} err={scan.err || handle.err} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No open referrals.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.id);
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-medium">
                        {label(first(r.trigger, "Referral"))} →{" "}
                        {label(first(r.supportKind, "support"))}
                      </p>
                      <StatusPill status={first(r.status, "open")} />
                    </div>
                    <p className="mt-1 text-ink/80">{first(r.detail)}</p>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <div className="min-w-[14rem] flex-1">
                        <Field
                          label="Note"
                          value={note[id] ?? ""}
                          onChange={(v) => setNote({ ...note, [id]: v })}
                          max={300}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn-primary disabled:opacity-50"
                        disabled={handle.busy}
                        onClick={() =>
                          handle.run(
                            `${B}/referrals/${id}/handle`,
                            "POST",
                            { status: "handled", note: note[id]?.trim() || undefined },
                            "Marked as handled.",
                          )
                        }
                      >
                        Handled
                      </button>
                      <button
                        type="button"
                        className="btn-secondary disabled:opacity-50"
                        disabled={handle.busy}
                        onClick={() =>
                          handle.run(
                            `${B}/referrals/${id}/handle`,
                            "POST",
                            { status: "declined", note: note[id]?.trim() || undefined },
                            "Declined.",
                          )
                        }
                      >
                        Decline
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- page ---------- */
export default function PathDesk({ portal, links, roleName }: Props) {
  const userName = useCurrentUserName();
  const progs = useGet<Programme[]>("/curriculum/programmes");
  const [programmeId, setProgrammeId] = usePersisted("a57.pathdesk.programme", "");
  const [pathId, setPathId] = usePersisted("a57.pathdesk.path", "");
  const [tab, setTab] = usePersisted("a57.pathdesk.tab", "paths");
  const paths = useGet<LPath[]>(programmeId ? `/learning-paths/programme/${programmeId}` : null);
  const list = useMemo(() => paths.data ?? [], [paths.data]);
  useEffect(() => {
    if (!programmeId && progs.data?.length) setProgrammeId(progs.data[0].id);
  }, [progs.data, programmeId, setProgrammeId]);
  useEffect(() => {
    if (list.length && !list.some((p) => p.id === pathId)) setPathId(list[0].id);
  }, [list, pathId, setPathId]);
  const path = list.find((p) => p.id === pathId) ?? null;
  const tabs = TABS_ALL.filter((t) =>
    portal === "trainer" ? t.id !== "revisions" : t.id !== "assign",
  );
  const safeTab = tabs.some((t) => t.id === tab) ? tab : "paths";
  return (
    <PortalShell role={roleName} links={links} userName={userName}>
      <PageHeader
        title="Learning path desk"
        intro="Choose a programme and a path, then see how learners are getting on, assign paths, tune the unlock rules and follow up on learners who need support."
      />
      <div className="mt-4 space-y-4">
        <PortalSection title="Programme and path">
          <div className="grid gap-3 sm:grid-cols-2">
            <Pick
              label="Programme"
              value={programmeId}
              onChange={(v) => {
                setProgrammeId(v);
                setPathId("");
              }}
              options={(progs.data ?? []).map((p) => ({
                id: p.id,
                label: `${p.code ? `${p.code} · ` : ""}${p.name ?? p.title ?? "Programme"}`,
              }))}
              none="Choose a programme…"
            />
            <Pick
              label="Path"
              value={pathId}
              onChange={setPathId}
              options={list.map((p) => ({ id: p.id, label: p.title }))}
              none={paths.busy ? "Loading…" : "Choose a path…"}
            />
          </div>
          <div className="mt-4">
            <Tabs
              tabs={tabs}
              value={safeTab}
              onChange={setTab}
              label="Learning path desk sections"
            />
            <TabPanel id={safeTab}>
              {safeTab === "referrals" ? (
                <ReferralsTab />
              ) : !programmeId ? (
                <EmptyState title="Choose a programme" />
              ) : (
                <Loaded q={paths}>
                  {() =>
                    safeTab === "paths" ? (
                      <PathsTab
                        paths={list}
                        picked={pathId}
                        onPick={(id) => {
                          setPathId(id);
                          setTab("analytics");
                        }}
                      />
                    ) : !path ? (
                      <EmptyState
                        title="Choose a path"
                        hint="Open the Paths tab to see what each one contains."
                      />
                    ) : (
                      <>
                        {safeTab === "analytics" && <AnalyticsTab key={path.id} path={path} />}
                        {safeTab === "assign" && <AssignTab key={path.id} path={path} />}
                        {safeTab === "rules" && (
                          <RulesTab key={path.id} path={path} reload={paths.reload} />
                        )}
                        {safeTab === "adapt" && <AdaptTab key={path.id} path={path} />}
                        {safeTab === "revisions" && <RevisionsTab key={path.id} path={path} />}
                      </>
                    )
                  }
                </Loaded>
              )}
            </TabPanel>
          </div>
        </PortalSection>
        <Card title="What each rule does">
          <Hint>
            Prerequisites say what must be finished. Order of work says whether steps go in
            sequence. Score gates need a minimum mark. Release dates open a step on a day. A learner
            sees the reason on their own path coach.
          </Hint>
        </Card>
      </div>
    </PortalShell>
  );
}
