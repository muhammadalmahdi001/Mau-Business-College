// A65 QBK — Question bank and item management: the bank of one unit with its health, the questions that behave differently from their label, the history of one question,
// withdrawing approval, retiring and restoring, and building a random paper from approved questions.
// Real routes (under /exams): GET /questions/:unitId, GET /questions/:unitId/summary, GET /questions/analytics, PATCH /questions/:id/approve, PATCH /questions/:id/unapprove,
// POST /questions/:id/retire, POST /questions/:id/restore, GET /questions/:id/history, POST /generate.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, clip, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, useUnitOptions } from "../ui61";
import { NumBox, Section, Stat, Stats, useResult, whole } from "../ui62";
import { Timeline } from "../ui58";
import { Q } from "./qbkRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const TYPE_NAME: Record<string, string> = {
  mcq: "Multiple choice",
  mcq_multi: "Several correct answers",
  true_false: "True or false",
  short: "Short answer",
  essay: "Essay",
  fill_blank: "Fill the blank",
  matching: "Matching",
  numeric: "Number",
};
const typeName = (t: string) => TYPE_NAME[t] ?? t.replace(/_/g, " ");
const state = (q: Rec) =>
  str(q.archivedAt) ? "retired" : str(q.approvedById) ? "approved" : "pending";

export function UnitPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const u = useUnitOptions();
  return (
    <Choose1
      label="Which unit’s bank?"
      value={value}
      onChange={onChange}
      options={u.options}
      none={u.busy ? "Loading units…" : "Choose a unit…"}
      wide
    />
  );
}

