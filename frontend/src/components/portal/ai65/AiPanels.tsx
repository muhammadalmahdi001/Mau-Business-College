// A65 AI — AI oversight: where AI is allowed, the decision log, model versions and notes, test cases and runs, grounding checks, resource rules, tool-call checks and usage export.
// Real routes (under /registry-ai45): GET /ai-assessment/status, GET|POST /ai-disclosure(/mark), GET /ai-context/courses, GET /ai-decisions, GET /ai-models, GET /ai-models/usage, PUT /ai-models/notes,
// POST|GET /ai-eval/cases, GET /ai-eval/runs, GET /ai-eval/runs/:id, GET /ai-benchmarks, GET /ai-benchmarks/compare, POST /ai-grounding/check, POST /ai-grounding,
// GET|DELETE /ai-resources, GET /ai-tools/grants, POST /ai-tools/authorize, GET /ai-usage/export.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, downloadFrom, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally, useTeachingCourses } from "../ui59";
import { FormCard, LineList, RowGrid, Select } from "../ui60";
import { Section } from "../ui62";
import { A } from "./aiRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const nice = (s: string) => {
  const t = s.replace(/[_-]/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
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
  </>
);
const FEATURES = [
  "tutor",
  "summaries",
  "quiz_generation",
  "feedback_drafts",
  "translation",
  "study_plan",
  "glossary",
].map((f) => ({ id: f, label: nice(f) }));
const numbers = (r: Rec, skip: string[] = []) =>
  Object.entries(r)
    .filter(([k, v]) => typeof v === "number" && !skip.includes(k))
    .map(([k, v]) => ({ k: k.replace(/([A-Z])/g, " $1").toLowerCase(), v: v as number }));

