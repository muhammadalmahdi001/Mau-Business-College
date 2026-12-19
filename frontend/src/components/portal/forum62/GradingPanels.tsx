// A62 COL — marking a discussion: switching marks on, who has taken part enough, marking each learner, rubrics, peer rubrics and team-based activities.
// Real routes (under /registry-col44): PUT /topics/:id/grading, GET /topics/:id/grading/suggestions, PUT /topics/:id/grades/:userId, PUT|GET /topics/:id/rubric,
// POST /topics/:id/rubric/preview, GET /rubric/starter, POST|GET /courses/:id/peer-rubrics, GET /peer-rubrics/:id/coverage,
// POST /courses/:id/team-activities, POST /team-activities/:id/open, POST /team-activities/:id/scores, GET /team-activities/:id/mine, GET /team-activities/:id/summary.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Meter } from "../ui56";
import { Banner, DateTimeField, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, RowGrid, Select, type GridCol } from "../ui60";
import { AutoTable, iso } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult, whole } from "../ui62";

const B = "/registry-col44";
type Row = Record<string, string>;
const COLS: GridCol[] = [
  { key: "key", head: "Short name" },
  { key: "label", head: "Criterion" },
  { key: "max", head: "Out of", type: "number" },
  { key: "weight", head: "Weight", type: "number" },
];
const toCrit = (rows: Row[]) =>
  rows
    .filter((r) => r.key.trim() && r.label.trim())
    .map((r) => ({
      key: r.key.trim().slice(0, 30),
      label: r.label.trim().slice(0, 120),
      max: real(r.max) ?? 0,
      ...(real(r.weight) !== null ? { weight: real(r.weight) as number } : {}),
    }));
const critProblem = (rows: Row[]): string => {
  const c = rows.filter((r) => r.key.trim() || r.label.trim());
  if (!c.length) return "Add at least one criterion.";
  if (c.some((r) => !r.key.trim() || !r.label.trim()))
    return "Every criterion needs a short name and a description.";
  if (new Set(c.map((r) => r.key.trim())).size !== c.length)
    return "Short names must be different from each other.";
  if (c.some((r) => (real(r.max) ?? 0) <= 0)) return "Each criterion needs a mark above zero.";
  return "";
};

function CriteriaEditor({ rows, onChange }: { rows: Row[]; onChange: (r: Row[]) => void }) {
  return (
    <RowGrid
      label="Criteria"
      columns={COLS}
      rows={rows}
      onChange={onChange}
      blank={{ key: "", label: "", max: "5", weight: "" }}
      max={12}
      addLabel="Add a criterion"
    />
  );
}

