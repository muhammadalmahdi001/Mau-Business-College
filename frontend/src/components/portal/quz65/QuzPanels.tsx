// A65 QUZ — Quiz question tools for trainers. Real routes (under /quizzes): GET /course/:courseId, GET /:id, GET /bank/:courseId, GET /bank/:courseId/facets,
// POST /questions/:qid/try, PATCH /questions/:qid/classify, POST /questions/:qid/duplicate, POST /questions/:qid/archive, POST /questions/:qid/restore, PATCH /:id/questions/:qid/key.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, FactList, useCourseList } from "../ui61";
import { Z5 } from "./quzRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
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
const DIFF = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];
const short = (s: string, n = 100) => (s.length > n ? `${s.slice(0, n)}…` : s);

function QuestionCard({ q, onChanged }: { q: Rec; onChanged: () => void }) {
  const id = str(q.id);
  const act = useAction(onChanged);
  const [mode, setMode] = useState<"" | "try" | "tag">("");
  const [ans, setAns] = useState("");
  const [out, setOut] = useState<Rec | null>(null);
  const [diff, setDiff] = useState(str(q.difficulty) || "medium");
  const [topic, setTopic] = useState(str(q.topic));
  const [tags, setTags] = useState(asArr<string>(q.tags).join(", "));
  const options = asArr<string>(q.options);
  const archived = !!str(q.archivedAt);
  const tagList = tags
    .split(/[,;]/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const tagBad =
    tagList.length > 12
      ? "At most 12 tags."
      : tagList.some((t) => t.length > 40)
        ? "A tag can have at most 40 letters."
        : "";
  return (
    <li className="rounded border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="font-medium">{short(str(q.prompt), 160)}</span>
        <span className="flex gap-1">
          <StatusPill status={str(q.difficulty)} />
          {archived && <StatusPill status="Retired" />}
        </span>
      </div>
      <div className="text-xs text-ink/60">
        {str(q.topic) || "No topic"} · {num(q.marks)} mark{num(q.marks) === 1 ? "" : "s"}
        {asArr<string>(q.tags).length > 0 && ` · ${asArr<string>(q.tags).join(", ")}`}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Go
          quiet
          onClick={() => {
            setMode(mode === "try" ? "" : "try");
            setOut(null);
          }}
        >
          Try it as a learner
        </Go>
        <Go quiet onClick={() => setMode(mode === "tag" ? "" : "tag")}>
          Topic and tags
        </Go>
        <TwoStep
          label="Make a copy"
          sure="Yes, copy it"
          onYes={() =>
            void act.run(
              Z5.postQuestionsDuplicate(id),
              "POST",
              {},
              "Copy made. It needs approval before use.",
            )
          }
        />
        {archived ? (
          <Go
            quiet
            busy={act.busy}
            onClick={() =>
              void act.run(Z5.postQuestionsRestore(id), "POST", {}, "Question restored.")
            }
          >
            Bring it back
          </Go>
        ) : (
          <TwoStep
            label="Retire"
            sure="Yes, retire it"
            danger
            onYes={() => void act.run(Z5.postQuestionsArchive(id), "POST", {}, "Question retired.")}
          />
        )}
      </div>
      <Status act={act} />
      {mode === "try" && (
        <div className="mt-2 space-y-2 border-t border-line pt-2">
          {options.length > 0 ? (
            <fieldset>
              <legend className="text-xs font-medium">Pick an answer</legend>
              {options.map((o, i) => (
                <label key={i} className="flex min-h-[44px] items-center gap-2">
                  <input
                    type="radio"
                    name={`try-${id}`}
                    checked={ans === o}
                    onChange={() => setAns(o)}
                  />{" "}
                  {o}
                </label>
              ))}
            </fieldset>
          ) : (
            <Field label="Your answer" value={ans} onChange={setAns} area />
          )}
          {!ans.trim() && <p className="text-xs text-ink/60">Marking is off until you answer.</p>}
          <Go
            busy={act.busy}
            disabled={!ans.trim()}
            onClick={async () => {
              const r = await act.run(Z5.postQuestionsTry(id), "POST", { answer: ans }, "");
              if (r && typeof r === "object") setOut(rec(rec(r).outcome));
            }}
          >
            Mark my answer
          </Go>
          {out && <FactList data={out} title="What a learner would get" />}
        </div>
      )}
      {mode === "tag" && (
        <div className="mt-2 space-y-2 border-t border-line pt-2">
          <Select label="Difficulty" value={diff} onChange={setDiff} options={DIFF} />
          <Field label="Topic" value={topic} onChange={setTopic} max={100} />
          <Field label="Tags (separate with commas)" value={tags} onChange={setTags} />
          {tagBad && <p className="text-xs text-ink/60">Saving is off because: {tagBad}</p>}
          <Go
            busy={act.busy}
            disabled={!!tagBad}
            onClick={async () => {
              if (
                await act.run(
                  Z5.patchQuestionsClassify(id),
                  "PATCH",
                  { difficulty: diff, topic: topic.trim() || null, tags: tagList },
                  "Labels saved.",
                )
              )
                setMode("");
            }}
          >
            Save labels
          </Go>
        </div>
      )}
    </li>
  );
}

export function BankToolsPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const [show, setShow] = useState("live");
  const bank = useGet<unknown>(course ? `/quizzes/bank/${course}` : null, [course, n]);
  const facets = useGet<unknown>(course ? Z5.getBankFacets(course) : null, [course, n]);
  const all = rowsOf(bank.data, "items", "questions");
  const rows = all.filter((q) =>
    show === "all" ? true : show === "retired" ? !!str(q.archivedAt) : !str(q.archivedAt),
  );
  const f = rec(facets.data);
  return (
    <div className="space-y-4">
      <Choose1
        label="Course"
        value={course}
        onChange={setCourse}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {course && (
        <>
          <Loaded q={facets}>
            {() => (
              <div className="space-y-2">
                <Tally
                  items={[
                    { k: "Questions in the bank", v: num(f.total) },
                    ...rowsOf(f.byDifficulty).map((d) => ({ k: str(d.name), v: num(d.count) })),
                  ]}
                />
                {rowsOf(f.topics).length > 0 && (
                  <p className="text-xs text-ink/70">
                    Topics:{" "}
                    {rowsOf(f.topics)
                      .map((t) => `${str(t.name)} (${num(t.count)})`)
                      .join(", ")}
                  </p>
                )}
              </div>
            )}
          </Loaded>
          <Segmented
            name="quz-show"
            value={show}
            onChange={setShow}
            options={[
              { id: "live", label: "In use" },
              { id: "retired", label: "Retired" },
              { id: "all", label: "All" },
            ]}
          />
          <Loaded q={bank}>
            {() =>
              rows.length === 0 ? (
                <Empty>No question in this view.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((q) => (
                    <QuestionCard key={str(q.id)} q={q} onChanged={() => setN((x) => x + 1)} />
                  ))}
                </ul>
              )
            }
          </Loaded>
        </>
      )}
    </div>
  );
}

