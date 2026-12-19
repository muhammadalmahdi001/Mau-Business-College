// A57 — the learner's live-class companion: pick a class, check you can join (audio only, low bandwidth, passcode), set how the room should look and sound
// for you, vote in polls, read the chat and shared files, find your breakout room, search the transcript, download a recording where allowed, rate the class and report a problem.
// Real routes (under /registry-live43): POST /sessions/:id/join, GET /sessions/:id/audio-options|screen-share|access-config|chat|breakouts|breakouts/my-link|polls|files|transcript|transcript/search|recording-access|add-to-calendar|feedback/mine,
// POST /sessions/:id/chat|bandwidth|feedback|incidents|recording-download, GET|PUT /access/preferences, POST /calendar/feed, POST /polls/:id/vote, GET /polls/:id/results, GET /session-files/:id,
// GET /low-bandwidth/guidance, GET /feedback/form, GET /incident-categories, GET /incidents/mine. Sessions come from GET /live-classes/course/:courseId and courses from GET /me/courses.
// Replaces generated forms for LIVE009–LIVE038 (join, audio, screen share, chat, breakouts, polls, files, recording rules, calendar, access options, captions, transcript, low bandwidth, feedback, incidents).
import { useCallback, useEffect, useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  Check,
  Field,
  Figure,
  FigureRow,
  Meter,
  Scale,
  StatusPill,
  SubHead,
  pct,
  plural,
  stamp,
  useCall,
  useMyCourseOptions,
} from "../../components/portal/ui56";
import { Pick, type Opt } from "../../components/portal/ui52";
import {
  Banner,
  Cols,
  Empty,
  Hint,
  KeyValue,
  NumberField,
  PageHeader,
  Segmented,
  Toggle,
  ToneBadge,
  asArr,
  bool,
  clip,
  first,
  inDays,
  label,
  num,
  rec,
  str,
  useNow,
  usePersisted,
  usePolling,
  type Rec,
} from "../../components/portal/ui57";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-live43";
type Session = {
  id: string;
  title: string;
  scheduledAt?: string;
  durationMin?: number;
  status?: string;
  recordingUrl?: string | null;
  provider?: string;
  attendeeCount?: number;
};
type Pref = {
  captions: boolean;
  highContrast: boolean;
  largeText: boolean;
  reducedMotion: boolean;
  audioOnly: boolean;
  slidesOnly: boolean;
  maxVideoKbps: number;
};
type Poll = { id: string; question: string; kind: string; status: string; options: string[] };
type PollResult = {
  id: string;
  total: number;
  status: string;
  mine: number | null;
  results: {
    option?: string;
    index?: number;
    votes?: number;
    percent?: number;
    correct?: boolean;
  }[];
};
type Msg = {
  id: string;
  body: string;
  at?: string;
  createdAt?: string;
  userName?: string;
  name?: string;
  role?: string;
  mine?: boolean;
};

const TABS = [
  { id: "join", label: "Join" },
  { id: "access", label: "My access settings" },
  { id: "polls", label: "Polls" },
  { id: "room", label: "Chat, files, breakouts" },
  { id: "record", label: "Recording and transcript" },
  { id: "after", label: "Feedback and problems" },
];
const DEFAULT_PREF: Pref = {
  captions: false,
  highContrast: false,
  largeText: false,
  reducedMotion: false,
  audioOnly: false,
  slidesOnly: false,
  maxVideoKbps: 0,
};
const STATE_TONE: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  LIVE: "ok",
  SCHEDULED: "warn",
  ENDED: "neutral",
  CANCELLED: "danger",
};
const when = (s?: string) => (s ? stamp(s) : "—");
const startsIn = (s: Session, now: number) => {
  if (!s.scheduledAt) return "";
  const mins = Math.round((new Date(s.scheduledAt).getTime() - now) / 60000);
  if (s.status === "LIVE") return "Happening now";
  if (mins > 0 && mins < 90) return `Starts in ${mins} min`;
  const d = inDays(s.scheduledAt, now);
  return d !== null && d > 0 && d < 8 ? `In ${plural(d, "day")}` : "";
};

