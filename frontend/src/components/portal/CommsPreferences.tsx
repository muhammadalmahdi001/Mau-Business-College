// A58 COM — "how the college contacts me": consent by channel and kind of message, quiet hours, muted kinds, messages sent to me, whether my e-mail and phone can be reached,
// push devices and the exams I will be reminded about. One component for the student, trainer and admin portals.
// Real routes (under /registry-com): GET|POST /consent, GET|PUT|DELETE /quiet-hours, GET /held, PUT /muted-categories, GET /deliveries/mine, GET /deliveries/:id,
// GET /address-health, GET /push/status|/push/devices, POST /push/unsubscribe, GET /exams/upcoming.
// Replaces generated forms for COM004, COM012, COM023, COM029, COM031 and COM035.
import { useEffect, useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when } from "./ui51";
import { Card, Figure, FigureRow, SubHead, TwoStep, plural, useCall } from "./ui56";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Hint,
  KeyValue,
  NumberField,
  Toggle,
  ToneBadge,
  asArr,
  bool,
  first,
  inDays,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "./ui57";
import {
  ChoiceMatrix,
  Dot,
  Explain,
  HourStrip,
  ChipGroup,
  hourText,
  hoursBetween,
  localHourNow,
} from "./ui58";

const B = "/registry-com";
const TABS = [
  { id: "consent", label: "What I agree to receive" },
  { id: "quiet", label: "Quiet hours" },
  { id: "sent", label: "Messages sent to me" },
  { id: "reach", label: "Can the college reach me?" },
  { id: "exams", label: "Exam reminders" },
];
const CHANNELS = [
  { id: "email", label: "E-mail" },
  { id: "sms", label: "Text" },
  { id: "push", label: "Push" },
];
const KINDS: { id: string; label: string; hint?: string }[] = [
  { id: "*", label: "Everything", hint: "The default for any kind not listed" },
  { id: "fees", label: "Fees and payments" },
  { id: "logbook", label: "Logbook" },
  { id: "announcement", label: "Announcements" },
  { id: "academic", label: "Academic notices" },
  { id: "security", label: "Security", hint: "In-app security notices always reach you" },
  { id: "exam", label: "Exams" },
  { id: "live_class", label: "Live classes" },
  { id: "feedback", label: "Feedback" },
  { id: "enrolment", label: "Enrolment" },
  { id: "content", label: "New content" },
  { id: "system", label: "System notices" },
];

