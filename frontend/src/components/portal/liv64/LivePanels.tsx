// A64 LIV — running a live class well: co-hosts, the raised-hand queue, removing someone who is disrupting, publishing the recording, a change history, and linking classes to lessons.
// Real routes (under /live-ops): GET|POST /:id/cohosts, DELETE /:id/cohosts/:userId, POST|DELETE /:id/hand, GET /:id/hands, DELETE /:id/hands/:userId,
// POST /:id/remove, DELETE /:id/remove/:userId, POST /:id/recording/publish, POST /:id/recording/unpublish, GET /:id/recording/policy, GET /:id/changes,
// POST /:id/lessons, DELETE /:id/lessons/:lessonId, GET /for-lesson/:lessonId.   Also reads GET /live-classes/mine.
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { dateTimeLocalToIso } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1 } from "../ui61";
import { Section } from "../ui62";
import { L } from "./livRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

export function useMySessions() {
  const q = useGet<unknown>("/live-classes/mine");
  const rows = rowsOf(q.data, "items", "sessions");
  const options = rows.map((s) => ({
    id: str(s.id),
    label: `${str(s.title, "Live class")}${str(s.startsAt ?? s.scheduledAt) ? ` — ${stamp(str(s.startsAt ?? s.scheduledAt))}` : ""}`,
  }));
  return { options, rows, busy: q.busy, err: q.err };
}

