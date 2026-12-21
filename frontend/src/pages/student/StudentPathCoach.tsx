// A57 — the learner's path coach: where you are on each learning path, why a step is locked and when it opens, what to revise or practise next,
// goals with progress, a placement check that can skip what you already know, paths your trainer assigned, and your path certificates.
// Real routes: GET /learning-paths/mine; under /registry-path42: GET /paths/:id/prerequisites|mandatory|optional|release|completion-unlocking|score-gates|competency-gates|rpl|access-options|diagnostic,
// POST /paths/:id/diagnostic|certificate/claim, GET /enrichment/mine, GET /assignments/mine, GET /recommendations/revision|practice, POST /recommendations/:id/close,
// GET /units/:id/alternative-resources, GET|POST /goals, POST /goals/:id/close, GET /certificates/mine.
// Replaces generated forms for PATH002–PATH025 on the learner side (unlock rules, optional and mandatory steps, enrichment, recommendations, goals, certificates, diagnostic, RPL, accessibility options).
import { useEffect, useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  Field,
  Figure,
  FigureRow,
  Meter,
  StatusPill,
  TwoStep,
  dayOnly,
  plural,
  useCall,
} from "../../components/portal/ui56";
import { Pick, type Opt } from "../../components/portal/ui52";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Hint,
  KeyValue,
  PageHeader,
  Steps,
  StackedBar,
  ToneBadge,
  asArr,
  bool,
  clip,
  first,
  inDays,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-path42";
type PathRow = { id: string; title: string; description: string | null };
type Block = { code: string; detail: string };
type Step = {
  stepId: string;
  unitId: string;
  unit?: string;
  mandatory: boolean;
  completed: boolean;
  credited: boolean;
  status: "completed" | "available" | "locked";
  blockedBy: Block[];
  releasesAt: string | null;
};
type Route = { pathId: string; title: string; steps: Step[] };
type Mand = {
  mandatoryTotal: number;
  mandatoryDone: number;
  progressPct: number;
  complete: boolean;
  remaining?: { stepId: string; unit: string; status: string }[];
};
type Goal = {
  id: string;
  title: string;
  status: string;
  targetDate: string | null;
  targetUnitIds?: string[];
  progress: {
    done: number;
    total: number;
    pct: number;
    daysLeft: number | null;
    onTrack: boolean | null;
  };
};
type Assign = {
  id: string;
  pathId: string;
  title?: string;
  source: string;
  reason: string | null;
  dueAt: string | null;
  status?: string;
};
type DiagQ = { id: string; prompt: string; options: string[] };

const TABS = [
  { id: "route", label: "My route" },
  { id: "rules", label: "Why is it locked?" },
  { id: "next", label: "What to study next" },
  { id: "goals", label: "Goals" },
  { id: "place", label: "Placement check" },
  { id: "extra", label: "Assigned, certificates, access" },
];
const REASON_WORDS: Record<string, string> = {
  prerequisite: "Finish an earlier unit first",
  sequential: "Complete the step before it",
  completion: "The previous step must be complete",
  score: "A minimum score is needed",
  release: "Opens on a set date",
  competency: "A competency must be shown first",
  attendance: "Attendance must be high enough",
};
const unitName = (s: Step, i: number) => s.unit || `Step ${i + 1}`;

/* ---------- loading one path's route ---------- */
function useRoute(pathId: string) {
  const route = useGet<Route>(pathId ? `${B}/paths/${pathId}/prerequisites` : null);
  const mand = useGet<Mand>(pathId ? `${B}/paths/${pathId}/mandatory` : null);
  const opt = useGet<Rec>(pathId ? `${B}/paths/${pathId}/optional` : null);
  const reload = () => {
    route.reload();
    mand.reload();
    opt.reload();
  };
  return { route, mand, opt, reload };
}