export function KeyFixPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const quizzes = useGet<unknown>(course ? `/quizzes/course/${course}` : null, [course]);
  const [quiz, setQuiz] = useState("");
  const [n, setN] = useState(0);
  const full = useGet<unknown>(quiz ? `/quizzes/${quiz}` : null, [quiz, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [qid, setQid] = useState("");
  const [pick, setPick] = useState("");
  const [accepted, setAccepted] = useState("");
  const [why, setWhy] = useState("");
  const links = rowsOf(rec(full.data).questionLinks);
  const q = links.map((l) => rec(l.question)).find((x) => str(x.id) === qid);
  const options = asArr<string>(q?.options);
  const isText = !!q && options.length === 0;
  const acc = accepted
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const problem = !qid
    ? "Choose the question."
    : why.trim().length < 5
      ? "Say why the key is wrong (5+ letters)."
      : options.length > 0 && !pick
        ? "Choose the correct option."
        : isText && acc.length === 0
          ? "Enter at least one accepted answer."
          : "";
  const locked = !!str(rec(full.data).resultsApprovedAt);
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Correcting a key re-marks every attempt already submitted. It is blocked once results are
        approved, and only the question’s author can do it.
      </Banner>
      <Status act={act} />
      <Choose1
        label="Course"
        value={course}
        onChange={(v) => {
          setCourse(v);
          setQuiz("");
          setQid("");
        }}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {course && (
        <Loaded q={quizzes}>
          {() => (
            <Choose1
              label="Quiz"
              value={quiz}
              onChange={(v) => {
                setQuiz(v);
                setQid("");
              }}
              options={rowsOf(quizzes.data, "items", "quizzes").map((z) => ({
                id: str(z.id),
                label: str(z.title),
              }))}
              none="Choose a quiz…"
              wide
            />
          )}
        </Loaded>
      )}
      {quiz && (
        <Loaded q={full}>
          {() => (
            <>
              {locked && (
                <p role="alert" className="text-sm text-red-700">
                  Results for this quiz are approved, so keys can no longer change.
                </p>
              )}
              <Choose1
                label="Question"
                value={qid}
                onChange={(v) => {
                  setQid(v);
                  setPick("");
                  setAccepted("");
                }}
                options={links.map((l) => ({
                  id: str(rec(l.question).id),
                  label: short(str(rec(l.question).prompt), 110),
                }))}
                none="Choose a question…"
                wide
              />
            </>
          )}
        </Loaded>
      )}
      {q && (
        <FormCard
          title="Correct the answer key"
          submit="Correct and re-mark"
          busy={act.busy}
          disabled={!!problem || locked}
          onSubmit={async () => {
            await act.run(
              Z5.patchQuestionsKey(quiz, qid),
              "PATCH",
              isText
                ? { config: { acceptedAnswers: acc }, reason: why.trim() }
                : { correctAnswer: pick, reason: why.trim() },
              "Key corrected. Attempts were re-marked.",
            );
          }}
        >
          {(problem || locked) && (
            <p className="text-xs text-ink/60">
              Correcting is off because: {locked ? "results are approved." : problem}
            </p>
          )}
          <p className="text-sm">
            Current key:{" "}
            <span className="font-medium">
              {str(q.correctAnswer) ||
                asArr<string>(rec(q.config).acceptedAnswers).join(", ") ||
                "not set"}
            </span>
          </p>
          {options.length > 0 ? (
            <Select
              label="Correct option"
              value={pick}
              onChange={setPick}
              options={options.map((o) => ({ id: o, label: o }))}
              none="Choose…"
            />
          ) : (
            <Field
              label="Accepted answers (one per line)"
              value={accepted}
              onChange={setAccepted}
              area
            />
          )}
          <Field label="Why the key is wrong" value={why} onChange={setWhy} max={500} />
        </FormCard>
      )}
    </div>
  );
}
