// A62 COL — a trainer's moderation work for a course: reports, the queue, hiding or locking, the gradebook, participation and guideline acceptance.
// Real routes (under /registry-col44): GET /courses/:id/reports, POST /reports/:id/resolve, GET /courses/:id/moderation/queue, GET /courses/:id/moderation/log, POST /moderate,
// GET /courses/:id/discussion-gradebook, GET /courses/:id/interactions, POST /prompts/check, POST /digests/run,
// POST /courses/:id/guidelines, GET /courses/:id/guidelines/pending, POST /courses/:id/guidelines/remind.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, nice } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { useTopics } from "./scope";

const B = "/registry-col44";
const ACTIONS = [
  { id: "hide", label: "Hide a post", post: true },
  { id: "unhide", label: "Show a hidden post again", post: true },
  { id: "pin", label: "Pin a post to the top", post: true },
  { id: "unpin", label: "Unpin a post", post: true },
  { id: "warn", label: "Warn the author of a post", post: true },
  { id: "remove", label: "Remove a post for good", post: true },
  { id: "lock_topic", label: "Lock the topic", post: false },
  { id: "unlock_topic", label: "Unlock the topic", post: false },
];

export function ReportsPanel({ courseId }: { courseId: string }) {
  const [status, setStatus] = useState("open");
  const q = useGet<unknown>(`${B}/courses/${courseId}/reports?status=${status}`, [
    courseId,
    status,
  ]);
  const [open, setOpen] = useState("");
  const [outcome, setOutcome] = useState<"resolved" | "dismissed">("resolved");
  const [text, setText] = useState("");
  const act = useAction(() => {
    q.reload();
    setOpen("");
    setText("");
  });
  const rows = asArr<Rec>(q.data);
  return (
    <Section
      title="Reports about posts in this course"
      action={
        <Segmented
          name="Status"
          value={status}
          onChange={setStatus}
          options={[
            { id: "open", label: "Open" },
            { id: "resolved", label: "Resolved" },
            { id: "dismissed", label: "Dismissed" },
          ]}
        />
      }
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No reports with this status."
            title={(r) => `${nice(str(r.category))} · ${when(str(r.createdAt))}`}
            status={(r) => str(r.status)}
            tone={(r) => (str(r.status) === "open" ? "warn" : undefined)}
            meta={(r) => [
              { k: "Reporter", v: str(r.reporter) },
              { k: "Outcome", v: str(r.resolution) },
            ]}
            body={(r) => (
              <>
                <p>{str(r.detail)}</p>
                {!!str(r.postBody) && (
                  <blockquote className="mt-1 border-l-4 border-line pl-3 text-ink/80">
                    {str(r.postBody)}
                  </blockquote>
                )}
                {open === str(r.id) && (
                  <div className="mt-2 space-y-2 border-t border-line pt-2">
                    <Segmented
                      name="Decision"
                      value={outcome}
                      onChange={setOutcome}
                      options={[
                        { id: "resolved", label: "Upheld: action taken" },
                        { id: "dismissed", label: "Dismissed: no problem found" },
                      ]}
                    />
                    <Field
                      label="What you decided and why"
                      area
                      rows={3}
                      value={text}
                      onChange={setText}
                      max={1000}
                      hint="The reporter will see this."
                    />
                    <Go
                      busy={act.busy}
                      disabled={text.trim().length < 10}
                      onClick={() =>
                        void act.run(
                          `${B}/reports/${str(r.id)}/resolve`,
                          "POST",
                          { outcome, resolution: text.trim() },
                          "Report closed.",
                        )
                      }
                    >
                      Close the report
                    </Go>
                  </div>
                )}
              </>
            )}
            actions={(r) =>
              str(r.status) === "open" ? (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                >
                  {open === str(r.id) ? "Cancel" : "Decide"}
                </button>
              ) : null
            }
          />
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

export function ModeratePanel({ courseId }: { courseId: string }) {
  const [n, setN] = useState(0);
  const queue = useGet<unknown>(`${B}/courses/${courseId}/moderation/queue`, [courseId, n]);
  const log = useGet<unknown>(`${B}/courses/${courseId}/moderation/log`, [courseId, n]);
  const { topics } = useTopics(courseId);
  const [topic, setTopic] = useState("");
  const [post, setPost] = useState("");
  const [action, setAction] = useState("hide");
  const [why, setWhy] = useState("");
  const posts = useGet<unknown>(topic ? `${B}/topics/${topic}` : null, [topic]);
  const act = useAction(() => setN((x) => x + 1));
  const a = ACTIONS.find((x) => x.id === action);
  const list = asArr<Rec>(rec(posts.data).posts).map((p) => ({
    id: str(p.id),
    label: `${str(p.author)}: ${str(p.body).slice(0, 70)}`,
  }));
  const needWhy = ["hide", "warn", "remove"].includes(action);
  return (
    <div className="space-y-4">
      <Section title="Waiting for a moderator">
        <Loaded q={queue}>
          {() => (
            <ItemList
              rows={asArr<Rec>(queue.data)}
              empty="Nothing is waiting."
              title={(r) => str(r.body ?? r.title ?? r.id)}
              meta={(r) => [
                { k: "Why", v: str(r.reason) },
                { k: "Since", v: when(str(r.createdAt)) },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Take a moderation action"
        note="Every action is recorded with your name and reason."
        submit={action === "remove" ? "Remove it" : "Do it"}
        danger={action === "remove"}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!topic || (a?.post && !post) || (needWhy && why.trim().length < 5)}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/moderate`,
              "POST",
              {
                ...(a?.post ? { postId: post } : { topicId: topic }),
                action,
                ...(why.trim() ? { reason: why.trim() } : {}),
              },
              "Done and recorded.",
            )
          )
            setWhy("");
        }}
      >
        <Select
          label="Action"
          value={action}
          onChange={(v) => {
            setAction(v);
            setPost("");
          }}
          options={ACTIONS.map((x) => ({ id: x.id, label: x.label }))}
        />
        <Select
          label="Topic"
          value={topic}
          onChange={(v) => {
            setTopic(v);
            setPost("");
          }}
          options={topics.map((t) => ({ id: t.id, label: t.title }))}
          none="Choose a topic"
        />
        {a?.post && (
          <Select
            label="Post"
            value={post}
            onChange={setPost}
            options={list}
            none={topic ? "Choose a post" : "Choose a topic first"}
          />
        )}
        <Field
          label={needWhy ? "Reason" : "Reason (optional)"}
          value={why}
          onChange={setWhy}
          max={500}
          hint={needWhy ? "At least 5 characters. The author may be shown it." : undefined}
        />
      </FormCard>
      <Section title="Moderation log">
        <Loaded q={log}>
          {() => (
            <AutoTable
              caption="Moderation log"
              rows={asArr<Rec>(log.data).map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
              only={["when", "action", "by", "post", "reason"]}
              empty="Nothing has been moderated yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function GradebookPanel({ courseId }: { courseId: string }) {
  const q = useGet<unknown>(`${B}/courses/${courseId}/discussion-gradebook`, [courseId]);
  return (
    <Section
      title="Discussion marks for the course"
      note="Each learner's mark for every graded discussion."
    >
      <Loaded q={q}>
        {(d) => {
          const o = rec(d);
          const rows = asArr<Rec>(o.learners ?? o.rows ?? d);
          return rows.length ? (
            <>
              <Stats>
                <Stat label="Learners" value={rows.length} />
                <Stat label="Graded topics" value={asArr(o.topics).length} />
              </Stats>
              <AutoTable caption="Discussion gradebook" rows={rows} max={6} />
            </>
          ) : (
            <p className="text-sm text-ink/60">No discussion in this course is graded yet.</p>
          );
        }}
      </Loaded>
    </Section>
  );
}

export function ParticipationPanel({ courseId }: { courseId: string }) {
  const { topics } = useTopics(courseId);
  const [topic, setTopic] = useState("");
  const q = useGet<unknown>(`${B}/courses/${courseId}/interactions?topicId=${topic}`, [
    courseId,
    topic,
  ]);
  const chk = useResult<unknown>();
  const [prompt, setPrompt] = useState("");
  const c = rec(chk.data);
  const issues = asArr<string>(c.problems ?? c.issues ?? c.warnings).map((x) => str(x));
  return (
    <div className="space-y-4">
      <Section
        title="Who talks to whom"
        note="Replies between learners. Look for people nobody replies to."
        action={
          <Select
            label="Topic"
            value={topic}
            onChange={setTopic}
            options={topics.map((t) => ({ id: t.id, label: t.title }))}
            none="All topics"
          />
        }
      >
        <Loaded q={q}>{(d) => <ResultView data={d} caption="Interactions" max={6} />}</Loaded>
      </Section>
      <FormCard
        title="Is my prompt a good one?"
        note="Checks a prompt before you publish it: is there a length, a deadline, a question and a reply instruction?"
        submit="Check it"
        busy={chk.busy}
        err={chk.err}
        disabled={prompt.trim().length < 10}
        onSubmit={() => void chk.run(`${B}/prompts/check`, "POST", { prompt })}
      >
        <Field label="Prompt" area rows={5} value={prompt} onChange={setPrompt} max={8000} />
        {chk.data !== null &&
          (issues.length ? (
            <Banner tone="warn" title="Ways to make it stronger">
              <ul className="list-disc pl-5">
                {issues.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </Banner>
          ) : (
            <Banner tone="ok" title="This prompt looks clear">
              It says what to write and how to reply.
            </Banner>
          ))}
      </FormCard>
    </div>
  );
}

export function AcknowledgementPanel({ courseId, admin }: { courseId: string; admin: boolean }) {
  const pending = useGet<unknown>(`${B}/courses/${courseId}/guidelines/pending`, [courseId]);
  const [def, setDef] = useState(true);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const act = useAction(pending.reload);
  const remind = useAction();
  const digest = useAction();
  const rows = asArr<Rec>(rec(pending.data).pending ?? rec(pending.data).learners ?? pending.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Publish this course's own guidelines"
        note="Learners are asked to accept them before they next post. Choose the college text, or write your own."
        submit="Publish"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!def && (title.trim().length < 3 || body.trim().length < 50)}
        onSubmit={() =>
          act.run(
            `${B}/courses/${courseId}/guidelines`,
            "POST",
            def ? { useDefault: true } : { title: title.trim(), body: body.trim() },
            "Guidelines published.",
          )
        }
      >
        <Check label="Use the college's standard text" checked={def} onChange={setDef} />
        {!def && (
          <>
            <Field label="Title" value={title} onChange={setTitle} max={120} />
            <Field
              label="Guidelines"
              area
              rows={8}
              value={body}
              onChange={setBody}
              max={20000}
              hint="At least 50 characters."
            />
          </>
        )}
      </FormCard>
      <Section title="Who has not accepted yet">
        <Loaded q={pending}>
          {() => (
            <>
              <Stats>
                <Stat
                  label="Still to accept"
                  value={rows.length}
                  tone={rows.length ? "warn" : "ok"}
                />
              </Stats>
              <ItemList
                rows={rows}
                empty="Everyone has accepted the current guidelines."
                title={(r) => str(r.name ?? r.email ?? r.userId)}
              />
            </>
          )}
        </Loaded>
        <div className="flex flex-wrap items-center gap-3">
          <TwoStep
            label="Remind them"
            sure="Yes, send reminders"
            onYes={() =>
              void remind.run(
                `${B}/courses/${courseId}/guidelines/remind`,
                "POST",
                undefined,
                "Reminders sent.",
              )
            }
          />
          {remind.msg && (
            <span role="status" className="text-xs text-forest">
              {remind.msg}
            </span>
          )}
          {remind.err && (
            <span role="alert" className="text-xs text-red-700">
              {remind.err}
            </span>
          )}
        </div>
      </Section>
      {admin && (
        <Section
          title="Send the daily summaries now"
          note="Learners who chose a daily summary get one each morning. Administrators can send them straight away."
        >
          <div className="flex flex-wrap items-center gap-3">
            <TwoStep
              label="Send every summary now"
              sure="Yes, send now"
              onYes={() =>
                void digest.run(`${B}/digests/run`, "POST", undefined, "Summaries sent.")
              }
            />
            {digest.msg && (
              <span role="status" className="text-xs text-forest">
                {digest.msg}
              </span>
            )}
            {digest.err && (
              <span role="alert" className="text-xs text-red-700">
                {digest.err}
              </span>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}
