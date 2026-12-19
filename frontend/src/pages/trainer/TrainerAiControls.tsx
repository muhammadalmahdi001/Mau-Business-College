// A57 — the trainer's AI controls: switch AI on or off for a course (and tell learners), see the course's AI budget and how much is used, set what AI may do in each assessment,
// see exactly which course content AI is allowed to read, how well AI answers are grounded in your material, which AI decisions were made, and who has been using AI in the course.
// Real routes (under /registry-ai45): GET|PUT|DELETE /courses/:id/ai-switch, GET /courses/:id/ai-budget, GET /courses/:id/ai-policies, GET|PUT|DELETE /assessments/:id/ai-policy, GET /assessments/:id/ai-blocked,
// GET /ai-context/courses/:id, GET /ai-context/check, GET /ai-grounding/summary|worst, GET /ai-disclosure/summary, GET /ai-decisions/totals|, GET /ai-access|/ai-access/summary, GET /ai-tools/history.
// The server limits each view to courses you teach; a refusal shows as its own message. Replaces generated forms for AI068, AI071, AI072, AI073, AI083, AI084, AI085, AI091, AI092, AI093.
import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Card,
  CourseSelect,
  Field,
  Figure,
  FigureRow,
  Meter,
  StatusPill,
  TwoStep,
  plural,
  stamp,
  useTrainerCourseOptions,
} from "../../components/portal/ui56";
import {
  Banner,
  Cols,
  DataTable,
  DateTimeField,
  Hint,
  KeyValue,
  PageHeader,
  Segmented,
  Toggle,
  ToneBadge,
  asArr,
  bool,
  clip,
  compact,
  first,
  label,
  money2,
  num,
  rec,
  str,
  toLocalInput,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const A = "/registry-ai45";
const TABS = [
  { id: "course", label: "This course" },
  { id: "assess", label: "Assessments" },
  { id: "context", label: "What AI can read" },
  { id: "quality", label: "Answer quality" },
  { id: "use", label: "Who uses AI" },
];
const FEATURES = [
  { id: "tutor", label: "AI tutor chat" },
  { id: "hints", label: "Quiz hints" },
  { id: "explain", label: "Explanations" },
  { id: "summaries", label: "Summaries" },
  { id: "translate", label: "Translation" },
  { id: "feedback", label: "Writing feedback" },
];
const MODE_WORDS: Record<string, string> = {
  none: "No AI allowed",
  limited: "Only some AI features",
  open: "All AI features allowed",
};
const MODE_TONE: Record<string, "ok" | "warn" | "danger"> = {
  none: "danger",
  limited: "warn",
  open: "ok",
};

/* ---------- this course ---------- */
function CourseTab({ courseId }: { courseId: string }) {
  const sw = useGet<Rec>(`${A}/courses/${courseId}/ai-switch`);
  const budget = useGet<Rec>(`${A}/courses/${courseId}/ai-budget`);
  const [enabled, setEnabled] = useState(true);
  const [note, setNote] = useState("");
  const [tell, setTell] = useState(true);
  const act = useAction(() => sw.reload());
  const s = rec(sw.data);
  useEffect(() => {
    if (sw.data) {
      setEnabled(s.enabled === undefined ? true : bool(s.enabled));
      setNote(first(s.note));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sw.data]);
  const b = rec(budget.data);
  const used = rec(b.used);
  const bud = rec(b.budget);
  const tokenPct = num(bud.monthlyTokens)
    ? Math.round((num(used.tokens) / num(bud.monthlyTokens)) * 100)
    : 0;
  const costPct = num(bud.monthlyCost)
    ? Math.round((num(used.cost) / num(bud.monthlyCost)) * 100)
    : 0;
  const level = first(b.level, "ok");
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="AI in this course" tone={enabled ? undefined : "warn"}>
          <Loaded q={sw}>
            {() => (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act.run(
                    `${A}/courses/${courseId}/ai-switch`,
                    "PUT",
                    { enabled, note: note.trim() || undefined, tellLearners: tell },
                    enabled ? "AI is on for this course." : "AI is off for this course.",
                  );
                }}
              >
                <Toggle
                  label="Let learners use AI in this course"
                  on={enabled}
                  onChange={setEnabled}
                  hint="When off, the tutor and every AI study tool stop for this course."
                />
                <Field
                  label="Note for learners"
                  value={note}
                  onChange={setNote}
                  area
                  rows={2}
                  max={300}
                  hint="Shown where AI is switched off, for example: no AI until the exam is over."
                />
                <Toggle
                  label="Tell learners now"
                  on={tell}
                  onChange={setTell}
                  hint="Sends a notice to everyone in the course."
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button className="btn-primary disabled:opacity-50" disabled={act.busy}>
                    Save
                  </button>
                  {first(s.updatedAt, s.createdAt) && (
                    <span className="text-xs text-ink/60">
                      Last changed {stamp(first(s.updatedAt, s.createdAt))}
                    </span>
                  )}
                  {sw.data && Object.keys(s).length > 1 && (
                    <TwoStep
                      label="Go back to the college setting"
                      sure="Yes, remove my setting"
                      onYes={() =>
                        act.run(
                          `${A}/courses/${courseId}/ai-switch`,
                          "DELETE",
                          undefined,
                          "Back to the college setting.",
                        )
                      }
                    />
                  )}
                </div>
                <Notice msg={act.msg} err={act.err} />
              </form>
            )}
          </Loaded>
        </Card>
        <Card title="AI budget this month">
          <Loaded q={budget}>
            {() =>
              !b.budget ? (
                <p className="text-sm text-ink/70">
                  {str(b.note, "No budget is set for this course. The college-wide limits apply.")}
                </p>
              ) : (
                <div className="space-y-3 text-sm">
                  <Banner
                    tone={level === "ok" ? "ok" : level === "warn" ? "warn" : "danger"}
                    title={
                      level === "ok"
                        ? "Within budget"
                        : level === "warn"
                          ? "Nearly at the limit"
                          : "Budget used up"
                    }
                  >
                    {level === "ok"
                      ? "Learners can keep using AI."
                      : level === "warn"
                        ? "Check how it is being used."
                        : "AI stops for this course until next month, or until the budget is raised."}
                  </Banner>
                  <div>
                    <p>
                      Tokens: {compact(num(used.tokens))} of {compact(num(bud.monthlyTokens))}
                    </p>
                    <Meter
                      value={tokenPct}
                      label={`Tokens ${tokenPct}%`}
                      tone={tokenPct >= 90 ? "danger" : tokenPct >= 70 ? "warn" : "ok"}
                    />
                  </div>
                  <div>
                    <p>
                      Cost: {money2(num(used.cost))} of {money2(num(bud.monthlyCost))}
                    </p>
                    <Meter
                      value={costPct}
                      label={`Cost ${costPct}%`}
                      tone={costPct >= 90 ? "danger" : costPct >= 70 ? "warn" : "ok"}
                    />
                  </div>
                  <Hint>
                    Only administrators change budgets. Ask the ICT desk if you need more.
                  </Hint>
                </div>
              )
            }
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- assessments ---------- */
function PolicyEditor({ row, onSaved }: { row: Rec; onSaved: () => void }) {
  const id = str(row.assessmentId);
  const cur = useGet<Rec>(`${A}/assessments/${id}/ai-policy`);
  const blocked = useGet<Rec>(`${A}/assessments/${id}/ai-blocked`);
  const [mode, setMode] = useState(first(row.mode, "none"));
  const [feat, setFeat] = useState<string[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    cur.reload();
    blocked.reload();
    onSaved();
  });
  const p = rec(cur.data);
  useEffect(() => {
    if (cur.data) {
      setMode(first(p.mode, first(row.mode, "none")));
      setFeat(asArr<string>(p, "allowedFeatures"));
      setFrom(first(p.windowStart) ? toLocalInput(new Date(first(p.windowStart))) : "");
      setTo(first(p.windowEnd) ? toLocalInput(new Date(first(p.windowEnd))) : "");
      setNote(first(p.note));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur.data]);
  const b = rec(blocked.data);
  const bad = mode === "limited" && feat.length === 0;
  return (
    <div className="grid gap-4 border-t border-line bg-paper p-4 lg:grid-cols-2">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run(
            `${A}/assessments/${id}/ai-policy`,
            "PUT",
            {
              mode,
              allowedFeatures: mode === "limited" ? feat : [],
              windowStart: from ? new Date(from).toISOString() : null,
              windowEnd: to ? new Date(to).toISOString() : null,
              note: note.trim() || null,
            },
            "Policy saved.",
          );
        }}
      >
        <Segmented
          name="AI during this assessment"
          value={mode as "none" | "limited" | "open"}
          onChange={setMode}
          options={[
            { id: "none", label: "None" },
            { id: "limited", label: "Some features" },
            { id: "open", label: "All" },
          ]}
        />
        {mode === "limited" && (
          <fieldset>
            <legend className="text-sm font-medium">Allowed features</legend>
            <ul className="mt-1 grid gap-1 sm:grid-cols-2">
              {FEATURES.map((f) => (
                <li key={f.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={feat.includes(f.id)}
                      onChange={(e) =>
                        setFeat(e.target.checked ? [...feat, f.id] : feat.filter((x) => x !== f.id))
                      }
                    />
                    {f.label}
                  </label>
                </li>
              ))}
            </ul>
            {bad && (
              <p role="alert" className="mt-1 text-sm text-red-700">
                Choose at least one feature.
              </p>
            )}
          </fieldset>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <DateTimeField
            label="Applies from"
            value={from}
            onChange={setFrom}
            hint="Leave empty for always."
          />
          <DateTimeField label="Until" value={to} onChange={setTo} />
        </div>
        <Field label="Note" value={note} onChange={setNote} max={200} />
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || bad}>
            Save policy
          </button>
          {row.set === true && (
            <TwoStep
              label="Remove this policy"
              sure="Yes, remove"
              danger
              onYes={() =>
                act.run(`${A}/assessments/${id}/ai-policy`, "DELETE", undefined, "Policy removed.")
              }
            />
          )}
        </div>
        <Notice msg={act.msg} err={act.err} />
      </form>
      <div>
        <p className="text-sm font-medium">Right now</p>
        <Loaded q={blocked}>
          {() => (
            <div className="mt-1 space-y-1 text-sm">
              <p>
                {bool(b.blocked) ? (
                  <ToneBadge text="AI is blocked" tone="danger" />
                ) : (
                  <ToneBadge text="AI is available" tone="ok" />
                )}
              </p>
              <p className="text-ink/70">{str(b.reason, str(b.message, ""))}</p>
              {asArr<string>(b, "allowedFeatures").length > 0 && (
                <p className="text-ink/70">
                  Allowed: {asArr<string>(b, "allowedFeatures").map(label).join(", ")}
                </p>
              )}
            </div>
          )}
        </Loaded>
      </div>
    </div>
  );
}

function AssessTab({ courseId }: { courseId: string }) {
  const q = useGet<Rec[]>(`${A}/courses/${courseId}/ai-policies`);
  const [open, setOpen] = useState("");
  const rows = asArr<Rec>(q.data);
  const counts = (["none", "limited", "open"] as const).map((m) => ({
    label: MODE_WORDS[m],
    value: rows.filter((r) => first(r.mode, "none") === m).length,
  }));
  return (
    <Loaded q={q}>
      {() =>
        rows.length === 0 ? (
          <EmptyState title="This course has no assessments yet" />
        ) : (
          <div className="space-y-4">
            <Cols>
              <Card title="Across your assessments">
                <BarList items={counts} total={Math.max(1, rows.length)} />
              </Card>
              <Card title="How this works">
                <p className="text-sm text-ink/70">
                  By default AI is off during an assessment. Choose “Some features” or “All” only
                  when the task is about using AI. A time window limits the policy to the sitting.
                </p>
              </Card>
            </Cols>
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.assessmentId);
                const mode = first(r.mode, "none");
                return (
                  <li key={id} className="border border-line bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <div>
                        <p className="font-medium">{first(r.title, "Assessment")}</p>
                        <p className="text-xs text-ink/60">
                          {r.set === true ? "Policy set" : "Default policy"}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <ToneBadge
                          text={MODE_WORDS[mode] ?? mode}
                          tone={MODE_TONE[mode] ?? "neutral"}
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          aria-expanded={open === id}
                          onClick={() => setOpen(open === id ? "" : id)}
                        >
                          {open === id ? "Close" : "Change"}
                        </button>
                      </div>
                    </div>
                    {open === id && <PolicyEditor row={r} onSaved={q.reload} />}
                  </li>
                );
              })}
            </ul>
          </div>
        )
      }
    </Loaded>
  );
}

