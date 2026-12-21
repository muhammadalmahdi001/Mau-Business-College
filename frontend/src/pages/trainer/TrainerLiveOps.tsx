// A56 — the trainer's live class operations desk: who may join (passcode, waiting room, lock), polls, breakout rooms, who took part and who was late,
// cancelling a class and telling learners, learner feedback on the class, and incidents reported during it.
// Real routes (under /registry-live43): GET|PUT /sessions/:id/security, PUT /sessions/:id/lock, GET /sessions/:id/waiting-room, POST /sessions/:id/waiting-room/:userId/admit,
// GET|POST /sessions/:id/polls, POST /polls/:id/open|close, GET /polls/:id/results, GET|POST /sessions/:id/breakouts, PUT /sessions/:id/breakouts/move, POST /sessions/:id/breakouts/close,
// GET /sessions/:id/participation, GET /sessions/:id/late-joins, GET /courses/:id/participation-trend, POST /sessions/:id/cancel, POST /sessions/:id/cancel/remind,
// GET /courses/:id/cancellations, GET /sessions/:id/feedback, GET /incidents, POST /incidents/:id/resolve. Sessions come from GET /live-classes/mine.
// Replaces generated forms for LIVE008 polls, LIVE010 breakouts, LIVE017 security, LIVE019 waiting room, LIVE022 participation, LIVE023 late joins, LIVE025 cancellations, LIVE038 feedback, LIVE040 incidents.
import { useEffect, useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Card,
  Check,
  Field,
  Figure,
  FigureRow,
  Meter,
  StatusPill,
  SubHead,
  TwoStep,
  plural,
  stamp,
} from "../../components/portal/ui56";
import { Pick, type Rec } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const B = "/registry-live43";
type Session = {
  id: string;
  title: string;
  scheduledAt: string;
  durationMinutes: number;
  status: string;
  course: { title: string };
  courseId?: string;
};
type Security = {
  sessionId: string;
  passcode: boolean;
  waitingRoom: boolean;
  enrolledOnly: boolean;
  allowedEmailDomains: string[];
  maxParticipants: number;
  locked: boolean;
};
type Waiter = { userId: string; since: string; name?: string };
type Poll = { id: string; question: string; kind: string; status: string; options: string[] };
type PollResults = {
  id: string;
  total: number;
  results: { label: string; votes: number; percent: number; correct: boolean }[];
  correctPercent: number | null;
};
type Room = {
  id: string;
  name: string;
  status: string;
  capacity: number;
  members?: string[];
  count: number;
};
type Learner = {
  userId: string;
  name: string;
  minutes: number;
  presencePct: number;
  joins: number;
  reconnects: number;
  late: string;
  minutesLate?: number | null;
  engagement?: number;
};
type Participation = {
  session: { id: string; title: string };
  summary: {
    invited: number;
    joined: number;
    attended: number;
    attendanceRate: number;
    avgPresence: number;
  } & Rec;
  learners: Learner[];
};
type Late = { userId: string; name?: string; minutesLate: number | null; status?: string } & Rec;
type Trend = {
  sessionId?: string;
  title?: string;
  at?: string;
  attendanceRate?: number;
  avgPresence?: number;
} & Rec;
type Cancellation = {
  id: string;
  sessionId: string;
  title?: string;
  was?: string;
  reason: string;
  sentAt: string;
};
type FeedbackSummary = {
  responses: number;
  overall?: number | null;
  per?: { key: string; label: string; average: number | null }[];
  comments?: string[];
} & Rec;
type Incident = {
  id: string;
  sessionId: string;
  category: string;
  severity: string;
  detail: string;
  status: string;
  createdAt: string;
  dueAt: string;
  overdue: boolean;
};

const TABS = [
  { id: "room", label: "Who can join" },
  { id: "polls", label: "Polls" },
  { id: "breakouts", label: "Breakout rooms" },
  { id: "took", label: "Who took part" },
  { id: "after", label: "After the class" },
];

