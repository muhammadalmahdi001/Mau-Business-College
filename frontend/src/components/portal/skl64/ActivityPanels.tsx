// A64 SKL — practice activities: browsing and attempting them, seeing past attempts, marking what needs a person, and writing new ones.
// Real routes (under /registry-skl42): GET /activities, GET /activities/:id, GET /activities/:id/access, POST /activities/:id/attempts, POST /programming/:id/submit,
// GET /programming/attempts/:id, GET /attempts/mine, GET /activities/:id/my-attempts, GET /activities/:id/all-attempts, GET /activities/:id/grading-queue,
// POST /attempts/:id/grade, POST /activities/:id (create by kind), POST /activities/:id/publish.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Meter, StatusPill, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, RowGrid, Select, State } from "../ui60";
import { AutoTable, Choose1, useCourseList } from "../ui61";
import { NumBox, Section, useResult, whole } from "../ui62";
import { S } from "./sklRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
export const KIND_LABEL: Record<string, string> = {
  multiple_choice: "Multiple choice",
  matching: "Matching",
  ordering: "Put in order",
  fill_blank: "Fill in the blanks",
  referencing: "Referencing",
  source_evaluation: "Judging sources",
  spreadsheet: "Spreadsheet",
  word_processing: "Word processing",
  presentation: "Presentation",
  accounting: "Accounting",
  business_plan: "Business plan",
  data_analysis: "Data analysis",
  programming: "Programming",
};
const PLAYABLE = ["multiple_choice", "matching", "ordering", "fill_blank", "programming"];

const shuffled = <T,>(a: T[]): T[] => {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
};

