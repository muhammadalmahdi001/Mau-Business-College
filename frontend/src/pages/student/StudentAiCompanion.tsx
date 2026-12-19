// A57 — the learner's AI companion: what AI you have used and what it cost, why an AI decision was made, adaptive study suggestions and practice questions, another way to explain a topic,
// plain-language rewriting, language choice, a question to the support desk with FAQ search, and a privacy preview that shows what is removed before text goes to an AI.
// Real routes (under /registry-ai45): GET /ai-usage/mine, /ai-abuse/mine, /ai-access/about-me, /ai-disclosure/mine, /ai-decisions/mine, /ai-calls/:id/explain, /ai-resources/mine, /ai-privacy, POST /ai-privacy/preview.
// (under /registry-ai46): GET|POST /courses/:id/adaptive-recommendations(/refresh), PUT /adaptive-recommendations/:id, GET /courses/:id/adaptive-questions/next|profile, POST .../answer,
// POST /courses/:id/alternative-explanations, PUT /alternative-explanations/:id/feedback, POST /simplify, GET /courses/:id/search, GET|PUT /language-preference, GET /languages, POST /localise,
// POST /support/ask, GET /faq/search, PUT /faq/searches/:id/helpful.
// Replaces generated forms for AI-learner features: AI012, AI013, AI016, AI018, AI019, AI022, AI029, AI033, AI036, AI071, AI080–AI087, AI093, AI097.
import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  Check,
  Field,
  Figure,
  FigureRow,
  Meter,
  StatusPill,
  plural,
  stamp,
  useCall,
  useMyCourseOptions,
  CourseSelect,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Hint,
  KeyValue,
  PageHeader,
  Segmented,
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
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const A = "/registry-ai45";
const L = "/registry-ai46";
const TABS = [
  { id: "mine", label: "My AI use" },
  { id: "study", label: "Study help" },
  { id: "explain", label: "Explain or simplify" },
  { id: "lang", label: "Language" },
  { id: "ask", label: "Ask for help" },
  { id: "privacy", label: "Privacy preview" },
];

