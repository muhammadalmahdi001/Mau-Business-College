// A42 SKL001-SKL020 — skills practice for learners: browse activities, work each kind (quiz-style, matching, ordering, fill-in, referencing, source evaluation, spreadsheet, document, slides, accounting, business plan, data analysis, programming), see per-item feedback, attempts left, mastery and the skill lessons. No drag and drop: ordering and matching use selects so they work with a keyboard and a screen reader.
import { useEffect, useRef, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { STUDENT_LINKS_A24 } from "../../lib/student-links";

type Item = {
  id: string;
  kind: string;
  title: string;
  skill: string;
  difficulty: string;
  maxScore: number;
  maxAttempts: number;
  timeLimitMins: number | null;
};
type Cfg = Record<string, any>;
type Detail = {
  id: string;
  kind: string;
  title: string;
  instructions: string;
  maxScore: number;
  config: Cfg;
  attempts: { left: number; used: number; bestPct: number | null; canAttempt: boolean };
  adjustments: { timeLimitMins: number | null; notes: string[]; timerAnnouncements: boolean };
};
type Result = {
  score: number;
  max: number;
  pct: number;
  feedback: { id: string; ok: boolean; message: string }[];
  attemptsLeft: number;
  mastery: { level: number; status: string };
  runner?: { sent: boolean; reason: string | null };
};
type Lesson = { key: string; title: string; minutes: number; status: string };
const CRAAP = ["currency", "relevance", "authority", "accuracy", "purpose"];

export default function StudentPractice() {
  const userName = useCurrentUserName();
  const [items, setItems] = useState<Item[]>([]);
  const [d, setD] = useState<Detail | null>(null);
  const [ans, setAns] = useState<Record<string, any>>({});
  const [res, setRes] = useState<Result | null>(null);
  const [mastery, setMastery] = useState<{ skill: string; level: number; status: string }[]>([]);
  const [tracks, setTracks] = useState<Record<string, Lesson[]>>({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [lesson, setLesson] = useState<{
    key: string;
    title: string;
    sections: { heading: string; body: string }[];
    quiz: { prompt: string; options: string[] }[];
  } | null>(null);
  const [lessonAns, setLessonAns] = useState<number[]>([]);
  const [lessonMsg, setLessonMsg] = useState("");
  const [sheet, setSheet] = useState<Record<string, number | string>>({});
  const started = useRef<Date>(new Date());
  const fail = (e: unknown) => setErr((e as Error).message || "Something went wrong.");
  const load = () => {
    apiFetch<Item[]>("/registry-skl42/activities").then(setItems).catch(fail);
    apiFetch<{ skills: { skill: string; level: number; status: string }[] }>(
      "/registry-skl42/mastery/mine",
    )
      .then((m) => setMastery(m.skills))
      .catch(() => undefined);
    for (const t of ["digital-literacy", "research", "information-evaluation"])
      apiFetch<Lesson[]>(`/registry-skl42/lessons/${t}`)
        .then((l) => setTracks((o) => ({ ...o, [t]: l })))
        .catch(() => undefined);
  };
  useEffect(load, []);
  async function openItem(id: string) {
    setErr("");
    setRes(null);
    setAns({});
    setSheet({});
    try {
      const x = await apiFetch<Detail>(`/registry-skl42/activities/${id}`);
      setD(x);
      started.current = new Date();
    } catch (e) {
      fail(e);
    }
  }
  const set = (k: string, v: any) => setAns((a) => ({ ...a, [k]: v }));
  async function liveSheet(cells: Record<string, string | number>) {
    setSheet(cells);
  }
  async function submit() {
    if (!d) return;
    setBusy(true);
    setErr("");
    try {
      let body: Record<string, any> = ans;
      if (d.kind === "spreadsheet") body = { cells: sheet };
      if (d.kind === "word_processing") body = { text: ans.text ?? "" };
      if (d.kind === "presentation") {
        try {
          body = { slides: JSON.parse(ans.json || "[]") };
        } catch {
          throw new Error("The slides are not valid JSON.");
        }
      }
      if (d.kind === "accounting") {
        try {
          body =
            d.config.mode === "trial_balance"
              ? { trialBalance: JSON.parse(ans.json || "[]") }
              : { entries: JSON.parse(ans.json || "[]") };
        } catch {
          throw new Error("The entries are not valid JSON.");
        }
      }
      if (d.kind === "programming") {
        const r = await apiFetch<Result>(`/registry-skl42/programming/${d.id}/submit`, {
          method: "POST",
          body: JSON.stringify({ code: ans.code ?? "", startedAt: started.current.toISOString() }),
        });
        setRes(r);
        setBusy(false);
        return;
      }
      const r = await apiFetch<Result>(`/registry-skl42/activities/${d.id}/attempts`, {
        method: "POST",
        body: JSON.stringify({ answers: body, startedAt: started.current.toISOString() }),
      });
      setRes(r);
      load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  async function openLesson(key: string) {
    setLessonMsg("");
    setLessonAns([]);
    try {
      setLesson(await apiFetch(`/registry-skl42/lesson/${key}`));
    } catch (e) {
      fail(e);
    }
  }
  async function finishLesson() {
    if (!lesson) return;
    try {
      const r = await apiFetch<{ passed: boolean; pct: number; message: string }>(
        `/registry-skl42/lesson/${lesson.key}/complete`,
        { method: "POST", body: JSON.stringify({ answers: lessonAns }) },
      );
      setLessonMsg(`${r.message} Quiz ${r.pct}%.`);
      load();
    } catch (e) {
      fail(e);
    }
  }
  const c = d?.config ?? {};
  const widget = () => {
    if (!d) return null;
    switch (d.kind) {
      case "multiple_choice":
        return (
          <div className="space-y-4">
            {(c.questions as any[]).map((q, i) => (
              <fieldset key={i}>
                <legend className="font-medium">
                  {i + 1}. {q.prompt}
                  {q.multi ? " (choose all that apply)" : ""}
                </legend>
                {q.options.map((o: string, k: number) =>
                  q.multi ? (
                    <label key={k} className="block text-sm">
                      <input
                        type="checkbox"
                        checked={(ans[i] ?? []).includes(k)}
                        onChange={(e) =>
                          set(
                            String(i),
                            e.target.checked
                              ? [...(ans[i] ?? []), k]
                              : (ans[i] ?? []).filter((x: number) => x !== k),
                          )
                        }
                      />{" "}
                      {o}
                    </label>
                  ) : (
                    <label key={k} className="block text-sm">
                      <input
                        type="radio"
                        name={`q${i}`}
                        checked={ans[i] === k}
                        onChange={() => set(String(i), k)}
                      />{" "}
                      {o}
                    </label>
                  ),
                )}
              </fieldset>
            ))}
          </div>
        );
      case "matching":
        return (
          <div className="space-y-2">
            {(c.left as string[]).map((l) => (
              <label key={l} className="flex items-center gap-3 text-sm">
                <span className="w-1/2">{l}</span>
                <select
                  value={ans[l] ?? ""}
                  onChange={(e) => set(l, e.target.value)}
                  className="input"
                >
                  <option value="">Choose…</option>
                  {(c.right as string[]).map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        );
      case "ordering":
        return (
          <ol className="space-y-2">
            {(c.items as string[]).map((_, i) => (
              <li key={i}>
                <label className="flex items-center gap-3 text-sm">
                  <span className="w-20">Position {i + 1}</span>
                  <select
                    value={(ans.order ?? [])[i] ?? ""}
                    onChange={(e) => {
                      const o = [...(ans.order ?? (c.items as string[]).map(() => ""))];
                      o[i] = e.target.value;
                      set("order", o);
                    }}
                    className="input"
                  >
                    <option value="">Choose…</option>
                    {(c.items as string[]).map((it) => (
                      <option key={it}>{it}</option>
                    ))}
                  </select>
                </label>
              </li>
            ))}
          </ol>
        );
      case "fill_blank":
        return (
          <div className="space-y-2">
            {(c.blanks as any[]).map((b) => (
              <label key={b.id} className="block text-sm font-medium">
                {b.label ?? b.id}
                <input
                  value={ans[b.id] ?? ""}
                  onChange={(e) => set(b.id, e.target.value)}
                  className="input mt-1"
                />
              </label>
            ))}
          </div>
        );
      case "referencing":
        return (
          <div>
            <p className="text-sm">
              Style: <strong>{String(c.style).toUpperCase()}</strong>
            </p>
            <pre className="mt-2 overflow-x-auto bg-cream p-2 text-xs">
              {JSON.stringify(c.source, null, 2)}
            </pre>
            <label className="mt-2 block text-sm font-medium">
              Your reference
              <textarea
                rows={3}
                value={ans.reference ?? ""}
                onChange={(e) => set("reference", e.target.value)}
                className="input mt-1"
              />
            </label>
          </div>
        );
      case "source_evaluation":
        return (
          <div className="space-y-4">
            {(c.sources as any[]).map((s) => (
              <fieldset key={s.id} className="border border-line p-3">
                <legend className="font-medium">Source {s.id}</legend>
                <p className="text-sm">{s.text}</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {CRAAP.map((k) => (
                    <label key={k} className="text-sm">
                      {k}
                      <select
                        value={ans[s.id]?.[k] ?? ""}
                        onChange={(e) => set(s.id, { ...(ans[s.id] ?? {}), [k]: e.target.value })}
                        className="input mt-1"
                      >
                        <option value="">Choose…</option>
                        <option value="pass">Passes</option>
                        <option value="fail">Fails</option>
                      </select>
                    </label>
                  ))}
                </div>
                <label className="mt-2 block text-sm">
                  Overall
                  <select
                    value={ans[s.id]?.reliable == null ? "" : String(ans[s.id].reliable)}
                    onChange={(e) =>
                      set(s.id, { ...(ans[s.id] ?? {}), reliable: e.target.value === "true" })
                    }
                    className="input mt-1"
                  >
                    <option value="">Choose…</option>
                    <option value="true">Reliable enough to cite</option>
                    <option value="false">Not reliable enough</option>
                  </select>
                </label>
              </fieldset>
            ))}
          </div>
        );
      case "spreadsheet": {
        const editable: string[] = [
          ...new Set([...(c.editable ?? []), ...(c.tasks as any[]).map((t) => t.cell)]),
        ];
        return (
          <div className="space-y-3">
            <pre className="overflow-x-auto bg-cream p-2 text-xs">
              {JSON.stringify(c.given ?? {}, null, 1)}
            </pre>
            {editable.map((cell) => (
              <label key={cell} className="flex items-center gap-3 text-sm">
                <span className="w-12 font-mono">{cell}</span>
                <input
                  value={String(sheet[cell] ?? "")}
                  onChange={(e) => liveSheet({ ...sheet, [cell]: e.target.value })}
                  placeholder="=SUM(A1:A3)"
                  aria-label={`Cell ${cell}`}
                  className="input font-mono"
                />
              </label>
            ))}
          </div>
        );
      }
      case "word_processing":
        return (
          <label className="block text-sm font-medium">
            Your document (use # for headings, - for lists)
            <textarea
              rows={14}
              value={ans.text ?? ""}
              onChange={(e) => set("text", e.target.value)}
              className="input mt-1 font-mono"
            />
          </label>
        );
      case "presentation":
        return (
          <label className="block text-sm font-medium">
            Slides as JSON: [{`{"title":"…","bullets":["…"],"notes":"…"}`}]
            <textarea
              rows={12}
              value={ans.json ?? ""}
              onChange={(e) => set("json", e.target.value)}
              className="input mt-1 font-mono"
            />
          </label>
        );
      case "accounting":
        return (
          <label className="block text-sm font-medium">
            {c.mode === "trial_balance" ? "Trial balance rows" : "Journal entries"} as JSON
            <textarea
              rows={12}
              value={ans.json ?? ""}
              placeholder={
                c.mode === "trial_balance"
                  ? '[{"account":"Cash","debit":500}]'
                  : '[{"lines":[{"account":"Cash","debit":100},{"account":"Sales","credit":100}]}]'
              }
              onChange={(e) => set("json", e.target.value)}
              className="input mt-1 font-mono"
            />
          </label>
        );
      case "business_plan":
        return (
          <div className="space-y-3">
            {(c.sections as any[]).map((s) => (
              <label key={s.key} className="block text-sm font-medium">
                {s.label}
                <textarea
                  rows={4}
                  value={ans.sections?.[s.key] ?? ""}
                  onChange={(e) =>
                    set("sections", { ...(ans.sections ?? {}), [s.key]: e.target.value })
                  }
                  className="input mt-1"
                />
              </label>
            ))}
            {c.financials && (
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  ["fixedCosts", "Fixed costs"],
                  ["price", "Price per unit"],
                  ["variableCost", "Variable cost per unit"],
                  ["breakEvenUnits", "Break-even units"],
                ].map(([k, l]) => (
                  <label key={k} className="text-sm font-medium">
                    {l}
                    <input
                      type="number"
                      value={ans.financials?.[k] ?? ""}
                      onChange={(e) =>
                        set("financials", {
                          ...(ans.financials ?? {}),
                          [k]: Number(e.target.value),
                        })
                      }
                      className="input mt-1"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      case "data_analysis":
        return (
          <div>
            <p className="text-sm">Data: {(c.dataset as number[]).join(", ")}</p>
            <div className="mt-2 space-y-2">
              {(c.questions as any[]).map((q) => (
                <label key={q.id} className="block text-sm font-medium">
                  {q.label ?? q.id}
                  <input
                    value={ans[q.id] ?? ""}
                    onChange={(e) => set(q.id, e.target.value)}
                    className="input mt-1"
                  />
                </label>
              ))}
            </div>
          </div>
        );
      case "programming":
        return (
          <div>
            <p className="text-sm">
              Language: <strong>{c.language}</strong>
            </p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {(c.tests as any[]).map((t) => (
                <li key={t.id}>{t.hidden ? "Hidden test" : `Input ${t.input} → ${t.expected}`}</li>
              ))}
            </ul>
            <label className="mt-2 block text-sm font-medium">
              Your code
              <textarea
                rows={14}
                value={ans.code ?? ""}
                onChange={(e) => set("code", e.target.value)}
                className="input mt-1 font-mono"
              />
            </label>
          </div>
        );
      default:
        return <p className="text-sm">This activity type is not supported on this screen.</p>;
    }
  };
  return (
    <PortalShell role="Student portal" links={STUDENT_LINKS_A24} userName={userName}>
      <h1 className="font-display text-2xl">Skills practice</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {!d && !lesson && (
        <>
          <PortalSection title="Activities">
            <ul className="divide-y divide-line text-sm">
              {items.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <strong>{i.title}</strong> · {i.kind.replace("_", " ")} · {i.difficulty}
                    {i.timeLimitMins ? ` · ${i.timeLimitMins} min` : ""}
                  </span>
                  <button type="button" onClick={() => openItem(i.id)} className="underline">
                    Open
                  </button>
                </li>
              ))}
              {items.length === 0 && (
                <li className="py-2 text-ink/70">No practice activities are published yet.</li>
              )}
            </ul>
          </PortalSection>
          <PortalSection title="My skill levels">
            {mastery.length === 0 ? (
              <p className="text-sm text-ink/70">Complete an activity to see your level.</p>
            ) : (
              <ul className="text-sm">
                {mastery.map((m) => (
                  <li key={m.skill}>
                    {m.skill.replace("_", " ")}: <strong>{m.status}</strong> ({Math.round(m.level)}
                    %)
                  </li>
                ))}
              </ul>
            )}
          </PortalSection>
          <PortalSection title="Lessons">
            {Object.entries(tracks).map(([t, ls]) => (
              <div key={t} className="mb-3">
                <h3 className="font-medium capitalize">{t.replace("-", " ")}</h3>
                <ul className="text-sm">
                  {ls.map((l) => (
                    <li key={l.key} className="flex justify-between py-1">
                      <span>
                        {l.title} · {l.minutes} min · {l.status}
                      </span>
                      <button type="button" onClick={() => openLesson(l.key)} className="underline">
                        Read
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </PortalSection>
        </>
      )}
      {lesson && (
        <PortalSection title={lesson.title}>
          {lesson.sections.map((s, i) => (
            <div key={i} className="mb-3">
              <h3 className="font-medium">{s.heading}</h3>
              <p className="text-sm">{s.body}</p>
            </div>
          ))}
          {lesson.quiz.map((q, i) => (
            <fieldset key={i} className="mb-3">
              <legend className="text-sm font-medium">{q.prompt}</legend>
              {q.options.map((o, k) => (
                <label key={k} className="block text-sm">
                  <input
                    type="radio"
                    name={`lq${i}`}
                    checked={lessonAns[i] === k}
                    onChange={() =>
                      setLessonAns((a) => {
                        const n = [...a];
                        n[i] = k;
                        return n;
                      })
                    }
                  />{" "}
                  {o}
                </label>
              ))}
            </fieldset>
          ))}
          <div className="flex gap-3">
            <button type="button" onClick={finishLesson} className="btn-primary">
              Check my answers
            </button>
            <button
              type="button"
              onClick={() => {
                setLesson(null);
                load();
              }}
              className="underline"
            >
              Back
            </button>
          </div>
          <p role="status" aria-live="polite" className="mt-2 text-sm">
            {lessonMsg}
          </p>
        </PortalSection>
      )}
      {d && (
        <PortalSection title={d.title}>
          <p className="text-sm">{d.instructions}</p>
          <p className="mt-1 text-xs text-ink/70">
            Attempts left: {d.attempts.left}
            {d.attempts.bestPct != null && ` · best ${d.attempts.bestPct}%`}
            {d.adjustments.timeLimitMins ? ` · time limit ${d.adjustments.timeLimitMins} min` : ""}
          </p>
          {d.adjustments.notes.map((n) => (
            <p key={n} className="text-xs text-ink/70">
              {n}
            </p>
          ))}
          <div className="mt-3">{widget()}</div>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              disabled={busy || !d.attempts.canAttempt}
              onClick={submit}
              className="btn-primary disabled:opacity-50"
            >
              {busy ? "Marking…" : "Submit"}
            </button>
            <button
              type="button"
              onClick={() => {
                setD(null);
                setRes(null);
              }}
              className="underline"
            >
              Back to list
            </button>
          </div>
          {res && (
            <div role="status" aria-live="polite" className="mt-4 border border-line p-3 text-sm">
              <p className="font-medium">
                Score {res.score} of {res.max} ({res.pct}%). Skill level: {res.mastery.status}.
              </p>
              {res.runner && !res.runner.sent && <p className="mt-1">{res.runner.reason}</p>}
              <ul className="mt-2 space-y-1">
                {res.feedback.map((f) => (
                  <li key={f.id}>
                    <span className="font-medium">{f.ok ? "Correct" : "Check"}:</span> {f.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </PortalSection>
      )}
    </PortalShell>
  );
}