/* ---------- my route ---------- */
function RouteTab({ pathId, path }: { pathId: string; path?: PathRow }) {
  const { route, mand, opt, reload } = useRoute(pathId);
  const rpl = useGet<Rec>(`${B}/paths/${pathId}/rpl`);
  const claim = useCall<Rec>();
  const steps = route.data?.steps ?? [];
  const m = mand.data;
  const next =
    steps.find((s) => s.status === "available" && s.mandatory) ??
    steps.find((s) => s.status === "available");
  const done = steps.filter((s) => s.completed).length;
  const locked = steps.filter((s) => s.status === "locked").length;
  const optional = rec(opt.data);
  const credited = asArr<Rec>(rpl.data, "creditedSteps");
  const items = steps.map((s, i) => {
    const blocked = s.blockedBy.map((b) => b.detail).filter(Boolean);
    const opens = s.releasesAt ? `Opens ${dayOnly(s.releasesAt)}` : "";
    return {
      id: s.stepId,
      title: `${unitName(s, i)}${s.mandatory ? "" : " (optional)"}`,
      state:
        s.status === "completed"
          ? ("done" as const)
          : s === next
            ? ("current" as const)
            : s.status === "locked"
              ? ("locked" as const)
              : ("open" as const),
      note: s.credited
        ? "Credited from recognised prior learning"
        : s.status === "locked"
          ? [...blocked, opens].filter(Boolean).join(" · ") || "Locked"
          : s.status === "available"
            ? s === next
              ? "This is your next step"
              : "Ready when you are"
            : "Complete",
    };
  });
  return (
    <div className="space-y-4">
      <Loaded q={route}>
        {() => (
          <>
            {m && (
              <FigureRow>
                <Figure
                  label="Required steps done"
                  value={`${m.mandatoryDone} of ${m.mandatoryTotal}`}
                  tone={m.complete ? "ok" : undefined}
                />
                <Figure label="Progress" value={`${m.progressPct}%`} />
                <Figure
                  label="Optional done"
                  value={`${num(optional.optionalDone)} of ${num(optional.optionalTotal)}`}
                  hint="Optional steps never block completion"
                />
                <Figure label="Locked now" value={locked} tone={locked ? "warn" : "ok"} />
              </FigureRow>
            )}
            {m && (
              <Meter
                value={m.progressPct}
                label={`${path?.title ?? "Path"} progress ${m.progressPct}%`}
                tone={m.complete ? "ok" : "warn"}
              />
            )}
            {m?.complete && (
              <Banner
                tone="ok"
                title="You have finished every required step"
                action={
                  <button
                    type="button"
                    className="btn-primary disabled:opacity-50"
                    disabled={claim.busy}
                    onClick={() => claim.call(`${B}/paths/${pathId}/certificate/claim`, "POST", {})}
                  >
                    Claim my path certificate
                  </button>
                }
              >
                {claim.data &&
                  (bool(claim.data.issued)
                    ? `Certificate ${first(rec(claim.data.certificate).code)} issued. Find it under “Assigned, certificates, access”.`
                    : str(claim.data.reason, "Not issued."))}
                {claim.err && <span className="text-red-700">{claim.err}</span>}
              </Banner>
            )}
            {next && !m?.complete && (
              <Banner tone="neutral" title={`Next: ${next.unit || "your next step"}`}>
                {next.mandatory
                  ? "It is required for this path."
                  : "It is optional, but worth doing if you have time."}
              </Banner>
            )}
            {steps.length === 0 ? (
              <Empty>This path has no steps yet.</Empty>
            ) : (
              <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
                <Card title={`${done} of ${steps.length} steps done`}>
                  <Steps items={items} />
                </Card>
                <div className="space-y-3">
                  <Card title="At a glance">
                    <StackedBar
                      label="Steps by state"
                      parts={[
                        { label: "Done", value: done, tone: "ok" },
                        {
                          label: "Ready",
                          value: steps.filter((s) => s.status === "available").length,
                          tone: "warn",
                        },
                        { label: "Locked", value: locked, tone: "neutral" },
                      ]}
                    />
                  </Card>
                  {credited.length > 0 && (
                    <Card title="Credited to you" tone="ok">
                      <ul className="list-disc pl-5 text-sm">
                        {credited.map((c, i) => (
                          <li key={i}>{first(c.unit, "A step")}</li>
                        ))}
                      </ul>
                      <Hint>Prior learning counted, so you skip these.</Hint>
                    </Card>
                  )}
                  <button type="button" className="text-sm text-navy underline" onClick={reload}>
                    Refresh my route
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- why is it locked ---------- */
function RulesTab({ pathId }: { pathId: string }) {
  const { route } = useRoute(pathId);
  const score = useGet<Rec[]>(`${B}/paths/${pathId}/score-gates`);
  const comp = useGet<Rec[]>(`${B}/paths/${pathId}/competency-gates`);
  const rel = useGet<Rec>(`${B}/paths/${pathId}/release`);
  const comple = useGet<Rec>(`${B}/paths/${pathId}/completion-unlocking`);
  const locked = (route.data?.steps ?? []).filter((s) => s.status === "locked");
  const releases = asArr<Rec>(rel.data, "steps", "items", "releases");
  const scoreRows = asArr<Rec>(score.data);
  const compRows = asArr<Rec>(comp.data);
  const chain = asArr<Rec>(comple.data, "steps", "items");
  return (
    <div className="space-y-4">
      {locked.length === 0 ? (
        <Banner tone="ok" title="Nothing is locked right now">
          Every step in this path is open or finished.
        </Banner>
      ) : (
        <Card title={`${plural(locked.length, "locked step")} and what each is waiting for`}>
          <ul className="divide-y divide-line">
            {locked.map((s, i) => (
              <li key={s.stepId} className="py-2 text-sm">
                <p className="font-medium">{unitName(s, i)}</p>
                {s.blockedBy.length === 0 ? (
                  <p className="text-ink/60">Waiting for earlier steps.</p>
                ) : (
                  <ul className="mt-1 space-y-0.5">
                    {s.blockedBy.map((b, j) => (
                      <li key={j} className="flex flex-wrap items-baseline gap-2">
                        <ToneBadge text={REASON_WORDS[b.code] ?? label(b.code)} tone="warn" />
                        <span className="text-ink/80">{b.detail}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {s.releasesAt && (
                  <p className="mt-0.5 text-xs text-ink/60">
                    Opens {dayOnly(s.releasesAt)}
                    {inDays(s.releasesAt) !== null
                      ? ` (${plural(Math.max(0, inDays(s.releasesAt) ?? 0), "day")} to go)`
                      : ""}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Cols>
        <Card title="Score gates">
          <Loaded q={score}>
            {() =>
              scoreRows.length === 0 ? (
                <Hint>No step needs a minimum score.</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {scoreRows.map((r, i) => (
                    <li key={i} className="py-1.5">
                      <p className="font-medium">{first(r.unit, "Step")}</p>
                      {asArr<Rec>(r.gates).map((g, j) => (
                        <p key={j} className={bool(g.met) ? "text-green-800" : "text-ink/70"}>
                          {bool(g.met) ? "✓ " : "○ "}
                          {str(g.detail)}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
        <Card title="Competency gates">
          <Loaded q={comp}>
            {() =>
              compRows.length === 0 ? (
                <Hint>No step needs a competency first.</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {compRows.map((r, i) => (
                    <li key={i} className="py-1.5">
                      <p className="font-medium">{first(r.unit, "Step")}</p>
                      {asArr<Rec>(r.gates, "reasons").map((g, j) => (
                        <p key={j} className={bool(g.met) ? "text-green-800" : "text-ink/70"}>
                          {bool(g.met) ? "✓ " : "○ "}
                          {str(g.detail)}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
      <Cols>
        <Card title="Release dates">
          <Loaded q={rel}>
            {() =>
              releases.length === 0 ? (
                <Hint>No step opens on a date.</Hint>
              ) : (
                <DataTable
                  caption="Steps with release dates"
                  rows={releases}
                  rowKey={(r, i) => str(r.stepId, String(i))}
                  columns={[
                    { key: "u", head: "Step", cell: (r) => first(r.unit, r.title, "Step") },
                    {
                      key: "d",
                      head: "Opens",
                      cell: (r) =>
                        r.releaseAt || r.releasesAt
                          ? dayOnly(first(r.releaseAt, r.releasesAt))
                          : "After an earlier step",
                      sort: (r) => first(r.releaseAt, r.releasesAt),
                    },
                    {
                      key: "s",
                      head: "State",
                      cell: (r) => <StatusPill status={first(r.status)} />,
                    },
                  ]}
                />
              )
            }
          </Loaded>
        </Card>
        <Card title="Complete-before rules">
          <Loaded q={comple}>
            {() =>
              chain.length === 0 ? (
                <Hint>Steps can be done in any order.</Hint>
              ) : (
                <ul className="space-y-1 text-sm">
                  {chain.map((r, i) => (
                    <li key={i}>
                      {first(r.unit, "Step")} —{" "}
                      {bool(r.requirePreviousComplete) || str(r.mode) === "sequential"
                        ? "after the one before it"
                        : "any time"}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- what to study next ---------- */
function NextTab({ pathId, steps }: { pathId: string; steps: Step[] }) {
  const revise = useGet<Rec>(`${B}/recommendations/revision?pathId=${encodeURIComponent(pathId)}`);
  const practice = useGet<Rec>(`${B}/recommendations/practice`);
  const enrich = useGet<Rec>(`${B}/enrichment/mine`);
  const close = useAction(() => revise.reload());
  const [unit, setUnit] = useState("");
  const alt = useGet<Rec>(unit ? `${B}/units/${unit}/alternative-resources` : null);
  const unitOpts: Opt[] = steps.map((s, i) => ({ id: s.unitId, label: unitName(s, i) }));
  const rv = asArr<Rec>(revise.data, "items");
  const pr = asArr<Rec>(practice.data, "items", "recommendations");
  const en = asArr<Rec>(enrich.data, "items", "paths");
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Worth revising">
          <Loaded q={revise}>
            {() =>
              rv.length === 0 ? (
                <Hint>{str(rec(revise.data).note, "Nothing to revise right now. Good.")}</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {rv.map((r, i) => (
                    <li key={str(r.id, String(i))} className="py-2">
                      <p className="font-medium">{first(r.title, r.unit, "Revise this")}</p>
                      <p className="text-ink/70">{first(r.reason)}</p>
                      {first(r.id) && (
                        <p className="mt-1 flex gap-3">
                          <button
                            type="button"
                            className="text-navy underline"
                            disabled={close.busy}
                            onClick={() =>
                              close.run(
                                `${B}/recommendations/${str(r.id)}/close`,
                                "POST",
                                { status: "done" },
                                "Marked as done.",
                              )
                            }
                          >
                            I have done this
                          </button>
                          <button
                            type="button"
                            className="text-ink/60 underline"
                            disabled={close.busy}
                            onClick={() =>
                              close.run(
                                `${B}/recommendations/${str(r.id)}/close`,
                                "POST",
                                { status: "dismissed" },
                                "Dismissed.",
                              )
                            }
                          >
                            Not useful
                          </button>
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
          <Notice msg={close.msg} err={close.err} />
        </Card>
        <Card title="Practise next">
          <Loaded q={practice}>
            {() =>
              pr.length === 0 ? (
                <Hint>
                  {str(
                    rec(practice.data).note,
                    "No practice suggestions yet. Do a quiz and they appear.",
                  )}
                </Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {pr.map((r, i) => (
                    <li key={i} className="py-2">
                      <p className="font-medium">{first(r.title, r.topic, r.unit, "Practise")}</p>
                      <p className="text-ink/70">{first(r.reason, r.why)}</p>
                      {num(r.masteryPct, -1) >= 0 && (
                        <Meter
                          value={num(r.masteryPct)}
                          label={`Mastery ${num(r.masteryPct)}%`}
                          tone={num(r.masteryPct) < 50 ? "danger" : "warn"}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
      <Card
        title="Another way to learn a unit"
        action={<span className="text-xs text-ink/60">Different formats for the same content</span>}
      >
        <div className="max-w-sm">
          <Pick
            label="Unit"
            value={unit}
            onChange={setUnit}
            options={unitOpts}
            none="Choose a unit…"
          />
        </div>
        {unit && (
          <div className="mt-3">
            <Loaded q={alt}>
              {() => {
                const rows = asArr<Rec>(alt.data, "items", "resources", "alternatives");
                return rows.length === 0 ? (
                  <Hint>No other formats for this unit yet.</Hint>
                ) : (
                  <ul className="divide-y divide-line text-sm">
                    {rows.map((r, i) => (
                      <li key={i} className="py-2">
                        <p className="font-medium">{first(r.title, r.lessonTitle, "Lesson")}</p>
                        <p className="text-ink/70">
                          {label(first(r.kind, r.format, r.type))}{" "}
                          {first(r.reason) ? `· ${first(r.reason)}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                );
              }}
            </Loaded>
          </div>
        )}
      </Card>
      <Card title="Enrichment paths for you">
        <Loaded q={enrich}>
          {() =>
            en.length === 0 ? (
              <Hint>You will see enrichment paths here when your results are strong.</Hint>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {en.map((r, i) => (
                  <li key={i} className="py-1.5">
                    <span className="font-medium">
                      {first(r.title, r.pathTitle, "Enrichment path")}
                    </span>{" "}
                    <span className="text-ink/60">{first(r.reason)}</span>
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

/* ---------- goals ---------- */
function GoalsTab({ pathId, steps }: { pathId: string; steps: Step[] }) {
  const q = useGet<Goal[]>(`${B}/goals`);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [targets, setTargets] = useState<string[]>([]);
  const add = useAction(() => {
    setTitle("");
    setDate("");
    setTargets([]);
    q.reload();
  });
  const close = useAction(() => q.reload());
  const goals = q.data ?? [];
  return (
    <Cols>
      <Card title="Set a goal">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void add.run(
              `${B}/goals`,
              "POST",
              {
                title: title.trim(),
                pathId,
                targetUnitIds: targets,
                targetDate: date ? new Date(`${date}T00:00:00`).toISOString() : undefined,
              },
              "Goal added.",
            );
          }}
        >
          <Field
            label="What do you want to achieve?"
            value={title}
            onChange={setTitle}
            max={120}
            required
            hint="For example: finish Accounting 1 before exams."
          />
          <fieldset>
            <legend className="text-sm font-medium">Units that count towards it</legend>
            <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto border border-line p-2">
              {steps.length === 0 && <li className="text-sm text-ink/60">Choose a path first.</li>}
              {steps.map((s, i) => (
                <li key={s.stepId}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={targets.includes(s.unitId)}
                      onChange={(e) =>
                        setTargets(
                          e.target.checked
                            ? [...targets, s.unitId]
                            : targets.filter((x) => x !== s.unitId),
                        )
                      }
                    />
                    {unitName(s, i)}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <Field label="Target date" type="date" value={date} onChange={setDate} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={add.busy || title.trim().length < 3 || targets.length === 0}
          >
            Add goal
          </button>
          <Notice msg={add.msg} err={add.err} />
        </form>
      </Card>
      <Card title="My goals">
        <Loaded q={q}>
          {() =>
            goals.length === 0 ? (
              <Hint>
                No goals yet. A clear goal with a date makes it easier to plan your weeks.
              </Hint>
            ) : (
              <ul className="space-y-3">
                {goals.map((g) => (
                  <li key={g.id} className="border border-line p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-medium">{g.title}</p>
                      <StatusPill status={g.status} />
                    </div>
                    <div className="mt-2">
                      <Meter
                        value={g.progress.pct}
                        label={`${g.title}: ${g.progress.pct}%`}
                        tone={g.progress.onTrack === false ? "danger" : "ok"}
                      />
                    </div>
                    <p className="mt-1 text-xs text-ink/70">
                      {g.progress.done} of {g.progress.total} units · {g.progress.pct}%
                      {g.targetDate ? ` · by ${dayOnly(g.targetDate)}` : ""}
                      {g.progress.daysLeft !== null
                        ? ` · ${plural(Math.max(0, g.progress.daysLeft), "day")} left`
                        : ""}
                    </p>
                    {g.progress.onTrack === false && g.status === "active" && (
                      <p className="mt-1 text-xs text-red-700">
                        You are behind where you need to be to meet this date.
                      </p>
                    )}
                    {g.status === "active" && (
                      <p className="mt-2 flex gap-4">
                        <TwoStep
                          label="I achieved this"
                          sure="Yes, achieved"
                          onYes={() =>
                            close.run(
                              `${B}/goals/${g.id}/close`,
                              "POST",
                              { status: "achieved" },
                              "Well done.",
                            )
                          }
                        />
                        <TwoStep
                          label="Drop this goal"
                          sure="Yes, drop it"
                          danger
                          onYes={() =>
                            close.run(
                              `${B}/goals/${g.id}/close`,
                              "POST",
                              { status: "dropped" },
                              "Goal dropped.",
                            )
                          }
                        />
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <Notice msg={close.msg} err={close.err} />
      </Card>
    </Cols>
  );
}

/* ---------- placement check ---------- */
function PlacementTab({ pathId }: { pathId: string }) {
  const q = useGet<{ questions: DiagQ[] }>(`${B}/paths/${pathId}/diagnostic`);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const sub = useCall<Rec>();
  useEffect(() => setAnswers({}), [pathId]);
  const qs = q.data?.questions ?? [];
  const answered = Object.keys(answers).length;
  const r = sub.data;
  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-sm text-ink/70">
        A short check of what you already know. If you do well on a unit, you may be able to skip
        ahead. You can take it once a day and it never lowers your marks.
      </p>
      <Loaded q={q} empty={<Empty>This path has no placement check.</Empty>}>
        {() =>
          qs.length === 0 ? (
            <Empty>This path has no placement check.</Empty>
          ) : r ? (
            <div className="space-y-3">
              <Banner tone="ok" title="Your result is in">
                {str(r.message, str(r.summary, "Here is where we suggest you start."))}
              </Banner>
              <ResultList data={r} />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  sub.setData(null);
                  setAnswers({});
                }}
              >
                Close result
              </button>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void sub.call(`${B}/paths/${pathId}/diagnostic`, "POST", { answers });
              }}
            >
              <Meter
                value={answered}
                max={qs.length}
                label={`${answered} of ${qs.length} answered`}
              />
              {qs.map((x, i) => (
                <fieldset key={x.id} className="border border-line p-3">
                  <legend className="px-1 text-sm font-medium">
                    {i + 1}. {x.prompt}
                  </legend>
                  {x.options.map((o, j) => (
                    <label
                      key={j}
                      className={`mt-1 flex cursor-pointer items-center gap-2 border p-2 text-sm ${answers[x.id] === j ? "border-navy bg-navy/5" : "border-line"}`}
                    >
                      <input
                        type="radio"
                        name={`d-${x.id}`}
                        checked={answers[x.id] === j}
                        onChange={() => setAnswers((a) => ({ ...a, [x.id]: j }))}
                      />
                      {o}
                    </label>
                  ))}
                </fieldset>
              ))}
              <button
                className="btn-primary disabled:opacity-50"
                disabled={sub.busy || answered < qs.length}
              >
                Submit my answers
              </button>
              {answered < qs.length && <Hint>Answer all {qs.length} questions to submit.</Hint>}
              {sub.err && (
                <p role="alert" className="text-sm text-red-700">
                  {sub.err}
                </p>
              )}
            </form>
          )
        }
      </Loaded>
    </div>
  );
}

function ResultList({ data }: { data: Rec }) {
  const rows = asArr<Rec>(data, "units", "byUnit", "placement");
  const skip = asArr<Rec | string>(data, "skip", "skippable", "skipUnits");
  const fast = asArr<Rec | string>(data, "fastTrack", "fastTrackUnits");
  const nm = (x: Rec | string) =>
    typeof x === "string" ? x : first(rec(x).unit, rec(x).title, rec(x).unitId);
  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <DataTable
          caption="Placement by unit"
          rows={rows}
          rowKey={(r, i) => str(r.unitId, String(i))}
          columns={[
            { key: "u", head: "Unit", cell: (r) => first(r.unit, r.title, r.unitId) },
            {
              key: "s",
              head: "Score",
              cell: (r) => `${num(r.pct, num(r.scorePct))}%`,
              sort: (r) => num(r.pct, num(r.scorePct)),
              align: "right",
            },
            {
              key: "p",
              head: "Suggestion",
              cell: (r) => <ToneBadge text={first(r.placement, r.outcome, r.decision, "start")} />,
            },
          ]}
        />
      )}
      {skip.length > 0 && (
        <Card title="You may be able to skip" tone="ok">
          <ul className="list-disc pl-5 text-sm">
            {skip.map((s, i) => (
              <li key={i}>{nm(s)}</li>
            ))}
          </ul>
          <Hint>Your trainer confirms any skip.</Hint>
        </Card>
      )}
      {fast.length > 0 && (
        <Card title="Fast-track these">
          <ul className="list-disc pl-5 text-sm">
            {fast.map((s, i) => (
              <li key={i}>{nm(s)}</li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/* ---------- assigned, certificates, access ---------- */
function ExtraTab({ pathId }: { pathId: string }) {
  const asg = useGet<Assign[]>(`${B}/assignments/mine`);
  const certs = useGet<Rec[]>(`${B}/certificates/mine`);
  const acc = useGet<Rec>(`${B}/paths/${pathId}/access-options`);
  const a = rec(acc.data);
  const rows = asg.data ?? [];
  return (
    <div className="space-y-4">
      <Card title="Paths my trainer assigned">
        <Loaded q={asg}>
          {() =>
            rows.length === 0 ? (
              <Hint>No path has been assigned to you.</Hint>
            ) : (
              <DataTable
                caption="Assigned paths"
                rows={rows}
                rowKey={(r) => r.id}
                columns={[
                  {
                    key: "t",
                    head: "Path",
                    cell: (r) => <span className="font-medium">{r.title || "Learning path"}</span>,
                  },
                  { key: "s", head: "Why", cell: (r) => clip(r.reason || label(r.source), 70) },
                  {
                    key: "d",
                    head: "Due",
                    cell: (r) => dayOnly(r.dueAt),
                    sort: (r) => r.dueAt ?? "9",
                  },
                  {
                    key: "x",
                    head: "Status",
                    cell: (r) => <StatusPill status={r.status ?? "active"} />,
                  },
                ]}
              />
            )
          }
        </Loaded>
      </Card>
      <Cols>
        <Card title="My path certificates">
          <Loaded q={certs}>
            {() => {
              const rs = asArr<Rec>(certs.data);
              return rs.length === 0 ? (
                <Hint>
                  Finish every required step of a path, then claim your certificate on “My route”.
                </Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {rs.map((c) => (
                    <li key={str(c.id)} className="py-2">
                      <p className="font-medium">Code {first(c.code)}</p>
                      <p className="text-xs text-ink/60">Issued {dayOnly(first(c.issuedAt))}</p>
                      <a
                        className="text-navy underline"
                        href={`/verify?code=${encodeURIComponent(first(c.code))}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Check this certificate
                      </a>
                    </li>
                  ))}
                </ul>
              );
            }}
          </Loaded>
        </Card>
        <Card title="How this path adjusts for me">
          <Loaded q={acc}>
            {() => {
              const rows2 = Object.entries(a).filter(
                ([, v]) => typeof v === "boolean" || typeof v === "string" || typeof v === "number",
              );
              return rows2.length === 0 ? (
                <Hint>No special access options are set for this path.</Hint>
              ) : (
                <KeyValue
                  items={rows2.map(([k, v]) => ({
                    k: label(k),
                    v: typeof v === "boolean" ? (v ? "Yes" : "No") : String(v),
                  }))}
                />
              );
            }}
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- page ---------- */
export default function StudentPathCoach() {
  const userName = useCurrentUserName();
  const paths = useGet<PathRow[]>("/learning-paths/mine");
  const [tab, setTab] = usePersisted("a57.path.tab", "route");
  const [pathId, setPathId] = usePersisted("a57.path.id", "");
  const list = paths.data ?? [];
  useEffect(() => {
    if (list.length && !list.some((p) => p.id === pathId)) setPathId(list[0].id);
  }, [list, pathId, setPathId]);
  const path = list.find((p) => p.id === pathId);
  const route = useGet<Route>(pathId ? `${B}/paths/${pathId}/prerequisites` : null);
  const steps = useMemo(() => route.data?.steps ?? [], [route.data]);
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="Path coach"
        intro="See exactly where you are on each learning path, why a step is locked, what to study next, and how to reach your goals."
      />
      <div className="mt-4 space-y-4">
        <Loaded
          q={paths}
          empty={
            <EmptyState
              title="No learning paths yet"
              hint="Learning paths assigned to you will appear here."
            />
          }
        >
          {() =>
            list.length === 0 ? (
              <EmptyState
                title="You are not on a learning path yet"
                hint="When your programme or trainer sets one up, it shows here."
              />
            ) : (
              <PortalSection title={path?.title ?? "Learning path"}>
                <div className="mb-3 max-w-md">
                  <Pick
                    label="Learning path"
                    value={pathId}
                    onChange={setPathId}
                    options={list.map((p) => ({ id: p.id, label: p.title }))}
                  />
                  {path?.description && (
                    <p className="mt-1 text-xs text-ink/60">{path.description}</p>
                  )}
                </div>
                <Tabs tabs={TABS} value={tab} onChange={setTab} label="Path coach sections" />
                <TabPanel id={tab}>
                  {pathId && tab === "route" && (
                    <RouteTab key={pathId} pathId={pathId} path={path} />
                  )}
                  {pathId && tab === "rules" && <RulesTab key={pathId} pathId={pathId} />}
                  {pathId && tab === "next" && (
                    <NextTab key={pathId} pathId={pathId} steps={steps} />
                  )}
                  {pathId && tab === "goals" && (
                    <GoalsTab key={pathId} pathId={pathId} steps={steps} />
                  )}
                  {pathId && tab === "place" && <PlacementTab key={pathId} pathId={pathId} />}
                  {pathId && tab === "extra" && <ExtraTab key={pathId} pathId={pathId} />}
                </TabPanel>
              </PortalSection>
            )
          }
        </Loaded>
      </div>
      <RelatedTools area="study" />
    </PortalShell>
  );
}
