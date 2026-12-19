// A61 QUIZ049, QUIZ050, QUIZ057 — what happened in a quiz: where learners spent their time, which wrong answers point to which misunderstanding, and who lost their connection.
// Real routes (under /registry-quiz): GET /assessments/:id/timing, GET /assessments/:id/timing/:questionId/slowest, PUT /questions/:id/misconceptions,
// GET /assessments/:id/misconceptions, GET /units/:id/misconceptions, GET /assessments/:id/connection-report.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { BarList, Field } from "../ui56";
import { Banner, asArr, clip, num, rec, str, type Rec } from "../ui57";
import { Panel, Tally } from "../ui59";
import { Aside, FormCard, Select } from "../ui60";
import { AutoTable, rowsIn, tx } from "../ui61";
import { QuestionPick, useQuestions } from "../qbank/QbShared";
import { QZ } from "./QsTemplates";

function Timing({ id }: { id: string }) {
  const q = useGet<unknown>(`${QZ}/assessments/${id}/timing`, [id]);
  const [qid, setQid] = useState("");
  const slow = useGet<unknown>(qid ? `${QZ}/assessments/${id}/timing/${qid}/slowest` : null, [
    id,
    qid,
  ]);
  return (
    <Panel
      title="Time spent on each question"
      note="Questions that take far longer than the rest may be unclear, or too hard for the time allowed."
    >
      <Loaded q={q}>
        {(d) => {
          const rows = rowsIn(d, "questions");
          const top = [...rows].sort(
            (a, b) =>
              num(b.averageSeconds ?? b.avgSeconds ?? b.mean) -
              num(a.averageSeconds ?? a.avgSeconds ?? a.mean),
          );
          return (
            <div className="space-y-3">
              <Tally items={[{ k: "Sittings", v: num(rec(d).sittings) }]} />
              {top.length ? (
                <BarList
                  items={top.slice(0, 12).map((r) => ({
                    label: clip(tx(r, "prompt") || "Question", 50),
                    value: Math.round(num(r.averageSeconds ?? r.avgSeconds ?? r.mean)),
                  }))}
                />
              ) : (
                <p className="text-sm text-ink/60">No timings recorded yet.</p>
              )}
              <p className="text-xs text-ink/60">Bars are the average seconds per question.</p>
              <Select
                label="Who was slowest on"
                value={qid}
                onChange={setQid}
                none="Choose a question…"
                options={rows.map((r) => ({
                  id: str(r.questionId),
                  label: clip(tx(r, "prompt") || "Question", 80),
                }))}
              />
              {qid && (
                <Loaded q={slow}>
                  {(s) => (
                    <AutoTable
                      rows={rowsIn(s, "slowest")}
                      caption="Slowest sittings on this question"
                      max={4}
                      empty="No timings for this question."
                    />
                  )}
                </Loaded>
              )}
            </div>
          );
        }}
      </Loaded>
    </Panel>
  );
}

function Tagging({ unitId }: { unitId: string }) {
  const bank = useQuestions(unitId);
  const mcq = bank.questions.filter((q) => q.type === "mcq" && q.options.length);
  const [qid, setQid] = useState("");
  const q = mcq.find((x) => x.id === qid);
  const [tags, setTags] = useState<Record<string, string>>({});
  useEffect(() => setTags({}), [qid]);
  const act = useAction();
  const wrong = (q?.options ?? []).filter((o) => o !== q?.correct);
  const filled = Object.fromEntries(
    Object.entries(tags)
      .filter(([, v]) => v.trim())
      .map(([k, v]) => [k, v.trim()]),
  );
  return (
    <FormCard
      title="Name the misunderstanding behind each wrong answer"
      note="When a learner picks a wrong option, the reports can then say what they probably misunderstood, not only that they were wrong."
      submit="Save the tags"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!q || !Object.keys(filled).length}
      onSubmit={() =>
        act.run(`${QZ}/questions/${qid}/misconceptions`, "PUT", { tags: filled }, "Tags saved.")
      }
    >
      <QuestionPick
        questions={mcq}
        value={qid}
        onChange={setQid}
        hint="Multiple-choice questions only."
      />
      {q &&
        wrong.map((o) => (
          <Field
            key={o}
            label={`If they choose “${clip(o, 60)}”`}
            value={tags[o] ?? ""}
            onChange={(v) => setTags({ ...tags, [o]: v })}
            max={200}
            placeholder="e.g. Confuses voltage with current"
          />
        ))}
      {q && !wrong.length && (
        <p className="text-sm text-ink/60">This question has no wrong options to tag.</p>
      )}
    </FormCard>
  );
}

function Misconceptions({ id, unitId }: { id: string; unitId: string }) {
  const [scope, setScope] = useState("quiz");
  const q = useGet<unknown>(
    scope === "quiz"
      ? `${QZ}/assessments/${id}/misconceptions`
      : `${QZ}/units/${unitId}/misconceptions`,
    [id, unitId, scope],
  );
  return (
    <Panel
      title="Misunderstandings found"
      note="Counts of how often each tagged wrong answer was chosen."
    >
      <Select
        label="Look across"
        value={scope}
        onChange={setScope}
        options={[
          { id: "quiz", label: "This quiz" },
          { id: "unit", label: "The whole unit" },
        ]}
      />
      <Loaded q={q}>
        {(d) => {
          const rows = rowsIn(d, "tallies", "misconceptions", "items", "tags");
          return rows.length ? (
            <BarList
              items={rows.slice(0, 12).map((r) => ({
                label: clip(tx(r, "tag", "misconception", "label", "name"), 60),
                value: num(r.count ?? r.chosen ?? r.n),
              }))}
            />
          ) : (
            <p className="text-sm text-ink/60">
              No tagged wrong answers have been chosen yet. Tag the options below first.
            </p>
          );
        }}
      </Loaded>
    </Panel>
  );
}

function Connection({ id }: { id: string }) {
  const q = useGet<unknown>(`${QZ}/assessments/${id}/connection-report`, [id]);
  return (
    <Panel
      title="Lost connections"
      note="Learners whose connection dropped during the quiz. Use this when a learner says they were cut off."
    >
      <Loaded q={q}>
        {(d) => {
          const rows = asArr<Rec>(rec(d).learners);
          return (
            <div className="space-y-2">
              <Tally
                items={[
                  {
                    k: "Learners with drops",
                    v: num(rec(d).learnersWithDrops),
                    tone: num(rec(d).learnersWithDrops) ? "warn" : "ok",
                  },
                ]}
              />
              {rows.length ? (
                <AutoTable rows={rows} caption="Learners whose connection dropped" max={5} />
              ) : (
                <Banner tone="ok">Nobody lost their connection.</Banner>
              )}
            </div>
          );
        }}
      </Loaded>
      <Aside>
        Time lost to a dropped connection can be given back through an extension from the quiz's
        settings.
      </Aside>
    </Panel>
  );
}

export default function QsInsight({
  assessmentId,
  unitId,
}: {
  assessmentId: string;
  unitId: string;
}) {
  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <Timing id={assessmentId} />
        <Connection id={assessmentId} />
      </div>
      <Misconceptions id={assessmentId} unitId={unitId} />
      <Tagging unitId={unitId} />
    </div>
  );
}