function Summary({ unitId, reloadKey }: { unitId: string; reloadKey: number }) {
  const s = useGet<Rec>(unitId ? Q.getQuestionsSummary(unitId) : null, [unitId, reloadKey]);
  return (
    <Loaded q={s}>
      {(d) => {
        const total = num(d.total);
        const approved = num(d.approved);
        const share = total ? Math.round((approved / total) * 100) : 0;
        const byDiff = asArr<Rec>(d.byDifficulty);
        const byTopic = asArr<Rec>(d.byTopic);
        const thin = byTopic.filter((t) => num(t.count) < 3);
        return (
          <div className="space-y-3">
            <Stats>
              <Stat label="All questions" value={total} />
              <Stat
                label="Approved"
                value={`${approved} (${share}%)`}
                tone={share >= 70 ? "ok" : "warn"}
              />
              <Stat
                label="Waiting for approval"
                value={num(d.pending)}
                tone={num(d.pending) > 0 ? "warn" : "neutral"}
              />
              <Stat label="Retired" value={num(d.retired)} />
            </Stats>
            {byDiff.length > 0 && (
              <Tally items={byDiff.map((r) => ({ k: str(r.key), v: num(r.count) }))} />
            )}
            {thin.length > 0 && (
              <Banner tone="warn" title="Topics with fewer than 3 questions">
                {thin.map((t) => `${str(t.key)} (${num(t.count)})`).join(", ")}. A paper drawn from
                these will repeat the same items for every sitting.
              </Banner>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

function HistoryView({ id }: { id: string }) {
  const h = useGet<Rec>(Q.getQuestionsHistory(id), [id]);
  return (
    <Loaded q={h}>
      {(d) => {
        const events = asArr<Rec>(d.events);
        const versions = asArr<Rec>(d.versions);
        return (
          <div className="space-y-3 rounded border border-line bg-sand/40 p-3">
            <p className="text-sm font-medium">
              Version {num(d.currentVersion, 1)} is the current wording.
            </p>
            <Timeline
              items={events.map((e, i) => ({
                id: `${i}`,
                at: str(e.at),
                title: str(e.action).replace(/[._]/g, " "),
                note: str(e.by) ? `by ${str(e.by)}` : undefined,
              }))}
              empty="No recorded changes yet."
            />
            {versions.length > 0 && (
              <details>
                <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-medium">
                  Earlier versions ({versions.length})
                </summary>
                <ul className="space-y-2">
                  {versions.map((v) => {
                    const snap = rec(v.snapshot);
                    return (
                      <li
                        key={num(v.version)}
                        className="rounded border border-line bg-white p-2 text-sm"
                      >
                        <div className="flex justify-between text-xs text-ink/60">
                          <span>Version {num(v.version)}</span>
                          <span>{stamp(str(v.editedAt))}</span>
                        </div>
                        <p className="mt-1">{clip(str(snap.prompt), 240)}</p>
                        {Array.isArray(snap.options) && snap.options.length > 0 && (
                          <p className="text-xs text-ink/60">
                            Options: {(snap.options as unknown[]).map(String).join(" · ")}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

export function BankPanel({ canApprove }: { canApprove: boolean }) {
  const [unitId, setUnitId] = useState("");
  const [status, setStatus] = useState<"all" | "approved" | "pending" | "retired">("all");
  const [difficulty, setDifficulty] = useState("");
  const [text, setText] = useState("");
  const [mine, setMine] = useState(false);
  const [n, setN] = useState(0);
  const [open, setOpen] = useState("");
  const [why, setWhy] = useState<Record<string, string>>({});
  const act = useAction(() => setN((x) => x + 1));
  const qs = useMemo(() => {
    const p = new URLSearchParams({ status });
    if (difficulty) p.set("difficulty", difficulty);
    if (text.trim()) p.set("q", text.trim());
    if (mine) p.set("mine", "1");
    p.set("take", "100");
    return p.toString();
  }, [status, difficulty, text, mine]);
  const list = useGet<unknown>(unitId ? `${Q.getQuestions(unitId)}?${qs}` : null, [unitId, qs, n]);
  const rows = rowsOf(list.data, "items", "questions");

  return (
    <div className="space-y-4">
      <UnitPicker
        value={unitId}
        onChange={(v) => {
          setUnitId(v);
          setOpen("");
        }}
      />
      {!unitId ? (
        <Empty>Choose a unit to see its questions.</Empty>
      ) : (
        <>
          <Summary unitId={unitId} reloadKey={n} />
          <Section title="Questions">
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Show"
                value={status}
                onChange={(v) => setStatus(v as typeof status)}
                options={[
                  { id: "all", label: "Everything" },
                  { id: "approved", label: "Approved" },
                  { id: "pending", label: "Waiting for approval" },
                  { id: "retired", label: "Retired" },
                ]}
              />
              <Select
                label="Difficulty"
                value={difficulty}
                onChange={setDifficulty}
                none="Any"
                options={[
                  { id: "easy", label: "Easy" },
                  { id: "medium", label: "Medium" },
                  { id: "hard", label: "Hard" },
                ]}
              />
              <Field
                label="Words in the question"
                value={text}
                onChange={setText}
                placeholder="Search the wording"
              />
            </div>
            <Check label="Only the questions I wrote" checked={mine} onChange={setMine} />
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
            <Loaded q={list}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No questions match.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {rows.map((q) => {
                      const id = str(q.id);
                      const st = state(q);
                      const reason = why[id] ?? "";
                      return (
                        <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium">{clip(str(q.prompt), 140)}</span>
                            <StatusPill status={st === "pending" ? "pending" : st} />
                          </div>
                          <p className="mt-1 text-xs text-ink/60">
                            {typeName(str(q.type))} · {str(q.difficulty) || "medium"} ·{" "}
                            {num(q.marks, 1)} mark{num(q.marks, 1) === 1 ? "" : "s"}
                            {str(q.topic) && ` · ${str(q.topic)}`} · version {num(q.version, 1)}
                          </p>
                          <div className="mt-2 flex flex-wrap items-end gap-2">
                            <Go quiet onClick={() => setOpen(open === id ? "" : id)}>
                              {open === id ? "Hide history" : "History"}
                            </Go>
                            {canApprove && st === "pending" && (
                              <Go
                                busy={act.busy}
                                onClick={() =>
                                  void act.run(
                                    Q.patchQuestionsApprove(id),
                                    "PATCH",
                                    undefined,
                                    "Approved.",
                                  )
                                }
                              >
                                Approve
                              </Go>
                            )}
                            {st !== "retired" && (
                              <div className="min-w-[14rem] flex-1">
                                <Field
                                  label="Reason (needed to withdraw approval)"
                                  value={reason}
                                  onChange={(v) => setWhy({ ...why, [id]: v })}
                                  max={500}
                                />
                              </div>
                            )}
                            {canApprove && st === "approved" && (
                              <TwoStep
                                label="Withdraw approval"
                                sure="Yes, withdraw"
                                disabled={reason.trim().length < 3}
                                onYes={() =>
                                  void act.run(
                                    Q.patchQuestionsUnapprove(id),
                                    "PATCH",
                                    { reason: reason.trim() },
                                    "Approval withdrawn.",
                                  )
                                }
                              />
                            )}
                            {st !== "retired" && (
                              <TwoStep
                                label="Retire"
                                sure="Yes, retire"
                                danger
                                onYes={() =>
                                  void act.run(
                                    Q.postQuestionsRetire(id),
                                    "POST",
                                    reason.trim() ? { reason: reason.trim() } : {},
                                    "Question retired.",
                                  )
                                }
                              />
                            )}
                            {st === "retired" && (
                              <Go
                                busy={act.busy}
                                onClick={() =>
                                  void act.run(
                                    Q.postQuestionsRestore(id),
                                    "POST",
                                    undefined,
                                    "Question restored to the bank.",
                                  )
                                }
                              >
                                Bring back
                              </Go>
                            )}
                          </div>
                          {st !== "retired" &&
                            canApprove &&
                            st === "approved" &&
                            reason.trim().length < 3 && (
                              <p className="mt-1 text-xs text-ink/60">
                                Withdrawing approval is off until you write a reason of at least 3
                                letters.
                              </p>
                            )}
                          {open === id && (
                            <div className="mt-3">
                              <HistoryView id={id} />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )
              }
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

export function CalibrationPanel() {
  const [unitId, setUnitId] = useState("");
  const [only, setOnly] = useState(true);
  const q = useGet<unknown>(
    `${Q.getQuestionsAnalytics}${unitId ? `?unitId=${encodeURIComponent(unitId)}` : ""}`,
    [unitId],
  );
  const rows = rowsOf(q.data, "items", "questions");
  const shown = rows
    .filter((r) => (only ? bool(r.miscalibrated) : true))
    .sort((a, b) => num(a.observedCorrectRate, 2) - num(b.observedCorrectRate, 2));
  const enough = rows.filter((r) => bool(r.enoughData)).length;
  return (
    <div className="space-y-4">
      <Banner>
        Learners’ real answers show how hard a question is. A question labelled easy that most
        people get wrong, or one labelled hard that nearly everyone gets right, is worth a second
        look. Marks come only from answers that have been marked.
      </Banner>
      <UnitPicker value={unitId} onChange={setUnitId} />
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Tally
              items={[
                { k: "Questions with enough answers", v: `${enough} of ${rows.length}` },
                {
                  k: "Do not match their label",
                  v: rows.filter((r) => bool(r.miscalibrated)).length,
                  tone: rows.some((r) => bool(r.miscalibrated)) ? "warn" : "ok",
                },
              ]}
            />
            <Check
              label="Only questions that do not match their label"
              checked={only}
              onChange={setOnly}
            />
            {shown.length === 0 ? (
              <Empty>
                {only
                  ? "Every question with enough data matches its label."
                  : "No questions have been answered yet."}
              </Empty>
            ) : (
              <ul className="space-y-2">
                {shown.map((r) => {
                  const rate =
                    r.observedCorrectRate === null || r.observedCorrectRate === undefined
                      ? null
                      : Math.round(num(r.observedCorrectRate) * 100);
                  return (
                    <li
                      key={str(r.questionId)}
                      className="rounded border border-line bg-white p-3 text-sm"
                    >
                      <p className="font-medium">{clip(str(r.prompt), 150)}</p>
                      <p className="mt-1 text-xs text-ink/70">
                        Labelled <b>{str(r.labeledDifficulty)}</b>
                        {bool(r.enoughData) ? (
                          <>
                            {" "}
                            · behaves like <b>{str(r.observedDifficulty)}</b> ({rate}% right)
                          </>
                        ) : (
                          " · not enough marked answers yet"
                        )}
                        {" · "}used {num(r.timesUsed)} time{num(r.timesUsed) === 1 ? "" : "s"}
                      </p>
                      {rate !== null && (
                        <div
                          className="mt-2 h-2 w-full rounded bg-sand"
                          role="img"
                          aria-label={`${rate}% answered correctly`}
                        >
                          <div
                            className={`h-2 rounded ${bool(r.miscalibrated) ? "bg-gold-dark" : "bg-forest"}`}
                            style={{ width: `${rate}%` }}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}

export function PaperBuilderPanel() {
  const [unitId, setUnitId] = useState("");
  const [mode, setMode] = useState<"count" | "mix">("count");
  const [count, setCount] = useState("20");
  const [easy, setEasy] = useState("5");
  const [medium, setMedium] = useState("10");
  const [hard, setHard] = useState("5");
  const sum = useGet<Rec>(unitId ? Q.getQuestionsSummary(unitId) : null, [unitId]);
  const out = useResult<Rec>();
  const n = whole(count);
  const e = whole(easy),
    m = whole(medium),
    h = whole(hard);
  const diffCount = (k: string) =>
    num(asArr<Rec>(sum.data?.byDifficulty).find((r) => str(r.key) === k)?.count);
  const approved = num(sum.data?.approved);
  const problem = !unitId
    ? "Choose a unit."
    : mode === "count"
      ? n === null || n < 1
        ? "Enter how many questions you want."
        : n > approved
          ? `Only ${approved} approved questions exist for this unit.`
          : ""
      : e === null || m === null || h === null
        ? "Enter a number in each box (0 is fine)."
        : e + m + h < 1
          ? "Ask for at least one question."
          : "";
  const questions = asArr<Rec>(out.data?.questions);

  function plainPaper() {
    return questions
      .map((q, i) => {
        const opts = asArr<unknown>(q.options)
          .map((o, k) => `   ${String.fromCharCode(65 + k)}. ${String(o)}`)
          .join("\n");
        return `${i + 1}. ${str(q.prompt)} [${num(q.marks, 1)}]${opts ? `\n${opts}` : ""}`;
      })
      .join("\n\n");
  }

  return (
    <div className="space-y-4">
      <Banner>
        This draws a fresh random paper from <b>approved</b> questions only and mixes the order of
        the options. It does not save anything; copy it or print it, then create the assessment from
        it.
      </Banner>
      <UnitPicker value={unitId} onChange={setUnitId} />
      {unitId && sum.data && (
        <Tally
          items={[
            { k: "Approved", v: approved },
            { k: "Easy", v: diffCount("easy") },
            { k: "Medium", v: diffCount("medium") },
            { k: "Hard", v: diffCount("hard") },
          ]}
        />
      )}
      <FormCard
        title="Draw a paper"
        submit="Draw the paper"
        busy={out.busy}
        err={out.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body =
            mode === "count"
              ? { unitId, count: n }
              : {
                  unitId,
                  count: (e ?? 0) + (m ?? 0) + (h ?? 0),
                  difficultyMix: { easy: e ?? 0, medium: m ?? 0, hard: h ?? 0 },
                };
          await out.run(Q.postGenerate, "POST", body);
        }}
      >
        {problem && <p className="text-xs text-ink/60">Drawing is off because: {problem}</p>}
        <Segmented
          name="paper-mode"
          value={mode}
          onChange={setMode}
          options={[
            { id: "count", label: "Any difficulty" },
            { id: "mix", label: "Choose the mix" },
          ]}
        />
        {mode === "count" ? (
          <NumBox label="How many questions" value={count} onChange={setCount} min={1} max={500} />
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <NumBox label="Easy" value={easy} onChange={setEasy} min={0} />
            <NumBox label="Medium" value={medium} onChange={setMedium} min={0} />
            <NumBox label="Hard" value={hard} onChange={setHard} min={0} />
          </div>
        )}
      </FormCard>
      {out.data && (
        <Panel
          title={`Drawn paper — ${questions.length} questions, ${num(out.data.totalMarks)} marks`}
          action={
            <Go quiet onClick={() => void navigator.clipboard?.writeText(plainPaper())}>
              Copy as text
            </Go>
          }
        >
          <ol className="space-y-3">
            {questions.map((q, i) => (
              <li key={str(q.id) || i} className="rounded border border-line bg-white p-3 text-sm">
                <p>
                  <span className="mr-2 font-medium">{i + 1}.</span>
                  {str(q.prompt)} <span className="text-xs text-ink/60">[{num(q.marks, 1)}]</span>
                </p>
                {asArr<unknown>(q.options).length > 0 && (
                  <ul className="mt-1 list-none space-y-0.5 pl-6 text-ink/80">
                    {asArr<unknown>(q.options).map((o, k) => (
                      <li key={k}>
                        {String.fromCharCode(65 + k)}. {String(o)}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1 text-xs text-ink/55">
                  {typeName(str(q.type))} · {str(q.difficulty)}
                </p>
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </div>
  );
}