/* ---------- class picker ---------- */
function ClassPicker({
  session,
  onPick,
  courseId,
  onCourse,
}: {
  session: Session | null;
  onPick: (s: Session | null) => void;
  courseId: string;
  onCourse: (id: string) => void;
}) {
  const courses = useMyCourseOptions();
  const list = useGet<Session[]>(courseId ? `/live-classes/course/${courseId}` : null);
  const now = useNow(60000);
  useEffect(() => {
    if (!courseId && courses.options.length) onCourse(courses.options[0].id);
  }, [courses.options, courseId, onCourse]);
  const sessions = useMemo(() => {
    const rows = list.data ?? [];
    const live = rows.filter((r) => r.status === "LIVE");
    const next = rows
      .filter((r) => r.status === "SCHEDULED")
      .sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)));
    const past = rows.filter((r) => r.status !== "LIVE" && r.status !== "SCHEDULED");
    return [...live, ...next, ...past];
  }, [list.data]);
  useEffect(() => {
    if (!session && sessions.length) onPick(sessions[0]);
  }, [sessions, session, onPick]);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Pick
          label="Course"
          value={courseId}
          onChange={(v) => {
            onCourse(v);
            onPick(null);
          }}
          options={courses.options}
          none="Choose a course…"
        />
        <Pick
          label="Live class"
          value={session?.id ?? ""}
          onChange={(v) => onPick(sessions.find((s) => s.id === v) ?? null)}
          options={sessions.map((s) => ({
            id: s.id,
            label: `${s.title} · ${when(s.scheduledAt)}${s.status === "LIVE" ? " · live now" : ""}`,
          }))}
          none={
            list.busy
              ? "Loading classes…"
              : sessions.length
                ? "Choose a class…"
                : "No live classes yet"
          }
        />
      </div>
      {session && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <ToneBadge
            text={session.status ?? ""}
            tone={STATE_TONE[session.status ?? ""] ?? "neutral"}
          />
          <span className="text-ink/70">{when(session.scheduledAt)}</span>
          {session.durationMin ? (
            <span className="text-ink/60">· {session.durationMin} min</span>
          ) : null}
          {startsIn(session, now) && (
            <span className="font-medium text-navy">{startsIn(session, now)}</span>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- join ---------- */
function JoinTab({ session }: { session: Session }) {
  const join = useCall<Rec>();
  const adapt = useCall<Rec>();
  const feed = useCall<Rec>();
  const [audioOnly, setAudioOnly] = useState(false);
  const [passcode, setPasscode] = useState("");
  const guide = useGet<Rec>(`${B}/low-bandwidth/guidance`);
  const audio = useGet<Rec>(`${B}/sessions/${session.id}/audio-options`);
  const share = useGet<Rec>(`${B}/sessions/${session.id}/screen-share`);
  const add = useGet<Rec>(`${B}/sessions/${session.id}/add-to-calendar`);
  const [speed, setSpeed] = useState<{ kbps: number; rtt: number } | null>(null);
  const [testing, setTesting] = useState(false);
  const [testErr, setTestErr] = useState("");

  async function go() {
    const out = await join.call(`${B}/sessions/${session.id}/join`, "POST", {
      audioOnly,
      passcode: passcode.trim() || undefined,
    });
    const url = first(out?.url, out?.joinUrl, rec(out?.join).url);
    if (out && bool(out.allowed) !== false && url)
      window.open(url, "_blank", "noopener,noreferrer");
  }

  // A rough measure from this browser: time to fetch the public settings file, and its size. Good enough to choose audio only or lower video.
  async function measure() {
    setTesting(true);
    setTestErr("");
    try {
      const t0 = performance.now();
      const res = await fetch(`/manifest.json?nocache=${Date.now()}`, { cache: "no-store" });
      const buf = await res.arrayBuffer();
      const t1 = performance.now();
      const rtt = Math.max(1, Math.round(t1 - t0));
      const kbps = Math.max(1, Math.round((buf.byteLength * 8) / 1000 / ((t1 - t0) / 1000)));
      setSpeed({ kbps, rtt });
      await adapt.call(`${B}/sessions/${session.id}/bandwidth`, "POST", {
        downKbps: kbps,
        rttMs: rtt,
      });
    } catch {
      setTestErr("The check could not run. You can still choose audio only below.");
    } finally {
      setTesting(false);
    }
  }
  const verdict = adapt.data;
  const d = join.data;
  const denied = d && d.allowed === false;
  const tips = asArr<string | Rec>(guide.data, "tips", "guidance", "items");
  const links = rec(add.data);
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Join this class">
          <div className="space-y-3">
            <Check
              label="Audio only (uses much less data)"
              checked={audioOnly}
              onChange={setAudioOnly}
              hint="You will hear the class and can use chat and polls without video."
            />
            <Field
              label="Passcode"
              value={passcode}
              onChange={setPasscode}
              max={30}
              hint="Only if your trainer gave you one."
            />
            <button
              type="button"
              className="btn-primary disabled:opacity-50"
              disabled={join.busy || session.status === "CANCELLED"}
              onClick={go}
            >
              {join.busy
                ? "Joining…"
                : session.status === "LIVE"
                  ? "Join now"
                  : "Open the meeting link"}
            </button>
            {session.status === "CANCELLED" && (
              <p className="text-sm text-red-700">This class was cancelled.</p>
            )}
            {denied && (
              <Banner
                tone="warn"
                title={
                  bool(d.wait) ? "Please wait for the host to let you in" : "You cannot join yet"
                }
              >
                {str(d.reason, "The host has not opened the room.")}
              </Banner>
            )}
            {join.err && (
              <p role="alert" className="text-sm text-red-700">
                {join.err}
              </p>
            )}
            {d && !denied && first(d.url, d.joinUrl, rec(d.join).url) && (
              <p role="status" className="text-sm text-green-800">
                Your meeting opened in a new tab.{" "}
                <a
                  className="underline"
                  href={first(d.url, d.joinUrl, rec(d.join).url)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open it again
                </a>
              </p>
            )}
          </div>
        </Card>
        <Card title="Can your connection manage video?">
          <p className="text-sm text-ink/70">
            This takes a few seconds. We measure how fast a small file loads, then tell the class
            what quality suits you.
          </p>
          <button
            type="button"
            className="btn-secondary mt-2 disabled:opacity-50"
            disabled={testing}
            onClick={measure}
          >
            {testing ? "Checking…" : "Check my connection"}
          </button>
          {testErr && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {testErr}
            </p>
          )}
          {speed && (
            <div className="mt-3 space-y-2">
              <FigureRow>
                <Figure
                  label="Speed"
                  value={`${speed.kbps} kbps`}
                  hint="Approximate"
                  tone={speed.kbps < 400 ? "danger" : speed.kbps < 1200 ? "warn" : "ok"}
                />
                <Figure
                  label="Delay"
                  value={`${speed.rtt} ms`}
                  tone={speed.rtt > 600 ? "warn" : "ok"}
                />
              </FigureRow>
              {verdict && (
                <Banner
                  tone={/audio|slides/i.test(JSON.stringify(verdict)) ? "warn" : "ok"}
                  title="What we suggest"
                >
                  {str(
                    verdict.advice,
                    str(verdict.message, str(verdict.mode, "Video should be fine.")),
                  )}
                  {num(verdict.maxVideoKbps) > 0 && (
                    <span> Video is limited to {num(verdict.maxVideoKbps)} kbps for you.</span>
                  )}
                </Banner>
              )}
            </div>
          )}
          {tips.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink/80">
              {tips.slice(0, 6).map((t, i) => (
                <li key={i}>
                  {typeof t === "string" ? t : str(rec(t).tip, str(rec(t).text, str(rec(t).title)))}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </Cols>
      <Cols>
        <Card title="Phone dial-in and screen sharing">
          <Loaded q={audio} empty={<Hint>Dial-in numbers are not set for this class.</Hint>}>
            {(a) => {
              const o = rec(a);
              const nums = asArr<Rec | string>(o, "numbers", "dialIn", "dialins");
              return (
                <div className="space-y-2 text-sm">
                  {nums.length === 0 && (
                    <Hint>No phone number is listed. Use the meeting link.</Hint>
                  )}
                  {nums.map((n, i) => (
                    <p key={i}>
                      {typeof n === "string"
                        ? n
                        : `${str(rec(n).country, str(rec(n).label))} ${str(rec(n).number, str(rec(n).phone))}`}
                    </p>
                  ))}
                  {first(o.meetingId, o.pin) && (
                    <KeyValue
                      items={[
                        { k: "Meeting ID", v: first(o.meetingId) },
                        { k: "PIN", v: first(o.pin) },
                      ].filter((x) => x.v)}
                    />
                  )}
                </div>
              );
            }}
          </Loaded>
          <Loaded q={share}>
            {(s) => (
              <p className="mt-3 text-sm">
                Screen sharing:{" "}
                <strong>
                  {bool(rec(s).allowed) || bool(rec(s).mayShare)
                    ? "you may share your screen"
                    : "ask the host to let you share"}
                </strong>
              </p>
            )}
          </Loaded>
        </Card>
        <Card title="Add to your calendar">
          <Loaded q={add}>
            {() =>
              Object.keys(links).length === 0 ? (
                <Hint>No calendar links for this class.</Hint>
              ) : (
                <ul className="space-y-1 text-sm">
                  {Object.entries(links)
                    .filter(([, v]) => typeof v === "string" && /^https?:/.test(v as string))
                    .map(([k, v]) => (
                      <li key={k}>
                        <a
                          className="text-navy underline"
                          href={v as string}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {k === "ics" ? "Download calendar file (.ics)" : `Add to ${label(k)}`}
                        </a>
                      </li>
                    ))}
                </ul>
              )
            }
          </Loaded>
          <div className="mt-3 border-t border-line pt-3">
            <p className="text-sm font-medium">All my live classes in one calendar</p>
            <Hint>
              Subscribe once in Google, Outlook or Apple Calendar and new classes appear by
              themselves. Keep the link private.
            </Hint>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-secondary"
                disabled={feed.busy}
                onClick={() => feed.call(`${B}/calendar/feed`, "POST", {})}
              >
                Show my subscription link
              </button>
              {feed.data && (
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  disabled={feed.busy}
                  onClick={() => feed.call(`${B}/calendar/feed`, "POST", { rotate: true })}
                >
                  Make a new link (the old one stops working)
                </button>
              )}
            </div>
            {feed.err && (
              <p role="alert" className="mt-1 text-sm text-red-700">
                {feed.err}
              </p>
            )}
            {feed.data && (
              <div className="mt-2">
                <label htmlFor="feedurl" className="sr-only">
                  Calendar subscription link
                </label>
                <input
                  id="feedurl"
                  readOnly
                  className="input w-full text-xs"
                  value={first(feed.data.url, feed.data.link, feed.data.feedUrl)}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </div>
            )}
          </div>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- my access settings ---------- */
function AccessTab({ session }: { session: Session }) {
  const q = useGet<Pref>(`${B}/access/preferences`);
  const cfg = useGet<Rec>(`${B}/sessions/${session.id}/access-config`);
  const [p, setP] = useState<Pref>(DEFAULT_PREF);
  const [kbps, setKbps] = useState("0");
  const act = useAction(() => cfg.reload());
  useEffect(() => {
    if (q.data) {
      setP({ ...DEFAULT_PREF, ...q.data });
      setKbps(String(q.data.maxVideoKbps ?? 0));
    }
  }, [q.data]);
  const set = (k: keyof Pref) => (v: boolean) => setP((x) => ({ ...x, [k]: v }));
  const kb = Number(kbps);
  const bad = Number.isNaN(kb) || kb < 0 || kb > 8000;
  const shortcuts = asArr<Rec | string>(cfg.data, "shortcuts");
  return (
    <Cols>
      <Card title="How I want live classes to work for me">
        <Loaded q={q}>
          {() => (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void act.run(
                  `${B}/access/preferences`,
                  "PUT",
                  { ...p, maxVideoKbps: kb },
                  "Your settings are saved. They apply to every live class.",
                );
              }}
            >
              <Toggle
                label="Captions on"
                on={p.captions}
                onChange={set("captions")}
                hint="Live captions where the class provides them."
              />
              <Toggle label="High contrast" on={p.highContrast} onChange={set("highContrast")} />
              <Toggle label="Larger text" on={p.largeText} onChange={set("largeText")} />
              <Toggle
                label="Reduce motion"
                on={p.reducedMotion}
                onChange={set("reducedMotion")}
                hint="Stops animated transitions in the class room."
              />
              <Toggle
                label="Audio only"
                on={p.audioOnly}
                onChange={set("audioOnly")}
                hint="Join without video by default."
              />
              <Toggle
                label="Slides only"
                on={p.slidesOnly}
                onChange={set("slidesOnly")}
                hint="Receive shared slides without the speaker video."
              />
              <NumberField
                label="Highest video quality"
                value={kbps}
                onChange={setKbps}
                min={0}
                max={8000}
                suffix="kbps"
                hint="0 lets the system choose. Lower it if your data is limited."
              />
              {bad && (
                <p role="alert" className="text-sm text-red-700">
                  Use a number from 0 to 8000.
                </p>
              )}
              <button className="btn-primary disabled:opacity-50" disabled={act.busy || bad}>
                Save my settings
              </button>
              <Notice msg={act.msg} err={act.err} />
            </form>
          )}
        </Loaded>
      </Card>
      <Card title="What this class will do for you">
        <Loaded q={cfg}>
          {(c) => {
            const o = rec(c);
            const pr = rec(o.preferences);
            const rows: { k: string; v: string }[] = [
              { k: "Captions", v: bool(pr.captions) || bool(o.captions) ? "On" : "Off" },
              {
                k: "Video",
                v: bool(o.audioOnly)
                  ? "Audio only"
                  : bool(o.slidesOnly)
                    ? "Slides only"
                    : num(o.maxVideoKbps)
                      ? `Up to ${num(o.maxVideoKbps)} kbps`
                      : "Automatic",
              },
              {
                k: "Contrast and text",
                v:
                  [bool(pr.highContrast) && "High contrast", bool(pr.largeText) && "Large text"]
                    .filter(Boolean)
                    .join(", ") || "Standard",
              },
              { k: "Motion", v: bool(pr.reducedMotion) ? "Reduced" : "Normal" },
            ];
            return (
              <div className="space-y-3">
                <KeyValue items={rows.map((r) => ({ k: r.k, v: r.v }))} />
                {shortcuts.length > 0 && (
                  <div>
                    <p className="text-sm font-medium">Keyboard shortcuts</p>
                    <ul className="mt-1 space-y-0.5 text-sm">
                      {shortcuts.map((s, i) => (
                        <li key={i}>
                          {typeof s === "string" ? (
                            s
                          ) : (
                            <>
                              <kbd className="border border-line bg-cream px-1 text-xs">
                                {str(rec(s).key)}
                              </kbd>{" "}
                              {str(rec(s).action, str(rec(s).label))}
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          }}
        </Loaded>
      </Card>
    </Cols>
  );
}

/* ---------- polls ---------- */
function PollCard({ poll, onVoted }: { poll: Poll; onVoted: () => void }) {
  const res = useCall<PollResult>();
  const vote = useAction(() => {
    onVoted();
    void res.call(`${B}/polls/${poll.id}/results`);
  });
  const [choice, setChoice] = useState<number | null>(null);
  useEffect(() => {
    void res.call(`${B}/polls/${poll.id}/results`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poll.id, poll.status]);
  const r = res.data;
  const mine = r?.mine ?? null;
  const open = poll.status === "open";
  const show = r && (poll.status === "closed" || mine !== null);
  return (
    <li className="border border-line bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium">{poll.question}</p>
        <span className="flex items-center gap-2">
          <ToneBadge text={poll.kind === "quiz" ? "Quick quiz" : "Poll"} tone="neutral" />
          <StatusPill status={poll.status} />
        </span>
      </div>
      {open && mine === null && (
        <form
          className="mt-2 space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (choice !== null)
              void vote.run(
                `${B}/polls/${poll.id}/vote`,
                "POST",
                { optionIndex: choice },
                "Your answer is in.",
              );
          }}
        >
          <fieldset>
            <legend className="sr-only">{poll.question}</legend>
            {poll.options.map((o, i) => (
              <label
                key={i}
                className={`mb-1.5 flex cursor-pointer items-center gap-2 border p-2 text-sm ${choice === i ? "border-navy bg-navy/5" : "border-line"}`}
              >
                <input
                  type="radio"
                  name={`poll-${poll.id}`}
                  checked={choice === i}
                  onChange={() => setChoice(i)}
                />
                {o}
              </label>
            ))}
          </fieldset>
          <button
            className="btn-primary disabled:opacity-50"
            disabled={vote.busy || choice === null}
          >
            Send my answer
          </button>
          <Notice msg={vote.msg} err={vote.err} />
        </form>
      )}
      {open && mine !== null && (
        <p className="mt-2 text-sm text-green-800">
          You answered: {poll.options[mine]}. Results show when the host closes the poll.
        </p>
      )}
      {!open && poll.status !== "closed" && (
        <p className="mt-2 text-sm text-ink/60">The host has not opened this yet.</p>
      )}
      {show && r && (
        <ul className="mt-2 space-y-1.5">
          {(r.results ?? []).map((x, i) => {
            const label2 = x.option ?? poll.options[x.index ?? i] ?? `Option ${i + 1}`;
            const v = x.votes ?? 0;
            const p = x.percent ?? pct(v, r.total);
            return (
              <li key={i} className="text-sm">
                <div className="flex justify-between gap-2">
                  <span>
                    {label2}
                    {mine === (x.index ?? i) && (
                      <span className="ml-1 text-xs text-navy">(you)</span>
                    )}
                    {x.correct && <span className="ml-1 text-xs text-green-800">✓ correct</span>}
                  </span>
                  <span className="tabular-nums text-ink/70">
                    {p}% · {v}
                  </span>
                </div>
                <Meter value={p} label={`${label2}: ${p}%`} tone={x.correct ? "ok" : "neutral"} />
              </li>
            );
          })}
          <li className="text-xs text-ink/60">{plural(r.total, "answer")} in total</li>
        </ul>
      )}
    </li>
  );
}

function PollsTab({ session }: { session: Session }) {
  const q = useGet<Poll[]>(`${B}/sessions/${session.id}/polls`);
  usePolling(q.reload, 12000, session.status === "LIVE");
  const polls = q.data ?? [];
  const live = polls.filter((p) => p.status === "open");
  return (
    <div className="space-y-3">
      {session.status === "LIVE" && (
        <Hint>This page checks for new polls every few seconds while the class is live.</Hint>
      )}
      {live.length > 0 && (
        <Banner tone="warn" title={`${plural(live.length, "poll")} waiting for your answer`} />
      )}
      <Loaded q={q} empty={<Empty>No polls in this class.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No polls in this class yet. When your trainer opens one it appears here.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((p) => (
                <PollCard key={p.id} poll={p} onVoted={q.reload} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- chat, files, breakouts ---------- */
function ChatPanel({ session }: { session: Session }) {
  const q = useGet<Msg[] | { messages: Msg[] }>(`${B}/sessions/${session.id}/chat`);
  usePolling(q.reload, 8000, session.status === "LIVE");
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const post = useAction(() => {
    setText("");
    setReplyTo(null);
    q.reload();
  });
  const msgs = asArr<Msg>(q.data, "messages", "items");
  return (
    <Card title="Class chat">
      <Loaded q={q}>
        {() => (
          <div className="space-y-2">
            <ul
              className="max-h-72 space-y-2 overflow-y-auto border border-line bg-paper p-2 text-sm"
              aria-live="polite"
            >
              {msgs.length === 0 && <li className="text-ink/60">No messages yet.</li>}
              {msgs.map((m) => (
                <li key={m.id} className="bg-white p-2">
                  <p className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-ink/60">
                    <span className="font-medium text-ink">
                      {m.userName ?? m.name ?? "Someone"}
                      {m.role === "TRAINER" ? " (trainer)" : ""}
                    </span>
                    <span>{stamp(m.at ?? m.createdAt)}</span>
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words">{m.body}</p>
                  <button
                    type="button"
                    className="mt-0.5 text-xs text-navy underline"
                    onClick={() => setReplyTo(m)}
                  >
                    Reply
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim())
                  void post.run(
                    `${B}/sessions/${session.id}/chat`,
                    "POST",
                    { body: text.trim(), replyToId: replyTo?.id },
                    "",
                  );
              }}
            >
              {replyTo && (
                <p className="text-xs text-ink/70">
                  Replying to “{clip(replyTo.body, 60)}”{" "}
                  <button type="button" className="underline" onClick={() => setReplyTo(null)}>
                    cancel
                  </button>
                </p>
              )}
              <Field label="Message" value={text} onChange={setText} max={600} area rows={2} />
              <button
                className="btn-primary disabled:opacity-50"
                disabled={post.busy || !text.trim()}
              >
                Send
              </button>
              <Notice err={post.err} />
            </form>
          </div>
        )}
      </Loaded>
    </Card>
  );
}

function FilesPanel({ session }: { session: Session }) {
  const q = useGet<Rec[]>(`${B}/sessions/${session.id}/files`);
  const open = useCall<Rec>();
  async function view(id: string) {
    const f = await open.call(`${B}/session-files/${id}`);
    const assetId = first(f?.assetId);
    if (first(f?.url) && /^https?:/.test(first(f?.url)))
      return void window.open(first(f?.url), "_blank", "noopener,noreferrer");
    if (assetId) {
      try {
        const u = await apiFetch<{ url: string }>(`/media/${assetId}/url`);
        if (u.url) window.open(u.url, "_blank", "noopener,noreferrer");
      } catch {
        /* the error shows from open.err below */
      }
    }
  }
  return (
    <Card title="Files shared in class">
      <Loaded q={q}>
        {(rows) => {
          const files = asArr<Rec>(rows, "files", "items");
          return files.length === 0 ? (
            <Hint>Nothing has been shared yet.</Hint>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {files.map((f) => (
                <li
                  key={str(f.id)}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {first(f.name, f.title, f.fileName, "File")}
                    </span>
                    <span className="text-xs text-ink/60">
                      {first(f.sharedBy, f.userName)}{" "}
                      {f.createdAt ? `· ${stamp(str(f.createdAt))}` : ""}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={open.busy}
                    onClick={() => view(str(f.id))}
                  >
                    Open
                  </button>
                </li>
              ))}
            </ul>
          );
        }}
      </Loaded>
      {open.err && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {open.err}
        </p>
      )}
    </Card>
  );
}

function BreakoutPanel({ session }: { session: Session }) {
  const q = useGet<Rec>(`${B}/sessions/${session.id}/breakouts`);
  const link = useCall<Rec>();
  const rooms = asArr<Rec>(q.data, "rooms", "items");
  const mine = rooms.find((r) => bool(r.mine) || bool(r.isMine));
  return (
    <Card title="My breakout room">
      <Loaded q={q}>
        {() =>
          rooms.length === 0 ? (
            <Hint>Your trainer has not split the class into rooms.</Hint>
          ) : (
            <div className="space-y-2 text-sm">
              {mine ? (
                <p>
                  You are in <strong>{first(mine.name, mine.title, "your room")}</strong>.
                </p>
              ) : (
                <p className="text-ink/70">
                  Rooms are set up. Ask for your room link when the trainer opens them.
                </p>
              )}
              <button
                type="button"
                className="btn-primary disabled:opacity-50"
                disabled={link.busy}
                onClick={async () => {
                  const r = await link.call(`${B}/sessions/${session.id}/breakouts/my-link`);
                  const url = first(r?.url);
                  if (url) window.open(url, "_blank", "noopener,noreferrer");
                }}
              >
                Go to my room
              </button>
              {link.err && (
                <p role="alert" className="text-red-700">
                  {link.err}
                </p>
              )}
              <ul className="text-xs text-ink/70">
                {rooms.map((r, i) => (
                  <li key={str(r.id, String(i))}>
                    {first(r.name, `Room ${i + 1}`)} ·{" "}
                    {plural(
                      num(r.members, asArr(r.members).length || num(r.count)),
                      "person",
                      "people",
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )
        }
      </Loaded>
    </Card>
  );
}

/* ---------- recording and transcript ---------- */
function RecordTab({ session }: { session: Session }) {
  const acc = useGet<Rec>(`${B}/sessions/${session.id}/recording-access`);
  const exp = useGet<Rec>(`${B}/sessions/${session.id}/recording-expiry`);
  const tr = useGet<Rec>(`${B}/sessions/${session.id}/transcript`);
  const dl = useCall<Rec>();
  const hits = useCall<Rec[]>();
  const [term, setTerm] = useState("");
  const [fmt, setFmt] = useState<"vtt" | "srt" | "txt">("vtt");
  const a = rec(acc.data);
  const e = rec(exp.data);
  const days = inDays(first(e.expiresAt, e.expiryDate) || null);
  async function download() {
    const r = await dl.call(`${B}/sessions/${session.id}/recording-download`, "POST", {});
    const url = first(r?.url, r?.downloadUrl);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }
  const matches = asArr<Rec>(hits.data);
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Recording">
          {session.status !== "ENDED" && !session.recordingUrl ? (
            <Hint>A recording appears here after the class ends, if your trainer records it.</Hint>
          ) : (
            <div className="space-y-3 text-sm">
              {session.recordingUrl ? (
                <a
                  className="btn-primary inline-block"
                  href={session.recordingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Watch the recording
                </a>
              ) : (
                <p className="text-ink/70">No recording is available for this class.</p>
              )}
              <Loaded q={acc}>
                {() => (
                  <KeyValue
                    items={[
                      { k: "Who can download", v: label(first(a.download, a.policy, "—")) },
                      {
                        k: "Download for you",
                        v: bool(a.allowed) || bool(a.canDownload) ? "Allowed" : "Not allowed",
                      },
                      ...(bool(a.watermark)
                        ? [{ k: "Watermark", v: "Your name is added to the file" }]
                        : []),
                    ]}
                  />
                )}
              </Loaded>
              {(bool(a.allowed) || bool(a.canDownload)) && (
                <button
                  type="button"
                  className="btn-secondary disabled:opacity-50"
                  disabled={dl.busy}
                  onClick={download}
                >
                  Download recording
                </button>
              )}
              {dl.err && (
                <p role="alert" className="text-red-700">
                  {dl.err}
                </p>
              )}
              {days !== null && (
                <Banner
                  tone={days <= 7 ? "warn" : "neutral"}
                  title={
                    days < 0
                      ? "This recording has expired"
                      : `Available for ${plural(days, "more day")}`
                  }
                >
                  {days >= 0 && days <= 7 ? "Download or watch what you need soon." : ""}
                </Banner>
              )}
            </div>
          )}
        </Card>
        <Card title="Captions file">
          <p className="text-sm text-ink/70">
            Download the captions to read along or to study from.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Segmented
              name="Captions format"
              value={fmt}
              onChange={setFmt}
              options={[
                { id: "vtt", label: "WebVTT" },
                { id: "srt", label: "SubRip" },
                { id: "txt", label: "Plain text" },
              ]}
            />
            <a
              className="btn-secondary"
              href={`/api${B}/sessions/${session.id}/captions.${fmt}`}
              onClick={(ev) => {
                ev.preventDefault();
                void import("../../components/portal/ui56")
                  .then((m) =>
                    m.downloadFrom(
                      `${B}/sessions/${session.id}/captions.${fmt}`,
                      `captions.${fmt}`,
                    ),
                  )
                  .catch(() => undefined);
              }}
            >
              Download captions
            </a>
          </div>
        </Card>
      </Cols>
      <Card title="Transcript">
        <Loaded q={tr} empty={<Hint>No transcript yet.</Hint>}>
          {(t) => {
            const o = rec(t);
            return (
              <div className="space-y-3">
                <p className="text-sm text-ink/70">
                  {num(o.words).toLocaleString()} words · {num(o.lines)} lines
                </p>
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    if (term.trim().length >= 2)
                      void hits.call(
                        `${B}/sessions/${session.id}/transcript/search?q=${encodeURIComponent(term.trim())}`,
                      );
                  }}
                >
                  <div className="min-w-[14rem] flex-1">
                    <Field
                      label="Find a word or phrase"
                      value={term}
                      onChange={setTerm}
                      max={80}
                      hint="At least 2 letters."
                    />
                  </div>
                  <button
                    className="btn-secondary disabled:opacity-50"
                    disabled={hits.busy || term.trim().length < 2}
                  >
                    Search
                  </button>
                </form>
                {hits.err && (
                  <p role="alert" className="text-sm text-red-700">
                    {hits.err}
                  </p>
                )}
                {hits.data && (
                  <ul className="space-y-1 text-sm">
                    {matches.length === 0 && (
                      <li className="text-ink/60">Nothing found for “{term}”.</li>
                    )}
                    {matches.map((m, i) => (
                      <li key={i} className="flex gap-3 border-b border-line py-1">
                        <span className="w-12 shrink-0 font-mono text-xs text-navy">
                          {str(m.at)}
                        </span>
                        <span>{str(m.text)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <details>
                  <summary className="cursor-pointer text-sm text-navy underline">
                    Read the full transcript
                  </summary>
                  <pre className="mt-2 max-h-96 overflow-y-auto whitespace-pre-wrap bg-paper p-3 text-sm">
                    {str(o.text)}
                  </pre>
                </details>
              </div>
            );
          }}
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- feedback and problems ---------- */
function FeedbackCard({ session }: { session: Session }) {
  const form = useGet<Rec>(`${B}/feedback/form`);
  const given = useGet<{ given: boolean }>(`${B}/sessions/${session.id}/feedback/mine`);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [comment, setComment] = useState("");
  const act = useAction(() => given.reload());
  const qs = asArr<Rec | string>(form.data, "questions").map((x) =>
    typeof x === "string"
      ? { key: x, label: label(x) }
      : { key: first(x.key, x.id), label: first(x.label, x.text, x.question, label(first(x.key))) },
  );
  const done = qs.length > 0 && qs.every((x) => ratings[x.key]);
  return (
    <Card title="How was this class?">
      <Loaded q={given}>
        {(g) =>
          g.given ? (
            <p className="text-sm text-green-800">
              Thank you. You have already given feedback on this class.
            </p>
          ) : session.status === "SCHEDULED" ? (
            <Hint>You can rate the class once it has started.</Hint>
          ) : (
            <Loaded q={form}>
              {() => (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act.run(
                      `${B}/sessions/${session.id}/feedback`,
                      "POST",
                      { ratings, comment: comment.trim() || undefined },
                      "Thank you. Your trainer will see the combined results, not your name.",
                    );
                  }}
                >
                  {qs.map((x) => (
                    <Scale
                      key={x.key}
                      label={x.label}
                      value={ratings[x.key] ?? null}
                      onChange={(v) => setRatings((r) => ({ ...r, [x.key]: v }))}
                      low="Poor"
                      high="Excellent"
                      name={`fb-${x.key}`}
                    />
                  ))}
                  <Field
                    label="Anything to add?"
                    value={comment}
                    onChange={setComment}
                    area
                    rows={3}
                    max={1000}
                  />
                  <button className="btn-primary disabled:opacity-50" disabled={act.busy || !done}>
                    Send feedback
                  </button>
                  {!done && <Hint>Answer every rating to send.</Hint>}
                  <Notice msg={act.msg} err={act.err} />
                </form>
              )}
            </Loaded>
          )
        }
      </Loaded>
    </Card>
  );
}

function ProblemCard({ session }: { session: Session }) {
  const cats = useGet<unknown>(`${B}/incident-categories`);
  const mine = useGet<Rec[]>(`${B}/incidents/mine`);
  const [cat, setCat] = useState("technical");
  const [sev, setSev] = useState("low");
  const [detail, setDetail] = useState("");
  const act = useAction(() => {
    setDetail("");
    mine.reload();
  });
  const opts: Opt[] = useMemo(() => {
    const rows = asArr<string | Rec>(cats.data, "categories", "items");
    return rows.length
      ? rows.map((c) =>
          typeof c === "string"
            ? { id: c, label: label(c) }
            : {
                id: first(c.key, c.id, c.value),
                label: first(c.label, c.name, label(first(c.key))),
              },
        )
      : [
          "technical",
          "abuse",
          "disruption",
          "privacy",
          "safety",
          "academic_integrity",
          "other",
        ].map((c) => ({ id: c, label: label(c) }));
  }, [cats.data]);
  return (
    <Card title="Report a problem with this class">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run(
            `${B}/sessions/${session.id}/incidents`,
            "POST",
            { category: cat, severity: sev, detail: detail.trim() },
            "Reported. The right person has been told.",
          );
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick
            label="What kind of problem?"
            value={cat}
            onChange={setCat}
            options={opts}
            none="Choose…"
          />
          <Pick
            label="How serious?"
            value={sev}
            onChange={setSev}
            options={[
              { id: "low", label: "Low — a nuisance" },
              { id: "medium", label: "Medium" },
              { id: "high", label: "High" },
              { id: "critical", label: "Critical — someone is at risk" },
            ]}
            none="Choose…"
          />
        </div>
        <Field
          label="What happened?"
          value={detail}
          onChange={setDetail}
          area
          rows={3}
          max={3000}
          required
          hint="At least 10 characters. Say what you saw or heard and roughly when."
        />
        {(sev === "critical" || cat === "safety") && (
          <Banner
            tone="danger"
            title="If someone is in immediate danger, contact campus security or the emergency number first."
          />
        )}
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || detail.trim().length < 10}
        >
          Send report
        </button>
        <Notice msg={act.msg} err={act.err} />
      </form>
      <div className="mt-4 border-t border-line pt-3">
        <SubHead title="My reports" />
        <Loaded q={mine}>
          {(rows) => {
            const list = asArr<Rec>(rows, "items", "incidents");
            return list.length === 0 ? (
              <Hint>You have not reported anything.</Hint>
            ) : (
              <ul className="mt-1 divide-y divide-line text-sm">
                {list.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                  >
                    <span>
                      {label(first(r.category))} · {clip(first(r.detail), 70)}
                    </span>
                    <StatusPill status={first(r.status, "open")} />
                  </li>
                ))}
              </ul>
            );
          }}
        </Loaded>
      </div>
    </Card>
  );
}

/* ---------- page ---------- */
export default function StudentLiveCompanion() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a57.live.tab", "join");
  const [courseId, setCourseId] = usePersisted("a57.live.course", "");
  const [session, setSession] = useState<Session | null>(null);
  const onPick = useCallback((s: Session | null) => setSession(s), []);
  const onCourse = useCallback((id: string) => setCourseId(id), [setCourseId]);
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="Live class companion"
        intro="Everything you need before, during and after a live class: joining on a weak connection, access settings, polls, chat, recordings and feedback."
      />
      <div className="mt-4 space-y-4">
        <PortalSection title="Choose a class">
          <ClassPicker session={session} onPick={onPick} courseId={courseId} onCourse={onCourse} />
        </PortalSection>
        {!session ? (
          <EmptyState
            title="Pick a course and a class"
            hint="Your live classes appear here once your trainer schedules them."
          />
        ) : (
          <PortalSection title={session.title}>
            <Tabs tabs={TABS} value={tab} onChange={setTab} label="Live class sections" />
            <TabPanel id={tab}>
              {tab === "join" && <JoinTab key={session.id} session={session} />}
              {tab === "access" && <AccessTab key={session.id} session={session} />}
              {tab === "polls" && <PollsTab key={session.id} session={session} />}
              {tab === "room" && (
                <div className="space-y-4">
                  <ChatPanel key={session.id} session={session} />
                  <Cols>
                    <FilesPanel key={session.id} session={session} />
                    <BreakoutPanel key={session.id} session={session} />
                  </Cols>
                </div>
              )}
              {tab === "record" && <RecordTab key={session.id} session={session} />}
              {tab === "after" && (
                <Cols>
                  <FeedbackCard key={session.id} session={session} />
                  <ProblemCard key={session.id} session={session} />
                </Cols>
              )}
            </TabPanel>
          </PortalSection>
        )}
      </div>
      <RelatedTools area="studentLiveRoom" />
    </PortalShell>
  );
}