/* ---------- who can join ---------- */
function Room_({ s }: { s: Session }) {
  const q = useGet<Security>(`${B}/sessions/${s.id}/security`, [s.id]);
  const wait = useGet<Waiter[]>(`${B}/sessions/${s.id}/waiting-room`, [s.id]);
  const [passcode, setPasscode] = useState("");
  const [clear, setClear] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [enrolled, setEnrolled] = useState(true);
  const [domains, setDomains] = useState("");
  const [max, setMax] = useState("70");
  const act = useAction(() => {
    q.reload();
    wait.reload();
  });
  useEffect(() => {
    if (q.data) {
      setWaiting(q.data.waitingRoom);
      setEnrolled(q.data.enrolledOnly);
      setDomains(q.data.allowedEmailDomains.join(", "));
      setMax(String(q.data.maxParticipants));
    }
  }, [q.data]);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Who may join">
        <Loaded q={q}>
          {(c) => (
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const doms = domains
                  .split(/[,\s]+/)
                  .map((d) => d.trim().toLowerCase())
                  .filter(Boolean);
                await act.run(
                  `${B}/sessions/${s.id}/security`,
                  "PUT",
                  {
                    ...(clear ? { passcode: null } : passcode ? { passcode } : {}),
                    waitingRoom: waiting,
                    enrolledOnly: enrolled,
                    allowedEmailDomains: doms,
                    maxParticipants: Number(max),
                  },
                  "Saved.",
                );
                setPasscode("");
                setClear(false);
              }}
            >
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone={c.locked ? "danger" : "ok"}>
                  {c.locked ? "Class is locked" : "Class is open"}
                </Badge>
                {c.passcode && <Badge tone="neutral">Passcode set</Badge>}
              </div>
              <Field
                label={c.passcode ? "New passcode (leave empty to keep)" : "Passcode (optional)"}
                value={passcode}
                onChange={setPasscode}
                max={40}
                disabled={clear}
                hint="Learners type this to enter. Share it only with your class."
              />
              {c.passcode && (
                <Check label="Remove the passcode" checked={clear} onChange={setClear} />
              )}
              <Check
                label="Hold everyone in a waiting room until I let them in"
                checked={waiting}
                onChange={setWaiting}
              />
              <Check
                label="Only learners enrolled on this course"
                checked={enrolled}
                onChange={setEnrolled}
              />
              <Field
                label="Also allow these email domains"
                value={domains}
                onChange={setDomains}
                placeholder="school.ac.ke, partner.org"
                hint="Optional. Separate with commas."
              />
              <Field label="Most people at once" type="number" value={max} onChange={setMax} />
              <button
                className="btn-primary disabled:opacity-50"
                disabled={act.busy || !Number(max)}
              >
                Save settings
              </button>
            </form>
          )}
        </Loaded>
        <div className="mt-3 border-t border-line pt-3">
          <Loaded q={q}>
            {(c) => (
              <button
                type="button"
                className={c.locked ? "btn-secondary" : "btn-primary"}
                disabled={act.busy}
                onClick={() =>
                  act.run(
                    `${B}/sessions/${s.id}/lock`,
                    "PUT",
                    { locked: !c.locked },
                    c.locked ? "Unlocked. People can join again." : "Locked. Nobody new can join.",
                  )
                }
              >
                {c.locked ? "Unlock the class" : "Lock the class now"}
              </button>
            )}
          </Loaded>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Card
        title={`Waiting room (${wait.data?.length ?? 0})`}
        action={
          <button type="button" className="text-sm text-navy underline" onClick={wait.reload}>
            Refresh
          </button>
        }
      >
        <Loaded q={wait}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">Nobody is waiting.</p>
            ) : (
              <ul className="space-y-1">
                {rows.map((w) => (
                  <li
                    key={w.userId}
                    className="flex items-center justify-between gap-2 border-b border-line py-1 text-sm"
                  >
                    <span>
                      {w.name ?? `Person ${w.userId.slice(-5)}`}{" "}
                      <span className="text-xs text-ink/60">
                        waiting since{" "}
                        {new Date(w.since).toLocaleTimeString(undefined, {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={act.busy}
                      onClick={() =>
                        act.run(
                          `${B}/sessions/${s.id}/waiting-room/${w.userId}/admit`,
                          "POST",
                          undefined,
                          "Let in.",
                        )
                      }
                    >
                      Let in
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- polls ---------- */
function PollCard({ p, onChanged }: { p: Poll; onChanged: () => void }) {
  const res = useGet<PollResults>(p.status !== "draft" ? `${B}/polls/${p.id}/results` : null, [
    p.id,
    p.status,
  ]);
  const act = useAction(() => {
    onChanged();
    res.reload();
  });
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{p.question}</span>
        <span className="flex items-center gap-3">
          <StatusPill status={p.status} />
          {p.status === "draft" && (
            <button
              type="button"
              className="text-navy underline"
              onClick={() => act.run(`${B}/polls/${p.id}/open`, "POST", undefined, "Poll opened.")}
            >
              Open
            </button>
          )}
          {p.status === "open" && (
            <button
              type="button"
              className="text-navy underline"
              onClick={() => act.run(`${B}/polls/${p.id}/close`, "POST", undefined, "Poll closed.")}
            >
              Close
            </button>
          )}
          {p.status === "open" && (
            <button type="button" className="text-xs underline" onClick={res.reload}>
              Refresh votes
            </button>
          )}
        </span>
      </div>
      {res.data && (
        <div className="mt-2 space-y-1">
          <p className="text-xs text-ink/60">
            {plural(res.data.total, "vote")}
            {res.data.correctPercent !== null
              ? ` · ${res.data.correctPercent}% chose the right answer`
              : ""}
          </p>
          {res.data.results.map((r) => (
            <div
              key={r.label}
              className="grid grid-cols-[minmax(6rem,12rem)_1fr_4rem] items-center gap-2 text-xs"
            >
              <span className="truncate">
                {r.label}
                {r.correct ? " ✓" : ""}
              </span>
              <Meter
                value={r.percent}
                label={`${r.label}: ${r.percent}%`}
                tone={r.correct ? "ok" : "neutral"}
              />
              <span className="text-right">
                {r.votes} · {r.percent}%
              </span>
            </div>
          ))}
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </li>
  );
}

function Polls({ s }: { s: Session }) {
  const q = useGet<Poll[]>(`${B}/sessions/${s.id}/polls`, [s.id]);
  const [question, setQuestion] = useState("");
  const [kind, setKind] = useState("poll");
  const [opts, setOpts] = useState(["", ""]);
  const [correct, setCorrect] = useState("");
  const [anon, setAnon] = useState(true);
  const act = useAction(q.reload);
  const clean = opts.map((o) => o.trim()).filter(Boolean);
  const bad = question.trim().length < 3 || clean.length < 2 || (kind === "quiz" && correct === "");
  return (
    <div className="space-y-4">
      <Card title="Ask a question">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `${B}/sessions/${s.id}/polls`,
                "POST",
                {
                  question: question.trim(),
                  options: clean,
                  kind,
                  ...(kind === "quiz" ? { correctIndex: Number(correct) } : {}),
                  anonymous: anon,
                },
                "Saved as a draft. Open it when you are ready.",
              )
            ) {
              setQuestion("");
              setOpts(["", ""]);
              setCorrect("");
            }
          }}
        >
          <Field label="Question" value={question} onChange={setQuestion} max={300} />
          <Pick
            label="Kind"
            value={kind}
            onChange={(v) => setKind(v || "poll")}
            options={[
              { id: "poll", label: "Poll: no right answer" },
              { id: "quiz", label: "Quick quiz: one right answer" },
            ]}
            none="Choose…"
          />
          <div className="space-y-1">
            <p className="text-sm font-medium">Choices</p>
            {opts.map((o, i) => (
              <div key={i} className="flex gap-2">
                <input
                  aria-label={`Choice ${i + 1}`}
                  className="input flex-1"
                  maxLength={120}
                  value={o}
                  onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))}
                />
                {opts.length > 2 && (
                  <button
                    type="button"
                    className="text-sm text-navy underline"
                    onClick={() => {
                      setOpts(opts.filter((_, j) => j !== i));
                      setCorrect("");
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            {opts.length < 8 && (
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() => setOpts([...opts, ""])}
              >
                Add a choice
              </button>
            )}
          </div>
          {kind === "quiz" && (
            <Pick
              label="The right answer"
              value={correct}
              onChange={setCorrect}
              options={opts
                .map((o, i) => ({ id: String(i), label: o.trim() || `Choice ${i + 1}` }))
                .filter((_, i) => opts[i].trim())}
              none="Choose…"
            />
          )}
          <Check
            label="Anonymous: learners cannot see who voted for what"
            checked={anon}
            onChange={setAnon}
          />
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || bad}>
            Save question
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="No polls yet"
              hint="Create a poll during a live class to collect learner responses."
            />
          ) : (
            <ul className="space-y-2">
              {rows.map((p) => (
                <PollCard key={p.id} p={p} onChanged={q.reload} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- breakouts ---------- */
function Breakouts({ s }: { s: Session }) {
  const q = useGet<Room[]>(`${B}/sessions/${s.id}/breakouts`, [s.id]);
  const part = useGet<Participation>(`${B}/sessions/${s.id}/participation`, [s.id]);
  const [rooms, setRooms] = useState("3");
  const [strategy, setStrategy] = useState("random");
  const [cap, setCap] = useState("8");
  const [user, setUser] = useState("");
  const [to, setTo] = useState("");
  const act = useAction(q.reload);
  const nameOf = useMemo(
    () => new Map((part.data?.learners ?? []).map((l) => [l.userId, l.name])),
    [part.data],
  );
  const open = (q.data ?? []).filter((r) => r.status === "open");
  return (
    <div className="space-y-4">
      <Card title="Split the class into rooms">
        <form
          className="grid gap-3 md:grid-cols-4 md:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            await act.run(
              `${B}/sessions/${s.id}/breakouts`,
              "POST",
              { rooms: Number(rooms), strategy, capacity: Number(cap) },
              "Rooms made.",
            );
          }}
        >
          <Field label="How many rooms" type="number" value={rooms} onChange={setRooms} />
          <Field label="At most per room" type="number" value={cap} onChange={setCap} />
          <Pick
            label="How to place people"
            value={strategy}
            onChange={(v) => setStrategy(v || "random")}
            options={[
              { id: "random", label: "At random" },
              { id: "balanced", label: "Evenly by attendance" },
              { id: "manual", label: "Empty: I will place them" },
            ]}
            none="Choose…"
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !Number(rooms) || !Number(cap)}
          >
            Make rooms
          </button>
        </form>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="No breakout rooms"
              hint="Breakout rooms for your live session will appear here."
            />
          ) : (
            <>
              <div className="flex items-center justify-between">
                <SubHead title={plural(rows.length, "room")} />
                {open.length > 0 && (
                  <TwoStep
                    danger
                    label="Close all rooms and bring everyone back"
                    sure="Yes, close them"
                    onYes={() =>
                      void act.run(
                        `${B}/sessions/${s.id}/breakouts/close`,
                        "POST",
                        undefined,
                        "Rooms closed.",
                      )
                    }
                  />
                )}
              </div>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {rows.map((r) => (
                  <Card key={r.id} title={r.name} action={<StatusPill status={r.status} />}>
                    <p className="text-xs text-ink/60">
                      {r.count} of {r.capacity}
                    </p>
                    <Meter
                      value={r.count}
                      max={r.capacity}
                      label={`${r.name}: ${r.count} of ${r.capacity}`}
                      tone={r.count >= r.capacity ? "warn" : "ok"}
                    />
                    <ul className="mt-2 space-y-0.5 text-sm">
                      {(r.members ?? []).map((m) => (
                        <li key={m}>{nameOf.get(m) ?? `Person ${m.slice(-5)}`}</li>
                      ))}
                    </ul>
                  </Card>
                ))}
              </div>
              {open.length > 0 && (
                <Card title="Move someone">
                  <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
                    <Pick
                      label="Who"
                      value={user}
                      onChange={setUser}
                      options={open.flatMap((r) =>
                        (r.members ?? []).map((m) => ({
                          id: m,
                          label: `${nameOf.get(m) ?? `Person ${m.slice(-5)}`} (${r.name})`,
                        })),
                      )}
                      none="Choose…"
                    />
                    <Pick
                      label="To"
                      value={to}
                      onChange={setTo}
                      options={open.map((r) => ({
                        id: r.id,
                        label: `${r.name} (${r.count}/${r.capacity})`,
                      }))}
                      none="Choose a room…"
                    />
                    <button
                      type="button"
                      className="btn-secondary disabled:opacity-50"
                      disabled={act.busy || !user || !to}
                      onClick={() =>
                        act.run(
                          `${B}/sessions/${s.id}/breakouts/move`,
                          "PUT",
                          { userId: user, toRoomId: to },
                          "Moved.",
                        )
                      }
                    >
                      Move
                    </button>
                  </div>
                </Card>
              )}
            </>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- participation ---------- */
function Took({ s }: { s: Session }) {
  const q = useGet<Participation>(`${B}/sessions/${s.id}/participation`, [s.id]);
  const late = useGet<Late[]>(`${B}/sessions/${s.id}/late-joins`, [s.id]);
  const trend = useGet<Trend[]>(
    s.courseId ? `${B}/courses/${s.courseId}/participation-trend` : null,
    [s.courseId],
  );
  const [sort, setSort] = useState("engagement");
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {(p) => {
          const rows = [...p.learners].sort((a, b) =>
            sort === "name"
              ? a.name.localeCompare(b.name)
              : sort === "presence"
                ? a.presencePct - b.presencePct
                : (b.engagement ?? 0) - (a.engagement ?? 0),
          );
          return (
            <>
              <FigureRow>
                <Figure label="Invited" value={p.summary.invited} />
                <Figure
                  label="Attended"
                  value={`${p.summary.attended} (${p.summary.attendanceRate}%)`}
                  tone={p.summary.attendanceRate < 60 ? "warn" : "ok"}
                />
                <Figure label="Average time in class" value={`${p.summary.avgPresence}%`} />
                <Figure label="Joined at all" value={p.summary.joined} />
              </FigureRow>
              <div className="max-w-xs">
                <Pick
                  label="Sort by"
                  value={sort}
                  onChange={(v) => setSort(v || "engagement")}
                  options={[
                    { id: "engagement", label: "Most engaged first" },
                    { id: "presence", label: "Least time in class first" },
                    { id: "name", label: "Name" },
                  ]}
                  none="Choose…"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs text-ink/60">
                      <th className="pb-2 pr-3">Learner</th>
                      <th className="pb-2 pr-3">In class</th>
                      <th className="pb-2 pr-3">Joins</th>
                      <th className="pb-2 pr-3">Dropped</th>
                      <th className="pb-2">Arrival</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.map((l) => (
                      <tr key={l.userId}>
                        <td className="py-1.5 pr-3">{l.name}</td>
                        <td className="py-1.5 pr-3">
                          <div className="flex items-center gap-2">
                            <div className="w-24">
                              <Meter
                                value={l.presencePct}
                                label={`${l.name}: ${l.presencePct}%`}
                                tone={l.presencePct < 50 ? "warn" : "ok"}
                              />
                            </div>
                            {l.minutes} min
                          </div>
                        </td>
                        <td className="py-1.5 pr-3">{l.joins}</td>
                        <td className="py-1.5 pr-3">{l.reconnects}</td>
                        <td className="py-1.5">
                          <StatusPill
                            status={
                              l.late === "absent"
                                ? "overdue absent"
                                : l.late === "on_time"
                                  ? "ok on time"
                                  : l.late
                            }
                          />{" "}
                          {l.minutesLate ? (
                            <span className="text-xs text-ink/60">{l.minutesLate} min</span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          );
        }}
      </Loaded>
      <Card title="Late arrivals">
        <Loaded q={late}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">Nobody arrived late.</p>
            ) : (
              <BarList
                items={rows
                  .filter((r) => r.minutesLate)
                  .map((r) => ({
                    label: r.name ?? `Person ${r.userId.slice(-5)}`,
                    value: r.minutesLate ?? 0,
                  }))}
                empty="Nobody arrived late."
              />
            )
          }
        </Loaded>
        <p className="mt-1 text-xs text-ink/60">Minutes late.</p>
      </Card>
      <Card title="Attendance across this course's classes">
        <Loaded q={trend}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">Not enough classes yet.</p>
            ) : (
              <BarList
                items={rows.map((r) => ({
                  label: r.title ?? stamp(r.at),
                  value: r.attendanceRate ?? 0,
                }))}
                total={100}
              />
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- after the class ---------- */
function After({ s, courseId }: { s: Session; courseId?: string }) {
  const fb = useGet<FeedbackSummary>(`${B}/sessions/${s.id}/feedback`, [s.id]);
  const inc = useGet<Incident[]>(`${B}/incidents?sessionId=${s.id}`, [s.id]);
  const cancels = useGet<Cancellation[]>(
    courseId ? `${B}/courses/${courseId}/cancellations` : null,
    [courseId],
  );
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<Record<string, string>>({});
  const act = useAction(() => {
    inc.reload();
    cancels.reload();
  });
  return (
    <div className="space-y-4">
      <Card title="Learner feedback on this class">
        <Loaded q={fb}>
          {(f) =>
            f.responses === 0 ? (
              <p className="text-sm text-ink/70">No feedback yet.</p>
            ) : (
              <div className="space-y-2">
                <p className="text-sm">
                  {plural(f.responses, "response")}
                  {typeof f.overall === "number" ? ` · overall ${f.overall} out of 5` : ""}
                </p>
                <BarList
                  items={(f.per ?? [])
                    .filter((x) => x.average !== null)
                    .map((x) => ({ label: x.label, value: x.average as number }))}
                  total={5}
                />
                {(f.comments ?? []).map((c, i) => (
                  <p key={i} className="border-l-2 border-navy/40 bg-cream/60 px-2 py-1 text-sm">
                    {c}
                  </p>
                ))}
              </div>
            )
          }
        </Loaded>
      </Card>
      <Card title="Incidents">
        <Loaded q={inc}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">No incidents reported for this class.</p>
            ) : (
              <ul className="space-y-2">
                {rows.map((i) => (
                  <li key={i.id} className="border border-line p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral">{i.category.replace(/_/g, " ")}</Badge>
                      <Badge
                        tone={
                          i.severity === "critical" || i.severity === "high" ? "danger" : "warn"
                        }
                      >
                        {i.severity}
                      </Badge>
                      <StatusPill status={i.status} />
                      {i.overdue && <Badge tone="danger">Overdue</Badge>}
                    </div>
                    <p className="mt-1">{i.detail}</p>
                    <p className="text-xs text-ink/60">
                      Reported {stamp(i.createdAt)} · respond by {stamp(i.dueAt)}
                    </p>
                    {i.status !== "resolved" && (
                      <form
                        className="mt-2 flex flex-wrap items-end gap-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (
                            await act.run(
                              `${B}/incidents/${i.id}/resolve`,
                              "POST",
                              { note: (note[i.id] ?? "").trim() },
                              "Resolved. The reporter was told.",
                            )
                          )
                            setNote({ ...note, [i.id]: "" });
                        }}
                      >
                        <div className="min-w-[14rem] flex-1">
                          <Field
                            label="What was done?"
                            value={note[i.id] ?? ""}
                            onChange={(v) => setNote({ ...note, [i.id]: v })}
                            max={1000}
                          />
                        </div>
                        <button
                          className="btn-secondary disabled:opacity-50"
                          disabled={act.busy || (note[i.id] ?? "").trim().length < 5}
                        >
                          Mark resolved
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Card title="Cancel this class" tone={s.status === "CANCELLED" ? "warn" : undefined}>
        {s.status === "CANCELLED" ? (
          <p className="text-sm">This class is already cancelled.</p>
        ) : (
          <form
            className="space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              await act.run(
                `${B}/sessions/${s.id}/cancel`,
                "POST",
                { reason: reason.trim() },
                "Class cancelled and learners told.",
              );
              setReason("");
            }}
          >
            <Field
              label="Why is it cancelled?"
              value={reason}
              onChange={setReason}
              max={300}
              hint="Learners are notified with this reason."
            />
            <TwoStep
              danger
              label="Cancel the class"
              sure="Yes, cancel and notify everyone"
              onYes={() =>
                reason.trim().length >= 5 &&
                void act.run(
                  `${B}/sessions/${s.id}/cancel`,
                  "POST",
                  { reason: reason.trim() },
                  "Class cancelled and learners told.",
                )
              }
              disabled={reason.trim().length < 5}
            />
          </form>
        )}
        <Loaded q={cancels}>
          {(rows) =>
            rows.length === 0 ? null : (
              <ul className="mt-3 space-y-1 border-t border-line pt-2 text-sm">
                {rows.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {c.title ?? "Class"} · {c.reason}{" "}
                      <span className="text-xs text-ink/60">({stamp(c.sentAt)})</span>
                    </span>
                    <button
                      type="button"
                      className="text-navy underline"
                      onClick={() =>
                        act.run(
                          `${B}/sessions/${c.sessionId}/cancel/remind`,
                          "POST",
                          undefined,
                          "Reminder sent.",
                        )
                      }
                    >
                      Remind learners
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

export default function TrainerLiveOps() {
  const userName = useCurrentUserName();
  const q = useGet<Session[]>("/live-classes/mine");
  const [id, setId] = useState("");
  const [tab, setTab] = useState("room");
  const sorted = useMemo(
    () => [...(q.data ?? [])].sort((a, b) => +new Date(b.scheduledAt) - +new Date(a.scheduledAt)),
    [q.data],
  );
  useEffect(() => {
    if (!id && sorted.length)
      setId(
        (
          sorted.find((s) => s.status === "LIVE") ??
          sorted.find((s) => s.status === "SCHEDULED") ??
          sorted[0]
        ).id,
      );
  }, [sorted, id]);
  const s = sorted.find((x) => x.id === id);
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Live class operations</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Run a live class safely and learn from it: control who joins, ask polls, split into rooms,
        see who took part, and deal with anything that went wrong.
      </p>
      <div className="mt-4">
        <PortalSection title="Class">
          <Loaded q={q}>
            {() =>
              sorted.length === 0 ? (
                <EmptyState
                  title="No live classes"
                  hint="Schedule one from the live classes page."
                />
              ) : (
                <div className="space-y-4">
                  <div className="max-w-xl">
                    <Pick
                      label="Live class"
                      value={id}
                      onChange={setId}
                      options={sorted.map((x) => ({
                        id: x.id,
                        label: `${x.title} · ${x.course.title} · ${new Date(x.scheduledAt).toLocaleDateString()} (${x.status.toLowerCase()})`,
                      }))}
                      none="Choose…"
                    />
                  </div>
                  {s && (
                    <>
                      <Tabs
                        tabs={TABS}
                        value={tab}
                        onChange={setTab}
                        label="Live operations sections"
                      />
                      <TabPanel id={tab}>
                        {tab === "room" && <Room_ key={s.id} s={s} />}
                        {tab === "polls" && <Polls key={s.id} s={s} />}
                        {tab === "breakouts" && <Breakouts key={s.id} s={s} />}
                        {tab === "took" && <Took key={s.id} s={s} />}
                        {tab === "after" && <After key={s.id} s={s} courseId={s.courseId} />}
                      </TabPanel>
                    </>
                  )}
                </div>
              )
            }
          </Loaded>
        </PortalSection>
      </div>
      <RelatedTools area="trainerLiveOps" />
    </PortalShell>
  );
}