/* ---------- my AI use ---------- */
function MineTab() {
  const usage = useGet<Rec>(`${A}/ai-usage/mine`);
  const abuse = useGet<Rec>(`${A}/ai-abuse/mine`);
  const about = useGet<Rec>(`${A}/ai-access/about-me`);
  const disc = useGet<Rec>(`${A}/ai-disclosure/mine`);
  const dec = useGet<Rec>(`${A}/ai-decisions/mine`);
  const res = useGet<Rec>(`${A}/ai-resources/mine`);
  const why = useCall<Rec>();
  const [open, setOpen] = useState("");
  const u = rec(usage.data);
  const b = rec(abuse.data);
  const decisions = asArr<Rec>(dec.data, "decisions", "items", "rows");
  const disclosures = asArr<Rec>(disc.data, "items", "rows", "disclosures");
  const resources = asArr<Rec>(res.data, "items", "resources", "rows");
  const strikes = num(b.strikes);
  return (
    <div className="space-y-4">
      <Loaded q={usage}>
        {() => (
          <FigureRow>
            <Figure
              label="AI requests"
              value={compact(num(u.calls, num(u.requests)))}
              hint="This month"
            />
            <Figure
              label="Words processed"
              value={compact(num(u.tokens, num(u.totalTokens)))}
              hint="Counted in tokens"
            />
            <Figure
              label="Estimated cost"
              value={money2(num(u.cost, num(u.totalCost)))}
              hint="Paid by the college"
            />
            <Figure label="Fair-use warnings" value={strikes} tone={strikes ? "warn" : "ok"} />
          </FigureRow>
        )}
      </Loaded>
      <Loaded q={abuse}>
        {() =>
          bool(b.blocked) ? (
            <Banner tone="danger" title="AI is switched off for you for now">
              {str(b.reason, "Too many requests were flagged as misuse.")}{" "}
              {first(b.until)
                ? `It comes back ${stamp(first(b.until))}.`
                : "Ask your trainer or the ICT desk to lift it."}
            </Banner>
          ) : strikes > 0 ? (
            <Banner tone="warn" title={`You have ${plural(strikes, "fair-use warning")}`}>
              Keep requests about your studies to avoid a block.
            </Banner>
          ) : null
        }
      </Loaded>
      <Cols>
        <Card title="What AI can reach about me">
          <Loaded q={about}>
            {() => {
              const rows = Object.entries(rec(about.data)).filter(
                ([, v]) => typeof v === "string" || typeof v === "number" || typeof v === "boolean",
              );
              const lists = Object.entries(rec(about.data)).filter(
                ([, v]) => Array.isArray(v) && (v as unknown[]).length,
              );
              return rows.length + lists.length === 0 ? (
                <Hint>Nothing to show.</Hint>
              ) : (
                <div className="space-y-2">
                  <KeyValue
                    items={rows.map(([k, v]) => ({
                      k: label(k),
                      v: typeof v === "boolean" ? (v ? "Yes" : "No") : String(v),
                    }))}
                  />
                  {lists.map(([k, v]) => (
                    <div key={k}>
                      <p className="text-sm font-medium">{label(k)}</p>
                      <ul className="list-disc pl-5 text-sm">
                        {(v as unknown[]).slice(0, 12).map((x, i) => (
                          <li key={i}>
                            {typeof x === "string"
                              ? x
                              : first(rec(x).label, rec(x).name, rec(x).kind)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              );
            }}
          </Loaded>
        </Card>
        <Card title="AI tools and resources open to me">
          <Loaded q={res}>
            {() =>
              resources.length === 0 ? (
                <Hint>No AI resource limits apply to you.</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {resources.map((r, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 py-1.5">
                      <span>{label(first(r.kind, r.name, r.tool))}</span>
                      <ToneBadge
                        text={bool(r.allowed) ? "allowed" : "not allowed"}
                        tone={bool(r.allowed) ? "ok" : "danger"}
                      />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
      <Card title="Decisions AI helped make about me">
        <Loaded q={dec}>
          {() =>
            decisions.length === 0 ? (
              <Hint>No AI decision has been recorded about you.</Hint>
            ) : (
              <DataTable
                caption="AI decisions about me"
                rows={decisions}
                rowKey={(r, i) => str(r.id, String(i))}
                columns={[
                  {
                    key: "w",
                    head: "When",
                    cell: (r) => stamp(first(r.createdAt, r.at)),
                    sort: (r) => first(r.createdAt, r.at),
                  },
                  { key: "f", head: "What", cell: (r) => label(first(r.feature, r.kind, r.type)) },
                  {
                    key: "o",
                    head: "Outcome",
                    cell: (r) => clip(first(r.outcome, r.summary, r.decision), 60),
                  },
                  {
                    key: "x",
                    head: "",
                    cell: (r) =>
                      first(r.callId, r.id) ? (
                        <button
                          type="button"
                          className="text-navy underline"
                          onClick={() => {
                            const id = first(r.callId, r.id);
                            setOpen(id);
                            void why.call(`${A}/ai-calls/${id}/explain`);
                          }}
                        >
                          Why?
                        </button>
                      ) : null,
                  },
                ]}
              />
            )
          }
        </Loaded>
        {open && (
          <div className="mt-3 border-t border-line pt-3">
            {why.busy && <p className="text-sm">Looking that up…</p>}
            {why.err && (
              <p role="alert" className="text-sm text-red-700">
                {why.err}
              </p>
            )}
            {why.data && (
              <Banner tone="neutral" title="How this was decided">
                <p>
                  {str(
                    why.data.explanation,
                    str(why.data.summary, str(why.data.reason, "No further detail was kept.")),
                  )}
                </p>
                {asArr<string | Rec>(why.data, "factors", "inputs").length > 0 && (
                  <ul className="mt-1 list-disc pl-5">
                    {asArr<string | Rec>(why.data, "factors", "inputs").map((f, i) => (
                      <li key={i}>
                        {typeof f === "string"
                          ? f
                          : first(rec(f).label, rec(f).name, rec(f).detail)}
                      </li>
                    ))}
                  </ul>
                )}
              </Banner>
            )}
          </div>
        )}
      </Card>
      <Card title="Content made with AI that I was shown">
        <Loaded q={disc}>
          {() =>
            disclosures.length === 0 ? (
              <Hint>Nothing you were shown is marked as AI-made.</Hint>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {disclosures.slice(0, 15).map((d, i) => (
                  <li key={i} className="py-1.5">
                    {label(first(d.contentType, d.type))} · {label(first(d.feature))}{" "}
                    <span className="text-xs text-ink/60">{stamp(first(d.createdAt))}</span>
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

/* ---------- study help ---------- */
function Recommendations({ courseId }: { courseId: string }) {
  const q = useGet<Rec>(`${L}/courses/${courseId}/adaptive-recommendations`);
  const refresh = useAction(() => q.reload());
  const act = useAction(() => q.reload());
  const rows = asArr<Rec>(q.data, "items", "recommendations");
  return (
    <Card
      title="Suggested for you"
      action={
        <button
          type="button"
          className="text-sm text-navy underline disabled:opacity-50"
          disabled={refresh.busy}
          onClick={() =>
            refresh.run(
              `${L}/courses/${courseId}/adaptive-recommendations/refresh`,
              "POST",
              {},
              "Suggestions refreshed.",
            )
          }
        >
          Refresh
        </button>
      }
    >
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Hint>No suggestions yet. Finish a quiz or a lesson and press Refresh.</Hint>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((r, i) => (
                <li key={str(r.id, String(i))} className="py-2 text-sm">
                  <p className="font-medium">
                    {first(r.title, r.topic, r.lessonTitle, "Suggestion")}
                  </p>
                  <p className="text-ink/70">{first(r.reason, r.why)}</p>
                  {first(r.id) && (
                    <p className="mt-1 flex gap-3">
                      <button
                        type="button"
                        className="text-navy underline"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${L}/adaptive-recommendations/${str(r.id)}`,
                            "PUT",
                            { action: "accepted" },
                            "Added to your plan.",
                          )
                        }
                      >
                        Good idea
                      </button>
                      <button
                        type="button"
                        className="text-ink/60 underline"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${L}/adaptive-recommendations/${str(r.id)}`,
                            "PUT",
                            { action: "dismissed" },
                            "Dismissed.",
                          )
                        }
                      >
                        Not for me
                      </button>
                      {first(r.status) && <StatusPill status={first(r.status)} />}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Notice msg={refresh.msg || act.msg} err={refresh.err || act.err} />
    </Card>
  );
}

function Practice({ courseId }: { courseId: string }) {
  const next = useGet<Rec>(`${L}/courses/${courseId}/adaptive-questions/next`);
  const profile = useGet<Rec>(`${L}/courses/${courseId}/adaptive-questions/profile`);
  const [pick, setPick] = useState<number | null>(null);
  const [result, setResult] = useState<{ correct: boolean } | null>(null);
  const answer = useCall<Rec>();
  const qn = rec(next.data);
  const opts = asArr<string>(qn, "options", "choices");
  const prof = rec(profile.data);
  const level = num(prof.level, num(prof.ability, -1));
  async function submit() {
    if (pick === null) return;
    const correct = num(qn.correctIndex, -1) >= 0 ? pick === num(qn.correctIndex) : false;
    const r = await answer.call(`${L}/courses/${courseId}/adaptive-questions/answer`, "POST", {
      questionId: str(qn.id, str(qn.questionId)),
      correct,
    });
    if (r) setResult({ correct: bool(r.correct) || correct });
  }
  function again() {
    setPick(null);
    setResult(null);
    next.reload();
    profile.reload();
  }
  return (
    <Card title="Practice question picked for you">
      <Loaded q={next}>
        {() =>
          !str(qn.id, str(qn.questionId)) ? (
            <Hint>{str(qn.message, "No practice question is ready yet.")}</Hint>
          ) : (
            <div className="space-y-3">
              <p className="font-medium">{first(qn.stem, qn.prompt, qn.text)}</p>
              <fieldset disabled={!!result}>
                <legend className="sr-only">Answers</legend>
                {opts.map((o, i) => (
                  <label
                    key={i}
                    className={`mb-1.5 flex cursor-pointer items-center gap-2 border p-2 text-sm ${pick === i ? "border-navy bg-navy/5" : "border-line"}`}
                  >
                    <input
                      type="radio"
                      name="ap"
                      checked={pick === i}
                      onChange={() => setPick(i)}
                    />
                    {o}
                  </label>
                ))}
              </fieldset>
              {!result ? (
                <button
                  type="button"
                  className="btn-primary disabled:opacity-50"
                  disabled={pick === null || answer.busy}
                  onClick={submit}
                >
                  Check my answer
                </button>
              ) : (
                <div className="space-y-2">
                  <Banner
                    tone={result.correct ? "ok" : "warn"}
                    title={result.correct ? "Correct" : "Not quite"}
                  >
                    {first(qn.explanation)}
                  </Banner>
                  <button type="button" className="btn-secondary" onClick={again}>
                    Another question
                  </button>
                </div>
              )}
              {answer.err && (
                <p role="alert" className="text-sm text-red-700">
                  {answer.err}
                </p>
              )}
            </div>
          )
        }
      </Loaded>
      {level >= 0 && (
        <div className="mt-3 border-t border-line pt-2">
          <p className="text-xs text-ink/60">Your level in this course</p>
          <Meter value={level <= 1 ? level * 100 : level} label={`Level ${level}`} />
        </div>
      )}
    </Card>
  );
}

function CourseSearch({ courseId }: { courseId: string }) {
  const [term, setTerm] = useState("");
  const hits = useCall<Rec>();
  const opened = useCall();
  const list = asArr<Rec>(hits.data, "results", "items", "hits");
  return (
    <Card title="Search this course">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (term.trim().length >= 2)
            void hits.call(`${L}/courses/${courseId}/search?q=${encodeURIComponent(term.trim())}`);
        }}
      >
        <div className="min-w-[12rem] flex-1">
          <Field label="What are you looking for?" value={term} onChange={setTerm} max={120} />
        </div>
        <button
          className="btn-secondary disabled:opacity-50"
          disabled={hits.busy || term.trim().length < 2}
        >
          Search
        </button>
      </form>
      {hits.err && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {hits.err}
        </p>
      )}
      {hits.data &&
        (list.length === 0 ? (
          <p className="mt-2 text-sm text-ink/60">Nothing found. Try other words.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line text-sm">
            {list.map((r, i) => (
              <li key={i} className="py-2">
                <p className="font-medium">
                  {first(r.title, r.name, "Result")}{" "}
                  <span className="text-xs font-normal text-ink/60">
                    {label(first(r.type, r.kind))}
                  </span>
                </p>
                <p className="text-ink/70">{clip(first(r.snippet, r.excerpt, r.summary), 140)}</p>
                {first(r.searchId, hits.data?.searchId) && (
                  <button
                    type="button"
                    className="text-xs text-navy underline"
                    disabled={opened.busy}
                    onClick={() =>
                      opened.call(
                        `${L}/searches/${first(r.searchId, hits.data?.searchId)}/opened`,
                        "POST",
                        { type: first(r.type, r.kind), ref: first(r.id, r.ref) },
                      )
                    }
                  >
                    Mark as useful
                  </button>
                )}
              </li>
            ))}
          </ul>
        ))}
    </Card>
  );
}

function StudyTab() {
  const courses = useMyCourseOptions();
  const [courseId, setCourseId] = usePersisted("a57.ai.course", "");
  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <CourseSelect options={courses.options} value={courseId} onChange={setCourseId} />
      </div>
      {!courseId ? (
        <EmptyState title="Choose a course" />
      ) : (
        <>
          <Cols>
            <Recommendations key={`r${courseId}`} courseId={courseId} />
            <Practice key={`p${courseId}`} courseId={courseId} />
          </Cols>
          <CourseSearch key={`s${courseId}`} courseId={courseId} />
        </>
      )}
    </div>
  );
}

/* ---------- explain or simplify ---------- */
function ExplainTab() {
  const courses = useMyCourseOptions();
  const [courseId, setCourseId] = usePersisted("a57.ai.course", "");
  const [topic, setTopic] = useState("");
  const [style, setStyle] = useState("");
  const alt = useCall<Rec>();
  const fb = useAction();
  const [text, setText] = useState("");
  const [grade, setGrade] = useState("8");
  const [useAi, setUseAi] = useState(true);
  const simp = useCall<Rec>();
  const e = alt.data;
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Explain it another way">
          <form
            className="space-y-3"
            onSubmit={(ev) => {
              ev.preventDefault();
              void alt.call(`${L}/courses/${courseId}/alternative-explanations`, "POST", {
                topic: topic.trim(),
                preferStyle: style || undefined,
              });
            }}
          >
            <CourseSelect options={courses.options} value={courseId} onChange={setCourseId} />
            <Field
              label="What is confusing you?"
              value={topic}
              onChange={setTopic}
              max={200}
              required
              hint="For example: how depreciation affects profit."
            />
            <Pick
              label="How would you like it explained?"
              value={style}
              onChange={setStyle}
              options={[
                { id: "analogy", label: "With an everyday example" },
                { id: "steps", label: "Step by step" },
                { id: "visual", label: "Describe a picture" },
                { id: "short", label: "Short and simple" },
              ]}
              none="Any way"
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={alt.busy || !courseId || topic.trim().length < 3}
            >
              {alt.busy ? "Thinking…" : "Explain"}
            </button>
            {alt.err && (
              <p role="alert" className="text-sm text-red-700">
                {alt.err}
              </p>
            )}
          </form>
          {e && (
            <div className="mt-3 space-y-2 border-t border-line pt-3">
              <ToneBadge text="Made by AI — check it against your notes" tone="warn" />
              <p className="whitespace-pre-wrap text-sm">{first(e.explanation, e.text, e.body)}</p>
              {first(e.id) && (
                <p className="flex flex-wrap items-center gap-3 text-sm">
                  Was this helpful?
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={fb.busy}
                    onClick={() =>
                      fb.run(
                        `${L}/alternative-explanations/${str(e.id)}/feedback`,
                        "PUT",
                        { helpful: true },
                        "Thanks.",
                      )
                    }
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={fb.busy}
                    onClick={() =>
                      fb.run(
                        `${L}/alternative-explanations/${str(e.id)}/feedback`,
                        "PUT",
                        { helpful: false },
                        "Thanks. Try another style.",
                      )
                    }
                  >
                    No
                  </button>
                </p>
              )}
              <Notice msg={fb.msg} err={fb.err} />
            </div>
          )}
        </Card>
        <Card title="Make text easier to read">
          <form
            className="space-y-3"
            onSubmit={(ev) => {
              ev.preventDefault();
              void simp.call(`${L}/simplify`, "POST", {
                text: text.trim(),
                targetGrade: Number(grade),
                courseId: courseId || undefined,
                useAi,
              });
            }}
          >
            <Field
              label="Paste the hard text"
              value={text}
              onChange={setText}
              area
              rows={6}
              max={4000}
              required
            />
            <Pick
              label="Reading level"
              value={grade}
              onChange={setGrade}
              options={[
                { id: "6", label: "Easy (age 11–12)" },
                { id: "8", label: "Plain (age 13–14)" },
                { id: "10", label: "Clear (age 15–16)" },
              ]}
            />
            <Check
              label="Use AI for a better rewrite"
              checked={useAi}
              onChange={setUseAi}
              hint="If off, only simple word and sentence rules are used."
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={simp.busy || text.trim().length < 20}
            >
              Simplify
            </button>
            {simp.err && (
              <p role="alert" className="text-sm text-red-700">
                {simp.err}
              </p>
            )}
          </form>
          {simp.data && (
            <div className="mt-3 space-y-1 border-t border-line pt-3">
              <p className="whitespace-pre-wrap text-sm">
                {first(simp.data.text, simp.data.simplified, simp.data.result)}
              </p>
              {num(simp.data.gradeBefore, -1) >= 0 && (
                <p className="text-xs text-ink/60">
                  Reading level went from {num(simp.data.gradeBefore)} to{" "}
                  {num(simp.data.gradeAfter)}.
                </p>
              )}
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() =>
                  void navigator.clipboard?.writeText(
                    first(simp.data?.text, simp.data?.simplified, simp.data?.result),
                  )
                }
              >
                Copy
              </button>
            </div>
          )}
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- language ---------- */
function LangTab() {
  const langs = useGet<unknown>(`${L}/languages`);
  const pref = useGet<Rec>(`${L}/language-preference`);
  const [main, setMain] = useState("");
  const [second, setSecond] = useState("");
  const save = useAction(() => pref.reload());
  const [text, setText] = useState("");
  const [to, setTo] = useState("");
  const tr = useCall<Rec>();
  const opts = asArr<string | Rec>(langs.data, "languages", "items").map((x) =>
    typeof x === "string"
      ? { id: x, label: x }
      : { id: first(x.code, x.id, x.lang), label: first(x.name, x.label, x.code) },
  );
  useEffect(() => {
    if (pref.data) {
      setMain(first(pref.data.lang, pref.data.primary));
      setSecond(first(pref.data.secondary));
    }
  }, [pref.data]);
  return (
    <Cols>
      <Card title="My language">
        <Loaded q={langs}>
          {() => (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void save.run(
                  `${L}/language-preference`,
                  "PUT",
                  { lang: main, secondary: second || undefined },
                  "Language saved.",
                );
              }}
            >
              <Pick
                label="Main language"
                value={main}
                onChange={setMain}
                options={opts}
                none="Choose…"
              />
              <Pick
                label="Second language"
                value={second}
                onChange={setSecond}
                options={opts.filter((o) => o.id !== main)}
                none="None"
                hint="Shown beside the main one where we can."
              />
              <button className="btn-primary disabled:opacity-50" disabled={save.busy || !main}>
                Save
              </button>
              <Notice msg={save.msg} err={save.err} />
            </form>
          )}
        </Loaded>
      </Card>
      <Card title="Translate a short text">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void tr.call(`${L}/localise`, "POST", { text: text.trim(), lang: to || main });
          }}
        >
          <Field label="Text" value={text} onChange={setText} area rows={4} max={2000} required />
          <Pick
            label="Translate into"
            value={to}
            onChange={setTo}
            options={opts}
            none="My main language"
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={tr.busy || text.trim().length < 2}
          >
            Translate
          </button>
          {tr.err && (
            <p role="alert" className="text-sm text-red-700">
              {tr.err}
            </p>
          )}
        </form>
        {tr.data && (
          <div className="mt-3 border-t border-line pt-3">
            <ToneBadge text="Machine translation" tone="warn" />
            <p className="mt-1 whitespace-pre-wrap text-sm">
              {first(tr.data.text, tr.data.translated, tr.data.result)}
            </p>
          </div>
        )}
      </Card>
    </Cols>
  );
}

/* ---------- ask for help ---------- */
function AskTab() {
  const [q, setQ] = useState("");
  const [useAi, setUseAi] = useState(true);
  const ask = useCall<Rec>();
  const [term, setTerm] = useState("");
  const faq = useCall<Rec>();
  const helpful = useAction();
  const answers = asArr<Rec>(faq.data, "results", "items", "answers");
  const a = ask.data;
  return (
    <Cols>
      <Card title="Ask the support desk">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void ask.call(`${L}/support/ask`, "POST", { question: q.trim(), useAi });
          }}
        >
          <Field
            label="Your question"
            value={q}
            onChange={setQ}
            area
            rows={4}
            max={1000}
            required
            hint="Be specific. Do not type passwords or ID numbers."
          />
          <Check
            label="Let AI try to answer first"
            checked={useAi}
            onChange={setUseAi}
            hint="If it cannot, a person from the support desk will pick it up."
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={ask.busy || q.trim().length < 10}
          >
            {ask.busy ? "Sending…" : "Ask"}
          </button>
          {ask.err && (
            <p role="alert" className="text-sm text-red-700">
              {ask.err}
            </p>
          )}
        </form>
        {a && (
          <div className="mt-3 space-y-2 border-t border-line pt-3 text-sm">
            {first(a.answer) ? (
              <>
                <ToneBadge text="Made by AI" tone="warn" />
                <p className="whitespace-pre-wrap">{first(a.answer)}</p>
              </>
            ) : null}
            {(bool(a.escalated) || first(a.status) === "escalated" || !first(a.answer)) && (
              <Banner tone="ok" title="A person will follow up">
                Your question is in the support queue.
              </Banner>
            )}
          </div>
        )}
      </Card>
      <Card title="Search common questions">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (term.trim().length >= 2)
              void faq.call(`${L}/faq/search?q=${encodeURIComponent(term.trim())}`);
          }}
        >
          <div className="min-w-[12rem] flex-1">
            <Field label="Search" value={term} onChange={setTerm} max={100} />
          </div>
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={faq.busy || term.trim().length < 2}
          >
            Search
          </button>
        </form>
        {faq.data &&
          (answers.length === 0 ? (
            <p className="mt-2 text-sm text-ink/60">No match. Ask the support desk on the left.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line text-sm">
              {answers.map((r, i) => (
                <li key={i} className="py-2">
                  <p className="font-medium">{first(r.question, r.title)}</p>
                  <p className="text-ink/80">{clip(first(r.answer, r.body), 220)}</p>
                  {first(faq.data?.searchId, r.searchId) && (
                    <p className="mt-1 text-xs text-ink/60">
                      Did this answer it?{" "}
                      <button
                        type="button"
                        className="text-navy underline"
                        disabled={helpful.busy}
                        onClick={() =>
                          helpful.run(
                            `${L}/faq/searches/${first(faq.data?.searchId, r.searchId)}/helpful`,
                            "PUT",
                            { yes: true },
                            "Thanks.",
                          )
                        }
                      >
                        Yes
                      </button>
                      {" · "}
                      <button
                        type="button"
                        className="text-navy underline"
                        disabled={helpful.busy}
                        onClick={() =>
                          helpful.run(
                            `${L}/faq/searches/${first(faq.data?.searchId, r.searchId)}/helpful`,
                            "PUT",
                            { yes: false },
                            "Thanks, we will add it.",
                          )
                        }
                      >
                        No
                      </button>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ))}
        <Notice msg={helpful.msg} err={helpful.err} />
      </Card>
    </Cols>
  );
}

/* ---------- privacy preview ---------- */
function PrivacyTab() {
  const mode = useGet<Rec>(`${A}/ai-privacy`);
  const [text, setText] = useState("");
  const prev = useCall<Rec>();
  const [view, setView] = useState<"after" | "before">("after");
  const m = rec(mode.data);
  const found = asArr<Rec | string>(prev.data, "found", "redactions", "matches");
  return (
    <div className="space-y-4">
      <Loaded q={mode}>
        {() => (
          <Banner tone="neutral" title={`Privacy mode: ${label(first(m.mode, "standard"))}`}>
            {str(
              m.description,
              "Before text is sent to an AI, personal details such as phone numbers, e-mail addresses and ID numbers can be removed.",
            )}
          </Banner>
        )}
      </Loaded>
      <Cols>
        <Card title="Try it with your own text">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void prev.call(`${A}/ai-privacy/preview`, "POST", { text });
            }}
          >
            <Field
              label="Text you might send to an AI"
              value={text}
              onChange={setText}
              area
              rows={6}
              max={3000}
              hint="Nothing is sent to an AI. This only shows what would be removed."
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={prev.busy || text.trim().length < 5}
            >
              Show what is removed
            </button>
            {prev.err && (
              <p role="alert" className="text-sm text-red-700">
                {prev.err}
              </p>
            )}
          </form>
        </Card>
        <Card title="Result">
          {!prev.data ? (
            <Hint>Run the preview to see the result.</Hint>
          ) : (
            <div className="space-y-2">
              <Segmented
                name="Show"
                value={view}
                onChange={setView}
                options={[
                  { id: "after", label: "What the AI sees" },
                  { id: "before", label: "What you typed" },
                ]}
              />
              <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap bg-paper p-3 text-sm">
                {view === "after"
                  ? first(prev.data.text, prev.data.redacted, prev.data.output, text)
                  : text}
              </pre>
              <p className="text-sm text-ink/70">
                {found.length
                  ? `${plural(found.length, "detail")} would be removed.`
                  : "No personal details were found."}
              </p>
              {found.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                  {found.map((f, i) => (
                    <li key={i} className="rounded-full bg-cream px-2.5 py-1 text-xs">
                      {typeof f === "string"
                        ? f
                        : label(first(rec(f).kind, rec(f).type, rec(f).label))}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>
      </Cols>
    </div>
  );
}

export default function StudentAiCompanion() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a57.ai.tab", "mine");
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="AI companion"
        intro="Use AI to study, see what it has done for you, and stay in control of your information."
      />
      <div className="mt-4">
        <PortalSection title="AI for learning">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="AI companion sections" />
          <TabPanel id={tab}>
            {tab === "mine" && <MineTab />}
            {tab === "study" && <StudyTab />}
            {tab === "explain" && <ExplainTab />}
            {tab === "lang" && <LangTab />}
            {tab === "ask" && <AskTab />}
            {tab === "privacy" && <PrivacyTab />}
          </TabPanel>
        </PortalSection>
        <Empty>AI can make mistakes. Check important facts with your notes or your trainer.</Empty>
      </div>
      <RelatedTools area="studentStudyAids" />
    </PortalShell>
  );
}
