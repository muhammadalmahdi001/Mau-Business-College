// A60 EXTN012 — assessment templates (blueprints): sections, question types and marks, total marks and time, a pass mark, and revising an existing blueprint.
// Real routes (under /registry-extn44): GET|POST /assessment-templates, GET|PUT /assessment-templates/:id.
import { useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Figure, FigureRow, StatusPill } from "../ui56";
import { Field } from "../ui56";
import {
  Banner,
  Hint,
  NumberField,
  Segmented,
  StackedBar,
  asArr,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList, idOf, pick } from "../ui59";
import { Block, FormCard, listIn } from "../ui60";

const B = "/registry-extn44";
const QTYPES = [
  { id: "mcq", label: "Multiple choice" },
  { id: "true_false", label: "True or false" },
  { id: "short", label: "Short answer" },
  { id: "essay", label: "Essay" },
  { id: "numeric", label: "Number answer" },
];
const qWord = (t: string) => QTYPES.find((q) => q.id === t)?.label ?? t;
type Q = { type: string; marks: string; count: string };
type Sec = { title: string; qs: Q[] };

const blankSection = (n: number): Sec => ({
  title: `Section ${String.fromCharCode(64 + n)}`,
  qs: [{ type: "mcq", marks: "1", count: "10" }],
});

function marksOf(secs: Sec[]) {
  return secs.reduce(
    (s, x) => s + x.qs.reduce((t, q) => t + (Number(q.marks) || 0) * (Number(q.count) || 0), 0),
    0,
  );
}
function questionsOf(secs: Sec[]) {
  return secs.reduce((s, x) => s + x.qs.reduce((t, q) => t + (Number(q.count) || 0), 0), 0);
}