/* ---------- consent ---------- */
function ConsentTab() {
  const q = useGet<Rec>(`${B}/consent`);
  const save = useAction(() => q.reload());
  const mute = useAction(() => q.reload());
  const d = rec(q.data);
  const current = asArr<Rec>(d, "current");
  const prefs = rec(d.preferences);
  const [muted, setMuted] = useState<string[] | null>(null);
  const shownMuted = muted ?? asArr<string>(prefs, "mutedCategories");
  const value = (row: string, col: string): boolean | null => {
    const hit = current.find((c) => str(c.category) === row && str(c.channel) === col);
    if (hit) return bool(hit.granted);
    const star = current.find((c) => str(c.category) === "*" && str(c.channel) === col);
    if (star && row !== "*") return bool(star.granted);
    if (col === "email") return bool(prefs.email) ? true : null;
    if (col === "sms") return bool(prefs.sms) ? true : null;
    return null;
  };
  const yes = current.filter((c) => bool(c.granted)).length;
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Choices you made" value={current.length} />
              <Figure label="Agreed" value={yes} tone="ok" />
              <Figure label="Declined" value={current.length - yes} />
              <Figure label="Kinds muted" value={shownMuted.length} />
            </FigureRow>
            <Card title="Pick how you want to hear from the college">
              <ChoiceMatrix
                caption="Consent by kind of message and channel"
                rows={KINDS}
                cols={CHANNELS}
                value={value}
                busy={save.busy}
                onToggle={(row, col, next) =>
                  save.run(
                    `${B}/consent`,
                    "POST",
                    { channel: col, category: row, granted: next },
                    next ? "You will receive these." : "You will not receive these.",
                  )
                }
              />
              <div className="mt-2">
                <Notice msg={save.msg} err={save.err} />
              </div>
              <Hint>{str(d.note)}</Hint>
            </Card>
            <Card title="Mute whole kinds of message">
              <ChipGroup
                labelText="Kinds I do not want"
                options={KINDS.filter((k) => k.id !== "*" && k.id !== "security").map((k) => ({
                  id: k.id,
                  label: k.label,
                }))}
                value={shownMuted}
                onChange={setMuted}
                hint="Muted kinds are still kept in your inbox; they just stop notifying you."
              />
              <div className="mt-3 flex gap-3">
                <button
                  className="btn-primary disabled:opacity-50"
                  disabled={mute.busy || muted === null}
                  onClick={async () => {
                    if (
                      await mute.run(
                        `${B}/muted-categories`,
                        "PUT",
                        { muted: shownMuted },
                        "Saved.",
                      )
                    )
                      setMuted(null);
                  }}
                >
                  Save muted kinds
                </button>
                {muted !== null && (
                  <button
                    type="button"
                    className="text-sm underline"
                    onClick={() => setMuted(null)}
                  >
                    Undo
                  </button>
                )}
              </div>
              <Notice msg={mute.msg} err={mute.err} />
            </Card>
            <Explain title="Urgent messages">
              If you decline a channel, it is off even for urgent messages. Security notices inside
              the portal always reach you.
            </Explain>
          </>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- quiet hours ---------- */
function QuietTab() {
  const q = useGet<Rec>(`${B}/quiet-hours`);
  const held = useGet<Rec>(`${B}/held`);
  const save = useAction(() => q.reload());
  const reset = useAction(() => q.reload());
  const d = rec(q.data);
  const [on, setOn] = useState(true);
  const [start, setStart] = useState("21");
  const [end, setEnd] = useState("7");
  const [off, setOff] = useState("180");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (q.data && !loaded) {
      const r = rec(q.data);
      setOn(r.enabled === undefined ? true : bool(r.enabled));
      setStart(str(first(r.startHour, "21")));
      setEnd(str(first(r.endHour, "7")));
      setOff(str(first(r.utcOffsetMinutes, "180")));
      setLoaded(true);
    }
  }, [q.data, loaded]);
  const s = Number(start);
  const e = Number(end);
  const valid =
    Number.isInteger(s) && Number.isInteger(e) && s >= 0 && s <= 23 && e >= 0 && e <= 23;
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <Banner
            tone={bool(d.quietNow) ? "warn" : "neutral"}
            title={
              bool(d.quietNow)
                ? "It is quiet hours for you now"
                : "Quiet hours are not active right now"
            }
          >
            {bool(d.quietNow) && d.resumesAt
              ? `Messages that are not urgent will wait until ${when(str(d.resumesAt))}.`
              : bool(d.isDefault)
                ? "You are using the college default."
                : "Using your own times."}
          </Banner>
        )}
      </Loaded>
      <Cols>
        <Card title="My quiet hours">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              await save.run(
                `${B}/quiet-hours`,
                "PUT",
                { enabled: on, startHour: s, endHour: e, utcOffsetMinutes: Number(off) },
                "Quiet hours saved.",
              );
            }}
          >
            <Toggle
              label="Use quiet hours"
              hint="Urgent messages still come through."
              on={on}
              onChange={setOn}
            />
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                label="Starts at"
                value={start}
                onChange={setStart}
                min={0}
                max={23}
                suffix="o'clock"
              />
              <NumberField
                label="Ends at"
                value={end}
                onChange={setEnd}
                min={0}
                max={23}
                suffix="o'clock"
              />
            </div>
            <NumberField
              label="Minutes ahead of UTC"
              value={off}
              onChange={setOff}
              min={-720}
              max={840}
              step={15}
              hint="Kenya is 180."
            />
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-primary disabled:opacity-50" disabled={save.busy || !valid}>
                Save
              </button>
              <TwoStep
                label="Go back to the college default"
                sure="Yes, reset"
                disabled={reset.busy}
                onYes={() => {
                  setLoaded(false);
                  return reset.run(`${B}/quiet-hours`, "DELETE", undefined, "Back to the default.");
                }}
              />
            </div>
            <Notice msg={save.msg || reset.msg} err={save.err || reset.err} />
          </form>
        </Card>
        <Card title="What it looks like across a day">
          {valid ? (
            <div className="space-y-2">
              <HourStrip
                start={on ? s : 0}
                end={on ? e : 0}
                labelText="Quiet hours"
                now={localHourNow(Number(off) || 0)}
              />
              <p className="text-sm">
                {on
                  ? `Quiet from ${hourText(s)} to ${hourText(e)}: ${plural(hoursBetween(s, e), "hour")} a day.`
                  : "Quiet hours are off. Messages reach you at any time."}
              </p>
              <Hint>The outlined box is the hour it is for you now.</Hint>
            </div>
          ) : (
            <Hint>Enter hours from 0 to 23.</Hint>
          )}
          <Loaded q={held}>
            {() => (
              <p className="mt-3 text-sm">
                {num(rec(held.data).held) === 0
                  ? "No messages are waiting for quiet hours to end."
                  : `${plural(num(rec(held.data).held), "message")} waiting for quiet hours to end.`}
              </p>
            )}
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- messages sent to me ---------- */
function SentTab() {
  const q = useGet<unknown>(`${B}/deliveries/mine`);
  const detail = useCall<Rec>();
  const [status, setStatus] = useState("all");
  const rows = asArr<Rec>(q.data);
  const shown = status === "all" ? rows : rows.filter((r) => str(r.status) === status);
  const bad = rows.filter((r) => ["failed", "dead", "bounced"].includes(str(r.status))).length;
  const d = rec(detail.data);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Recent messages" value={rows.length} />
        <Figure
          label="Delivered"
          value={rows.filter((r) => str(r.status) === "sent").length}
          tone="ok"
        />
        <Figure label="Not delivered" value={bad} tone={bad ? "warn" : "ok"} />
      </FigureRow>
      <ChipGroup
        labelText="Show"
        options={[
          { id: "sent", label: "Delivered" },
          { id: "queued", label: "Waiting" },
          { id: "failed", label: "Failed" },
          { id: "bounced", label: "Bounced" },
        ]}
        value={status === "all" ? [] : [status]}
        onChange={(v) => setStatus(v.length ? v[v.length - 1] : "all")}
      />
      <Loaded q={q}>
        {() =>
          shown.length === 0 ? (
            <Empty>No messages to show.</Empty>
          ) : (
            <DataTable
              caption="Messages sent to me"
              rows={shown}
              rowKey={(r) => str(r.id)}
              initialSort={{ key: "at", dir: -1 }}
              pageSize={12}
              columns={[
                { key: "t", head: "Message", cell: (r) => str(r.title), sort: (r) => str(r.title) },
                { key: "c", head: "By", cell: (r) => label(str(r.channel)) },
                { key: "k", head: "Kind", cell: (r) => label(str(r.category)) },
                { key: "s", head: "Result", cell: (r) => <ToneBadge text={str(r.status)} /> },
                {
                  key: "at",
                  head: "When",
                  cell: (r) => when(str(first(r.sentAt, r.createdAt))),
                  sort: (r) => str(first(r.sentAt, r.createdAt)),
                },
                {
                  key: "d",
                  head: "",
                  cell: (r) => (
                    <button
                      type="button"
                      className="text-sm underline"
                      onClick={() =>
                        detail.call(`${B}/deliveries/${encodeURIComponent(str(r.id))}`)
                      }
                    >
                      Details
                    </button>
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
      {detail.err && (
        <p role="alert" className="text-sm text-red-700">
          {detail.err}
        </p>
      )}
      {detail.data && (
        <Card title={str(d.title)}>
          <KeyValue
            items={[
              { k: "Channel", v: label(str(d.channel)) },
              { k: "Result", v: label(str(d.status)) },
              { k: "Tries", v: num(d.attempts) },
              { k: "Sent", v: d.sentAt ? when(str(d.sentAt)) : "not yet" },
              ...(d.nextAttemptAt ? [{ k: "Next try", v: when(str(d.nextAttemptAt)) }] : []),
              ...(d.lastError ? [{ k: "Problem", v: str(d.lastError) }] : []),
            ]}
          />
        </Card>
      )}
    </div>
  );
}

/* ---------- can the college reach me ---------- */
function ReachTab() {
  const q = useGet<Rec>(`${B}/address-health`);
  const push = useGet<Rec>(`${B}/push/status`);
  const dev = useGet<unknown>(`${B}/push/devices`);
  const off = useAction(() => dev.reload());
  const d = rec(q.data);
  const devices = asArr<Rec>(dev.data);
  const box = (name: string, r: Rec, fix: string) => (
    <Card title={name} tone={!r.address ? "warn" : bool(r.suppressed) ? "danger" : "ok"}>
      <p className="text-sm">
        <Dot
          tone={!r.address ? "warn" : bool(r.suppressed) ? "danger" : "ok"}
          text={
            !r.address
              ? "None on your profile"
              : bool(r.suppressed)
                ? "Messages bounced, so sending is paused"
                : "Working"
          }
        />
      </p>
      <p className="mt-1 break-all text-sm text-ink/70">{first(r.address, "—")}</p>
      {(!r.address || bool(r.suppressed)) && <Hint>{fix}</Hint>}
    </Card>
  );
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <Cols>
            {box(
              "E-mail",
              rec(d.email),
              "Check the address on your profile, then ask the ICT office to lift the pause.",
            )}
            {box(
              "Mobile phone",
              rec(d.sms),
              "Check the number on your profile, then ask the ICT office to lift the pause.",
            )}
          </Cols>
        )}
      </Loaded>
      <SubHead
        title="Devices that get push notices"
        hint={
          bool(rec(push.data).configured)
            ? undefined
            : "Push notices are not switched on at the college yet."
        }
      />
      <Notice msg={off.msg} err={off.err} />
      <Loaded q={dev}>
        {() =>
          devices.length === 0 ? (
            <Empty>
              No device is set up for push notices. Allow notifications in your browser when asked.
            </Empty>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white">
              {devices.map((x) => (
                <li
                  key={str(x.id)}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{first(x.userAgent, "Unnamed device")}</p>
                    <p className="text-xs text-ink/60">Added {when(str(x.createdAt))}</p>
                  </div>
                  {!!x.endpoint && (
                    <TwoStep
                      danger
                      label="Stop notices here"
                      sure="Yes, stop"
                      disabled={off.busy}
                      onYes={() =>
                        off.run(
                          `${B}/push/unsubscribe`,
                          "POST",
                          { endpoint: str(x.endpoint) },
                          "Stopped.",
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
    </div>
  );
}

/* ---------- exam reminders ---------- */
function ExamsTab() {
  const q = useGet<unknown>(`${B}/exams/upcoming`);
  const rows = asArr<Rec>(q.data, "exams", "items");
  return (
    <div className="space-y-4">
      <Explain title="How reminders work">
        We remind you ahead of each sitting by the channels you agreed to, outside your quiet hours
        unless the reminder is urgent.
      </Explain>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No exams are coming up.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r, i) => {
                const at = str(first(r.startsAt, r.opensAt, r.startAt, r.date));
                const left = inDays(at);
                return (
                  <li
                    key={str(r.id, String(i))}
                    className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                  >
                    <div>
                      <p className="font-medium">{first(r.title, r.name, "Exam")}</p>
                      <p className="text-xs text-ink/60">
                        {first(r.courseTitle, r.course)} · {at ? when(at) : "time to be announced"}
                      </p>
                    </div>
                    {left !== null && (
                      <Dot
                        tone={left <= 2 ? "warn" : "ok"}
                        text={left <= 0 ? "Today" : `In ${plural(left, "day")}`}
                      />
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

export default function CommsPreferences() {
  const [tab, setTab] = usePersisted("a58.comms.tab", "consent");
  return (
    <div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Notification sections" />
      <TabPanel id={tab}>
        {tab === "consent" && <ConsentTab />}
        {tab === "quiet" && <QuietTab />}
        {tab === "sent" && <SentTab />}
        {tab === "reach" && <ReachTab />}
        {tab === "exams" && <ExamsTab />}
      </TabPanel>
    </div>
  );
}
