// A65 TRN — Trainer desk, part 2: office hours, course backups, teaching reflections, course team board and cover, shared resources, forum moderation, course evaluation.
// Real routes (under /registry-trn): POST|GET /consultations/slots(/mine), POST /consultations/slots/:id/withdraw, GET /consultations/open, POST /consultations/slots/:id/book,
// GET /consultations/bookings/mine, POST /consultations/bookings/:id/cancel, POST|GET /courses/:id/backups, GET /backups/:id/verify, DELETE /backups/:id, GET /backups/:id/download,
// POST|GET /reflections, GET /reflections/overview, PUT|DELETE /reflections/:id, GET /courses/:id/team, GET|POST /courses/:id/board, POST /board/:id/complete, PUT /board/:id/pin,
// POST|GET /courses/:id/handovers, POST /handovers/:id/end, GET /handovers/mine, POST|GET /resources, PUT /resources/:id/visibility, POST /resources/:id/copy, DELETE /resources/:id,
// GET /courses/:id/forum-flags, POST /forum-posts/:id/moderate, POST /forum-posts/:id/dismiss-flags, GET /courses/:id/moderation-log,
// GET /courses/:id/evaluation, POST /courses/:id/evaluation/reply, GET /courses/:id/outcome-coverage.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, downloadFrom, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, str, type Rec } from "../ui57";
import { Go, useTeachingCourses } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1 } from "../ui61";
import { Section } from "../ui62";
import { T } from "./trnRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const iso = (v: string) => (v ? new Date(v).toISOString() : "");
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
function CoursePick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTeachingCourses();
  return (
    <Choose1
      label="Course"
      value={value}
      onChange={onChange}
      options={t.options}
      none={t.busy ? "Loading…" : "Choose a course…"}
      wide
    />
  );
}

