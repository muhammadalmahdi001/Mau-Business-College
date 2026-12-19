// A65 STU — Student hub, part 2: feedback and trainers, study groups, reflections and self-assessment, preferences, certificates.
// Real routes (under /student-hub): GET /feedback/waiting, POST /feedback/:id/acknowledge, GET /trainers, GET /messages/waiting, GET /trainers/:id/responsiveness,
// GET /courses/:id/groups, POST /groups/:id/leave, POST /groups/:id/close, GET /groups/:id/feed, POST|GET /reflections, DELETE /reflections/:id, POST /reflections/:id/share,
// POST /self-assessment, GET /courses/:id/self-assessment, GET|PUT /preferences, GET|PUT /language, POST /sync, GET /certificates, GET /certificates/:id/document, POST /certificates/:id/share.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, downloadFrom, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel } from "../ui59";
import { FormCard, Select, TickGroup } from "../ui60";
import { Choose1, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { U } from "./stuRoutes";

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

export function FeedbackTrainersPanel() {
  const [n, setN] = useState(0);
  const fb = useGet<unknown>(U.getFeedbackWaiting, [n]);
  const tr = useGet<unknown>(U.getTrainers, [n]);
  const wait = useGet<unknown>(U.getMessagesWaiting, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [q, setQ] = useState<Record<string, string>>({});
  const items = rowsOf(fb.data, "items", "feedback");
  const trainers = rowsOf(tr.data, "trainers", "items");
  const waiting = rowsOf(wait.data, "items", "waiting");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Feedback you have not acknowledged">
        <Loaded q={fb}>
          {() =>
            items.length === 0 ? (
              <Empty>You are up to date with your feedback.</Empty>
            ) : (
              <ul className="space-y-3">
                {items.map((f) => {
                  const id = str(f.id);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <p className="font-medium">{str(f.title)}</p>
                      {str(f.feedback) && (
                        <p className="mt-1 whitespace-pre-wrap text-ink/80">{str(f.feedback)}</p>
                      )}
                      <Field
                        label="Ask a question about it (optional)"
                        value={q[id] ?? ""}
                        onChange={(v) => setQ({ ...q, [id]: v })}
                        max={1000}
                        area
                        rows={2}
                      />
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Go
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              U.postFeedbackAcknowledge(id),
                              "POST",
                              { understood: true, question: (q[id] ?? "").trim() || null },
                              "Thanks. Marked as understood.",
                            )
                          }
                        >
                          I understand this
                        </Go>
                        <Go
                          quiet
                          busy={act.busy}
                          disabled={(q[id] ?? "").trim().length < 5}
                          onClick={() =>
                            void act.run(
                              U.postFeedbackAcknowledge(id),
                              "POST",
                              { understood: false, question: (q[id] ?? "").trim() },
                              "Your question was sent to your trainer.",
                            )
                          }
                        >
                          I need help with this
                        </Go>
                      </div>
                      {(q[id] ?? "").trim().length < 5 && (
                        <p className="mt-1 text-xs text-ink/60">
                          “I need help” is off until you type your question.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Messages waiting for a reply">
        <Loaded q={wait}>
          {() =>
            waiting.length === 0 ? (
              <Empty>Every message you sent has been answered.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {waiting.map((w, i) => (
                  <li key={i} className="rounded border border-line bg-white p-2">
                    {str(w.trainerName ?? w.name ?? "Your trainer")} · sent {stamp(str(w.sentAt))}
                    {str(w.body) ? ` · “${str(w.body).slice(0, 80)}”` : ""}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="My trainers">
        <Loaded q={tr}>
          {() =>
            trainers.length === 0 ? (
              <Empty>No trainers are linked to your courses yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {trainers.map((t) => (
                  <li
                    key={str(t.userId)}
                    className="rounded border border-line bg-white p-3 text-sm"
                  >
                    <p className="font-medium">{str(t.fullName)}</p>
                    <p className="text-xs text-ink/65">{asArr<string>(t.courses).join(", ")}</p>
                    <p className="text-xs">
                      {t.typicalReplyHours == null
                        ? "No replies to measure yet."
                        : `Usually replies within about ${num(t.typicalReplyHours)} hours.`}
                      {num(t.waitingForReply) > 0
                        ? ` ${num(t.waitingForReply)} message(s) still waiting.`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function GroupsPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(course ? U.getCoursesGroups(course) : null, [course, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const feed = useGet<unknown>(open ? U.getGroupsFeed(open) : null, [open, n]);
  const groups = rowsOf(q.data, "groups", "items");
  const posts = rowsOf(feed.data, "posts", "items", "messages");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Choose1
        label="Course"
        value={course}
        onChange={(v) => {
          setCourse(v);
          setOpen("");
        }}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {!course ? (
        <Empty>Choose a course to see its study groups.</Empty>
      ) : (
        <Loaded q={q}>
          {() =>
            groups.length === 0 ? (
              <Empty>There are no open study groups in this course.</Empty>
            ) : (
              <ul className="space-y-2">
                {groups.map((g) => (
                  <li key={str(g.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(g.name)}</span>
                      <span className="text-xs">
                        {num(g.members)} of {num(g.maxMembers)} members
                        {bool(g.full) ? " · full" : ""}
                      </span>
                    </div>
                    {str(g.description) && (
                      <p className="text-xs text-ink/70">{str(g.description)}</p>
                    )}
                    {bool(g.joined) ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Go quiet onClick={() => setOpen(open === str(g.id) ? "" : str(g.id))}>
                          {open === str(g.id) ? "Hide the feed" : "Open the feed"}
                        </Go>
                        <TwoStep
                          label="Leave the group"
                          sure="Yes, leave"
                          danger
                          onYes={() =>
                            void act.run(
                              U.postGroupsLeave(str(g.id)),
                              "POST",
                              {},
                              "You left the group.",
                            )
                          }
                        />
                        {bool(g.owner) && (
                          <TwoStep
                            label="Close the group"
                            sure="Yes, close it for everyone"
                            danger
                            onYes={() =>
                              void act.run(
                                U.postGroupsClose(str(g.id)),
                                "POST",
                                {},
                                "Group closed.",
                              )
                            }
                          />
                        )}
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-ink/60">You are not in this group.</p>
                    )}
                    {open === str(g.id) && (
                      <div className="mt-2">
                        <Loaded q={feed}>
                          {() =>
                            posts.length === 0 ? (
                              <Empty>No activity in this group yet.</Empty>
                            ) : (
                              <ul className="space-y-1 text-xs">
                                {posts.map((p, i) => (
                                  <li key={str(p.id, String(i))} className="rounded bg-paper p-2">
                                    <span className="font-medium">
                                      {str(p.authorName ?? p.author ?? "Member")}
                                    </span>{" "}
                                    · {stamp(str(p.createdAt ?? p.at))}
                                    <br />
                                    {str(p.body ?? p.text ?? p.message)}
                                  </li>
                                ))}
                              </ul>
                            )
                          }
                        </Loaded>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function ReflectionsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<Rec>(U.getReflections, [n]);
  const tr = useGet<unknown>(U.getTrainers);
  const courses = useCourseList();
  const act = useAction(() => setN((x) => x + 1));
  const [prompt, setPrompt] = useState("");
  const [body, setBody] = useState("");
  const [course, setCourse] = useState("");
  const [shareTo, setShareTo] = useState<Record<string, string>>({});
  const prompts = asArr<unknown>(q.data?.prompts).map((p) =>
    typeof p === "string" ? p : str(rec(p).text ?? rec(p).prompt),
  );
  const entries = rowsOf(q.data, "entries");
  const trainers = rowsOf(tr.data, "trainers", "items").map((t) => ({
    id: str(t.userId),
    label: str(t.fullName),
  }));
  const problem =
    prompt.trim().length < 3
      ? "Choose or write a prompt."
      : body.trim().length < 20
        ? "Write at least 20 letters."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-3">
            {str(d.nudge) && <Banner>{str(d.nudge)}</Banner>}
            {entries.length === 0 ? (
              <Empty>You have not written a reflection yet.</Empty>
            ) : (
              <ul className="space-y-3">
                {entries.map((e) => (
                  <li key={str(e.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <p className="text-xs text-ink/65">{stamp(str(e.createdAt))}</p>
                    <p className="font-medium">{str(e.prompt)}</p>
                    <p className="whitespace-pre-wrap">{str(e.body)}</p>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <Select
                        label="Send to a trainer"
                        value={shareTo[str(e.id)] ?? ""}
                        onChange={(v) => setShareTo({ ...shareTo, [str(e.id)]: v })}
                        options={trainers}
                        none="Choose a trainer"
                      />
                      <Go
                        quiet
                        busy={act.busy}
                        disabled={!shareTo[str(e.id)]}
                        onClick={() =>
                          void act.run(
                            U.postReflectionsShare(str(e.id)),
                            "POST",
                            { trainerUserId: shareTo[str(e.id)] },
                            "Sent to your trainer.",
                          )
                        }
                      >
                        Send
                      </Go>
                      <TwoStep
                        label="Delete"
                        sure="Yes, delete"
                        danger
                        onYes={() =>
                          void act.run(
                            U.deleteReflections(str(e.id)),
                            "DELETE",
                            undefined,
                            "Deleted.",
                          )
                        }
                      />
                    </div>
                    <p className="text-xs text-ink/60">Only you can see this unless you send it.</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Loaded>
      <FormCard
        title="Write a reflection"
        submit="Save it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              U.postReflections,
              "POST",
              { prompt: prompt.trim(), body: body.trim(), courseId: course || null },
              "Saved.",
            )
          )
            setBody("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        {prompts.length > 0 && (
          <Select
            label="Pick a prompt"
            value={prompts.includes(prompt) ? prompt : ""}
            onChange={setPrompt}
            options={prompts.map((p) => ({ id: p, label: p }))}
            none="Or write your own below"
          />
        )}
        <Field label="Prompt" value={prompt} onChange={setPrompt} max={200} />
        <Choose1
          label="Course (optional)"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="General"
          wide
        />
        <Field label="Your reflection" value={body} onChange={setBody} area rows={6} max={5000} />
      </FormCard>
    </div>
  );
}

export function SelfAssessmentPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<Rec>(course ? U.getCoursesSelfAssessment(course) : null, [course, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [rate, setRate] = useState<Record<string, string>>({});
  const unrated = rowsOf(q.data, "unrated");
  const rated = rowsOf(q.data, "outcomes");
  return (
    <div className="space-y-4">
      <Banner>
        Rate how confident you feel about each learning outcome, from 1 (not at all) to 5 (very).
        The page then shows where your confidence and your results differ.
      </Banner>
      <Status act={act} />
      <Choose1
        label="Course"
        value={course}
        onChange={setCourse}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {!course ? (
        <Empty>Choose a course to rate its outcomes.</Empty>
      ) : (
        <Loaded q={q}>
          {() => (
            <div className="space-y-4">
              <Section title="Not rated yet">
                {unrated.length === 0 ? (
                  <Empty>You have rated every outcome.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {unrated.map((o) => (
                      <li
                        key={str(o.id)}
                        className="rounded border border-line bg-white p-3 text-sm"
                      >
                        <p>
                          <span className="font-medium">{str(o.code)}</span> {str(o.description)}
                        </p>
                        <div className="mt-1 flex flex-wrap items-end gap-2">
                          <Select
                            label="My confidence"
                            value={rate[str(o.id)] ?? ""}
                            onChange={(v) => setRate({ ...rate, [str(o.id)]: v })}
                            options={[1, 2, 3, 4, 5].map((i) => ({ id: String(i), label: `${i}` }))}
                            none="Choose…"
                          />
                          <Go
                            busy={act.busy}
                            disabled={!rate[str(o.id)]}
                            onClick={() =>
                              void act.run(
                                U.postSelfAssessment,
                                "POST",
                                {
                                  courseId: course,
                                  outcomeId: str(o.id),
                                  rating: Number(rate[str(o.id)]),
                                },
                                "Rating saved.",
                              )
                            }
                          >
                            Save rating
                          </Go>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
              <Section title="Your confidence against your results">
                {rated.length === 0 ? (
                  <Empty>Nothing rated yet.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {rated.map((o, i) => (
                      <li
                        key={str(o.outcomeId, String(i))}
                        className="rounded border border-line bg-white p-2"
                      >
                        <span className="font-medium">{str(o.code)}</span> {str(o.description)}
                        <br />
                        <span className="text-xs text-ink/70">
                          You: {str(o.rating ?? o.self ?? o.latest)}
                          {o.actual != null ? ` · results: ${str(o.actual)}` : ""}
                          {str(o.gap) ? ` · ${str(o.gap)}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

const DAYS = [
  { id: "1", label: "Mon" },
  { id: "2", label: "Tue" },
  { id: "3", label: "Wed" },
  { id: "4", label: "Thu" },
  { id: "5", label: "Fri" },
  { id: "6", label: "Sat" },
  { id: "0", label: "Sun" },
];
export function PreferencesPanel() {
  const [n, setN] = useState(0);
  const pref = useGet<Rec>(U.getPreferences, [n]);
  const lang = useGet<Rec>(U.getLanguage, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [pace, setPace] = useState<string | null>(null);
  const [format, setFormat] = useState<string | null>(null);
  const [days, setDays] = useState<string[] | null>(null);
  const [hour, setHour] = useState<string | null>(null);
  const [mins, setMins] = useState<string | null>(null);
  const [on, setOn] = useState<boolean | null>(null);
  const [lg, setLg] = useState<string | null>(null);
  const p = pref.data ?? {};
  const curDays = days ?? asArr<number>(p.studyDays).map(String);
  const minsV = mins ?? (p.dailyGoalMinutes == null ? "" : String(num(p.dailyGoalMinutes)));
  const hourV = hour ?? (p.studyStartHour == null ? "" : String(num(p.studyStartHour)));
  const bad =
    minsV && (Number(minsV) < 5 || Number(minsV) > 600)
      ? "Daily minutes must be between 5 and 600."
      : hourV && (Number(hourV) < 0 || Number(hourV) > 23)
        ? "The start hour must be 0 to 23."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={pref}>
        {() => (
          <FormCard
            title="How I like to learn"
            submit="Save preferences"
            busy={act.busy}
            disabled={!!bad}
            onSubmit={() =>
              act.run(
                U.putPreferences,
                "PUT",
                {
                  pace: pace ?? (str(p.pace) || null),
                  format: format ?? (str(p.format) || null),
                  studyDays: curDays.map(Number),
                  studyStartHour: hourV === "" ? null : Number(hourV),
                  dailyGoalMinutes: minsV === "" ? null : Number(minsV),
                  remindersOn: on ?? bool(p.remindersOn),
                },
                "Preferences saved.",
              )
            }
          >
            {bad && <p className="text-xs text-ink/60">Saving is off because: {bad}</p>}
            <Select
              label="Pace"
              value={pace ?? str(p.pace)}
              onChange={setPace}
              options={[
                { id: "relaxed", label: "Relaxed" },
                { id: "steady", label: "Steady" },
                { id: "intensive", label: "Intensive" },
              ]}
              none="No preference"
            />
            <Select
              label="Favourite way to learn"
              value={format ?? str(p.format)}
              onChange={setFormat}
              options={[
                { id: "reading", label: "Reading" },
                { id: "video", label: "Video" },
                { id: "audio", label: "Audio" },
                { id: "practice", label: "Practice questions" },
              ]}
              none="No preference"
            />
            <TickGroup legend="Study days" value={curDays} onChange={setDays} options={DAYS} />
            <Field
              label="Usual start hour (0 to 23)"
              type="number"
              value={hourV}
              onChange={setHour}
            />
            <Field label="Daily goal in minutes" type="number" value={minsV} onChange={setMins} />
            <label className="flex min-h-[44px] items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={on ?? bool(p.remindersOn)}
                onChange={(e) => setOn(e.target.checked)}
              />{" "}
              Send me study reminders
            </label>
          </FormCard>
        )}
      </Loaded>
      <Loaded q={lang}>
        {() => (
          <FormCard
            title="Language"
            submit="Save language"
            busy={act.busy}
            disabled={!(lg ?? str(lang.data?.language))}
            onSubmit={() =>
              act.run(
                U.putLanguage,
                "PUT",
                { language: lg ?? str(lang.data?.language) },
                "Language saved.",
              )
            }
          >
            <Select
              label="Show the portal in"
              value={lg ?? str(lang.data?.language, "en")}
              onChange={setLg}
              options={[
                { id: "en", label: "English" },
                { id: "sw", label: "Kiswahili" },
                { id: "fr", label: "Français" },
              ]}
            />
          </FormCard>
        )}
      </Loaded>
      <SyncBox />
    </div>
  );
}

function SyncBox() {
  const act = useAction();
  return (
    <Panel
      title="Offline changes"
      note="If you worked without a connection, this sends anything saved on this device. Nothing is sent twice."
    >
      <Status act={act} />
      <Go
        busy={act.busy}
        onClick={() => void act.run(U.postSync, "POST", { ops: [] }, "Everything is up to date.")}
      >
        Check and sync now
      </Go>
    </Panel>
  );
}

export function CertificatesPanel() {
  const [n, setN] = useState(0);
  const q = useGet<Rec>(U.getCertificates, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [hours, setHours] = useState("24");
  const [views, setViews] = useState("5");
  const [dlErr, setDlErr] = useState("");
  const [shareOf, setShareOf] = useState("");
  const [link, setLink] = useState("");
  const certs = rowsOf(q.data, "certificates");
  const reqs = rowsOf(q.data, "requests");
  async function share(id: string) {
    setLink("");
    const ok = await act.run(
      U.postCertificatesShare(id),
      "POST",
      { ttlHours: Number(hours), maxViews: Number(views) },
      "Link created. Copy it from the box below.",
    );
    if (ok) setLink("created");
  }
  return (
    <div className="space-y-4">
      <Status act={act} />
      {dlErr && (
        <p role="alert" className="text-sm text-red-700">
          {dlErr}
        </p>
      )}
      <Loaded q={q}>
        {() => (
          <div className="space-y-4">
            {certs.length === 0 ? (
              <Empty>You have no certificates yet.</Empty>
            ) : (
              <ul className="space-y-3">
                {certs.map((c) => (
                  <li
                    key={str(c.certificateId)}
                    className="rounded border border-line bg-white p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(c.course)}</span>
                      <StatusPill status={str(c.state)} />
                    </div>
                    <p className="text-xs text-ink/65">
                      {str(c.grade) && `Grade ${str(c.grade)} · `}issued {dayOnly(str(c.issuedAt))}{" "}
                      · code {str(c.code)}
                    </p>
                    {c.accessible === false || str(c.reason) ? (
                      <p className="text-xs text-gold-dark">{str(c.reason)}</p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Go
                          quiet
                          onClick={() => {
                            setDlErr("");
                            downloadFrom(
                              U.getCertificatesDocument(str(c.certificateId)),
                              "certificate.html",
                            ).catch((e) => setDlErr((e as Error).message || "Could not open it."));
                          }}
                        >
                          Open or download
                        </Go>
                        <Go
                          quiet
                          onClick={() => {
                            setShareOf(
                              shareOf === str(c.certificateId) ? "" : str(c.certificateId),
                            );
                            setLink("");
                          }}
                        >
                          Share a link
                        </Go>
                      </div>
                    )}
                    {shareOf === str(c.certificateId) && (
                      <div className="mt-2 space-y-2">
                        <Select
                          label="Link works for"
                          value={hours}
                          onChange={setHours}
                          options={[
                            { id: "1", label: "1 hour" },
                            { id: "24", label: "1 day" },
                            { id: "168", label: "1 week" },
                            { id: "720", label: "30 days" },
                          ]}
                        />
                        <Select
                          label="Can be opened"
                          value={views}
                          onChange={setViews}
                          options={[
                            { id: "1", label: "Once" },
                            { id: "5", label: "5 times" },
                            { id: "20", label: "20 times" },
                          ]}
                        />
                        <Go busy={act.busy} onClick={() => void share(str(c.certificateId))}>
                          Create the link
                        </Go>
                        {link && (
                          <p className="text-xs text-ink/70">
                            The link was created. It appears in your message centre, because it is
                            only shown once.
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {reqs.length > 0 && (
              <Section title="Waiting for approval">
                <ul className="space-y-1 text-sm">
                  {reqs.map((r) => (
                    <li key={str(r.requestId)} className="rounded border border-line bg-white p-2">
                      {str(r.course)} · <StatusPill status={str(r.state)} /> · asked{" "}
                      {dayOnly(str(r.requestedAt))}
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}
