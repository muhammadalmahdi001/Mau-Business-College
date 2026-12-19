// A62 AI — the AI help service as a whole: the support queue, help answers that missed, language use and fairness checks.
// Real routes (under /registry-ai46): GET /support/queue, PUT /support/:id/escalate, PUT /support/:id/close, PUT /faq/searches/:id/helpful, GET /faq/gaps,
// GET /language-usage, POST|GET /fairness-evaluations, POST /searches/:id/opened.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, useCourseList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult } from "../ui62";

const B = "/registry-ai46";

export function SupportQueuePanel() {
  const q = useGet<unknown>(`${B}/support/queue`);
  const act = useAction(q.reload);
  const rows = asArr<Rec>(rec(q.data).items ?? rec(q.data).queue ?? q.data);
  return (
    <Section
      title="Questions the AI could not answer"
      note="A learner asked for a person. Take it, pass it up, or close it when answered."
      action={
        <Go quiet onClick={q.reload}>
          Refresh
        </Go>
      }
    >
      <Loaded q={q}>
        {() => (
          <>
            <Stats>
              <Stat label="Waiting" value={rows.length} tone={rows.length ? "warn" : "ok"} />
              <Stat
                label="Escalated"
                value={rows.filter((r) => str(r.status) === "escalated").length}
                tone="warn"
              />
            </Stats>
            <ItemList
              rows={rows}
              empty="Nobody is waiting for a person."
              title={(r) => str(r.question ?? r.text)}
              status={(r) => str(r.status)}
              tone={(r) => (str(r.status) === "escalated" ? "danger" : "warn")}
              meta={(r) => [
                { k: "From", v: str(r.learner ?? r.name) },
                { k: "Asked", v: when(str(r.createdAt)) },
                { k: "Topic", v: str(r.topic) },
              ]}
              actions={(r) => (
                <span className="flex flex-wrap gap-3">
                  <Go
                    quiet
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${B}/support/${str(r.id)}/escalate`,
                        "PUT",
                        undefined,
                        "Passed up.",
                      )
                    }
                  >
                    Pass it up
                  </Go>
                  <Go
                    busy={act.busy}
                    onClick={() =>
                      void act.run(`${B}/support/${str(r.id)}/close`, "PUT", undefined, "Closed.")
                    }
                  >
                    Close it
                  </Go>
                </span>
              )}
            />
          </>
        )}
      </Loaded>
      {act.msg && (
        <p role="status" className="text-sm text-forest">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
    </Section>
  );
}

export function HelpGapsPanel() {
  const [days, setDays] = useState("30");
  const q = useGet<unknown>(`${B}/faq/gaps?days=${days}`, [days]);
  const act = useAction();
  const [sid, setSid] = useState("");
  const rows = asArr<Rec>(rec(q.data).gaps ?? q.data);
  return (
    <div className="space-y-4">
      <Section
        title="Questions the help pages did not answer"
        action={
          <Segmented
            name="Period"
            value={days}
            onChange={setDays}
            options={[
              { id: "7", label: "A week" },
              { id: "30", label: "A month" },
              { id: "90", label: "3 months" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Every question found an answer."
              title={(r) => str(r.query ?? r.question)}
              meta={(r) => [
                { k: "Asked", v: `${num(r.count)} times` },
                { k: "Not helpful", v: String(num(r.notHelpful ?? r.no)) },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <Section
        title="Mark a search as helpful or not"
        note="Use the reference from the help search to record whether an answer worked."
      >
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Search reference
            <input
              className="input mt-1 block w-full"
              value={sid}
              onChange={(e) => setSid(e.target.value)}
              maxLength={60}
            />
          </label>
          <Go
            quiet
            busy={act.busy}
            disabled={!sid.trim()}
            onClick={() =>
              void act.run(
                `${B}/faq/searches/${sid.trim()}/helpful`,
                "PUT",
                { yes: true },
                "Marked helpful.",
              )
            }
          >
            It helped
          </Go>
          <Go
            quiet
            busy={act.busy}
            disabled={!sid.trim()}
            onClick={() =>
              void act.run(
                `${B}/faq/searches/${sid.trim()}/helpful`,
                "PUT",
                { yes: false },
                "Marked not helpful.",
              )
            }
          >
            It did not help
          </Go>
        </div>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
    </div>
  );
}

export function LanguageUsePanel() {
  const q = useGet<unknown>(`${B}/language-usage`);
  return (
    <Section
      title="Which languages people use the AI help in"
      note="Shows where translations and prompts in other languages are needed most."
    >
      <Loaded q={q}>
        {(d) => {
          const rows = asArr<Rec>(rec(d).languages ?? d);
          return rows.length ? (
            <AutoTable
              caption="Language use"
              rows={rows}
              only={["lang", "questions", "answered", "escalated"]}
            />
          ) : (
            <ResultView data={d} />
          );
        }}
      </Loaded>
    </Section>
  );
}

export function FairnessPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [by, setBy] = useState("gender");
  const [pass, setPass] = useState("50");
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(`${B}/fairness-evaluations`, [n]);
  const r = useResult<unknown>();
  const pm = real(pass);
  const d = rec(r.data);
  const flagged = asArr<Rec>(d.flags ?? d.disparities);
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title="Is the AI help fair to everyone?">
        This compares how groups of learners do and how often the AI helped them. A large gap is a
        reason to look closer, not proof of unfairness. Results are summaries only; no individual is
        named.
      </Banner>
      <FormCard
        title="Run a fairness check"
        submit="Run the check"
        busy={r.busy}
        err={r.err}
        disabled={pm === null || pm < 0 || pm > 100}
        onSubmit={async () => {
          await r.run(`${B}/fairness-evaluations`, "POST", {
            ...(course ? { courseId: course } : {}),
            groupBy: by,
            passMark: pm,
          });
          setN((x) => x + 1);
        }}
      >
        <Select
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Every course"
        />
        <Select
          label="Compare groups by"
          value={by}
          onChange={setBy}
          options={[
            { id: "gender", label: "Gender" },
            { id: "language", label: "Language" },
            { id: "programme", label: "Programme" },
            { id: "intake", label: "Intake" },
            { id: "disability", label: "Disability support" },
          ]}
        />
        <NumBox label="Pass mark" value={pass} onChange={setPass} min={0} max={100} suffix="%" />
        {r.data !== null && (
          <>
            <Banner
              tone={flagged.length ? "warn" : "ok"}
              title={
                flagged.length
                  ? `${flagged.length} gap${flagged.length === 1 ? "" : "s"} worth a look`
                  : "No large gaps found"
              }
            >
              {str(d.summary)}
            </Banner>
            <ResultView data={r.data} skip={["summary"]} />
          </>
        )}
      </FormCard>
      <Section title="Earlier checks">
        <Loaded q={hist}>
          {() => (
            <AutoTable
              caption="Fairness checks"
              rows={asArr<Rec>(hist.data).map((x) => ({ ...x, when: when(str(x.createdAt)) }))}
              only={["when", "groupBy", "course", "flags"]}
              empty="No checks yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function SearchOpenedPanel() {
  const [id, setId] = useState("");
  const [type, setType] = useState("lesson");
  const [ref, setRef] = useState("");
  const act = useAction();
  return (
    <Section
      title="Record that a search result was opened"
      note="Helps the college see which results people actually use. This is normally recorded for you."
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          Search reference
          <input
            className="input mt-1 block w-full"
            value={id}
            onChange={(e) => setId(e.target.value)}
            maxLength={60}
          />
        </label>
        <Select
          label="What was opened"
          value={type}
          onChange={setType}
          options={["lesson", "assignment", "resource", "topic", "faq"].map((t) => ({
            id: t,
            label: words(t),
          }))}
        />
        <label className="text-sm">
          Its reference
          <input
            className="input mt-1 block w-full"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            maxLength={60}
          />
        </label>
        <Go
          busy={act.busy}
          disabled={!id.trim() || !ref.trim()}
          onClick={() =>
            void act.run(
              `${B}/searches/${id.trim()}/opened`,
              "POST",
              { type, ref: ref.trim() },
              "Recorded.",
            )
          }
        >
          Record it
        </Go>
      </div>
      {act.msg && (
        <p role="status" className="text-sm text-forest">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
    </Section>
  );
}