export function GradingPanel({ topicId }: { topicId: string }) {
  const [min, setMin] = useState({ minPosts: "1", minReplies: "2", minWords: "15" });
  const [max, setMax] = useState("10");
  const [due, setDue] = useState("");
  const [open, setOpen] = useState("");
  const [score, setScore] = useState("");
  const [fb, setFb] = useState("");
  const [rs, setRs] = useState<Record<string, string>>({});
  const crit = useGet<unknown>(`${B}/topics/${topicId}/rubric`, [topicId]);
  const url = `${B}/topics/${topicId}/grading/suggestions?minPosts=${whole(min.minPosts) ?? 1}&minReplies=${whole(min.minReplies) ?? 0}&minWords=${whole(min.minWords) ?? 0}`;
  const sug = useGet<unknown>(url, [topicId, min.minPosts, min.minReplies, min.minWords]);
  const act = useAction(sug.reload);
  const on = useAction();
  const rubric = asArr<Rec>(rec(crit.data).criteria ?? crit.data);
  const rows = asArr<Rec>(rec(sug.data).learners ?? rec(sug.data).suggestions ?? sug.data);
  const gm = whole(max);
  const total = rubric.reduce((n, c) => n + (real(rs[str(c.key)] ?? "") ?? 0), 0);
  return (
    <div className="space-y-4">
      <FormCard
        title="Mark this discussion"
        note="Turns marking on and sets the total. You can change the total later."
        submit="Save marking"
        busy={on.busy}
        msg={on.msg}
        err={on.err}
        disabled={gm === null || gm <= 0}
        onSubmit={() =>
          on.run(
            `${B}/topics/${topicId}/grading`,
            "PUT",
            { gradeMax: gm, dueAt: due ? iso(due) : null },
            "Marking is on.",
          )
        }
      >
        <div className="flex flex-wrap gap-3">
          <NumBox label="Total marks" value={max} onChange={setMax} min={1} />
        </div>
        <DateTimeField label="Marks due by (optional)" value={due} onChange={setDue} />
      </FormCard>
      <Section
        title="Who has taken part enough"
        note="A starting point for marking: the minimum you ask of each learner decides who is flagged."
      >
        <div className="flex flex-wrap gap-3">
          <NumBox
            label="Posts at least"
            value={min.minPosts}
            onChange={(v) => setMin({ ...min, minPosts: v })}
            min={0}
          />
          <NumBox
            label="Replies at least"
            value={min.minReplies}
            onChange={(v) => setMin({ ...min, minReplies: v })}
            min={0}
          />
          <NumBox
            label="Words per post at least"
            value={min.minWords}
            onChange={(v) => setMin({ ...min, minWords: v })}
            min={0}
          />
        </div>
        <Loaded q={sug}>
          {() => (
            <>
              <Stats>
                <Stat label="Learners" value={rows.length} />
                <Stat
                  label="Met the minimum"
                  value={rows.filter((r) => r.meets === true || r.metMinimum === true).length}
                  tone="ok"
                />
                <Stat
                  label="Did not"
                  value={rows.filter((r) => r.meets === false || r.metMinimum === false).length}
                  tone="warn"
                />
              </Stats>
              <ItemList
                rows={rows}
                empty="Nobody has posted yet."
                title={(r) => str(r.name ?? r.email ?? r.userId)}
                status={(r) => (r.meets === true || r.metMinimum === true ? "met" : "below")}
                tone={(r) => (r.meets === false || r.metMinimum === false ? "warn" : undefined)}
                meta={(r) => [
                  { k: "Posts", v: String(num(r.posts)) },
                  { k: "Replies", v: String(num(r.replies)) },
                  { k: "Words", v: String(num(r.words)) },
                  { k: "Suggested", v: r.suggested !== undefined ? String(num(r.suggested)) : "" },
                  {
                    k: "Marked",
                    v: r.score !== undefined && r.score !== null ? String(num(r.score)) : "",
                  },
                ]}
                body={(r) =>
                  open === str(r.userId) ? (
                    <div className="mt-2 space-y-2 border-t border-line pt-2">
                      {rubric.length > 0 ? (
                        <div className="flex flex-wrap gap-3">
                          {rubric.map((c) => (
                            <NumBox
                              key={str(c.key)}
                              label={str(c.label)}
                              value={rs[str(c.key)] ?? ""}
                              onChange={(v) => setRs({ ...rs, [str(c.key)]: v })}
                              min={0}
                              max={num(c.max)}
                              suffix={`of ${num(c.max)}`}
                            />
                          ))}
                          <p className="self-end text-sm">Total {total}</p>
                        </div>
                      ) : (
                        <NumBox
                          label="Mark"
                          value={score}
                          onChange={setScore}
                          min={0}
                          max={gm ?? undefined}
                          suffix={`of ${gm ?? "?"}`}
                        />
                      )}
                      <Field
                        label="Feedback (optional)"
                        area
                        rows={3}
                        value={fb}
                        onChange={setFb}
                        max={2000}
                      />
                      <Go
                        busy={act.busy}
                        disabled={
                          rubric.length
                            ? rubric.some((c) => real(rs[str(c.key)] ?? "") === null)
                            : real(score) === null
                        }
                        onClick={() =>
                          void act
                            .run(
                              `${B}/topics/${topicId}/grades/${str(r.userId)}`,
                              "PUT",
                              {
                                ...(rubric.length
                                  ? {
                                      rubricScores: Object.fromEntries(
                                        rubric.map((c) => [
                                          str(c.key),
                                          real(rs[str(c.key)] ?? "") ?? 0,
                                        ]),
                                      ),
                                    }
                                  : { score: real(score) }),
                                ...(fb.trim() ? { feedback: fb.trim() } : {}),
                              },
                              "Mark saved.",
                            )
                            .then(() => setOpen(""))
                        }
                      >
                        Save mark
                      </Go>
                      {act.err && (
                        <p role="alert" className="text-xs text-red-700">
                          {act.err}
                        </p>
                      )}
                    </div>
                  ) : null
                }
                actions={(r) => (
                  <button
                    type="button"
                    className="min-h-[44px] text-sm text-navy underline"
                    onClick={() => {
                      setOpen(open === str(r.userId) ? "" : str(r.userId));
                      setScore(
                        r.score !== undefined && r.score !== null ? String(num(r.score)) : "",
                      );
                      setFb("");
                      setRs({});
                    }}
                  >
                    {open === str(r.userId) ? "Close" : "Mark"}
                  </button>
                )}
              />
              {act.msg && (
                <p role="status" className="text-sm text-forest">
                  {act.msg}
                </p>
              )}
            </>
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function RubricPanel({ topicId }: { topicId: string }) {
  const cur = useGet<unknown>(`${B}/topics/${topicId}/rubric`, [topicId]);
  const starter = useGet<unknown>(`${B}/rubric/starter`);
  const [rows, setRows] = useState<Row[]>([{ key: "", label: "", max: "5", weight: "" }]);
  const [try_, setTry] = useState<Record<string, string>>({});
  const act = useAction(cur.reload);
  const pre = useResult<unknown>();
  useEffect(() => {
    const c = asArr<Rec>(rec(cur.data).criteria ?? cur.data);
    if (c.length)
      setRows(
        c.map((x) => ({
          key: str(x.key),
          label: str(x.label),
          max: String(num(x.max)),
          weight: x.weight !== undefined ? String(num(x.weight)) : "",
        })),
      );
  }, [cur.data]);
  const problem = critProblem(rows);
  const crit = toCrit(rows);
  const total = crit.reduce((n, c) => n + c.max, 0);
  const st = asArr<Rec>(rec(starter.data).criteria ?? starter.data);
  const p = rec(pre.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Marking rubric"
        note="Learners see these criteria before they post. Up to 12."
        submit="Save rubric"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(`${B}/topics/${topicId}/rubric`, "PUT", { criteria: crit }, "Rubric saved.")
        }
      >
        {st.length > 0 && (
          <Go
            quiet
            onClick={() =>
              setRows(
                st.map((x) => ({
                  key: str(x.key),
                  label: str(x.label),
                  max: String(num(x.max)),
                  weight: x.weight !== undefined ? String(num(x.weight)) : "",
                })),
              )
            }
          >
            Start from the college's template
          </Go>
        )}
        <CriteriaEditor rows={rows} onChange={setRows} />
        <p className="text-xs text-ink/60">
          {problem || `${crit.length} criteria, ${total} marks in all.`}
        </p>
      </FormCard>
      <FormCard
        title="Try the rubric"
        note="Enter sample marks to see the total a learner would get."
        submit="Calculate"
        busy={pre.busy}
        err={pre.err}
        disabled={!crit.length || crit.some((c) => real(try_[c.key] ?? "") === null)}
        onSubmit={() =>
          void pre.run(`${B}/topics/${topicId}/rubric/preview`, "POST", {
            scores: Object.fromEntries(crit.map((c) => [c.key, real(try_[c.key] ?? "") ?? 0])),
          })
        }
      >
        <div className="flex flex-wrap gap-3">
          {crit.map((c) => (
            <NumBox
              key={c.key}
              label={c.label}
              value={try_[c.key] ?? ""}
              onChange={(v) => setTry({ ...try_, [c.key]: v })}
              min={0}
              max={c.max}
              suffix={`of ${c.max}`}
            />
          ))}
        </div>
        {pre.data !== null && (
          <>
            <Meter
              label="Rubric total"
              value={num(p.total ?? p.score)}
              max={Math.max(1, num(p.max ?? total))}
            />
            <ResultView data={p} skip={["total", "max"]} />
          </>
        )}
      </FormCard>
    </div>
  );
}

export function PeerRubricsPanel({ courseId }: { courseId: string }) {
  const list = useGet<unknown>(`${B}/courses/${courseId}/peer-rubrics`, [courseId]);
  const [title, setTitle] = useState("");
  const [rows, setRows] = useState<Row[]>([
    { key: "clarity", label: "Is it clear?", max: "5", weight: "" },
    { key: "evidence", label: "Does it use evidence?", max: "5", weight: "" },
  ]);
  const [sel, setSel] = useState("");
  const act = useAction(list.reload);
  const cov = useGet<unknown>(sel ? `${B}/peer-rubrics/${sel}/coverage` : null, [sel]);
  const rubrics = asArr<Rec>(list.data);
  const problem = title.trim().length < 3 ? "Give the review a title." : critProblem(rows);
  return (
    <div className="space-y-4">
      <FormCard
        title="Set up a peer review"
        note="Learners score each other against these criteria."
        submit="Create the peer review"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/courses/${courseId}/peer-rubrics`,
              "POST",
              { title: title.trim(), criteria: toCrit(rows) },
              "Peer review created.",
            )
          )
            setTitle("");
        }}
      >
        <Field label="Title" value={title} onChange={setTitle} max={120} />
        <CriteriaEditor rows={rows} onChange={setRows} />
        {problem && <p className="text-xs text-ink/60">{problem}</p>}
      </FormCard>
      <Section title="Peer reviews in this course">
        <Loaded q={list}>
          {() =>
            rubrics.length ? (
              <Select
                label="See who has been reviewed"
                value={sel}
                onChange={setSel}
                options={rubrics.map((r) => ({ id: str(r.id), label: str(r.title) }))}
                none="Choose a peer review"
              />
            ) : (
              <p className="text-sm text-ink/60">No peer reviews yet.</p>
            )
          }
        </Loaded>
        {sel && (
          <Loaded q={cov}>
            {(d) => {
              const o = rec(d);
              const rows2 = asArr<Rec>(o.people ?? o.learners);
              return (
                <div className="space-y-2">
                  <Stats>
                    <Stat label="Reviews given" value={num(o.given ?? o.total)} />
                    <Stat
                      label="People with no review"
                      value={num(o.unreviewed ?? rows2.filter((r) => num(r.received) === 0).length)}
                      tone="warn"
                    />
                  </Stats>
                  {rows2.length ? (
                    <AutoTable
                      caption="Coverage"
                      rows={rows2}
                      only={["name", "given", "received"]}
                    />
                  ) : (
                    <ResultView data={d} />
                  )}
                </div>
              );
            }}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function TeamActivitiesPanel({ courseId }: { courseId: string }) {
  const [title, setTitle] = useState("");
  const [phases, setPhases] = useState<Row[]>([
    { key: "ready", title: "Individual readiness test", weight: "40" },
    { key: "team", title: "Team readiness test", weight: "60" },
  ]);
  const [id, setId] = useState("");
  const [group, setGroup] = useState("");
  const [phase, setPhase] = useState("");
  const [score, setScore] = useState("");
  const act = useAction();
  const created = useResult<unknown>();
  const sum = useGet<unknown>(id ? `${B}/team-activities/${id}/summary` : null, [id, act.msg]);
  const mine = useGet<unknown>(id ? `${B}/team-activities/${id}/mine` : null, [id]);
  const ph = phases.filter((p) => p.key.trim() && p.title.trim());
  const wsum = ph.reduce((n, p) => n + (real(p.weight) ?? 0), 0);
  const problem =
    title.trim().length < 3
      ? "Give the activity a title."
      : ph.length && wsum !== 100
        ? `Phase weights add up to ${wsum}; they should add up to 100.`
        : "";
  return (
    <div className="space-y-4">
      <FormCard
        title="Create a team activity"
        note="An activity with several phases, each worth a share of the total (for example an individual test, then the same test as a team)."
        submit="Create it"
        busy={created.busy}
        err={created.err}
        disabled={!!problem}
        onSubmit={async () => {
          const d = rec(
            await created.run(`${B}/courses/${courseId}/team-activities`, "POST", {
              title: title.trim(),
              ...(ph.length
                ? {
                    phases: ph.map((p) => ({
                      key: p.key.trim(),
                      title: p.title.trim(),
                      weight: real(p.weight) ?? 0,
                    })),
                  }
                : {}),
            }),
          );
          if (str(d.id)) {
            setId(str(d.id));
            setTitle("");
          }
        }}
      >
        <Field label="Title" value={title} onChange={setTitle} max={140} />
        <RowGrid
          label="Phases"
          columns={[
            { key: "key", head: "Short name" },
            { key: "title", head: "Phase" },
            { key: "weight", head: "Share %", type: "number" },
          ]}
          rows={phases}
          onChange={setPhases}
          blank={{ key: "", title: "", weight: "" }}
          max={8}
          addLabel="Add a phase"
        />
        <p className="text-xs text-ink/60">{problem || `Shares add up to ${wsum}%.`}</p>
      </FormCard>
      {id && (
        <>
          {created.data !== null && (
            <Banner tone="ok" title="Activity created">
              Open it to learners when you are ready, then record each team's scores.
            </Banner>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Go
              busy={act.busy}
              onClick={() =>
                void act.run(
                  `${B}/team-activities/${id}/open`,
                  "POST",
                  undefined,
                  "Opened to learners.",
                )
              }
            >
              Open to learners
            </Go>
            {act.msg && (
              <span role="status" className="text-sm text-forest">
                {act.msg}
              </span>
            )}
            {act.err && (
              <span role="alert" className="text-sm text-red-700">
                {act.err}
              </span>
            )}
          </div>
          <FormCard
            title="Record a team's score"
            submit="Record"
            busy={act.busy}
            disabled={!group.trim() || !phase || real(score) === null}
            onSubmit={() =>
              act.run(
                `${B}/team-activities/${id}/scores`,
                "POST",
                { groupId: group.trim(), phase, score: real(score) },
                "Score recorded.",
              )
            }
          >
            <Field
              label="Group"
              value={group}
              onChange={setGroup}
              max={40}
              hint="The group's code from the group list."
            />
            <Select
              label="Phase"
              value={phase}
              onChange={setPhase}
              options={asArr<Rec>(rec(sum.data).phases).map((p) => ({
                id: str(p.key),
                label: str(p.title),
              }))}
              none="Choose a phase"
            />
            <NumBox label="Score" value={score} onChange={setScore} min={0} />
          </FormCard>
          <Section title="Summary">
            <Loaded q={sum}>{(d) => <ResultView data={d} caption="Teams" />}</Loaded>
          </Section>
          <Section title="How it looks to a learner">
            <Loaded q={mine}>{(d) => <ResultView data={d} />}</Loaded>
          </Section>
        </>
      )}
    </div>
  );
}