/* ---------- what AI can read ---------- */
function ContextTab({ courseId }: { courseId: string }) {
  const q = useGet<Rec>(`${A}/ai-context/courses/${courseId}`);
  const check = useGet<Rec>(`${A}/ai-context/check`);
  const c = rec(q.data);
  const kinds = asArr<Rec>(c, "kinds", "sources", "items", "content");
  const ck = rec(check.data);
  return (
    <div className="space-y-4">
      <Banner
        tone="neutral"
        title="AI only answers from content you have published in this course."
      >
        Drafts, private notes and other courses are never included.
      </Banner>
      <Cols>
        <Card title="Content AI can use">
          <Loaded q={q}>
            {() =>
              kinds.length === 0 ? (
                <KeyValue
                  items={Object.entries(c)
                    .filter(([, v]) => typeof v === "number" || typeof v === "string")
                    .map(([k, v]) => ({ k: label(k), v: String(v) }))}
                />
              ) : (
                <DataTable
                  caption="Content AI can use"
                  rows={kinds}
                  rowKey={(r, i) => str(r.kind, String(i))}
                  columns={[
                    {
                      key: "k",
                      head: "Kind",
                      cell: (r) => label(first(r.kind, r.type, r.name)),
                      sort: (r) => first(r.kind, r.type, r.name),
                    },
                    {
                      key: "n",
                      head: "Items",
                      cell: (r) => num(r.count, num(r.items)),
                      sort: (r) => num(r.count, num(r.items)),
                      align: "right",
                    },
                    {
                      key: "s",
                      head: "Included",
                      cell: (r) => (
                        <ToneBadge
                          text={
                            r.included === false || r.allowed === false ? "excluded" : "included"
                          }
                          tone={r.included === false || r.allowed === false ? "danger" : "ok"}
                        />
                      ),
                    },
                  ]}
                />
              )
            }
          </Loaded>
        </Card>
        <Card title="Is the setup complete?">
          <Loaded q={check}>
            {() => {
              const issues = asArr<Rec | string>(ck, "issues", "problems", "warnings");
              return issues.length === 0 ? (
                <Banner tone="ok" title="No problems found" />
              ) : (
                <ul className="space-y-1 text-sm">
                  {issues.map((x, i) => (
                    <li key={i} className="flex gap-2">
                      <ToneBadge text="check" tone="warn" />
                      <span>
                        {typeof x === "string"
                          ? x
                          : first(rec(x).message, rec(x).detail, rec(x).title)}
                      </span>
                    </li>
                  ))}
                </ul>
              );
            }}
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- answer quality ---------- */
function QualityTab() {
  const sum = useGet<Rec>(`${A}/ai-grounding/summary`);
  const worst = useGet<Rec>(`${A}/ai-grounding/worst`);
  const disc = useGet<Rec>(`${A}/ai-disclosure/summary`);
  const dec = useGet<Rec>(`${A}/ai-decisions/totals`);
  const g = rec(sum.data);
  const w = asArr<Rec>(worst.data, "items", "rows", "answers");
  const grounded = num(
    g.groundedPct,
    num(g.avgScore) <= 1 ? num(g.avgScore) * 100 : num(g.avgScore),
  );
  const dsum = rec(disc.data);
  const dgroups = asArr<Rec>(dsum, "byFeature", "items", "rows");
  const tot = rec(dec.data);
  return (
    <div className="space-y-4">
      <Loaded q={sum}>
        {() => (
          <FigureRow>
            <Figure
              label="Answers checked"
              value={compact(num(g.checked, num(g.total, num(g.count))))}
            />
            <Figure
              label="Grounded in your material"
              value={`${Math.round(grounded)}%`}
              tone={grounded >= 80 ? "ok" : grounded >= 60 ? "warn" : "danger"}
            />
            <Figure
              label="Weakly grounded"
              value={num(g.weak, num(g.low))}
              tone={num(g.weak, num(g.low)) ? "warn" : "ok"}
            />
            <Figure
              label="AI decisions on record"
              value={compact(num(tot.total, num(tot.count)))}
            />
          </FigureRow>
        )}
      </Loaded>
      <Cols>
        <Card title="Answers with the weakest support">
          <Loaded q={worst}>
            {() =>
              w.length === 0 ? (
                <Hint>No weak answers found.</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {w.map((r, i) => (
                    <li key={i} className="py-2">
                      <p className="font-medium">{clip(first(r.question, r.prompt), 90)}</p>
                      <p className="text-ink/70">{clip(first(r.answer), 140)}</p>
                      <p className="mt-0.5 text-xs text-ink/60">
                        Support score{" "}
                        {Math.round(
                          num(r.score, num(r.groundedPct)) <= 1
                            ? num(r.score) * 100
                            : num(r.score, num(r.groundedPct)),
                        )}
                        % · {label(first(r.feature))}
                      </p>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
        <Card title="Content made with AI">
          <Loaded q={disc}>
            {() =>
              dgroups.length === 0 ? (
                <Hint>No AI-made content is recorded.</Hint>
              ) : (
                <BarList
                  items={dgroups.map((x) => ({
                    label: label(first(x.feature, x.contentType, x.kind)),
                    value: num(x.count, num(x._count)),
                  }))}
                />
              )
            }
          </Loaded>
          <Hint>Anything AI makes is labelled for learners so they know.</Hint>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- who uses AI ---------- */
function UseTab() {
  const sum = useGet<Rec>(`${A}/ai-access/summary`);
  const rows = useGet<Rec>(`${A}/ai-access`);
  const tools = useGet<Rec>(`${A}/ai-tools/history`);
  const s = rec(sum.data);
  const groups = asArr<Rec>(s, "byRole", "rows", "groups");
  const list = asArr<Rec>(rows.data, "rows", "items");
  const th = asArr<Rec>(tools.data, "rows", "items");
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Use by role">
          <Loaded q={sum}>
            {() =>
              groups.length === 0 ? (
                <Hint>No AI use recorded yet.</Hint>
              ) : (
                <BarList
                  items={groups.map((g) => ({
                    label: label(first(g.role, g.kind, "other")),
                    value: num(g.count, num(g.calls, num(g._count))),
                  }))}
                />
              )
            }
          </Loaded>
        </Card>
        <Card title="AI tool actions">
          <Loaded q={tools}>
            {() =>
              th.length === 0 ? (
                <Hint>AI has not used any tool on your behalf.</Hint>
              ) : (
                <ul className="max-h-60 divide-y divide-line overflow-y-auto text-sm">
                  {th.slice(0, 30).map((r, i) => (
                    <li
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                    >
                      <span>{label(first(r.tool))}</span>
                      <span className="flex items-center gap-2 text-xs text-ink/60">
                        {stamp(first(r.createdAt))}
                        <StatusPill status={first(r.status, r.outcome)} />
                      </span>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
      <Card title="Recent AI use in your courses">
        <Loaded q={rows}>
          {() =>
            list.length === 0 ? (
              <Hint>Nothing recorded.</Hint>
            ) : (
              <DataTable
                caption="Recent AI use"
                rows={list}
                rowKey={(r, i) => str(r.id, String(i))}
                columns={[
                  {
                    key: "w",
                    head: "When",
                    cell: (r) => stamp(first(r.createdAt, r.at)),
                    sort: (r) => first(r.createdAt, r.at),
                  },
                  {
                    key: "u",
                    head: "Who",
                    cell: (r) => first(r.userName, r.name, label(first(r.role))),
                  },
                  { key: "f", head: "Feature", cell: (r) => label(first(r.feature, r.kind)) },
                  {
                    key: "t",
                    head: "Tokens",
                    cell: (r) => compact(num(r.tokens, num(r.totalTokens))),
                    sort: (r) => num(r.tokens, num(r.totalTokens)),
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

export default function TrainerAiControls() {
  const userName = useCurrentUserName();
  const courses = useTrainerCourseOptions();
  const [courseId, setCourseId] = usePersisted("a57.aictl.course", "");
  const [tab, setTab] = usePersisted("a57.aictl.tab", "course");
  const needs = ["course", "assess", "context"].includes(tab);
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="AI controls"
        intro="Decide where AI may be used in your courses and assessments, and check that its answers stay true to your material."
      />
      <div className="mt-4">
        <PortalSection title="AI in my teaching">
          {needs && (
            <div className="mb-3 max-w-sm">
              <CourseSelect options={courses.options} value={courseId} onChange={setCourseId} />
            </div>
          )}
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="AI controls sections" />
          <TabPanel id={tab}>
            {needs && !courseId ? (
              <EmptyState title="Choose a course" />
            ) : (
              <>
                {tab === "course" && <CourseTab key={courseId} courseId={courseId} />}
                {tab === "assess" && <AssessTab key={courseId} courseId={courseId} />}
                {tab === "context" && <ContextTab key={courseId} courseId={courseId} />}
                {tab === "quality" && <QualityTab />}
                {tab === "use" && <UseTab />}
              </>
            )}
          </TabPanel>
        </PortalSection>
        <p className="mt-3 text-xs text-ink/60">
          {plural(courses.options.length, "course")} shown.
        </p>
      </div>
      <RelatedTools area="trainerLessonQuality" />
    </PortalShell>
  );
}