export function OfficeHoursPanel({ learner }: { learner?: boolean }) {
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const slots = useGet<unknown>(learner ? T.getConsultationsOpen : T.getConsultationsSlotsMine, [
    n,
  ]);
  const bookings = useGet<unknown>(learner ? T.getConsultationsBookingsMine : null, [n]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [mode, setMode] = useState("online");
  const [place, setPlace] = useState("");
  const [topic, setTopic] = useState<Record<string, string>>({});
  const list = rowsOf(slots.data, "slots", "items");
  const mine = rowsOf(bookings.data, "bookings", "items");
  const problem =
    !from || !to
      ? "Set when it starts and ends."
      : new Date(to) <= new Date(from)
        ? "It must end after it starts."
        : new Date(from) <= new Date()
          ? "Choose a time in the future."
          : mode === "in_person" && !place.trim()
            ? "Say where an in-person session happens."
            : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      {learner && (
        <Section title="My bookings">
          <Loaded q={bookings}>
            {() =>
              mine.length === 0 ? (
                <Empty>You have not booked a session.</Empty>
              ) : (
                <ul className="space-y-2">
                  {mine.map((b) => (
                    <li
                      key={str(b.id)}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                    >
                      <span>
                        {str(b.trainerName ?? "Trainer")} · {stamp(str(b.startsAt))} ·{" "}
                        {str(b.topic)}
                      </span>
                      {str(b.status) !== "cancelled" && (
                        <TwoStep
                          label="Cancel"
                          sure="Yes, cancel"
                          danger
                          onYes={() =>
                            void act.run(
                              T.postConsultationsBookingsCancel(str(b.id)),
                              "POST",
                              {},
                              "Booking cancelled.",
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
      )}
      <Section title={learner ? "Open office hours" : "My office hours"}>
        <Loaded q={slots}>
          {() =>
            list.length === 0 ? (
              <Empty>
                {learner ? "No open slots right now." : "You have not offered any slots."}
              </Empty>
            ) : (
              <ul className="space-y-2">
                {list.map((s) => (
                  <li key={str(s.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {learner ? `${str(s.trainerName ?? "Trainer")} · ` : ""}
                        {stamp(str(s.startsAt))}
                      </span>
                      <span className="text-xs">
                        {str(s.mode).replace("_", " ")}
                        {str(s.location) ? ` · ${str(s.location)}` : ""}
                      </span>
                    </div>
                    {learner ? (
                      <div className="mt-2 space-y-2">
                        <Field
                          label="What do you want to talk about?"
                          value={topic[str(s.id)] ?? ""}
                          onChange={(v) => setTopic({ ...topic, [str(s.id)]: v })}
                          max={300}
                        />
                        <Go
                          busy={act.busy}
                          disabled={(topic[str(s.id)] ?? "").trim().length < 5}
                          onClick={() =>
                            void act.run(
                              T.postConsultationsSlotsBook(str(s.id)),
                              "POST",
                              { topic: (topic[str(s.id)] ?? "").trim() },
                              "Booked.",
                            )
                          }
                        >
                          Book this slot
                        </Go>
                        {(topic[str(s.id)] ?? "").trim().length < 5 && (
                          <p className="text-xs text-ink/60">
                            Booking is off until you give a topic.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="mt-1 flex items-center gap-2">
                        <StatusPill
                          status={
                            bool(s.booked) || str(s.status) === "booked"
                              ? "booked"
                              : str(s.status, "open")
                          }
                        />
                        <TwoStep
                          label="Withdraw"
                          sure="Yes, withdraw it"
                          danger
                          onYes={() =>
                            void act.run(
                              T.postConsultationsSlotsWithdraw(str(s.id)),
                              "POST",
                              {},
                              "Slot withdrawn.",
                            )
                          }
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      {!learner && (
        <FormCard
          title="Offer a slot"
          submit="Offer it"
          busy={act.busy}
          disabled={!!problem}
          onSubmit={async () => {
            if (
              await act.run(
                T.postConsultationsSlots,
                "POST",
                { startsAt: iso(from), endsAt: iso(to), mode, location: place.trim() || null },
                "Slot offered.",
              )
            ) {
              setFrom("");
              setTo("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Offering is off because: {problem}</p>}
          <Field label="Starts" type="datetime-local" value={from} onChange={setFrom} />
          <Field label="Ends" type="datetime-local" value={to} onChange={setTo} />
          <Select
            label="How"
            value={mode}
            onChange={setMode}
            options={[
              { id: "online", label: "Online" },
              { id: "phone", label: "Phone" },
              { id: "in_person", label: "In person" },
            ]}
          />
          <Field label="Where (for in person)" value={place} onChange={setPlace} max={200} />
        </FormCard>
      )}
    </div>
  );
}

export function BackupsPanel() {
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(course ? T.getCoursesBackups(course) : null, [course, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [verdict, setVerdict] = useState<Record<string, string>>({});
  const [dl, setDl] = useState("");
  const list = rowsOf(q.data, "backups", "items");
  async function verify(id: string) {
    try {
      const { apiFetch } = await import("../../../lib/api");
      const r = await apiFetch<Rec>(T.getBackupsVerify(id));
      setVerdict({
        ...verdict,
        [id]: bool(r.ok ?? r.valid ?? r.intact)
          ? "Intact: the copy matches its fingerprint."
          : `Problem: ${str(r.message ?? r.reason, "the copy does not match.")}`,
      });
    } catch (e) {
      setVerdict({ ...verdict, [id]: (e as Error).message });
    }
  }
  return (
    <div className="space-y-4">
      <Banner>
        A backup is a full copy of the course content that you can download and check later.
      </Banner>
      <Status act={act} />
      <CoursePick value={course} onChange={setCourse} />
      {course && (
        <>
          <Go
            busy={act.busy}
            onClick={() => void act.run(T.postCoursesBackups(course), "POST", {}, "Backup made.")}
          >
            Make a backup now
          </Go>
          {dl && (
            <p role="alert" className="text-sm text-red-700">
              {dl}
            </p>
          )}
          <Loaded q={q}>
            {() =>
              list.length === 0 ? (
                <Empty>There are no backups of this course.</Empty>
              ) : (
                <ul className="space-y-2">
                  {list.map((b) => (
                    <li key={str(b.id)} className="rounded border border-line bg-white p-3 text-sm">
                      <p>
                        {stamp(str(b.createdAt))} · {(num(b.sizeBytes) / 1024).toFixed(0)} KB
                      </p>
                      {verdict[str(b.id)] && (
                        <p role="status" className="text-xs">
                          {verdict[str(b.id)]}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap gap-2">
                        <Go quiet onClick={() => void verify(str(b.id))}>
                          Check it is intact
                        </Go>
                        <Go
                          quiet
                          onClick={() => {
                            setDl("");
                            downloadFrom(
                              T.getBackupsDownload(str(b.id)),
                              "course-backup.json",
                            ).catch((e) => setDl((e as Error).message || "Download failed."));
                          }}
                        >
                          Download
                        </Go>
                        <TwoStep
                          label="Delete"
                          sure="Yes, delete it"
                          danger
                          onYes={() =>
                            void act.run(
                              T.deleteBackups(str(b.id)),
                              "DELETE",
                              undefined,
                              "Backup deleted.",
                            )
                          }
                        />
                      </div>
                    </li>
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

export function TeachingReflectionsPanel() {
  const t = useTeachingCourses();
  const [n, setN] = useState(0);
  const ov = useGet<Rec>(T.getReflectionsOverview, [n]);
  const q = useGet<unknown>(T.getReflections, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [body, setBody] = useState("");
  const [course, setCourse] = useState("");
  const [tags, setTags] = useState("");
  const [mood, setMood] = useState("");
  const [edit, setEdit] = useState("");
  const list = rowsOf(q.data, "reflections", "items");
  const tagList = tags
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const problem =
    body.trim().length < 20
      ? "Write at least 20 letters."
      : tagList.length > 8
        ? "Use at most 8 tags."
        : "";
  return (
    <div className="space-y-4">
      <Banner>Private notes on your own teaching. Only you can read them.</Banner>
      <Status act={act} />
      <Loaded q={ov}>
        {(o) => (
          <p className="text-sm text-ink/80">
            {Object.entries(o)
              .filter(([, v]) => typeof v === "number")
              .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${v}`)
              .join(" · ")}
          </p>
        )}
      </Loaded>
      <Loaded q={q}>
        {() =>
          list.length === 0 ? (
            <Empty>You have not written a reflection yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {list.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <p className="text-xs text-ink/60">
                    {stamp(str(r.createdAt))}
                    {asArr<string>(r.tags).length ? ` · ${asArr<string>(r.tags).join(", ")}` : ""}
                  </p>
                  {edit === str(r.id) ? (
                    <div className="space-y-2">
                      <Field
                        label="Edit"
                        value={body}
                        onChange={setBody}
                        area
                        rows={5}
                        max={8000}
                      />
                      <Go
                        busy={act.busy}
                        disabled={body.trim().length < 20}
                        onClick={async () => {
                          if (
                            await act.run(
                              T.putReflections(str(r.id)),
                              "PUT",
                              { body: body.trim() },
                              "Saved.",
                            )
                          ) {
                            setEdit("");
                            setBody("");
                          }
                        }}
                      >
                        Save
                      </Go>
                    </div>
                  ) : (
                    <>
                      <p className="whitespace-pre-wrap">{str(r.body)}</p>
                      <div className="mt-1 flex gap-2">
                        <Go
                          quiet
                          onClick={() => {
                            setEdit(str(r.id));
                            setBody(str(r.body));
                          }}
                        >
                          Edit
                        </Go>
                        <TwoStep
                          label="Delete"
                          sure="Yes, delete"
                          danger
                          onYes={() =>
                            void act.run(
                              T.deleteReflections(str(r.id)),
                              "DELETE",
                              undefined,
                              "Deleted.",
                            )
                          }
                        />
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {!edit && (
        <FormCard
          title="New reflection"
          submit="Save it"
          busy={act.busy}
          disabled={!!problem}
          onSubmit={async () => {
            if (
              await act.run(
                T.postReflections,
                "POST",
                {
                  body: body.trim(),
                  courseId: course || null,
                  tags: tagList,
                  mood: mood ? Number(mood) : null,
                },
                "Saved.",
              )
            ) {
              setBody("");
              setTags("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
          <Field
            label="What happened and what did you learn?"
            value={body}
            onChange={setBody}
            area
            rows={5}
            max={8000}
          />
          <Select
            label="Course (optional)"
            value={course}
            onChange={setCourse}
            options={t.options}
            none="General"
          />
          <Field label="Tags, separated by commas (optional)" value={tags} onChange={setTags} />
          <Select
            label="How did it feel?"
            value={mood}
            onChange={setMood}
            options={[1, 2, 3, 4, 5].map((i) => ({
              id: String(i),
              label: ["Hard", "Tough", "Mixed", "Good", "Great"][i - 1],
            }))}
            none="Skip"
          />
        </FormCard>
      )}
    </div>
  );
}

export function TeamBoardPanel() {
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const team = useGet<unknown>(course ? T.getCoursesTeam(course) : null, [course, n]);
  const board = useGet<unknown>(course ? T.getCoursesBoard(course) : null, [course, n]);
  const hand = useGet<unknown>(course ? T.getCoursesHandovers(course) : null, [course, n]);
  const mineH = useGet<unknown>(T.getHandoversMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [kind, setKind] = useState("note");
  const [body, setBody] = useState("");
  const [to, setTo] = useState("");
  const [due, setDue] = useState("");
  const [pin, setPin] = useState(false);
  const [cover, setCover] = useState("");
  const [cf, setCf] = useState("");
  const [ct, setCt] = useState("");
  const [cn, setCn] = useState("");
  const members = rowsOf(team.data, "team", "trainers", "members").map((m) => ({
    id: str(m.userId ?? m.id),
    label: str(m.fullName ?? m.name),
  }));
  const items = rowsOf(board.data, "items", "board");
  const handovers = rowsOf(hand.data, "handovers", "items");
  const coverProblem = !cover
    ? "Choose who covers."
    : !cf || !ct
      ? "Set the dates."
      : new Date(ct) <= new Date(cf)
        ? "Cover must end after it starts."
        : new Date(ct) <= new Date()
          ? "Cover must end in the future."
          : cn.trim().length < 10
            ? "Leave a note for them (at least 10 letters)."
            : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Cover given to me">
        <Loaded q={mineH}>
          {() => {
            const r = rowsOf(mineH.data, "handovers", "items");
            return r.length === 0 ? (
              <Empty>Nobody is handing a course to you.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {r.map((h) => (
                  <li key={str(h.id)} className="rounded border border-line bg-white p-3">
                    <p className="font-medium">{str(h.courseTitle ?? h.course)}</p>
                    <p className="text-xs">
                      {dayOnly(str(h.startsAt))} to {dayOnly(str(h.endsAt))}
                    </p>
                    <p>{str(h.note)}</p>
                  </li>
                ))}
              </ul>
            );
          }}
        </Loaded>
      </Section>
      <CoursePick value={course} onChange={setCourse} />
      {course && (
        <>
          <Section title="Team board">
            <Loaded q={board}>
              {() =>
                items.length === 0 ? (
                  <Empty>The board is empty.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {items.map((i) => (
                      <li
                        key={str(i.id)}
                        className="rounded border border-line bg-white p-3 text-sm"
                      >
                        <div className="flex flex-wrap justify-between gap-2">
                          <span>
                            {bool(i.pinned) ? "📌 " : ""}
                            {str(i.kind) === "task" ? "Task: " : ""}
                            {str(i.body)}
                          </span>
                          {str(i.status) === "done" && <StatusPill status="done" />}
                        </div>
                        <div className="mt-1 flex gap-2">
                          {str(i.kind) === "task" && str(i.status) !== "done" && (
                            <Go
                              quiet
                              busy={act.busy}
                              onClick={() =>
                                void act.run(
                                  T.postBoardComplete(str(i.id)),
                                  "POST",
                                  {},
                                  "Task done.",
                                )
                              }
                            >
                              Mark done
                            </Go>
                          )}
                          <Go
                            quiet
                            busy={act.busy}
                            onClick={() =>
                              void act.run(
                                T.putBoardPin(str(i.id)),
                                "PUT",
                                { pinned: !bool(i.pinned) },
                                bool(i.pinned) ? "Unpinned." : "Pinned.",
                              )
                            }
                          >
                            {bool(i.pinned) ? "Unpin" : "Pin"}
                          </Go>
                        </div>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
            <FormCard
              title="Post to the board"
              submit="Post"
              busy={act.busy}
              disabled={body.trim().length < 3}
              onSubmit={async () => {
                if (
                  await act.run(
                    T.postCoursesBoard(course),
                    "POST",
                    {
                      kind,
                      body: body.trim(),
                      assignedToUserId: kind === "task" && to ? to : null,
                      dueAt: kind === "task" && due ? iso(due) : null,
                      pinned: pin,
                    },
                    "Posted.",
                  )
                )
                  setBody("");
              }}
            >
              {body.trim().length < 3 && (
                <p className="text-xs text-ink/60">
                  Posting is off until you write something (3+ letters).
                </p>
              )}
              <Segmented
                name="board-kind"
                value={kind}
                onChange={setKind}
                options={[
                  { id: "note", label: "Note" },
                  { id: "task", label: "Task" },
                ]}
              />
              <Field label="What to say" value={body} onChange={setBody} area rows={3} max={2000} />
              {kind === "task" && (
                <>
                  <Select
                    label="Give it to"
                    value={to}
                    onChange={setTo}
                    options={members}
                    none="Anyone"
                  />
                  <Field
                    label="Due (optional)"
                    type="datetime-local"
                    value={due}
                    onChange={setDue}
                  />
                </>
              )}
              <label className="flex min-h-[44px] items-center gap-2 text-sm">
                <input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} />{" "}
                Pin to the top
              </label>
            </FormCard>
          </Section>
          <Section title="Cover while I am away">
            <Loaded q={hand}>
              {() =>
                handovers.length === 0 ? (
                  <Empty>No cover arranged for this course.</Empty>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {handovers.map((h) => (
                      <li
                        key={str(h.id)}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3"
                      >
                        <span>
                          {str(h.toName ?? h.toUserName ?? "Trainer")} · {dayOnly(str(h.startsAt))}{" "}
                          to {dayOnly(str(h.endsAt))}
                        </span>
                        {str(h.status) !== "ended" && (
                          <TwoStep
                            label="End cover now"
                            sure="Yes, end it"
                            danger
                            onYes={() =>
                              void act.run(
                                T.postHandoversEnd(str(h.id)),
                                "POST",
                                {},
                                "Cover ended.",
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
            <FormCard
              title="Arrange cover"
              submit="Arrange it"
              busy={act.busy}
              disabled={!!coverProblem}
              onSubmit={async () => {
                if (
                  await act.run(
                    T.postCoursesHandovers(course),
                    "POST",
                    { toUserId: cover, startsAt: iso(cf), endsAt: iso(ct), note: cn.trim() },
                    "Cover arranged.",
                  )
                )
                  setCn("");
              }}
            >
              {coverProblem && (
                <p className="text-xs text-ink/60">Arranging is off because: {coverProblem}</p>
              )}
              <Select
                label="Who covers"
                value={cover}
                onChange={setCover}
                options={members}
                none="Choose a trainer…"
              />
              <Field label="From" type="datetime-local" value={cf} onChange={setCf} />
              <Field label="Until" type="datetime-local" value={ct} onChange={setCt} />
              <Field label="Notes for them" value={cn} onChange={setCn} area rows={3} max={4000} />
            </FormCard>
          </Section>
        </>
      )}
    </div>
  );
}

const VIS = [
  { id: "private", label: "Only me" },
  { id: "department", label: "My department" },
  { id: "all_trainers", label: "All trainers" },
];
export function ResourcesPanel() {
  const t = useTeachingCourses();
  const [n, setN] = useState(0);
  const q = useGet<unknown>(T.getResources, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("link");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [vis, setVis] = useState("private");
  const [course, setCourse] = useState("");
  const [tags, setTags] = useState("");
  const list = rowsOf(q.data, "resources", "items");
  const tagList = tags
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const problem =
    title.trim().length < 3
      ? "Give it a title."
      : kind === "link" && !/^https?:\/\//.test(url.trim())
        ? "A link must start with http:// or https://."
        : kind === "note" && text.trim().length < 10
          ? "Write the note (10+ letters)."
          : tagList.length > 8
            ? "Use at most 8 tags."
            : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          list.length === 0 ? (
            <Empty>No resources are shared yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {list.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium">{str(r.title)}</span>
                    <span className="text-xs">
                      {VIS.find((v) => v.id === str(r.visibility))?.label}
                    </span>
                  </div>
                  {str(r.url) && (
                    <a
                      className="text-xs underline"
                      href={str(r.url)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open the link
                    </a>
                  )}
                  {bool(r.mine) || bool(r.owner) ? (
                    <div className="mt-1 flex flex-wrap items-end gap-2">
                      <Select
                        label="Who can see it"
                        value={str(r.visibility)}
                        onChange={(v) =>
                          void act.run(
                            T.putResourcesVisibility(str(r.id)),
                            "PUT",
                            { visibility: v },
                            "Visibility changed.",
                          )
                        }
                        options={VIS}
                      />
                      <TwoStep
                        label="Delete"
                        sure="Yes, delete"
                        danger
                        onYes={() =>
                          void act.run(
                            T.deleteResources(str(r.id)),
                            "DELETE",
                            undefined,
                            "Deleted.",
                          )
                        }
                      />
                    </div>
                  ) : (
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          T.postResourcesCopy(str(r.id)),
                          "POST",
                          {},
                          "Copied to your own resources.",
                        )
                      }
                    >
                      Copy to mine
                    </Go>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Share a resource"
        submit="Add it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              T.postResources,
              "POST",
              {
                title: title.trim(),
                kind,
                url: kind === "link" ? url.trim() : null,
                body: kind === "note" ? text.trim() : null,
                visibility: vis,
                courseId: course || null,
                tags: tagList,
              },
              "Added.",
            )
          ) {
            setTitle("");
            setUrl("");
            setText("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
        <Field label="Title" value={title} onChange={setTitle} max={120} />
        <Segmented
          name="res-kind"
          value={kind}
          onChange={setKind}
          options={[
            { id: "link", label: "A web link" },
            { id: "note", label: "A written note" },
          ]}
        />
        {kind === "link" ? (
          <Field label="Web address" value={url} onChange={setUrl} max={500} />
        ) : (
          <Field label="Note" value={text} onChange={setText} area rows={5} max={20000} />
        )}
        <Select label="Who can see it" value={vis} onChange={setVis} options={VIS} />
        <Select
          label="Course (optional)"
          value={course}
          onChange={setCourse}
          options={t.options}
          none="Any course"
        />
        <Field label="Tags, separated by commas (optional)" value={tags} onChange={setTags} />
      </FormCard>
    </div>
  );
}

export function ForumModerationPanel() {
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const flags = useGet<unknown>(course ? T.getCoursesForumFlags(course) : null, [course, n]);
  const log = useGet<unknown>(course ? T.getCoursesModerationLog(course) : null, [course, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [why, setWhy] = useState<Record<string, string>>({});
  const list = rowsOf(flags.data, "flags", "posts", "items");
  const entries = rowsOf(log.data, "log", "items", "actions");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <CoursePick value={course} onChange={setCourse} />
      {course && (
        <>
          <Section title="Posts people have flagged">
            <Loaded q={flags}>
              {() =>
                list.length === 0 ? (
                  <Empty>Nothing is flagged in this course.</Empty>
                ) : (
                  <ul className="space-y-3">
                    {list.map((p) => {
                      const id = str(p.postId ?? p.id);
                      const w = why[id] ?? "";
                      return (
                        <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                          <p className="whitespace-pre-wrap">{str(p.body ?? p.excerpt)}</p>
                          <p className="text-xs text-ink/65">
                            {num(p.flags ?? p.flagCount)} flag(s)
                            {asArr<string>(p.reasons).length
                              ? `: ${asArr<string>(p.reasons).join(", ")}`
                              : ""}
                          </p>
                          <Field
                            label="Reason (needed to hide or lock)"
                            value={w}
                            onChange={(v) => setWhy({ ...why, [id]: v })}
                            max={300}
                          />
                          <div className="mt-1 flex flex-wrap gap-2">
                            <Go
                              quiet
                              busy={act.busy}
                              onClick={() =>
                                void act.run(
                                  T.postForumPostsDismissFlags(id),
                                  "POST",
                                  {},
                                  "Flags dismissed.",
                                )
                              }
                            >
                              Dismiss the flags
                            </Go>
                            <Go
                              quiet
                              busy={act.busy}
                              disabled={w.trim().length < 5}
                              onClick={() =>
                                void act.run(
                                  T.postForumPostsModerate(id),
                                  "POST",
                                  { action: "hide", reason: w.trim() },
                                  "Post hidden.",
                                )
                              }
                            >
                              Hide the post
                            </Go>
                            <Go
                              quiet
                              busy={act.busy}
                              disabled={w.trim().length < 5}
                              onClick={() =>
                                void act.run(
                                  T.postForumPostsModerate(id),
                                  "POST",
                                  { action: "lock", reason: w.trim() },
                                  "Post locked.",
                                )
                              }
                            >
                              Lock replies
                            </Go>
                            <Go
                              quiet
                              busy={act.busy}
                              onClick={() =>
                                void act.run(
                                  T.postForumPostsModerate(id),
                                  "POST",
                                  { action: "unhide" },
                                  "Post shown again.",
                                )
                              }
                            >
                              Show it again
                            </Go>
                          </div>
                          {w.trim().length < 5 && (
                            <p className="text-xs text-ink/60">
                              Hide and lock are off until you give a reason of 5+ letters.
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
          <Section title="What moderators did">
            <Loaded q={log}>
              {() =>
                entries.length === 0 ? (
                  <Empty>No moderation yet.</Empty>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {entries.map((e, i) => (
                      <li
                        key={str(e.id, String(i))}
                        className="rounded border border-line bg-white p-2"
                      >
                        {stamp(str(e.createdAt ?? e.at))} · {str(e.action)} · {str(e.reason)}
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

export function EvaluationPanel() {
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const ev = useGet<Rec>(course ? T.getCoursesEvaluation(course) : null, [course, n]);
  const cov = useGet<unknown>(course ? T.getCoursesOutcomeCoverage(course) : null, [course]);
  const act = useAction(() => setN((x) => x + 1));
  const [reply, setReply] = useState("");
  const outcomes = rowsOf(cov.data, "outcomes", "items");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <CoursePick value={course} onChange={setCourse} />
      {course && (
        <>
          <Section title="What learners said">
            <Loaded q={ev}>
              {(e) => (
                <div className="space-y-2 text-sm">
                  <p>
                    {Object.entries(e)
                      .filter(([, v]) => typeof v === "number")
                      .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${v}`)
                      .join(" · ")}
                  </p>
                  {asArr<Rec>(e.comments ?? e.items).map((c, i) => (
                    <p key={i} className="rounded border border-line bg-white p-2 text-xs">
                      {str(c.text ?? c.comment ?? c.body)}
                    </p>
                  ))}
                  {str(e.reply) && (
                    <p className="rounded bg-paper p-2 text-xs">Your reply: {str(e.reply)}</p>
                  )}
                </div>
              )}
            </Loaded>
            <FormCard
              title="Reply to the learners"
              note="Everyone in the course sees your reply."
              submit="Post reply"
              busy={act.busy}
              disabled={reply.trim().length < 10}
              onSubmit={async () => {
                if (
                  await act.run(
                    T.postCoursesEvaluationReply(course),
                    "POST",
                    { body: reply.trim() },
                    "Reply posted.",
                  )
                )
                  setReply("");
              }}
            >
              {reply.trim().length < 10 && (
                <p className="text-xs text-ink/60">
                  Posting is off until the reply has 10+ letters.
                </p>
              )}
              <Field
                label="Your reply"
                value={reply}
                onChange={setReply}
                area
                rows={4}
                max={3000}
              />
            </FormCard>
          </Section>
          <Section title="Are all learning outcomes taught and assessed?">
            <Loaded q={cov}>
              {() =>
                outcomes.length === 0 ? (
                  <Empty>No outcomes to show.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {outcomes.map((o, i) => (
                      <li
                        key={str(o.id, String(i))}
                        className="flex flex-wrap justify-between gap-2 rounded border border-line bg-white p-2"
                      >
                        <span>
                          {str(o.code)} {str(o.description)}
                        </span>
                        <span className="text-xs">
                          {bool(o.taught) || num(o.lessons) > 0 ? "taught" : "not taught"} ·{" "}
                          {bool(o.assessed) || num(o.assessments) > 0 ? "assessed" : "not assessed"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}