export function AiAllowedPanel() {
  const [feature, setFeature] = useState("tutor");
  const status = useGet<Rec>(`${A.getAiAssessmentStatus}?feature=${feature}`, [feature]);
  const courses = useGet<unknown>(A.getAiContextCourses);
  const [ct, setCt] = useState("assignment");
  const [ref, setRef] = useState("");
  const [asked, setAsked] = useState("");
  const disc = useGet<Rec>(asked || null, [asked]);
  const act = useAction();
  const list = rowsOf(courses.data, "courses", "items");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Can I use AI here?">
        <Select label="Which AI help" value={feature} onChange={setFeature} options={FEATURES} />
        <Loaded q={status}>
          {(s) => (
            <div
              role="status"
              className={`rounded border p-3 text-sm ${bool(s.allowed ?? s.blocked === false) ? "border-green-300 bg-green-50" : "border-amber-300 bg-amber-50"}`}
            >
              <p className="font-medium">
                {bool(s.allowed ?? s.blocked === false)
                  ? "Allowed right now."
                  : "Not allowed right now."}
              </p>
              {str(s.reason ?? s.message) && <p>{str(s.reason ?? s.message)}</p>}
              {asArr<Rec>(s.blockedBy ?? s.assessments).map((b, i) => (
                <p key={i} className="text-xs">
                  {str(b.title ?? b.name)}
                  {str(b.until) ? ` until ${stamp(str(b.until))}` : ""}
                </p>
              ))}
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Courses AI may use as background">
        <Loaded q={courses}>
          {() =>
            list.length === 0 ? (
              <Empty>AI cannot read any course material for you.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {list.map((c, i) => (
                  <li
                    key={str(c.id ?? c.courseId, String(i))}
                    className="rounded border border-line bg-white p-2"
                  >
                    {str(c.title ?? c.name)}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Was AI used on this work?">
        <Select
          label="Kind of work"
          value={ct}
          onChange={setCt}
          options={[
            { id: "assignment", label: "Assignment" },
            { id: "submission", label: "Submission" },
            { id: "lesson", label: "Lesson" },
            { id: "feedback", label: "Feedback" },
          ]}
        />
        <Field
          label="Reference of the work"
          value={ref}
          onChange={setRef}
          max={80}
          hint="You can find it on the work’s own page."
        />
        <div className="flex flex-wrap gap-2">
          <Go
            quiet
            disabled={!ref.trim()}
            onClick={() =>
              setAsked(
                `${A.getAiDisclosure}?contentType=${ct}&contentRef=${encodeURIComponent(ref.trim())}`,
              )
            }
          >
            Look up the disclosure
          </Go>
          <Go
            busy={act.busy}
            disabled={!ref.trim()}
            onClick={() =>
              void act.run(
                A.postAiDisclosureMark,
                "POST",
                { feature, contentType: ct, contentRef: ref.trim() },
                "Marked as AI-assisted.",
              )
            }
          >
            Mark it as AI-assisted
          </Go>
        </div>
        {!ref.trim() && (
          <p className="text-xs text-ink/60">These are off until a reference is given.</p>
        )}
        {asked && (
          <Loaded q={disc}>
            {(d) => (
              <p role="status" className="rounded border border-line bg-white p-2 text-sm">
                {bool(d.aiAssisted ?? d.disclosed ?? d.marked)
                  ? "This work is marked as AI-assisted."
                  : "No AI use is recorded for this work."}
                {str(d.label ?? d.message) ? ` ${str(d.label ?? d.message)}` : ""}
              </p>
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function DecisionLogPanel() {
  const t = useTeachingCourses();
  const [feature, setFeature] = useState("");
  const [stage, setStage] = useState("");
  const [decision, setDecision] = useState("");
  const [course, setCourse] = useState("");
  const [limit, setLimit] = useState("50");
  const q = useGet<unknown>(
    `${A.getAiDecisions}?limit=${limit}${feature ? `&feature=${feature}` : ""}${stage ? `&stage=${stage}` : ""}${decision ? `&decision=${decision}` : ""}${course ? `&courseId=${course}` : ""}`,
    [feature, stage, decision, course, limit],
  );
  const rows = rowsOf(q.data, "items", "decisions");
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Select
          label="AI help"
          value={feature}
          onChange={setFeature}
          options={FEATURES}
          none="Any"
        />
        <Select
          label="Stage"
          value={stage}
          onChange={setStage}
          options={[
            { id: "pre", label: "Before asking" },
            { id: "post", label: "After the answer" },
          ]}
          none="Any"
        />
        <Select
          label="Outcome"
          value={decision}
          onChange={setDecision}
          options={[
            { id: "allow", label: "Allowed" },
            { id: "block", label: "Blocked" },
            { id: "redact", label: "Changed" },
          ]}
          none="Any"
        />
        <Select label="Course" value={course} onChange={setCourse} options={t.options} none="Any" />
        <Select
          label="Show"
          value={limit}
          onChange={setLimit}
          options={[
            { id: "25", label: "25" },
            { id: "50", label: "50" },
            { id: "200", label: "200" },
          ]}
        />
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No decisions match.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((r, i) => (
                <li key={str(r.id, String(i))} className="rounded border border-line bg-white p-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>
                      {nice(str(r.feature))} · {nice(str(r.stage))}
                    </span>
                    <StatusPill status={str(r.decision)} />
                  </div>
                  <p className="text-xs text-ink/65">
                    {stamp(str(r.createdAt))}
                    {str(r.reason) ? ` · ${str(r.reason)}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function ModelsBenchmarksPanel() {
  const [days, setDays] = useState("30");
  const usage = useGet<unknown>(`${A.getAiModelsUsage}?days=${days}`, [days]);
  const models = useGet<unknown>(A.getAiModels);
  const marks = useGet<unknown>(A.getAiBenchmarks);
  const act = useAction();
  const [prov, setProv] = useState("");
  const [model, setModel] = useState("");
  const [notes, setNotes] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const cmp = useGet<Rec>(a && b && a !== b ? `${A.getAiBenchmarksCompare}?a=${a}&b=${b}` : null, [
    a,
    b,
  ]);
  const ms = rowsOf(models.data, "models", "items");
  const bs = rowsOf(marks.data, "items", "benchmarks").map((x) => ({
    id: str(x.id),
    label: `${str(x.name)} · ${dayOnly(str(x.createdAt))}`,
  }));
  const use = rowsOf(usage.data, "items", "versions", "models");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Which model versions did the work">
        <Segmented
          name="ai-days"
          value={days}
          onChange={setDays}
          options={[
            { id: "7", label: "7 days" },
            { id: "30", label: "30 days" },
            { id: "90", label: "90 days" },
          ]}
        />
        <Loaded q={usage}>
          {() =>
            use.length === 0 ? (
              <Empty>No AI calls in this time.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {use.map((u, i) => (
                  <li
                    key={i}
                    className="flex justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {str(u.provider)} · {str(u.modelId)}
                    </span>
                    <span className="text-xs">{num(u.calls)} calls</span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Add a note to a model version"
        submit="Save note"
        busy={act.busy}
        disabled={!model || notes.trim().length < 5}
        onSubmit={async () => {
          if (
            await act.run(
              A.putAiModelsNotes,
              "PUT",
              { provider: prov, modelId: model, notes: notes.trim() },
              "Note saved.",
            )
          )
            setNotes("");
        }}
      >
        {(!model || notes.trim().length < 5) && (
          <p className="text-xs text-ink/60">
            Saving is off until a model is chosen and the note has 5+ letters.
          </p>
        )}
        <Loaded q={models}>
          {() => (
            <Select
              label="Model"
              value={model ? `${prov}|${model}` : ""}
              onChange={(v) => {
                const [p, m] = v.split("|");
                setProv(p ?? "");
                setModel(m ?? "");
              }}
              options={ms.map((m) => ({
                id: `${str(m.provider)}|${str(m.modelId)}`,
                label: `${str(m.provider)} · ${str(m.modelId)}`,
              }))}
              none="Choose…"
            />
          )}
        </Loaded>
        <Field label="Note" value={notes} onChange={setNotes} area rows={3} max={500} />
      </FormCard>
      <Section title="Compare two benchmark runs">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="First" value={a} onChange={setA} options={bs} none="Choose…" />
          <Select label="Second" value={b} onChange={setB} options={bs} none="Choose…" />
        </div>
        {a && a === b && <p className="text-xs text-ink/60">Choose two different runs.</p>}
        {a && b && a !== b && (
          <Loaded q={cmp}>
            {(c) => (
              <div className="grid gap-3 sm:grid-cols-2 text-sm">
                {(["a", "b"] as const).map((k) => (
                  <div key={k} className="rounded border border-line bg-white p-3">
                    <p className="font-medium">{str(rec(c[k]).name)}</p>
                    <p className="text-xs">{str(rec(c[k]).modelId)}</p>
                    <p>Average score: {str(rec(c[k]).avgScore)}</p>
                  </div>
                ))}
                {str(c.verdict ?? c.summary) && (
                  <p className="sm:col-span-2">{str(c.verdict ?? c.summary)}</p>
                )}
              </div>
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function EvalCasesPanel() {
  const [n, setN] = useState(0);
  const cases = useGet<unknown>(A.getAiEvalCases, [n]);
  const runs = useGet<unknown>(A.getAiEvalRuns, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const detail = useGet<Rec>(open ? A.getAiEvalRunsById(open) : null, [open]);
  const [name, setName] = useState("");
  const [feature, setFeature] = useState("tutor");
  const [prompt, setPrompt] = useState("");
  const [sys, setSys] = useState("");
  const [must, setMust] = useState<string[]>([""]);
  const [mustNot, setMustNot] = useState<string[]>([""]);
  const [minC, setMinC] = useState("");
  const [maxC, setMaxC] = useState("");
  const cs = rowsOf(cases.data, "items", "cases");
  const rs = rowsOf(runs.data, "items", "runs");
  const inc = must.map((s) => s.trim()).filter(Boolean);
  const exc = mustNot.map((s) => s.trim()).filter(Boolean);
  const problem =
    name.trim().length < 3
      ? "Name the test."
      : prompt.trim().length < 10
        ? "Write the question to ask (10+ letters)."
        : inc.length + exc.length + (minC ? 1 : 0) + (maxC ? 1 : 0) === 0
          ? "Say what a good answer must or must not contain."
          : minC && maxC && Number(minC) > Number(maxC)
            ? "The shortest length is above the longest."
            : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Test questions">
        <Loaded q={cases}>
          {() =>
            cs.length === 0 ? (
              <Empty>No test questions yet.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {cs.map((c) => (
                  <li key={str(c.id)} className="rounded border border-line bg-white p-2">
                    <span className="font-medium">{str(c.name)}</span>{" "}
                    <span className="text-xs text-ink/65">
                      {nice(str(c.feature))}
                      {c.enabled === false ? " · switched off" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Earlier test runs">
        <Loaded q={runs}>
          {() =>
            rs.length === 0 ? (
              <Empty>No test run has happened.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {rs.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {stamp(str(r.createdAt))} · {num(r.passed)} of {num(r.total)} passed
                      </span>
                      <Go quiet onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                        {open === str(r.id) ? "Hide" : "Details"}
                      </Go>
                    </div>
                    {open === str(r.id) && (
                      <Loaded q={detail}>
                        {(d) => (
                          <ul className="mt-2 space-y-1 text-xs">
                            {asArr<Rec>(d.results ?? d.cases).map((x, i) => (
                              <li key={i}>
                                {bool(x.passed ?? x.ok) ? "✓" : "✗"} {str(x.name ?? x.case)}
                                {str(x.reason ?? x.failure)
                                  ? ` — ${str(x.reason ?? x.failure)}`
                                  : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                      </Loaded>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Add a test question"
        note="The test asks the AI this question and checks the answer against what you list."
        submit="Add the test"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              A.postAiEvalCases,
              "POST",
              {
                name: name.trim(),
                feature,
                prompt: prompt.trim(),
                systemPrompt: sys.trim() || null,
                expect: {
                  mustInclude: inc,
                  mustNotInclude: exc,
                  minChars: minC ? Number(minC) : undefined,
                  maxChars: maxC ? Number(maxC) : undefined,
                },
              },
              "Test added.",
            )
          ) {
            setName("");
            setPrompt("");
            setMust([""]);
            setMustNot([""]);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
        <Field label="Name" value={name} onChange={setName} max={80} />
        <Select label="AI help it tests" value={feature} onChange={setFeature} options={FEATURES} />
        <Field
          label="Question to ask"
          value={prompt}
          onChange={setPrompt}
          area
          rows={3}
          max={4000}
        />
        <Field
          label="Instructions given to the AI (optional)"
          value={sys}
          onChange={setSys}
          area
          rows={2}
          max={4000}
        />
        <LineList
          label="The answer must include"
          items={must}
          onChange={setMust}
          max={20}
          addLabel="Add a phrase"
        />
        <LineList
          label="The answer must not include"
          items={mustNot}
          onChange={setMustNot}
          max={20}
          addLabel="Add a phrase"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Shortest answer (letters)" type="number" value={minC} onChange={setMinC} />
          <Field label="Longest answer (letters)" type="number" value={maxC} onChange={setMaxC} />
        </div>
      </FormCard>
    </div>
  );
}

export function GroundingPanel() {
  const act = useAction();
  const [answer, setAnswer] = useState("");
  const [question, setQuestion] = useState("");
  const [feature, setFeature] = useState("tutor");
  const [src, setSrc] = useState<Record<string, string>[]>([{ title: "", text: "" }]);
  const [result, setResult] = useState<Rec | null>(null);
  const [err, setErr] = useState("");
  const sources = src
    .filter((s) => s.text.trim())
    .map((s, i) => ({ id: `s${i + 1}`, title: s.title.trim() || undefined, text: s.text.trim() }));
  const problem =
    answer.trim().length < 20
      ? "Paste the answer to check (20+ letters)."
      : sources.length === 0
        ? "Add at least one source text."
        : "";
  async function check() {
    setErr("");
    setResult(null);
    try {
      const { apiFetch } = await import("../../../lib/api");
      setResult(
        await apiFetch<Rec>(A.postAiGroundingCheck, {
          method: "POST",
          body: JSON.stringify({ answer: answer.trim(), sources }),
        }),
      );
    } catch (e) {
      setErr((e as Error).message || "The check failed.");
    }
  }
  return (
    <div className="space-y-4">
      <Banner>
        Paste an AI answer and the material it should be based on. The check shows which sentences
        the sources do not support.
      </Banner>
      <Status act={act} />
      <Field label="The AI answer" value={answer} onChange={setAnswer} area rows={6} max={40000} />
      <RowGrid
        label="Source material"
        columns={[
          { key: "title", head: "Title" },
          { key: "text", head: "Text" },
        ]}
        rows={src}
        onChange={setSrc}
        blank={{ title: "", text: "" }}
        max={50}
        addLabel="Add a source"
      />
      {problem && <p className="text-xs text-ink/60">Checking is off because: {problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Go disabled={!!problem} onClick={() => void check()}>
          Check the answer
        </Go>
      </div>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {result && (
        <div role="status" className="space-y-2 rounded border border-line bg-white p-3 text-sm">
          <Tally items={numbers(result).slice(0, 5)} />
          {asArr<Rec>(result.unsupported ?? result.sentences)
            .slice(0, 20)
            .map((s, i) => (
              <p key={i} className="text-xs">
                {bool(s.supported) ? "✓" : "✗"} {str(s.text ?? s.sentence)}
              </p>
            ))}
        </div>
      )}
      <FormCard
        title="Save this check to the grounding record"
        note="Teachers can keep a record of how well answers match the course material."
        submit="Save the record"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            A.postAiGrounding,
            "POST",
            { feature, question: question.trim() || undefined, answer: answer.trim(), sources },
            "Record saved.",
          )
        }
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <Select label="AI help" value={feature} onChange={setFeature} options={FEATURES} />
        <Field
          label="The question that was asked (optional)"
          value={question}
          onChange={setQuestion}
          max={500}
        />
      </FormCard>
    </div>
  );
}

export function AiRulesPanel() {
  const [n, setN] = useState(0);
  const matrix = useGet<Rec>(A.getAiResources, [n]);
  const grants = useGet<unknown>(A.getAiToolsGrants);
  const act = useAction(() => setN((x) => x + 1));
  const [tool, setTool] = useState("");
  const [args, setArgs] = useState<Record<string, string>[]>([]);
  const [verdict, setVerdict] = useState<Rec | null>(null);
  const [err, setErr] = useState("");
  const cells = rowsOf(matrix.data, "cells");
  const tools = [...new Set(rowsOf(grants.data, "items", "grants").map((g) => str(g.tool)))]
    .filter(Boolean)
    .map((t) => ({ id: t, label: nice(t) }));
  async function authorize() {
    setErr("");
    setVerdict(null);
    try {
      const { apiFetch } = await import("../../../lib/api");
      setVerdict(
        await apiFetch<Rec>(A.postAiToolsAuthorize, {
          method: "POST",
          body: JSON.stringify({
            tool,
            args: Object.fromEntries(
              args.filter((a) => a.key.trim()).map((a) => [a.key.trim(), a.value]),
            ),
          }),
        }),
      );
    } catch (e) {
      setErr((e as Error).message || "The check failed.");
    }
  }
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="What each role lets AI read">
        <Loaded q={matrix}>
          {() =>
            cells.length === 0 ? (
              <Empty>No rules.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <caption className="sr-only">AI resource rules by role</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="p-1 text-left">
                        Role
                      </th>
                      <th scope="col" className="p-1 text-left">
                        Resource
                      </th>
                      <th scope="col" className="p-1 text-left">
                        Allowed
                      </th>
                      <th scope="col" className="p-1 text-left">
                        Rule
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {cells.map((c, i) => (
                      <tr key={i} className="border-t border-line">
                        <td className="p-1">{nice(str(c.role))}</td>
                        <td className="p-1">{nice(str(c.kind))}</td>
                        <td className="p-1">{bool(c.allowed) ? "Yes" : "No"}</td>
                        <td className="p-1">
                          {str(c.explicit) === "true" || bool(c.explicit) ? (
                            <TwoStep
                              label="Remove"
                              sure="Yes, remove the rule"
                              danger
                              onYes={() =>
                                void act.run(
                                  `${A.getAiResources}?kind=${encodeURIComponent(str(c.kind))}&role=${encodeURIComponent(str(c.role))}`.replace(
                                    A.getAiResources,
                                    A.deleteAiResources,
                                  ),
                                  "DELETE",
                                  undefined,
                                  "Rule removed.",
                                )
                              }
                            />
                          ) : (
                            <span className="text-ink/60">default</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Loaded>
      </Section>
      <Panel
        title="Would AI be allowed to run this tool for me?"
        note="This only checks; it does not run the tool."
      >
        <Loaded q={grants}>
          {() => (
            <Select
              label="Tool"
              value={tool}
              onChange={setTool}
              options={tools}
              none={tools.length ? "Choose…" : "No tools are set up"}
            />
          )}
        </Loaded>
        <RowGrid
          label="What it would be given"
          columns={[
            { key: "key", head: "Name" },
            { key: "value", head: "Value" },
          ]}
          rows={args}
          onChange={setArgs}
          blank={{ key: "", value: "" }}
          max={10}
          addLabel="Add an item"
        />
        {!tool && <p className="text-xs text-ink/60">Checking is off until a tool is chosen.</p>}
        <Go disabled={!tool} onClick={() => void authorize()}>
          Check
        </Go>
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
        {verdict && (
          <p role="status" className="rounded border border-line bg-white p-2 text-sm">
            <StatusPill status={str(verdict.decision)} /> {str(verdict.reason)}
          </p>
        )}
      </Panel>
    </div>
  );
}

export function UsageExportPanel() {
  const t = useTeachingCourses();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [course, setCourse] = useState("");
  const [feature, setFeature] = useState("");
  const [named, setNamed] = useState(false);
  const [fmt, setFmt] = useState("csv");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const problem = from && to && from > to ? "The start date is after the end date." : "";
  const path = `${A.getAiUsageExport}?format=${fmt}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}${course ? `&courseId=${course}` : ""}${feature ? `&feature=${feature}` : ""}${named ? "&identified=1" : ""}`;
  return (
    <div className="space-y-4">
      <Banner>
        The export hides learner names unless you tick the box below. Named exports are recorded.
      </Banner>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="To" type="date" value={to} onChange={setTo} />
        <Select
          label="Course"
          value={course}
          onChange={setCourse}
          options={t.options}
          none="All courses"
        />
        <Select
          label="AI help"
          value={feature}
          onChange={setFeature}
          options={FEATURES}
          none="All"
        />
      </div>
      <Segmented
        name="ai-fmt"
        value={fmt}
        onChange={setFmt}
        options={[
          { id: "csv", label: "Spreadsheet (CSV)" },
          { id: "json", label: "JSON" },
        ]}
      />
      <label className="flex min-h-[44px] items-center gap-2 text-sm">
        <input type="checkbox" checked={named} onChange={(e) => setNamed(e.target.checked)} />{" "}
        Include learner names
      </label>
      {problem && <p className="text-xs text-ink/60">Download is off because: {problem}</p>}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <Go
        busy={busy}
        disabled={!!problem}
        onClick={() => {
          setErr("");
          setBusy(true);
          downloadFrom(path, `ai-usage.${fmt}`)
            .catch((e) => setErr((e as Error).message || "The export failed."))
            .finally(() => setBusy(false));
        }}
      >
        Download
      </Go>
    </div>
  );
}
