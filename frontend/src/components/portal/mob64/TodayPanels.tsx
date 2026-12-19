// A64 MOB — "Today" and "Messages" for a learner on a phone or browser: one-glance dashboard, agenda and calendar file, course progress, notification inbox, and push alerts.
// Real routes (under /registry-mob43): GET /dashboard, GET /agenda, GET /agenda.ics, GET /progress, GET /notifications, POST /notifications/read,
// GET /push/key, POST /push/subscribe, POST /push/unsubscribe.
import { useEffect, useState } from "react";
import { downloadFrom } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Meter } from "../ui56";
import { Check, StatusPill, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { State } from "../ui60";
import { ResultView, Section, Stat, Stats } from "../ui62";
import { M43 } from "./mob43Routes";
import { listFrom } from "./mobShared";

const dayLabel = (v: string) =>
  v
    ? new Date(v).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })
    : "";
const timeLabel = (v: string) =>
  v ? new Date(v).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "";

export function TodayPanel() {
  const dash = useGet<unknown>(M43.getDashboard);
  const progress = useGet<unknown>(M43.getProgress);
  const d = rec(dash.data);
  const keep = listFrom(d.continueLearning ?? d.continue ?? d.courses);
  const deadlines = listFrom(d.deadlines ?? d.nextDeadlines);
  const live = rec(d.nextLive ?? d.live);
  const overall = num(d.overallPercent ?? rec(d.progress).percent ?? d.progress);
  const unread = num(d.unread ?? d.unreadCount);
  const recognised =
    keep.length + deadlines.length > 0 || !!str(live.title) || unread > 0 || overall > 0;
  const courses = listFrom(progress.data, "courses", "items");
  return (
    <div className="space-y-4">
      <Loaded q={dash}>
        {() => (
          <div className="space-y-4">
            <Stats>
              <Stat label="Overall progress" value={`${Math.round(overall)}%`} />
              <Stat label="Unread messages" value={unread} tone={unread ? "warn" : "ok"} />
              <Stat label="Deadlines coming up" value={deadlines.length} />
              <Stat
                label="Next live class"
                value={
                  str(live.title)
                    ? timeLabel(str(live.startsAt ?? live.scheduledAt ?? live.at)) || "Booked"
                    : "None"
                }
              />
            </Stats>
            {keep.length > 0 && (
              <Panel title="Carry on learning">
                <ul className="space-y-2">
                  {keep.map((k, i) => (
                    <li key={i} className="rounded border border-line bg-white p-3 text-sm">
                      <p className="font-medium">{str(k.courseTitle ?? k.title, "Course")}</p>
                      {str(k.nextLesson ?? k.lessonTitle) && (
                        <p className="text-xs text-ink/60">
                          Next: {str(k.nextLesson ?? k.lessonTitle)}
                        </p>
                      )}
                      {num(k.percent ?? k.progress) > 0 && (
                        <Meter
                          value={num(k.percent ?? k.progress)}
                          max={100}
                          label={`${Math.round(num(k.percent ?? k.progress))}% done`}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {deadlines.length > 0 && (
              <Panel title="Hand-ins due soon">
                <ul className="space-y-1 text-sm">
                  {deadlines.map((x, i) => (
                    <li key={i} className="flex justify-between gap-3 border-b border-line py-1">
                      <span>{str(x.title)}</span>
                      <span className="text-ink/70">{stamp(str(x.dueAt))}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {str(live.title) && (
              <State tone="ok">
                Live class: <strong>{str(live.title)}</strong>{" "}
                {str(live.startsAt ?? live.scheduledAt) &&
                  `at ${stamp(str(live.startsAt ?? live.scheduledAt))}`}
              </State>
            )}
            {!recognised && <ResultView data={dash.data} caption="Your dashboard" />}
          </div>
        )}
      </Loaded>
      <Section title="Course by course">
        <Loaded q={progress}>
          {() =>
            courses.length === 0 ? (
              <Empty>No course progress to show yet.</Empty>
            ) : (
              <ul className="space-y-3">
                {courses.map((c, i) => {
                  const p = num(c.percent ?? c.progressPercent);
                  return (
                    <li key={i} className="rounded border border-line bg-white p-3 text-sm">
                      <p className="font-medium">{str(c.title ?? c.courseTitle, "Course")}</p>
                      <Meter value={p} max={100} label={`${Math.round(p)}% of lessons done`} />
                      {(c.lessonsDone !== undefined || c.done !== undefined) && (
                        <p className="mt-1 text-xs text-ink/60">
                          {num(c.lessonsDone ?? c.done)} of {num(c.lessonsTotal ?? c.total)} lessons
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
    </div>
  );
}

type Span = "7" | "14" | "30";

export function AgendaPanel() {
  const [days, setDays] = useState<Span>("14");
  const q = useGet<unknown>(`${M43.getAgenda}?days=${days}`, [days]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const groups = asArr<Rec>(rec(q.data).days ?? q.data);
  const total = groups.reduce((s, g) => s + asArr<Rec>(g.items).length, 0);
  return (
    <div className="space-y-4">
      <Banner>
        Live classes, quizzes and hand-in deadlines in date order. Download the calendar file to see
        them in your phone’s own calendar app.
      </Banner>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Segmented<Span>
          name="agenda-span"
          value={days}
          onChange={setDays}
          options={[
            { id: "7", label: "A week" },
            { id: "14", label: "Two weeks" },
            { id: "30", label: "A month" },
          ]}
        />
        <Go
          busy={busy}
          onClick={async () => {
            setBusy(true);
            setErr("");
            try {
              await downloadFrom(`${M43.getAgendaIcs}?days=90`, "my-mau-calendar.ics");
            } catch (e) {
              setErr((e as Error).message || "The calendar file could not be made.");
            } finally {
              setBusy(false);
            }
          }}
        >
          Download calendar file
        </Go>
      </div>
      {err && <State tone="danger">{err}</State>}
      <Loaded q={q}>
        {() =>
          total === 0 ? (
            <Empty>Nothing is booked in the next {days} days.</Empty>
          ) : (
            <div className="space-y-3">
              {groups.map((g, i) => {
                const items = asArr<Rec>(g.items);
                if (items.length === 0) return null;
                return (
                  <section
                    key={i}
                    aria-label={dayLabel(str(g.day ?? g.date))}
                    className="rounded border border-line bg-white p-3"
                  >
                    <h3 className="text-sm font-medium">
                      {dayLabel(str(g.day ?? g.date)) || "Day"}
                    </h3>
                    <ul className="mt-2 space-y-1 text-sm">
                      {items.map((it, j) => (
                        <li key={j} className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <span className="mr-2 rounded bg-sand px-1.5 py-0.5 text-xs">
                              {str(it.kind) === "live"
                                ? "Live class"
                                : str(it.kind) === "deadline"
                                  ? "Due"
                                  : "Quiz"}
                            </span>
                            {str(it.title)}
                          </span>
                          <span className="text-xs text-ink/60">
                            {timeLabel(str(it.at))}
                            {num(it.minutes) > 0 && ` · ${num(it.minutes)} min`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- messages and push alerts ---------- */

export function InboxPanel() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const q = useGet<unknown>(M43.getNotifications);
  const act = useAction(q.reload);
  const rows = listFrom(q.data, "items", "notifications");
  const shown = unreadOnly ? rows.filter((r) => !bool(r.read ?? r.isRead)) : rows;
  const unread = rows.filter((r) => !bool(r.read ?? r.isRead));
  return (
    <div className="space-y-4">
      <Tally
        items={[
          { k: "Messages", v: rows.length },
          { k: "Unread", v: unread.length, tone: unread.length ? "warn" : "ok" },
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Check label="Only show unread" checked={unreadOnly} onChange={setUnreadOnly} />
        <Go
          quiet
          busy={act.busy}
          disabled={unread.length === 0}
          onClick={() =>
            void act.run(M43.postNotificationsRead, "POST", { ids: "all" }, "All marked as read.")
          }
        >
          Mark everything as read
        </Go>
      </div>
      {act.err && <State tone="danger">{act.err}</State>}
      <Loaded q={q}>
        {() =>
          shown.length === 0 ? (
            <Empty>{unreadOnly ? "No unread messages." : "No messages yet."}</Empty>
          ) : (
            <ul className="space-y-2">
              {shown.map((n) => {
                const read = bool(n.read ?? n.isRead);
                const id = str(n.id);
                return (
                  <li
                    key={id}
                    className={`rounded border p-3 text-sm ${read ? "border-line bg-white" : "border-navy/40 bg-sand/60"}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className={read ? "" : "font-medium"}>{str(n.title, "Message")}</p>
                      <span className="text-xs text-ink/60">{stamp(str(n.createdAt))}</span>
                    </div>
                    {str(n.body ?? n.message) && (
                      <p className="mt-1 text-ink/80">{str(n.body ?? n.message)}</p>
                    )}
                    {!read && (
                      <button
                        type="button"
                        className="mt-1 min-h-[44px] text-sm underline"
                        disabled={act.busy}
                        onClick={() =>
                          void act.run(M43.postNotificationsRead, "POST", { ids: [id] })
                        }
                      >
                        Mark as read
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function urlBase64ToBytes(b64: string): Uint8Array {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function PushPanel() {
  const supported =
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  const key = useGet<unknown>(supported ? M43.getPushKey : null);
  const act = useAction();
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [permission, setPermission] = useState(supported ? Notification.permission : "denied");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker
      .getRegistration()
      .then((r) => r?.pushManager.getSubscription())
      .then((s) => setSubscribed(!!s))
      .catch(() => setSubscribed(false));
  }, [supported]);

  const publicKey = str(rec(key.data).publicKey ?? rec(key.data).key);

  async function turnOn() {
    setBusy(true);
    setErr("");
    setOk("");
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted")
        throw new Error(
          "Alerts are blocked in this browser. Allow notifications for this site in the browser settings, then try again.",
        );
      if (!publicKey)
        throw new Error("The server has no push key set up yet, so alerts cannot be switched on.");
      const reg = await navigator.serviceWorker.register(M43.getPwaSwJs, { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToBytes(publicKey) as BufferSource,
      });
      const json = sub.toJSON();
      const keys = rec(json.keys);
      const done = await act.run(
        M43.postPushSubscribe,
        "POST",
        { endpoint: str(json.endpoint), keys: { p256dh: str(keys.p256dh), auth: str(keys.auth) } },
        "Alerts are on for this browser.",
      );
      if (!done) throw new Error("The server did not accept this browser.");
      setSubscribed(true);
      setOk("Alerts are on for this browser.");
    } catch (e) {
      setErr((e as Error).message || "Alerts could not be switched on.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setErr("");
    setOk("");
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await act.run(M43.postPushUnsubscribe, "POST", { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setSubscribed(false);
      setOk("Alerts are off for this browser.");
    } catch (e) {
      setErr((e as Error).message || "Alerts could not be switched off.");
    } finally {
      setBusy(false);
    }
  }

  if (!supported)
    return (
      <State tone="warn">
        This browser cannot receive push alerts. On an iPhone, add MAU Business College to your home screen first,
        then open it from there.
      </State>
    );

  return (
    <div className="space-y-4">
      <Banner>
        Push alerts show on your phone or computer even when MAU Business College is closed: a live class
        starting, a deadline, a marked assignment. You can switch them off whenever you like. Each
        browser or device is switched on separately.
      </Banner>
      <Panel title="Alerts on this browser">
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill status={subscribed ? "active" : subscribed === null ? "checking" : "off"} />
          <span className="text-sm">
            Permission:{" "}
            {permission === "granted"
              ? "allowed"
              : permission === "denied"
                ? "blocked"
                : "not asked yet"}
          </span>
        </div>
        {key.err && <State tone="warn">{key.err}</State>}
        <div className="flex flex-wrap gap-2">
          {subscribed ? (
            <Go quiet busy={busy} onClick={() => void turnOff()}>
              Switch alerts off
            </Go>
          ) : (
            <Go
              busy={busy}
              disabled={key.busy || permission === "denied"}
              onClick={() => void turnOn()}
            >
              Switch alerts on
            </Go>
          )}
        </div>
        {permission === "denied" && (
          <p className="text-xs text-ink/60">
            Alerts are blocked in your browser settings. Allow notifications for this site, then
            reload the page.
          </p>
        )}
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
        {ok && (
          <p role="status" className="text-sm text-green-800">
            {ok}
          </p>
        )}
      </Panel>
    </div>
  );
}
