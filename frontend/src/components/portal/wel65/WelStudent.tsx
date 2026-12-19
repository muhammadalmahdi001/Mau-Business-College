// A65 WEL — Student support, learner side: telling the college about difficulties and barriers, self-help resources and guides, check-in reminders, private messages and rating the help received.
// Real routes (under /registry-wel41): GET /difficulty/categories, POST /difficulty, GET /difficulty/mine, GET|POST /study-skills, POST /study-skills/:id/opened, GET /time-management, GET /time-management/week-plan,
// GET /exam-preparation, GET /barriers/kinds, POST /barriers, GET /barriers/mine, GET /catalogue, GET /catalogue/kinds, GET /catalogue/:id, POST /catalogue/:id/rate, GET /guides, GET /guides/:id, POST /guides/:id/step,
// GET /reminders/mine, POST /reminders/:id/cancel, POST /messages, GET /messages/thread, GET /messages/unread, POST /satisfaction, GET /satisfaction/mine.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { W } from "./welRoutes";

export const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
export const nice = (s: string) => {
  const t = s.replace(/[_-]/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};
/** Turns a list of strings or records into picker options. */
export const optsOf = (d: unknown, ...names: string[]): { id: string; label: string }[] =>
  rowsOfAny(d)
    .map((x) =>
      typeof x === "string"
        ? { id: x, label: nice(x) }
        : {
            id: str(x.barrier ?? x.level ?? x.kind ?? x.id ?? x.key ?? x.role),
            label: nice(str(x.label ?? x.name ?? x.barrier ?? x.level ?? x.kind ?? x.id ?? x.role)),
          },
    )
    .filter((o) => o.id && (names.length === 0 || true));
function rowsOfAny(d: unknown): (Rec | string)[] {
  return Array.isArray(d) ? (d as (Rec | string)[]) : [];
}
export const Status = ({ act }: { act: { msg: string; err: string } }) => (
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
const SEV = [
  { id: "low", label: "A little" },
  { id: "medium", label: "Quite a lot" },
  { id: "high", label: "A great deal" },
];

export function DifficultyPanel() {
  const cats = useGet<unknown>(W.getDifficultyCategories);
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(W.getDifficultyMine, [n]);
  const courses = useCourseList();
  const act = useAction(() => setN((x) => x + 1));
  const [course, setCourse] = useState("");
  const [cat, setCat] = useState("");
  const [sev, setSev] = useState("medium");
  const [what, setWhat] = useState("");
  const list = rowsOf(mine.data, "items", "reports");
  const problem = !cat
    ? "Choose what the difficulty is about."
    : what.trim().length < 20
      ? "Describe it (at least 20 letters)."
      : "";
  return (
    <div className="space-y-4">
      <Banner>
        Tell us early. Someone will answer you, and your trainer or support team will help. This is
        not a complaint and does not affect your marks.
      </Banner>
      <Status act={act} />
      <Section title="What I have told you">
        <Loaded q={mine}>
          {() =>
            list.length === 0 ? (
              <Empty>You have not reported a difficulty.</Empty>
            ) : (
              <ul className="space-y-2">
                {list.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{nice(str(r.category))}</span>
                      <StatusPill status={str(r.status)} />
                    </div>
                    <p className="text-xs text-ink/65">{stamp(str(r.createdAt))}</p>
                    {str(r.response) && (
                      <p className="mt-1 rounded bg-paper p-2">Reply: {str(r.response)}</p>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Report a difficulty"
        submit="Send it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              W.postDifficulty,
              "POST",
              {
                courseId: course || undefined,
                category: cat,
                severity: sev,
                description: what.trim(),
              },
              "Sent. You will get a reply here.",
            )
          )
            setWhat("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <Choose1
          label="Which course (optional)"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Not about one course"
          wide
        />
        <Loaded q={cats}>
          {() => (
            <Select
              label="What is it about?"
              value={cat}
              onChange={setCat}
              options={optsOf(cats.data)}
              none="Choose…"
            />
          )}
        </Loaded>
        <Select label="How much is it affecting you?" value={sev} onChange={setSev} options={SEV} />
        <Field
          label="Tell us what is happening"
          value={what}
          onChange={setWhat}
          area
          rows={4}
          max={2000}
        />
      </FormCard>
    </div>
  );
}

export function BarriersPanel() {
  const kinds = useGet<unknown>(W.getBarriersKinds);
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(W.getBarriersMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [b, setB] = useState("");
  const [d, setD] = useState("");
  const kinds2 = rowsOf(kinds.data);
  const chosen = kinds2.find((k) => str(k.barrier) === b);
  const list = rowsOf(mine.data, "items", "reports");
  const problem = !b
    ? "Choose the barrier."
    : d.trim().length < 15
      ? "Describe it (at least 15 letters)."
      : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Barriers I reported">
        <Loaded q={mine}>
          {() =>
            list.length === 0 ? (
              <Empty>You have not reported a barrier.</Empty>
            ) : (
              <ul className="space-y-2">
                {list.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      {nice(str(r.barrier))} · {stamp(str(r.createdAt))}
                    </span>
                    <StatusPill status={str(r.status)} />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Something is getting in the way of my learning"
        submit="Report it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              W.postBarriers,
              "POST",
              { barrier: b, description: d.trim() },
              "Reported. The right team has been told.",
            )
          )
            setD("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Reporting is off because: {problem}</p>}
        <Loaded q={kinds}>
          {() => (
            <Select
              label="What kind of barrier?"
              value={b}
              onChange={setB}
              options={kinds2.map((k) => ({ id: str(k.barrier), label: nice(str(k.barrier)) }))}
              none="Choose…"
            />
          )}
        </Loaded>
        {chosen && (
          <p className="text-xs text-ink/70">
            {bool(chosen.private) ? "This is kept private. " : ""}It goes to:{" "}
            {nice(str(chosen.routedTo))}.
          </p>
        )}
        <Field label="What is happening?" value={d} onChange={setD} area rows={4} max={2000} />
      </FormCard>
    </div>
  );
}

function ResourceList({ path, empty }: { path: string; empty: string }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(path, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const list = rowsOf(q.data, "items", "resources");
  return (
    <div className="space-y-2">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          list.length === 0 ? (
            <Empty>{empty}</Empty>
          ) : (
            <ul className="space-y-2">
              {list.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <p className="font-medium">{str(r.title)}</p>
                  <p className="text-ink/80">{str(r.summary)}</p>
                  {str(r.body) && (
                    <details>
                      <summary className="min-h-[44px] cursor-pointer text-xs underline">
                        Read more
                      </summary>
                      <p className="whitespace-pre-wrap">{str(r.body)}</p>
                    </details>
                  )}
                  {str(r.url) && (
                    <a
                      className="text-xs underline"
                      href={str(r.url)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() =>
                        void act.run(W.postStudySkillsOpened(str(r.id)), "POST", {}, "")
                      }
                    >
                      Open the link
                    </a>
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

export function SelfHelpPanel() {
  const [kind, setKind] = useState("skills");
  const plan = useGet<Rec>(kind === "time" ? W.getTimeManagementWeekPlan : null, [kind]);
  return (
    <div className="space-y-4">
      <Segmented
        name="wel-self"
        value={kind}
        onChange={setKind}
        options={[
          { id: "skills", label: "Study skills" },
          { id: "time", label: "Managing time" },
          { id: "exam", label: "Getting ready for exams" },
        ]}
      />
      {kind === "skills" && (
        <ResourceList path={W.getStudySkills} empty="No study-skills resources yet." />
      )}
      {kind === "time" && (
        <>
          <Loaded q={plan}>
            {(p) => (
              <div className="rounded border border-line bg-paper p-3 text-sm">
                <p className="font-medium">A week that suits your courses</p>
                {asArr<Rec>(p.days ?? p.plan ?? p.items).map((d, i) => (
                  <p key={i} className="text-xs">
                    {str(d.day ?? d.date)}: {str(d.focus ?? d.title ?? d.summary)}
                  </p>
                ))}
                {str(p.message) && <p className="text-xs">{str(p.message)}</p>}
              </div>
            )}
          </Loaded>
          <ResourceList path={W.getTimeManagement} empty="No time-management resources yet." />
        </>
      )}
      {kind === "exam" && (
        <ResourceList path={W.getExamPreparation} empty="No exam-preparation resources yet." />
      )}
    </div>
  );
}

export function CataloguePanel() {
  const kinds = useGet<unknown>(W.getCatalogueKinds);
  const [kind, setKind] = useState("");
  const [qs, setQs] = useState("");
  const q = useGet<unknown>(
    `${W.getCatalogue}?${kind ? `kind=${encodeURIComponent(kind)}&` : ""}${qs.trim().length > 1 ? `q=${encodeURIComponent(qs.trim())}` : ""}`,
    [kind, qs],
  );
  const act = useAction();
  const [open, setOpen] = useState("");
  const one = useGet<Rec>(open ? W.getCatalogueById(open) : null, [open]);
  const list = rowsOf(q.data, "items", "resources");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Loaded q={kinds}>
          {() => (
            <Select
              label="Kind of help"
              value={kind}
              onChange={setKind}
              options={optsOf(kinds.data)}
              none="All kinds"
            />
          )}
        </Loaded>
        <Field label="Search" value={qs} onChange={setQs} hint="Type at least two letters." />
      </div>
      <Loaded q={q}>
        {() =>
          list.length === 0 ? (
            <Empty>Nothing matches.</Empty>
          ) : (
            <ul className="space-y-2">
              {list.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium">{str(r.title)}</span>
                    <span className="text-xs">{nice(str(r.kind))}</span>
                  </div>
                  <p className="text-ink/80">{str(r.summary)}</p>
                  <Go quiet onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                    {open === str(r.id) ? "Close" : "Open"}
                  </Go>
                  {open === str(r.id) && (
                    <Loaded q={one}>
                      {(o) => (
                        <div className="mt-2 space-y-2">
                          <p className="whitespace-pre-wrap">{str(o.body)}</p>
                          {str(o.url) && (
                            <a
                              className="text-xs underline"
                              href={str(o.url)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open the link
                            </a>
                          )}
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            Was this helpful?
                            <Go
                              quiet
                              onClick={() =>
                                void act.run(
                                  W.postCatalogueRate(str(r.id)),
                                  "POST",
                                  { helpful: true },
                                  "Thanks for telling us.",
                                )
                              }
                            >
                              Yes
                            </Go>
                            <Go
                              quiet
                              onClick={() =>
                                void act.run(
                                  W.postCatalogueRate(str(r.id)),
                                  "POST",
                                  { helpful: false },
                                  "Thanks, we will improve it.",
                                )
                              }
                            >
                              Not really
                            </Go>
                          </div>
                        </div>
                      )}
                    </Loaded>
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

export function GuidesPanel() {
  const q = useGet<unknown>(W.getGuides);
  const [open, setOpen] = useState("");
  const [n, setN] = useState(0);
  const one = useGet<Rec>(open ? W.getGuidesById(open) : null, [open, n]);
  const act = useAction(() => setN((x) => x + 1));
  const list = rowsOf(q.data, "items", "guides");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          list.length === 0 ? (
            <Empty>There are no self-help guides yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {list.map((g) => (
                <li key={str(g.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <p className="font-medium">{str(g.title)}</p>
                  <p className="text-ink/80">{str(g.summary)}</p>
                  <Go quiet onClick={() => setOpen(open === str(g.id) ? "" : str(g.id))}>
                    {open === str(g.id) ? "Close the guide" : "Work through it"}
                  </Go>
                  {open === str(g.id) && (
                    <Loaded q={one}>
                      {(o) => {
                        const steps = asArr<unknown>(o.steps);
                        const done = asArr<number>(o.doneSteps ?? o.done);
                        return (
                          <ol className="mt-2 space-y-1">
                            {steps.map((s, i) => {
                              const txt =
                                typeof s === "string" ? s : str(rec(s).text ?? rec(s).title);
                              const isDone =
                                done.includes(i + 1) ||
                                (typeof s === "object" && bool(rec(s).done));
                              return (
                                <li key={i}>
                                  <label className="flex min-h-[44px] items-start gap-2 text-sm">
                                    <input
                                      type="checkbox"
                                      checked={isDone}
                                      onChange={(e) =>
                                        void act.run(
                                          W.postGuidesStep(str(g.id)),
                                          "POST",
                                          { n: i + 1, done: e.target.checked },
                                          "",
                                        )
                                      }
                                    />{" "}
                                    <span>
                                      {i + 1}. {txt}
                                    </span>
                                  </label>
                                </li>
                              );
                            })}
                          </ol>
                        );
                      }}
                    </Loaded>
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

export function SupportChatPanel() {
  const [n, setN] = useState(0);
  const thread = useGet<unknown>(W.getMessagesThread, [n]);
  const unread = useGet<Rec>(W.getMessagesUnread, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [body, setBody] = useState("");
  const msgs = rowsOf(thread.data, "messages", "items");
  return (
    <div className="space-y-4">
      <Banner>
        This is a private conversation between you and the support team. Other learners and trainers
        cannot see it.
      </Banner>
      <Status act={act} />
      <p className="text-xs text-ink/65">
        {num(unread.data?.unread)} unread repl{num(unread.data?.unread) === 1 ? "y" : "ies"}
      </p>
      <Loaded q={thread}>
        {() =>
          msgs.length === 0 ? (
            <Empty>No messages yet. Write the first one below.</Empty>
          ) : (
            <ul className="space-y-2">
              {msgs.map((m) => (
                <li
                  key={str(m.id)}
                  className={`max-w-[85%] rounded p-2 text-sm ${str(m.authorRole) === "student" ? "ml-auto bg-paper" : "border border-line bg-white"}`}
                >
                  <p className="text-xs text-ink/60">
                    {str(m.authorRole) === "student" ? "You" : "Support team"} ·{" "}
                    {stamp(str(m.createdAt))}
                  </p>
                  <p className="whitespace-pre-wrap">{str(m.body)}</p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Write a message"
        submit="Send"
        busy={act.busy}
        disabled={body.trim().length < 2}
        onSubmit={async () => {
          if (await act.run(W.postMessages, "POST", { body: body.trim() }, "Sent.")) setBody("");
        }}
      >
        {body.trim().length < 2 && (
          <p className="text-xs text-ink/60">Sending is off until you write a message.</p>
        )}
        <Field label="Message" value={body} onChange={setBody} area rows={4} max={3000} />
      </FormCard>
    </div>
  );
}

export function MyRemindersAndRatingsPanel() {
  const [n, setN] = useState(0);
  const rem = useGet<unknown>(W.getRemindersMine, [n]);
  const rated = useGet<unknown>(W.getSatisfactionMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [kind, setKind] = useState("difficulty");
  const diffs = useGet<unknown>(W.getDifficultyMine, [n]);
  const bars = useGet<unknown>(W.getBarriersMine, [n]);
  const [subject, setSubject] = useState("");
  const [rating, setRating] = useState("");
  const [comment, setComment] = useState("");
  const rems = rowsOf(rem.data, "items", "reminders");
  const done = rowsOf(rated.data, "items", "ratings");
  const subjects = (
    kind === "difficulty"
      ? rowsOf(diffs.data, "items", "reports")
      : rowsOf(bars.data, "items", "reports")
  )
    .filter((r) => str(r.status) !== "open")
    .map((r) => ({
      id: str(r.id),
      label: `${nice(str(r.category ?? r.barrier))} · ${dayOnly(str(r.createdAt))}`,
    }));
  const problem = !subject ? "Choose the help you are rating." : !rating ? "Choose a rating." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Reminders from the support team">
        <Loaded q={rem}>
          {() =>
            rems.length === 0 ? (
              <Empty>No reminders.</Empty>
            ) : (
              <ul className="space-y-2">
                {rems.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{str(r.title)}</span>
                      <span className="text-xs">{stamp(str(r.dueAt))}</span>
                    </div>
                    <p>{str(r.message)}</p>
                    {!str(r.sentAt) && !str(r.cancelledAt) && (
                      <TwoStep
                        label="Cancel it"
                        sure="Yes, cancel"
                        danger
                        onYes={() =>
                          void act.run(
                            W.postRemindersCancel(str(r.id)),
                            "POST",
                            {},
                            "Reminder cancelled.",
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Help I have rated">
        <Loaded q={rated}>
          {() =>
            done.length === 0 ? (
              <Empty>You have not rated any help yet.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {done.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                    {nice(str(r.kind))} · {num(r.rating)}/5 · {dayOnly(str(r.createdAt))}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Rate help I received"
        note="You can only rate help that was actually given to you."
        submit="Send my rating"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              W.postSatisfaction,
              "POST",
              {
                kind,
                subjectId: subject,
                rating: Number(rating),
                comment: comment.trim() || undefined,
              },
              "Thank you for rating it.",
            )
          ) {
            setComment("");
            setRating("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <Select
          label="What kind of help"
          value={kind}
          onChange={(v) => {
            setKind(v);
            setSubject("");
          }}
          options={[
            { id: "difficulty", label: "An answer to a difficulty I reported" },
            { id: "barrier", label: "Help with a barrier I reported" },
          ]}
        />
        <Select
          label="Which one"
          value={subject}
          onChange={setSubject}
          options={subjects}
          none={subjects.length ? "Choose…" : "Nothing has been answered yet"}
        />
        <Select
          label="How helpful was it?"
          value={rating}
          onChange={setRating}
          options={[1, 2, 3, 4, 5].map((i) => ({
            id: String(i),
            label: `${i} ${["Not helpful", "A little", "Fairly", "Helpful", "Very helpful"][i - 1]}`,
          }))}
          none="Choose…"
        />
        <Field label="Comment (optional)" value={comment} onChange={setComment} max={500} />
      </FormCard>
    </div>
  );
}