export function SessionPick({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const s = useMySessions();
  if (s.err) return <State tone="danger">Your live classes could not be loaded: {s.err}</State>;
  return (
    <Choose1
      label="Which live class?"
      value={value}
      onChange={onChange}
      options={s.options}
      none={
        s.busy ? "Loading…" : s.options.length ? "Choose a live class…" : "You have no live classes"
      }
      wide
    />
  );
}

export function CohostsPanel() {
  const [sid, setSid] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(sid ? L.getCohosts(sid) : null, [sid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const dir = useDirectory();
  const [user, setUser] = useState("");
  const rows = rowsOf(list.data, "items", "cohosts");
  return (
    <div className="space-y-4">
      <Banner>
        A co-host can help run the class: let people in, answer the hand-raise queue and share the
        screen. Add a colleague so you are not alone with a big group.
      </Banner>
      <SessionPick value={sid} onChange={setSid} />
      {sid && (
        <>
          <Panel title="Add a co-host">
            <PersonPicker
              labelText="Colleague"
              value={user}
              onChange={setUser}
              people={dir.people}
              ok={dir.ok}
              roles={["TRAINER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "TEACHING_ASSISTANT"]}
            />
            <Go
              busy={act.busy}
              disabled={!user}
              onClick={async () => {
                if (await act.run(L.postCohosts(sid), "POST", { userId: user }, "Co-host added."))
                  setUser("");
              }}
            >
              Add as co-host
            </Go>
            {!user && <p className="text-xs text-ink/60">Choose a colleague first.</p>}
            {act.err && <State tone="danger">{act.err}</State>}
            {act.msg && (
              <p role="status" className="text-sm text-green-800">
                {act.msg}
              </p>
            )}
          </Panel>
          <Section title={`Co-hosts (${rows.length})`}>
            <Loaded q={list}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No co-hosts yet.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {rows.map((c) => (
                      <li
                        key={str(c.userId)}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                      >
                        <span>{str(c.fullName ?? c.name ?? c.userId).slice(0, 40)}</span>
                        <TwoStep
                          label="Remove"
                          sure="Yes, remove"
                          danger
                          onYes={() =>
                            void act.run(
                              L.deleteCohosts(sid, str(c.userId)),
                              "DELETE",
                              undefined,
                              "Co-host removed.",
                            )
                          }
                        />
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

export function HandsPanel({ staff }: { staff: boolean }) {
  const [sid, setSid] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(sid ? L.getHands(sid) : null, [sid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(q.data, "items", "hands", "queue");
  const me = rec(q.data).mine === true || bool(rec(q.data).raised);
  return (
    <div className="space-y-4">
      <Banner>
        {staff
          ? "Learners who raised a hand in a live class, in the order they raised it. Lower a hand once the person has spoken."
          : "Raise your hand to ask something without interrupting. Your trainer sees you in the queue. Lower it if you no longer need to speak."}
      </Banner>
      <SessionPick value={sid} onChange={setSid} />
      {sid && (
        <>
          {!staff && (
            <Panel title="My hand">
              <div className="flex flex-wrap gap-2">
                <Go
                  busy={act.busy}
                  onClick={() =>
                    void act.run(L.postHand(sid), "POST", undefined, "Your hand is up.")
                  }
                >
                  Raise my hand
                </Go>
                <Go
                  quiet
                  busy={act.busy}
                  onClick={() =>
                    void act.run(L.deleteHand(sid), "DELETE", undefined, "Your hand is down.")
                  }
                >
                  Lower my hand
                </Go>
              </div>
              {me && <State tone="ok">Your hand is up.</State>}
            </Panel>
          )}
          <Section title={`Hands up (${rows.length})`}>
            <Loaded q={q}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No hands are up.</Empty>
                ) : (
                  <ol className="list-decimal space-y-2 pl-5">
                    {rows.map((h, i) => (
                      <li
                        key={str(h.userId) || i}
                        className="rounded border border-line bg-white p-2 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {str(h.fullName ?? h.name ?? "A learner")}{" "}
                            <span className="text-xs text-ink/60">
                              {stamp(str(h.raisedAt ?? h.createdAt))}
                            </span>
                          </span>
                          {staff && (
                            <Go
                              quiet
                              busy={act.busy}
                              onClick={() =>
                                void act.run(
                                  L.deleteHands(sid, str(h.userId)),
                                  "DELETE",
                                  undefined,
                                  "Hand lowered.",
                                )
                              }
                            >
                              Lower it
                            </Go>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )
              }
            </Loaded>
            {act.err && <State tone="danger">{act.err}</State>}
            {act.msg && (
              <p role="status" className="text-sm text-green-800">
                {act.msg}
              </p>
            )}
            <Go quiet onClick={q.reload}>
              Refresh the queue
            </Go>
          </Section>
        </>
      )}
    </div>
  );
}

export function RemovalsPanel() {
  const [sid, setSid] = useState("");
  const dir = useDirectory();
  const [user, setUser] = useState("");
  const [reason, setReason] = useState("");
  const act = useAction();
  const problem = !sid
    ? "Choose the live class."
    : !user
      ? "Choose the person."
      : reason.trim().length < 5
        ? "Give a reason (at least 5 letters)."
        : reason.length > 300
          ? "Keep it under 300 letters."
          : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Removing someone ends their access to this live class only, and records who did it and why.
        Use it for disruption or abuse, and put the person back if you were mistaken.
      </Banner>
      <SessionPick value={sid} onChange={setSid} />
      <FormCard
        title="Remove someone from the class"
        submit="Remove them"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        danger
        disabled={!!problem}
        onSubmit={async () => {
          if (!(await confirmAction("Remove this person from the live class?"))) return;
          const ok = await act.run(
            L.postRemove(sid),
            "POST",
            { userId: user, reason: reason.trim() },
            "They were removed.",
          );
          if (ok) setReason("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Removing is off because: {problem}</p>}
        <PersonPicker
          labelText="Person"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
        <Field label="Reason" value={reason} onChange={setReason} area rows={2} max={300} />
      </FormCard>
      <Panel title="Let someone back in">
        <p className="text-sm text-ink/70">Choose the same person above, then put them back.</p>
        <TwoStep
          label="Put them back in the class"
          sure="Yes, let them back in"
          disabled={!sid || !user}
          onYes={() =>
            void act.run(L.deleteRemove(sid, user), "DELETE", undefined, "They can join again.")
          }
        />
        {(!sid || !user) && (
          <p className="text-xs text-ink/60">Choose the live class and the person first.</p>
        )}
      </Panel>
    </div>
  );
}

export function RecordingPanel() {
  const [sid, setSid] = useState("");
  const [n, setN] = useState(0);
  const policy = useGet<unknown>(sid ? L.getRecordingPolicy(sid) : null, [sid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [access, setAccess] = useState("course");
  const [expires, setExpires] = useState("");
  const p = rec(policy.data);
  const exp = expires ? new Date(expires).getTime() : 0;
  const problem = expires && exp <= Date.now() ? "The end date must be in the future." : "";
  return (
    <div className="space-y-4">
      <Banner>
        After a live class, decide who may watch the recording. “Everyone on the course” lets
        enrolled learners watch it. “Staff only” keeps it private. You can end access on a date, or
        take it down at any time.
      </Banner>
      <SessionPick value={sid} onChange={setSid} />
      {sid && (
        <>
          <Loaded q={policy}>
            {() => (
              <Tally
                items={[
                  {
                    k: "State",
                    v: bool(p.published) ? "Published" : "Not published",
                    tone: bool(p.published) ? "ok" : "neutral",
                  },
                  {
                    k: "Who can watch",
                    v:
                      str(p.access) === "staff_only"
                        ? "Staff only"
                        : str(p.access)
                          ? "Everyone on the course"
                          : "—",
                  },
                  { k: "Ends", v: str(p.expiresAt) ? stamp(str(p.expiresAt)) : "No end date" },
                ]}
              />
            )}
          </Loaded>
          <FormCard
            title="Publish the recording"
            submit="Publish"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={() =>
              act.run(
                L.postRecordingPublish(sid),
                "POST",
                { access, expiresAt: expires ? dateTimeLocalToIso(expires) : null },
                "Recording published.",
              )
            }
          >
            {problem && <p className="text-xs text-ink/60">Publishing is off because: {problem}</p>}
            <Select
              label="Who can watch"
              value={access}
              onChange={setAccess}
              options={[
                { id: "course", label: "Everyone on the course" },
                { id: "staff_only", label: "Staff only" },
              ]}
            />
            <label className="block text-sm font-medium">
              Access ends (optional)
              <input
                type="datetime-local"
                value={expires}
                onChange={(e) => setExpires(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
              />
            </label>
          </FormCard>
          {bool(p.published) && (
            <TwoStep
              label="Take the recording down"
              sure="Yes, unpublish"
              danger
              onYes={() =>
                void act.run(
                  L.postRecordingUnpublish(sid),
                  "POST",
                  undefined,
                  "Recording is no longer available.",
                )
              }
            />
          )}
        </>
      )}
    </div>
  );
}

export function ChangesPanel() {
  const [sid, setSid] = useState("");
  const q = useGet<unknown>(sid ? L.getChanges(sid) : null, [sid]);
  const rows = rowsOf(q.data, "items", "changes");
  return (
    <div className="space-y-4">
      <Banner>
        A record of what changed in a live class: time moved, co-hosts added, people removed,
        recording published. It helps when someone asks “what happened?”.
      </Banner>
      <SessionPick value={sid} onChange={setSid} />
      {sid && (
        <Loaded q={q}>
          {() => (
            <AutoTable
              caption="Changes"
              rows={rows.map((c) => ({
                When: stamp(str(c.createdAt ?? c.at)),
                What: str(c.kind ?? c.action).replace(/_/g, " "),
                By: str(c.actorName ?? c.actorId).slice(0, 24),
                Detail: str(c.detail ?? c.note).slice(0, 80),
              }))}
              empty="Nothing has changed since it was created."
              max={4}
            />
          )}
        </Loaded>
      )}
    </div>
  );
}

export function LinkLessonsPanel({ staff }: { staff: boolean }) {
  const [sid, setSid] = useState("");
  const [lesson, setLesson] = useState("");
  const [look, setLook] = useState("");
  const act = useAction();
  const found = useGet<unknown>(look.trim().length >= 10 ? L.getForLesson(look.trim()) : null, [
    look,
  ]);
  const rows = rowsOf(found.data, "items", "sessions");
  return (
    <div className="space-y-4">
      <Banner>
        {staff
          ? "Link a live class to the lesson it belongs to, so learners reading the lesson can find the class and its recording."
          : "Reading a lesson? Paste its reference to see the live classes about it."}
      </Banner>
      {staff && (
        <>
          <SessionPick value={sid} onChange={setSid} />
          <Field
            label="Lesson reference"
            value={lesson}
            onChange={setLesson}
            hint="Copy it from the address of the lesson page."
          />
          <div className="flex flex-wrap gap-2">
            <Go
              busy={act.busy}
              disabled={!sid || lesson.trim().length < 10}
              onClick={() =>
                void act.run(L.postLessons(sid), "POST", { lessonId: lesson.trim() }, "Linked.")
              }
            >
              Link the lesson
            </Go>
            <TwoStep
              label="Unlink it"
              sure="Yes, unlink"
              disabled={!sid || lesson.trim().length < 10}
              onYes={() =>
                void act.run(L.deleteLessons(sid, lesson.trim()), "DELETE", undefined, "Unlinked.")
              }
            />
          </div>
          {(!sid || lesson.trim().length < 10) && (
            <p className="text-xs text-ink/60">
              Choose the live class and paste the lesson reference.
            </p>
          )}
          {act.err && <State tone="danger">{act.err}</State>}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
        </>
      )}
      <Section title="Live classes about a lesson">
        <Field label="Lesson reference" value={look} onChange={setLook} />
        {look.trim().length >= 10 && (
          <Loaded q={found}>
            {() =>
              rows.length === 0 ? (
                <Empty>No live class is linked to this lesson.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((s) => (
                    <li
                      key={str(s.id)}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                    >
                      <span>
                        <span className="font-medium">{str(s.title)}</span>
                        <span className="block text-xs text-ink/60">
                          {stamp(str(s.startsAt ?? s.scheduledAt))}
                        </span>
                      </span>
                      {bool(s.recordingPublished) && <StatusPill status="recording available" />}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </Section>
    </div>
  );
}