export default function AssessmentTemplatesPanel() {
  const q = useGet<unknown>(`${B}/assessment-templates`);
  const act = useAction(q.reload);
  const [view, setView] = useState<"list" | "build">("list");
  const [editing, setEditing] = useState("");
  const [title, setTitle] = useState("");
  const [mins, setMins] = useState("90");
  const [pass, setPass] = useState("50");
  const [secs, setSecs] = useState<Sec[]>([blankSection(1)]);
  const rows = listIn(q.data);
  const total = marksOf(secs);
  const count = questionsOf(secs);
  const byType = QTYPES.map((t) => ({
    label: t.label,
    value: secs.reduce(
      (s, x) =>
        s +
        x.qs
          .filter((y) => y.type === t.id)
          .reduce((a, y) => a + (Number(y.marks) || 0) * (Number(y.count) || 0), 0),
      0,
    ),
  })).filter((x) => x.value > 0);
  const problems: string[] = [];
  if (!title.trim()) problems.push("Give the template a title.");
  if (!(Number(mins) >= 5 && Number(mins) <= 600))
    problems.push("The time allowed is 5 to 600 minutes.");
  if (!(Number(pass) >= 0 && Number(pass) <= 100)) problems.push("The pass mark is 0 to 100.");
  secs.forEach((s, i) => {
    if (!s.qs.length) problems.push(`Section ${i + 1} needs questions.`);
    s.qs.forEach((x, j) => {
      if (!(Number(x.marks) > 0 && Number(x.marks) <= 100))
        problems.push(`Section ${i + 1}, row ${j + 1}: marks must be 1 to 100.`);
      if (!(Number.isInteger(Number(x.count)) && Number(x.count) >= 1 && Number(x.count) <= 100))
        problems.push(`Section ${i + 1}, row ${j + 1}: how many must be 1 to 100.`);
    });
  });
  const load = async (id: string) => {
    const d = await import("../../../lib/api").then((m) =>
      m.apiFetch<Rec>(`${B}/assessment-templates/${encodeURIComponent(id)}`),
    );
    const bp = rec(d.blueprint);
    setTitle(str(bp.title));
    setMins(String(num(bp.durationMins, 90)));
    setPass(String(num(bp.passMark, 50)));
    setSecs(
      asArr<Rec>(bp, "sections").map((s) => {
        const groups: Record<string, Q> = {};
        for (const x of asArr<Rec>(s, "questions")) {
          const k = `${str(x.type)}:${num(x.marks)}`;
          groups[k] = groups[k]
            ? { ...groups[k], count: String(Number(groups[k].count) + 1) }
            : { type: str(x.type), marks: String(num(x.marks)), count: "1" };
        }
        return { title: str(s.title), qs: Object.values(groups) };
      }),
    );
    setEditing(id);
    setView("build");
  };
  const body = {
    title: title.trim(),
    durationMins: Number(mins),
    passMark: Number(pass),
    sections: secs.map((s) => ({
      title: s.title.trim() || "Section",
      questions: s.qs.flatMap((x) =>
        Array.from({ length: Number(x.count) || 0 }, () => ({
          type: x.type,
          marks: Number(x.marks),
        })),
      ),
    })),
  };
  const setSec = (i: number, f: (s: Sec) => Sec) =>
    setSecs(secs.map((s, k) => (k === i ? f(s) : s)));
  return (
    <div className="space-y-4">
      <Segmented
        name="Templates or builder"
        value={view}
        onChange={(v) => {
          setView(v);
          if (v === "list") setEditing("");
        }}
        options={[
          { id: "list", label: "Blueprints", count: rows.length },
          { id: "build", label: editing ? "Revise blueprint" : "Build a blueprint" },
        ]}
      />
      {view === "list" ? (
        <Loaded q={q}>
          {() => (
            <>
              <ItemList
                rows={rows}
                empty="No blueprints yet."
                title={(r) => pick(r, "name")}
                meta={(r) => [
                  { k: "Questions", v: num(r.questions) },
                  { k: "Total marks", v: num(r.totalMarks ?? r.marks) },
                  { k: "Sections", v: num(r.sections) },
                  { k: "Time", v: num(r.durationMins) ? `${num(r.durationMins)} min` : "—" },
                ]}
                actions={(r) => (
                  <Go quiet onClick={() => load(idOf(r))}>
                    Open and revise
                  </Go>
                )}
              />
              <Notice msg={act.msg} err={act.err} />
            </>
          )}
        </Loaded>
      ) : (
        <FormCard
          title={editing ? "Revise the blueprint" : "Build an assessment blueprint"}
          note="A blueprint says what an assessment should contain: how many questions of each kind and how many marks. It does not hold the questions themselves."
          submit={editing ? "Save revision" : "Save blueprint"}
          busy={act.busy}
          disabled={problems.length > 0}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            const ok = editing
              ? await act.run(
                  `${B}/assessment-templates/${encodeURIComponent(editing)}`,
                  "PUT",
                  body,
                  "Revision saved.",
                )
              : await act.run(`${B}/assessment-templates`, "POST", body, "Blueprint saved.");
            if (ok) {
              setEditing("");
              setView("list");
              setTitle("");
              setSecs([blankSection(1)]);
            }
          }}
        >
          <Field label="Title" value={title} onChange={setTitle} required max={120} />
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label="Time allowed"
              value={mins}
              onChange={setMins}
              min={5}
              max={600}
              suffix="minutes"
            />
            <NumberField
              label="Pass mark"
              value={pass}
              onChange={setPass}
              min={0}
              max={100}
              suffix="%"
            />
          </div>
          <FigureRow>
            <Figure label="Questions" value={count} />
            <Figure label="Total marks" value={total} />
            <Figure label="Marks to pass" value={Math.ceil((total * (Number(pass) || 0)) / 100)} />
            <Figure
              label="Minutes per mark"
              value={total ? Math.round((Number(mins) / total) * 100) / 100 : "—"}
            />
          </FigureRow>
          {byType.length > 0 && (
            <StackedBar
              label="Where the marks sit"
              parts={byType.map((b) => ({
                label: b.label,
                value: b.value,
                tone: "neutral" as const,
              }))}
            />
          )}
          <Block title="Sections">
            <ol className="space-y-3">
              {secs.map((s, i) => (
                <li key={i} className="border border-line bg-white p-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[12rem] flex-1">
                      <Field
                        label={`Section ${i + 1} title`}
                        value={s.title}
                        onChange={(v) => setSec(i, (x) => ({ ...x, title: v }))}
                        max={120}
                      />
                    </div>
                    <span className="text-sm text-ink/60">
                      {s.qs.reduce(
                        (t, x) => t + (Number(x.marks) || 0) * (Number(x.count) || 0),
                        0,
                      )}{" "}
                      marks
                    </span>
                    <button
                      type="button"
                      className="text-sm text-red-700 underline"
                      onClick={() => setSecs(secs.filter((_, k) => k !== i))}
                    >
                      Remove section
                    </button>
                  </div>
                  <ul className="mt-2 space-y-1">
                    {s.qs.map((x, j) => (
                      <li key={j} className="grid gap-2 sm:grid-cols-[1fr_5rem_5rem_auto]">
                        <select
                          className="input"
                          aria-label={`Section ${i + 1} row ${j + 1} kind`}
                          value={x.type}
                          onChange={(e) =>
                            setSec(i, (sec) => ({
                              ...sec,
                              qs: sec.qs.map((y, k) =>
                                k === j ? { ...y, type: e.target.value } : y,
                              ),
                            }))
                          }
                        >
                          {QTYPES.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <input
                          className="input"
                          aria-label={`Section ${i + 1} row ${j + 1} how many`}
                          inputMode="numeric"
                          placeholder="How many"
                          value={x.count}
                          onChange={(e) =>
                            setSec(i, (sec) => ({
                              ...sec,
                              qs: sec.qs.map((y, k) =>
                                k === j ? { ...y, count: e.target.value.replace(/\D/g, "") } : y,
                              ),
                            }))
                          }
                        />
                        <input
                          className="input"
                          aria-label={`Section ${i + 1} row ${j + 1} marks each`}
                          inputMode="decimal"
                          placeholder="Marks each"
                          value={x.marks}
                          onChange={(e) =>
                            setSec(i, (sec) => ({
                              ...sec,
                              qs: sec.qs.map((y, k) =>
                                k === j
                                  ? { ...y, marks: e.target.value.replace(/[^0-9.]/g, "") }
                                  : y,
                              ),
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="text-sm text-red-700 underline"
                          onClick={() =>
                            setSec(i, (sec) => ({ ...sec, qs: sec.qs.filter((_, k) => k !== j) }))
                          }
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="mt-2 text-sm text-navy underline"
                    onClick={() =>
                      setSec(i, (sec) => ({
                        ...sec,
                        qs: [...sec.qs, { type: "short", marks: "5", count: "1" }],
                      }))
                    }
                  >
                    Add a kind of question
                  </button>
                  <p className="mt-1 text-xs text-ink/60">
                    {s.qs
                      .map(
                        (x) =>
                          `${x.count || 0} × ${qWord(x.type).toLowerCase()} (${x.marks || 0} each)`,
                      )
                      .join(" · ")}
                  </p>
                </li>
              ))}
            </ol>
            {secs.length < 20 && (
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() => setSecs([...secs, blankSection(secs.length + 1)])}
              >
                Add a section
              </button>
            )}
          </Block>
          {problems.length > 0 && (
            <Banner tone="warn">
              {problems[0]}
              {problems.length > 1 ? ` (and ${problems.length - 1} more)` : ""}
            </Banner>
          )}
          <Hint>
            Each revision raises the version number. Assessments made from an earlier version are
            not changed.
          </Hint>
          <StatusPill status={editing ? "revising" : "new"} />
        </FormCard>
      )}
    </div>
  );
}