export function ActivitiesPanel() {
  const courses = useCourseList();
  const [kind, setKind] = useState("");
  const [courseId, setCourseId] = useState("");
  const [open, setOpen] = useState("");
  const qs = new URLSearchParams();
  if (kind) qs.set("kind", kind);
  if (courseId) qs.set("courseId", courseId);
  const list = useGet<unknown>(`${S.getActivities}?${qs.toString()}`, [kind, courseId]);
  const rows = rowsOf(list.data, "items", "activities");
  return (
    <div className="space-y-4">
      <Banner>
        Practice that gives you feedback straight away. You can try again within the attempts
        allowed, and each attempt shows what was right and what to check.
      </Banner>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Kind"
          value={kind}
          onChange={setKind}
          none="All kinds"
          options={Object.entries(KIND_LABEL).map(([id, label]) => ({ id, label }))}
        />
        <Choose1
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="All courses"
          wide
        />
      </div>
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No practice activities match.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((a) => (
                <li key={str(a.id)}>
                  <button
                    type="button"
                    aria-expanded={open === str(a.id)}
                    onClick={() => setOpen(open === str(a.id) ? "" : str(a.id))}
                    className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 rounded border border-line bg-white px-3 py-2 text-left text-sm"
                  >
                    <span>
                      <span className="font-medium">{str(a.title)}</span>
                      <span className="block text-xs text-ink/60">
                        {KIND_LABEL[str(a.kind)] ?? str(a.kind)}
                        {str(a.difficulty) && ` · ${str(a.difficulty)}`}
                        {str(a.skill) && ` · ${str(a.skill).replace(/_/g, " ")}`}
                      </span>
                    </span>
                    {a.bestPct !== undefined && a.bestPct !== null && (
                      <span className="text-xs">Best {Math.round(num(a.bestPct))}%</span>
                    )}
                  </button>
                  {open === str(a.id) && (
                    <div className="mt-2">
                      <ActivityPlayer id={str(a.id)} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function ActivityPlayer({ id }: { id: string }) {
  const q = useGet<unknown>(S.getActivitiesById(id), [id]);
  const access = useGet<unknown>(S.getActivitiesAccess(id), [id]);
  const a = rec(q.data);
  const kind = str(a.kind);
  const st = rec(a.attemptState ?? a.state);
  const acc = rec(access.data);
  return (
    <Panel title={str(a.title, "Activity")}>
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <p className="whitespace-pre-wrap text-sm">{str(a.instructions)}</p>
            <Tally
              items={[
                {
                  k: "Attempts used",
                  v: `${asArr<unknown>(a.pastAttempts ?? a.attempts).length}${a.maxAttempts ? ` of ${num(a.maxAttempts)}` : ""}`,
                },
                {
                  k: "Time limit",
                  v: acc.timeLimitMins ? `${num(acc.timeLimitMins)} min` : "None",
                },
              ]}
            />
            {acc.dragDropReplacedByKeys === true && (
              <State tone="neutral">Drag and drop is replaced by buttons for you.</State>
            )}
            {st.canAttempt === false ? (
              <State tone="warn">You have used all your attempts.</State>
            ) : kind === "programming" ? (
              <CodeAnswer id={id} />
            ) : PLAYABLE.includes(kind) ? (
              <Answer id={id} kind={kind} config={rec(a.config)} />
            ) : (
              <State tone="neutral">
                {KIND_LABEL[kind] ?? kind} activities use a practice tool. Open the “Practice tools”
                tab to try the same kind of task with instant checks.
              </State>
            )}
          </div>
        )}
      </Loaded>
    </Panel>
  );
}

function Answer({ id, kind, config }: { id: string; kind: string; config: Rec }) {
  const [ans, setAns] = useState<Record<string, unknown>>({});
  const [started] = useState(() => new Date().toISOString());
  const res = useResult<Rec>();
  const questions = asArr<Rec>(config.questions);
  const pairs = asArr<Rec>(config.pairs);
  const items = asArr<unknown>(config.items).map(String);
  const blanks = asArr<Rec>(config.blanks);
  const rights = useMemo(
    () =>
      shuffled(
        asArr<unknown>(config.rights).length
          ? asArr<unknown>(config.rights).map(String)
          : pairs.map((p) => str(p.right)).filter(Boolean),
      ),
    [],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const initialOrder = useMemo(() => shuffled(items), []); // eslint-disable-line react-hooks/exhaustive-deps
  const order = (ans.order as string[] | undefined) ?? initialOrder;
  const r = rec(res.data);
  const feedback = asArr<Rec>(r.feedback ?? rec(r.graded).feedback);
  const move = (i: number, d: number) => {
    const next = [...order];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setAns({ ...ans, order: next });
  };
  const complete =
    kind === "multiple_choice"
      ? questions.every(
          (_, i) =>
            ans[String(i)] !== undefined &&
            (!Array.isArray(ans[String(i)]) || (ans[String(i)] as unknown[]).length > 0),
        )
      : kind === "matching"
        ? pairs.every((p) => ans[str(p.left)])
        : kind === "fill_blank"
          ? blanks.every((b) => String(ans[str(b.id)] ?? "").trim())
          : true;
  return (
    <div className="space-y-3">
      {kind === "multiple_choice" &&
        questions.map((qq, i) => {
          const multi = Array.isArray(qq.answer) || bool(qq.multiple);
          const cur = ans[String(i)];
          return (
            <fieldset key={i} className="rounded border border-line bg-white p-3">
              <legend className="px-1 text-sm font-medium">
                {i + 1}. {str(qq.prompt)}
              </legend>
              {asArr<unknown>(qq.options).map((o, k) => {
                const label = typeof o === "string" ? o : str(rec(o).text ?? rec(o).label);
                const value = typeof o === "string" ? k : num(rec(o).value ?? rec(o).index, k);
                const checked = multi
                  ? Array.isArray(cur) && (cur as number[]).includes(value)
                  : cur === value;
                return (
                  <label key={k} className="flex min-h-[44px] items-center gap-2 text-sm">
                    <input
                      type={multi ? "checkbox" : "radio"}
                      name={`mc-${i}`}
                      checked={checked}
                      onChange={(e) =>
                        setAns({
                          ...ans,
                          [String(i)]: multi
                            ? e.target.checked
                              ? [...((cur as number[]) ?? []), value]
                              : ((cur as number[]) ?? []).filter((x) => x !== value)
                            : value,
                        })
                      }
                    />
                    {label}
                  </label>
                );
              })}
            </fieldset>
          );
        })}
      {kind === "matching" &&
        pairs.map((p) => (
          <label key={str(p.left)} className="block text-sm font-medium">
            {str(p.left)}
            <select
              value={String(ans[str(p.left)] ?? "")}
              onChange={(e) => setAns({ ...ans, [str(p.left)]: e.target.value })}
              className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
            >
              <option value="">Choose…</option>
              {rights.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
        ))}
      {kind === "ordering" && (
        <ol className="space-y-1">
          {order.map((it, i) => (
            <li
              key={`${it}-${i}`}
              className="flex items-center gap-2 rounded border border-line bg-white p-2 text-sm"
            >
              <span className="w-6 text-center text-xs text-ink/60">{i + 1}</span>
              <span className="flex-1">{it}</span>
              <button
                type="button"
                aria-label={`Move “${it}” up`}
                disabled={i === 0}
                className="min-h-[44px] min-w-[44px] rounded border border-line disabled:opacity-40"
                onClick={() => move(i, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move “${it}” down`}
                disabled={i === order.length - 1}
                className="min-h-[44px] min-w-[44px] rounded border border-line disabled:opacity-40"
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
            </li>
          ))}
        </ol>
      )}
      {kind === "fill_blank" && (
        <div className="space-y-2">
          {str(config.text) && <p className="whitespace-pre-wrap text-sm">{str(config.text)}</p>}
          {blanks.map((b) => (
            <Field
              key={str(b.id)}
              label={str(b.label, `Blank ${str(b.id)}`)}
              value={String(ans[str(b.id)] ?? "")}
              onChange={(v) => setAns({ ...ans, [str(b.id)]: v })}
            />
          ))}
        </div>
      )}
      {!complete && <p className="text-xs text-ink/60">Answer every question to submit.</p>}
      <Go
        busy={res.busy}
        disabled={!complete}
        onClick={() =>
          void res.run(S.postActivitiesAttempts(id), "POST", {
            answers: kind === "ordering" ? { order } : ans,
            startedAt: started,
          })
        }
      >
        Submit my answers
      </Go>
      {res.err && <State tone="danger">{res.err}</State>}
      {res.data && (
        <div className="space-y-2">
          <Meter
            value={num(r.pct ?? rec(r.graded).pct)}
            max={100}
            label={`${Math.round(num(r.pct ?? rec(r.graded).pct))}% — ${num(r.score ?? rec(r.graded).score)} of ${num(r.max ?? rec(r.graded).max)}`}
          />
          {feedback.length > 0 && (
            <ul className="space-y-1 text-sm">
              {feedback.map((f, i) => (
                <li key={i} className={bool(f.ok) ? "text-green-800" : "text-red-700"}>
                  {bool(f.ok) ? "✓" : "✗"} {str(f.message)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function CodeAnswer({ id }: { id: string }) {
  const [code, setCode] = useState("");
  const [started] = useState(() => new Date().toISOString());
  const send = useResult<Rec>();
  const status = useGet<unknown>(
    send.data ? S.getProgrammingAttempts(str(rec(send.data).attemptId ?? rec(send.data).id)) : null,
    [send.data],
  );
  const s = rec(status.data);
  return (
    <div className="space-y-3">
      <Field label="Your code" value={code} onChange={setCode} area rows={12} max={200000} />
      <Go
        busy={send.busy}
        disabled={!code.trim()}
        onClick={() =>
          void send.run(S.postProgrammingSubmit(id), "POST", { code, startedAt: started })
        }
      >
        Run and submit
      </Go>
      {send.err && <State tone="danger">{send.err}</State>}
      {send.data && (
        <State tone="ok">Your code was sent to be run. Results appear below when ready.</State>
      )}
      {send.data && (
        <Loaded q={status}>
          {() => (
            <Tally
              items={[
                { k: "State", v: str(s.status, "waiting") },
                { k: "Score", v: s.score === undefined ? "—" : `${num(s.score)} of ${num(s.max)}` },
              ]}
            />
          )}
        </Loaded>
      )}
      {send.data && (
        <Go quiet onClick={status.reload}>
          Check again
        </Go>
      )}
    </div>
  );
}

export function MyAttemptsPanel() {
  const q = useGet<unknown>(S.getAttemptsMine);
  const [aid, setAid] = useState("");
  const one = useGet<unknown>(aid ? S.getActivitiesMyAttempts(aid) : null, [aid]);
  const rows = rowsOf(q.data, "items", "attempts");
  const mine = rowsOf(one.data, "items", "attempts");
  return (
    <div className="space-y-4">
      <Banner>
        Everything you have tried, with your best result. Choose an activity to see each attempt.
      </Banner>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>You have not made any attempts yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <li
                  key={i}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                >
                  <span>
                    <span className="font-medium">{str(r.title ?? r.activityTitle)}</span>
                    <span className="block text-xs text-ink/60">
                      {KIND_LABEL[str(r.kind)] ?? str(r.kind)} · {num(r.attempts ?? r.count)}{" "}
                      attempt(s) · {stamp(str(r.lastAt ?? r.submittedAt))}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span>
                      {r.bestPct !== undefined
                        ? `${Math.round(num(r.bestPct))}%`
                        : r.finalScore !== undefined
                          ? `${num(r.finalScore)}/${num(r.maxScore)}`
                          : ""}
                    </span>
                    {str(r.activityId ?? r.id) && (
                      <Go quiet onClick={() => setAid(str(r.activityId ?? r.id))}>
                        Each attempt
                      </Go>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {aid && (
        <Section title="Attempts on this activity">
          <Loaded q={one}>
            {() => (
              <AutoTable
                caption="Attempts"
                rows={mine.map((m) => ({
                  "#": num(m.attemptNo),
                  Score: `${num(m.finalScore)} of ${num(m.maxScore)}`,
                  When: stamp(str(m.submittedAt)),
                }))}
                empty="No attempts."
              />
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function GradingPanel() {
  const [aid, setAid] = useState("");
  const list = useGet<unknown>(`${S.getActivities}?`, []);
  const acts = rowsOf(list.data, "items", "activities");
  const [n, setN] = useState(0);
  const queue = useGet<unknown>(aid ? S.getActivitiesGradingQueue(aid) : null, [aid, n]);
  const all = useGet<unknown>(aid ? S.getActivitiesAllAttempts(aid) : null, [aid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [score, setScore] = useState("");
  const [fb, setFb] = useState("");
  const q = rowsOf(queue.data, "items", "queue");
  const attempts = rowsOf(all.data, "items", "attempts");
  const s = Number(score);
  return (
    <div className="space-y-4">
      <Banner>
        Practice that a computer cannot fully judge waits here for a person. Give a mark and a
        comment; the learner sees both. You can also change a computer-graded mark if it was unfair.
      </Banner>
      <Choose1
        label="Activity"
        value={aid}
        onChange={(v) => {
          setAid(v);
          setOpen("");
        }}
        options={acts.map((a) => ({
          id: str(a.id),
          label: `${str(a.title)} (${KIND_LABEL[str(a.kind)] ?? str(a.kind)})`,
        }))}
        none={list.busy ? "Loading…" : "Choose an activity…"}
        wide
      />
      {aid && (
        <>
          <Section title={`Waiting for a mark (${q.length})`}>
            <Loaded q={queue}>
              {() =>
                q.length === 0 ? (
                  <Empty>Nothing is waiting.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {q.map((a) => (
                      <li
                        key={str(a.id)}
                        className="rounded border border-line bg-white p-3 text-sm"
                      >
                        <p className="font-medium">
                          {str(a.studentName)}{" "}
                          <span className="text-xs text-ink/60">
                            attempt {num(a.attemptNo)} · {stamp(str(a.submittedAt))}
                          </span>
                        </p>
                        {open === str(a.id) ? (
                          <div className="mt-2 space-y-2 border-t border-line pt-2">
                            <NumBox
                              label="Mark"
                              value={score}
                              onChange={setScore}
                              min={0}
                              step={0.5}
                              suffix={a.maxScore ? `of ${num(a.maxScore)}` : undefined}
                            />
                            <Field
                              label="Comment (optional)"
                              value={fb}
                              onChange={setFb}
                              area
                              rows={2}
                              max={1000}
                            />
                            <div className="flex gap-2">
                              <Go
                                busy={act.busy}
                                disabled={
                                  score === "" ||
                                  !Number.isFinite(s) ||
                                  s < 0 ||
                                  (!!a.maxScore && s > num(a.maxScore))
                                }
                                onClick={async () => {
                                  if (
                                    await act.run(
                                      S.postAttemptsGrade(str(a.id)),
                                      "POST",
                                      { score: s, feedback: fb.trim() || undefined },
                                      "Marked.",
                                    )
                                  ) {
                                    setOpen("");
                                    setScore("");
                                    setFb("");
                                  }
                                }}
                              >
                                Save the mark
                              </Go>
                              <Go quiet onClick={() => setOpen("")}>
                                Cancel
                              </Go>
                            </div>
                          </div>
                        ) : (
                          <Go
                            quiet
                            onClick={() => {
                              setOpen(str(a.id));
                              setScore("");
                              setFb("");
                            }}
                          >
                            Mark it
                          </Go>
                        )}
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
            {act.err && <State tone="danger">{act.err}</State>}
          </Section>
          <Section title="Every attempt">
            <Loaded q={all}>
              {() => (
                <AutoTable
                  caption="All attempts"
                  rows={attempts.map((a) => ({
                    Learner: str(a.studentName).slice(0, 30),
                    "#": num(a.attemptNo),
                    Score: `${num(a.finalScore)} of ${num(a.maxScore)}`,
                    When: stamp(str(a.submittedAt)),
                  }))}
                  empty="Nobody has tried it yet."
                  max={4}
                />
              )}
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

type Q = Record<string, string>;
const AUTHOR_KINDS = ["multiple_choice", "matching", "ordering", "fill_blank"];

export function AuthorPanel() {
  const courses = useCourseList();
  const [kind, setKind] = useState("multiple_choice");
  const [title, setTitle] = useState("");
  const [instr, setInstr] = useState("");
  const [courseId, setCourseId] = useState("");
  const [diff, setDiff] = useState("medium");
  const [maxAttempts, setMaxAttempts] = useState("3");
  const [questions, setQuestions] = useState<Q[]>([{ prompt: "", options: "", answer: "" }]);
  const [pairs, setPairs] = useState<Q[]>([
    { left: "", right: "" },
    { left: "", right: "" },
  ]);
  const [items, setItems] = useState<Q[]>([{ text: "" }, { text: "" }]);
  const [text, setText] = useState("");
  const [blanks, setBlanks] = useState<Q[]>([{ id: "b1", accept: "" }]);
  const [n, setN] = useState(0);
  const mineList = useGet<unknown>(`${S.getActivities}?${courseId ? `courseId=${courseId}` : ""}`, [
    n,
    courseId,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const pub = useAction(() => setN((x) => x + 1));
  const ma = whole(maxAttempts);

  const built = useMemo(() => {
    if (kind === "multiple_choice") {
      const out = [];
      for (const [i, q] of questions.entries()) {
        const opts = (q.options ?? "")
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
        const ans = (q.answer ?? "")
          .split(",")
          .map((s) => Number(s.trim()) - 1)
          .filter((x) => Number.isInteger(x));
        if (!(q.prompt ?? "").trim()) return { problem: `Question ${i + 1} needs its text.` };
        if (opts.length < 2)
          return { problem: `Question ${i + 1} needs at least two choices (one per line).` };
        if (ans.length === 0 || ans.some((x) => x < 0 || x >= opts.length))
          return {
            problem: `Question ${i + 1}: type the number of the right choice (several numbers with commas).`,
          };
        out.push({
          prompt: q.prompt.trim(),
          options: opts,
          answer: ans.length === 1 ? ans[0] : ans,
        });
      }
      return { config: { questions: out } };
    }
    if (kind === "matching") {
      const p = pairs.filter((x) => (x.left ?? "").trim() || (x.right ?? "").trim());
      if (p.length < 2 || p.some((x) => !(x.left ?? "").trim() || !(x.right ?? "").trim()))
        return { problem: "Give at least two complete pairs." };
      return { config: { pairs: p.map((x) => ({ left: x.left.trim(), right: x.right.trim() })) } };
    }
    if (kind === "ordering") {
      const it = items.map((x) => (x.text ?? "").trim()).filter(Boolean);
      return it.length < 2
        ? { problem: "List at least two items, in the correct order." }
        : { config: { items: it } };
    }
    const b = blanks.filter((x) => (x.id ?? "").trim());
    if (b.length === 0) return { problem: "Add at least one blank." };
    if (
      b.some(
        (x) =>
          !(x.accept ?? "")
            .split("|")
            .map((s) => s.trim())
            .filter(Boolean).length,
      )
    )
      return { problem: "Every blank needs at least one accepted answer." };
    return {
      config: {
        text: text.trim(),
        blanks: b.map((x) => ({
          id: x.id.trim(),
          accept: x.accept
            .split("|")
            .map((s) => s.trim())
            .filter(Boolean),
        })),
      },
    };
  }, [kind, questions, pairs, items, text, blanks]);

  const problem =
    title.trim().length < 3
      ? "Give the activity a title."
      : instr.trim().length < 10
        ? "Write the instructions (at least 10 letters)."
        : ma === null || ma < 1 || ma > 20
          ? "Attempts are 1 to 20."
          : (built.problem ?? "");
  const rows = rowsOf(mineList.data, "items", "activities");
  return (
    <div className="space-y-4">
      <Banner>
        Write a practice activity with an answer key. The system checks the key before saving. It
        stays hidden from learners until you publish it.
      </Banner>
      <FormCard
        title="New activity"
        submit="Save the activity"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            S.postActivities(kind),
            "POST",
            {
              title: title.trim(),
              instructions: instr.trim(),
              ...(courseId ? { courseId } : {}),
              difficulty: diff,
              config: built.config,
              maxAttempts: ma,
            },
            "Saved as a draft. Publish it below when it is ready.",
          );
          if (ok) {
            setTitle("");
            setInstr("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <Select
          label="Kind"
          value={kind}
          onChange={setKind}
          options={AUTHOR_KINDS.map((k) => ({ id: k, label: KIND_LABEL[k] }))}
        />
        <Field label="Title" value={title} onChange={setTitle} max={160} />
        <Field
          label="Instructions for the learner"
          value={instr}
          onChange={setInstr}
          area
          rows={3}
          max={4000}
        />
        <Choose1
          label="Course (optional)"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="Not tied to a course"
          wide
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Difficulty"
            value={diff}
            onChange={setDiff}
            options={[
              { id: "easy", label: "Easy" },
              { id: "medium", label: "Medium" },
              { id: "hard", label: "Hard" },
            ]}
          />
          <NumBox
            label="Attempts allowed"
            value={maxAttempts}
            onChange={setMaxAttempts}
            min={1}
            max={20}
          />
        </div>
        {kind === "multiple_choice" && (
          <RowGrid
            label="Questions"
            columns={[
              { key: "prompt", head: "Question", width: "w-1/3" },
              { key: "options", head: "Choices, one per line" },
              { key: "answer", head: "Right choice number(s)", width: "w-24" },
            ]}
            rows={questions}
            onChange={setQuestions}
            blank={{ prompt: "", options: "", answer: "" }}
            max={30}
            addLabel="Add a question"
          />
        )}
        {kind === "matching" && (
          <RowGrid
            label="Pairs"
            columns={[
              { key: "left", head: "Left side" },
              { key: "right", head: "Matches with" },
            ]}
            rows={pairs}
            onChange={setPairs}
            blank={{ left: "", right: "" }}
            max={20}
            addLabel="Add a pair"
          />
        )}
        {kind === "ordering" && (
          <RowGrid
            label="Items in the correct order"
            columns={[{ key: "text", head: "Item" }]}
            rows={items}
            onChange={setItems}
            blank={{ text: "" }}
            max={20}
            addLabel="Add an item"
          />
        )}
        {kind === "fill_blank" && (
          <>
            <Field
              label="Text shown above the blanks (optional)"
              value={text}
              onChange={setText}
              area
              rows={3}
            />
            <RowGrid
              label="Blanks"
              columns={[
                { key: "id", head: "Name", width: "w-24" },
                { key: "accept", head: "Accepted answers, separated by |" },
              ]}
              rows={blanks}
              onChange={setBlanks}
              blank={{ id: `b${blanks.length + 1}`, accept: "" }}
              max={20}
              addLabel="Add a blank"
            />
          </>
        )}
      </FormCard>
      <Section title="Activities">
        <Loaded q={mineList}>
          {() =>
            rows.length === 0 ? (
              <Empty>No activities yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((a) => (
                  <li
                    key={str(a.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">{str(a.title)}</span>
                      <span className="block text-xs text-ink/60">
                        {KIND_LABEL[str(a.kind)] ?? str(a.kind)}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusPill status={bool(a.published) ? "published" : "draft"} />
                      <Go
                        quiet
                        busy={pub.busy}
                        onClick={() =>
                          void pub.run(
                            S.postActivitiesPublish(str(a.id)),
                            "POST",
                            { published: !bool(a.published) },
                            bool(a.published) ? "Hidden from learners." : "Published.",
                          )
                        }
                      >
                        {bool(a.published) ? "Hide" : "Publish"}
                      </Go>
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        {pub.err && <State tone="danger">{pub.err}</State>}
        {pub.msg && (
          <p role="status" className="text-sm text-green-800">
            {pub.msg}
          </p>
        )}
      </Section>
    </div>
  );
}
