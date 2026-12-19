// A56 — the learner's mobile and offline centre: what is coming up (agenda and notifications), what is saved for offline study on each device,
// what is waiting to sync and any conflicts to settle, unfinished uploads, and field evidence captured with the camera.
// Real routes (under /registry-mob43): GET /agenda, GET /agenda.ics, GET /notifications, POST /notifications/read, GET /progress,
// GET /offline/courses/:id/manifest, GET /offline/devices, DELETE /offline/devices/:id, GET /offline/progress/pending,
// GET /sync/conflicts, POST /sync/conflicts/:id/resolve, GET /uploads, POST /uploads/:id/extend, DELETE /uploads/:id, GET /evidence, GET /evidence/:id/verify.
// Replaces generated forms for MOB003-MOB021 (agenda, notifications, offline packs, sync, uploads, camera evidence).
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Card,
  Chip,
  CourseSelect,
  Figure,
  FigureRow,
  Meter,
  SubHead,
  TwoStep,
  dayOnly,
  downloadFrom,
  plural,
  stamp,
  useCall,
  useMyCourseOptions,
} from "../../components/portal/ui56";
import { Pick, type Rec } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-mob43";
const bytesText = (n: number) =>
  n >= 1_048_576
    ? `${(n / 1_048_576).toFixed(1)} MB`
    : n >= 1024
      ? `${Math.round(n / 1024)} KB`
      : `${n} B`;
const str = (r: Rec, ...keys: string[]): string => {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v) return v;
    if (typeof v === "number") return String(v);
  }
  return "";
};

const TABS = [
  { id: "today", label: "Coming up" },
  { id: "inbox", label: "Notifications" },
  { id: "offline", label: "Offline study" },
  { id: "sync", label: "Sync" },
  { id: "uploads", label: "Uploads" },
  { id: "evidence", label: "Camera evidence" },
];

/* ---------- agenda ---------- */
type AgendaItem = { kind: string; id: string; title: string; at: string; minutes: number };
type Agenda = {
  from: string;
  to: string;
  days: { date: string; items: AgendaItem[] }[];
  count: number;
};
const KIND_LABEL: Record<string, string> = {
  live: "Live class",
  deadline: "Deadline",
  quiz: "Quiz closes",
};
const KIND_TONE: Record<string, "ok" | "warn" | "danger"> = {
  live: "ok",
  deadline: "danger",
  quiz: "warn",
};

function AgendaView() {
  const [days, setDays] = useState("14");
  const q = useGet<Agenda>(`${B}/agenda?days=${days}`, [days]);
  const prog = useGet<{
    courses: {
      id: string;
      title: string;
      percent: number;
      next?: { id: string; title: string } | null;
      modules?: unknown[];
    }[];
    streakDays: number;
    activeDaysLast60: number;
  }>(`${B}/progress`);
  const [err, setErr] = useState("");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-48">
          <Pick
            label="Look ahead"
            value={days}
            onChange={(v) => setDays(v || "14")}
            options={[7, 14, 30, 60].map((d) => ({ id: String(d), label: `${d} days` }))}
            none="Choose…"
          />
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={async () => {
            setErr("");
            try {
              await downloadFrom(`${B}/agenda.ics`, "my-agenda.ics");
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
        >
          Add to my phone calendar (.ics)
        </button>
      </div>
      <Notice err={err} />
      <Loaded q={q}>
        {(a) =>
          a.count === 0 ? (
            <EmptyState
              title="Nothing coming up"
              hint="Live classes, deadlines and quiz closing times for the next days appear here."
            />
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-ink/70">
                {plural(a.count, "thing")} between {dayOnly(a.from)} and {dayOnly(a.to)}.
              </p>
              {a.days.map((d) => (
                <section
                  key={d.date}
                  aria-label={dayOnly(d.date)}
                  className="border border-line bg-white"
                >
                  <h3 className="border-b border-line bg-cream px-3 py-1 text-sm font-medium">
                    {new Date(d.date).toLocaleDateString(undefined, {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })}
                  </h3>
                  <ul className="divide-y divide-line">
                    {d.items.map((i) => (
                      <li
                        key={`${i.kind}-${i.id}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                      >
                        <span>
                          <Badge tone={KIND_TONE[i.kind] ?? "neutral"}>
                            {KIND_LABEL[i.kind] ?? i.kind}
                          </Badge>{" "}
                          <span className="ml-1">{i.title}</span>
                        </span>
                        <span className="text-xs text-ink/60">
                          {new Date(i.at).toLocaleTimeString(undefined, {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {i.minutes ? ` · ${i.minutes} min` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )
        }
      </Loaded>
      <Card title="Your progress this term">
        <Loaded q={prog}>
          {(p) => (
            <div className="space-y-3">
              <FigureRow>
                <Figure
                  label="Study streak"
                  value={plural(p.streakDays, "day")}
                  tone={p.streakDays ? "ok" : undefined}
                />
                <Figure label="Active days (last 60)" value={p.activeDaysLast60} />
              </FigureRow>
              {p.courses.length === 0 ? (
                <p className="text-sm text-ink/70">You are not enrolled in any course yet.</p>
              ) : (
                <ul className="space-y-2">
                  {p.courses.map((c) => (
                    <li key={c.id} className="text-sm">
                      <div className="flex items-center justify-between">
                        <span>{c.title}</span>
                        <span className="text-xs text-ink/60">{c.percent}%</span>
                      </div>
                      <Meter value={c.percent} label={`${c.title}: ${c.percent}%`} />
                      {c.next && <p className="mt-0.5 text-xs text-ink/60">Next: {c.next.title}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- notifications ---------- */
type Note = {
  id: string;
  title: string;
  body?: string;
  message?: string;
  createdAt: string;
  readAt: string | null;
};
type Group = { label?: string; group?: string; title?: string; items?: Note[]; rows?: Note[] };
type Feed = { unread: number; groups: Group[] | Record<string, Note[]> };

function Inbox() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const q = useGet<Feed>(`${B}/notifications?limit=100${unreadOnly ? "&unread=1" : ""}`, [
    unreadOnly,
  ]);
  const act = useAction(q.reload);
  return (
    <Loaded q={q}>
      {(f) => {
        const groups: { label: string; rows: Note[] }[] = Array.isArray(f.groups)
          ? f.groups.map((g) => ({
              label: g.label ?? g.group ?? g.title ?? "",
              rows: g.items ?? g.rows ?? [],
            }))
          : Object.entries(f.groups).map(([label, rows]) => ({ label, rows }));
        const unreadIds = groups
          .flatMap((g) => g.rows)
          .filter((r) => !r.readAt)
          .map((r) => r.id);
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                <Chip on={!unreadOnly} onClick={() => setUnreadOnly(false)}>
                  All
                </Chip>
                <Chip on={unreadOnly} onClick={() => setUnreadOnly(true)} count={f.unread}>
                  Unread
                </Chip>
              </div>
              <button
                type="button"
                className="btn-secondary disabled:opacity-50"
                disabled={!unreadIds.length || act.busy}
                onClick={() =>
                  act.run(
                    `${B}/notifications/read`,
                    "POST",
                    { ids: unreadIds },
                    "All marked as read.",
                  )
                }
              >
                Mark all as read
              </button>
            </div>
            <Notice msg={act.msg} err={act.err} />
            {groups.every((g) => g.rows.length === 0) ? (
              <EmptyState title={unreadOnly ? "You are all caught up" : "No notifications"} />
            ) : (
              groups
                .filter((g) => g.rows.length)
                .map((g) => (
                  <section key={g.label}>
                    <h3 className="text-xs font-medium uppercase tracking-wide text-ink/55">
                      {g.label}
                    </h3>
                    <ul className="mt-1 divide-y divide-line border border-line bg-white">
                      {g.rows.map((n) => (
                        <li
                          key={n.id}
                          className={`flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-sm ${n.readAt ? "" : "bg-gold/5"}`}
                        >
                          <div>
                            <p className={n.readAt ? "" : "font-medium"}>{n.title}</p>
                            {(n.body ?? n.message) && (
                              <p className="text-xs text-ink/70">{n.body ?? n.message}</p>
                            )}
                            <p className="text-xs text-ink/50">{stamp(n.createdAt)}</p>
                          </div>
                          {!n.readAt && (
                            <button
                              type="button"
                              className="text-xs text-navy underline"
                              onClick={() =>
                                act.run(`${B}/notifications/read`, "POST", { ids: [n.id] })
                              }
                            >
                              Mark read
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- offline ---------- */
type Manifest = {
  courseId: string;
  deviceId: string;
  items: { id: string; kind: string; title: string; bytes: number; etag: string; url: string }[];
  bytes: number;
  budgetBytes: number;
  skipped: { id: string; title?: string; reason?: string; bytes?: number }[] | unknown;
  diff?: unknown;
};
type Pack = { deviceId: string; courseId: string; bytes: number; createdAt: string };

function Offline() {
  const { options } = useMyCourseOptions();
  const [courseId, setCourseId] = useState("");
  const [mb, setMb] = useState("150");
  const man = useGet<Manifest>(
    courseId
      ? `${B}/offline/courses/${courseId}/manifest?budgetMb=${mb}&deviceId=this-device`
      : null,
    [courseId, mb],
  );
  const packs = useGet<Pack[]>(`${B}/offline/devices`);
  const act = useAction(packs.reload);
  const titleOf = new Map(options.map((o) => [o.id, o.label]));
  const devices = Array.from(new Set((packs.data ?? []).map((p) => p.deviceId)));
  return (
    <div className="space-y-5">
      <p className="max-w-2xl text-sm text-ink/70">
        The college app saves lessons on your phone so you can study without data. Here you can see
        what would be saved for a course within your storage budget, and what is already saved on
        each of your devices.
      </p>
      <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
        <CourseSelect options={options} value={courseId} onChange={setCourseId} />
        <Pick
          label="Space you can spare"
          value={mb}
          onChange={(v) => setMb(v || "150")}
          options={[50, 150, 300, 600, 1000].map((m) => ({ id: String(m), label: `${m} MB` }))}
          none="Choose…"
        />
      </div>
      {courseId && (
        <Loaded q={man}>
          {(m) => {
            const skipped = Array.isArray(m.skipped) ? (m.skipped as Rec[]) : [];
            return (
              <div className="space-y-3">
                <FigureRow>
                  <Figure label="Lessons that fit" value={m.items.length} />
                  <Figure
                    label="Size"
                    value={bytesText(m.bytes)}
                    hint={`Budget ${bytesText(m.budgetBytes)}`}
                  />
                  <Figure
                    label="Left out"
                    value={skipped.length}
                    tone={skipped.length ? "warn" : "ok"}
                    hint="Live classes, large videos or over budget"
                  />
                </FigureRow>
                <Meter
                  value={m.bytes}
                  max={Math.max(1, m.budgetBytes)}
                  label="Share of the offline budget used"
                  tone={m.bytes > m.budgetBytes * 0.9 ? "warn" : "ok"}
                />
                <Card title="Saved first, in this order">
                  <ol className="space-y-1 text-sm">
                    {m.items.slice(0, 60).map((i, n) => (
                      <li
                        key={i.id}
                        className="flex items-center justify-between gap-2 border-b border-line py-1"
                      >
                        <span>
                          <span className="text-ink/50">{n + 1}.</span> {i.title}
                        </span>
                        <span className="text-xs text-ink/60">{bytesText(i.bytes)}</span>
                      </li>
                    ))}
                  </ol>
                </Card>
                {skipped.length > 0 && (
                  <Card title="Not saved offline" tone="warn">
                    <ul className="list-disc space-y-1 pl-5 text-sm">
                      {skipped.slice(0, 30).map((s, i) => (
                        <li key={i}>
                          {str(s, "title", "id")}
                          {str(s, "reason") ? ` — ${str(s, "reason")}` : ""}
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
              </div>
            );
          }}
        </Loaded>
      )}
      <SubHead title="Saved on your devices" />
      <Loaded q={packs}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="Nothing saved offline yet"
              hint="Open a course in the college app and choose “Save for offline”."
            />
          ) : (
            <div className="space-y-3">
              {devices.map((d) => {
                const mine = rows.filter((r) => r.deviceId === d);
                return (
                  <Card
                    key={d}
                    title={`Device ${d.slice(0, 12)}`}
                    action={
                      <TwoStep
                        danger
                        label="Forget this device"
                        sure="Yes, forget"
                        onYes={() =>
                          void act.run(
                            `${B}/offline/devices/${encodeURIComponent(d)}`,
                            "DELETE",
                            undefined,
                            "Device forgotten. Its saved lessons will be removed next time it connects.",
                          )
                        }
                      />
                    }
                  >
                    <BarList
                      items={mine.map((r) => ({
                        label: titleOf.get(r.courseId) ?? "Course",
                        value: Math.round(r.bytes / 1024),
                      }))}
                    />
                    <p className="mt-1 text-xs text-ink/60">
                      Sizes in KB · {bytesText(mine.reduce((n, r) => n + r.bytes, 0))} in total ·
                      last saved {dayOnly(mine[0]?.createdAt)}
                    </p>
                  </Card>
                );
              })}
              <Notice msg={act.msg} err={act.err} />
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- sync ---------- */
type Pending = {
  sid?: string;
  recent: {
    opId: string;
    lessonId: string;
    kind: string;
    clientAt: string;
    syncedAt: string;
    delayMinutes: number;
  }[];
};
type Conflict = {
  opId: string;
  kind: string;
  entityId: string;
  clientValue?: unknown;
  serverValue?: unknown;
  at: string;
};

function Sync() {
  const pend = useGet<Pending>(`${B}/offline/progress/pending`);
  const con = useGet<Conflict[]>(`${B}/sync/conflicts`);
  const act = useAction(con.reload);
  const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v ?? "—"));
  return (
    <div className="space-y-5">
      <Card
        title={`Conflicts to settle (${con.data?.length ?? 0})`}
        tone={con.data?.length ? "warn" : undefined}
      >
        <Loaded q={con}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">
                Nothing needs your decision. When you edit the same thing on two devices, you are
                asked which version to keep.
              </p>
            ) : (
              <ul className="space-y-3">
                {rows.map((c) => (
                  <li key={c.opId} className="border border-line bg-white p-3 text-sm">
                    <p className="text-xs text-ink/60">
                      {c.kind.replace(/_/g, " ")} · {stamp(c.at)}
                    </p>
                    <div className="mt-2 grid gap-2 md:grid-cols-2">
                      <div className="border border-navy/30 bg-navy/5 p-2">
                        <p className="text-xs font-medium">Your version (from your device)</p>
                        <p className="mt-1 whitespace-pre-wrap">{show(c.clientValue)}</p>
                      </div>
                      <div className="border border-line p-2">
                        <p className="text-xs font-medium">Version on the server</p>
                        <p className="mt-1 whitespace-pre-wrap">{show(c.serverValue)}</p>
                      </div>
                    </div>
                    <div className="mt-2 flex gap-3">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${B}/sync/conflicts/${c.opId}/resolve`,
                            "POST",
                            { keep: "mine" },
                            "Your version was kept.",
                          )
                        }
                      >
                        Keep mine
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${B}/sync/conflicts/${c.opId}/resolve`,
                            "POST",
                            { keep: "server" },
                            "The server version was kept.",
                          )
                        }
                      >
                        Keep the server's
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Card title="Progress made offline and since synced">
        <Loaded q={pend}>
          {(p) =>
            p.recent.length === 0 ? (
              <p className="text-sm text-ink/70">No offline progress has been synced lately.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs text-ink/60">
                    <th className="pb-1 pr-2">What</th>
                    <th className="pb-1 pr-2">Done on your device</th>
                    <th className="pb-1 pr-2">Reached the college</th>
                    <th className="pb-1">Delay</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {p.recent.map((r) => (
                    <tr key={r.opId}>
                      <td className="py-1 pr-2">{r.kind.replace(/_/g, " ")}</td>
                      <td className="py-1 pr-2">{stamp(r.clientAt)}</td>
                      <td className="py-1 pr-2">{stamp(r.syncedAt)}</td>
                      <td className="py-1">
                        {r.delayMinutes < 1
                          ? "none"
                          : r.delayMinutes < 90
                            ? `${r.delayMinutes} min`
                            : `${Math.round(r.delayMinutes / 60)} h`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- uploads ---------- */
type Upload = { uploadId: string; fileName: string } & Rec;
function Uploads() {
  const q = useGet<Upload[]>(`${B}/uploads`);
  const act = useAction(q.reload);
  return (
    <Loaded q={q}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState
            title="No unfinished uploads"
            hint="If a big upload is cut off (for example when your signal drops), it waits here and can be resumed from where it stopped."
          />
        ) : (
          <ul className="space-y-2">
            {rows.map((u) => {
              const total = Number(u.totalChunks ?? u.chunks ?? 0);
              const done = Array.isArray(u.received)
                ? (u.received as unknown[]).length
                : Number(u.receivedCount ?? 0);
              const expired = u.expired === true || str(u, "state") === "expired";
              return (
                <li key={u.uploadId} className="border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{u.fileName}</p>
                      <p className="text-xs text-ink/60">
                        {str(u, "advice", "message", "action") ||
                          (expired ? "This upload has expired." : "Waiting to be resumed.")}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      {expired ? (
                        <Badge tone="danger">Expired</Badge>
                      ) : (
                        <Badge tone="warn">Unfinished</Badge>
                      )}
                      <button
                        type="button"
                        className="text-navy underline disabled:opacity-50"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${B}/uploads/${u.uploadId}/extend`,
                            "POST",
                            undefined,
                            "Given another 24 hours.",
                          )
                        }
                      >
                        Give 24 more hours
                      </button>
                      <TwoStep
                        danger
                        label="Discard"
                        sure="Yes, discard"
                        onYes={() =>
                          void act.run(
                            `${B}/uploads/${u.uploadId}`,
                            "DELETE",
                            undefined,
                            "Discarded.",
                          )
                        }
                      />
                    </div>
                  </div>
                  {total > 0 && (
                    <div className="mt-2">
                      <Meter
                        value={done}
                        max={total}
                        label={`${u.fileName}: ${done} of ${total} parts`}
                        tone="warn"
                      />
                    </div>
                  )}
                </li>
              );
            })}
            <li>
              <Notice msg={act.msg} err={act.err} />
            </li>
          </ul>
        )
      }
    </Loaded>
  );
}

/* ---------- camera evidence ---------- */
type Ev = {
  id: string;
  assignmentId?: string | null;
  capturedAt?: string;
  latitude?: number | null;
  longitude?: number | null;
  deviceNote?: string | null;
  uploadId?: string;
  createdAt?: string;
};
type Verified = { id: string; intact: boolean } & Rec;
function CameraEvidence() {
  const q = useGet<Ev[]>(`${B}/evidence`);
  const v = useCall<Verified>();
  const [checked, setChecked] = useState<Record<string, Verified>>({});
  return (
    <Loaded q={q}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState
            title="No camera evidence"
            hint="Photos and videos you capture for an assignment in the college app are listed here with when and where they were taken."
          />
        ) : (
          <ul className="space-y-2">
            {rows.map((e) => (
              <li key={e.id} className="border border-line bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">Captured {stamp(e.capturedAt ?? e.createdAt)}</p>
                    <p className="text-xs text-ink/60">
                      {e.latitude != null && e.longitude != null
                        ? `Place: ${e.latitude.toFixed(4)}, ${e.longitude.toFixed(4)}`
                        : "No place recorded"}
                      {e.deviceNote ? ` · ${e.deviceNote}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {checked[e.id] && (
                      <Badge tone={checked[e.id].intact ? "ok" : "danger"}>
                        {checked[e.id].intact ? "File is intact" : "File changed or missing"}
                      </Badge>
                    )}
                    <button
                      type="button"
                      className="text-navy underline disabled:opacity-50"
                      disabled={v.busy}
                      onClick={async () => {
                        const out = await v.call(`${B}/evidence/${e.id}/verify`);
                        if (out) setChecked({ ...checked, [e.id]: out });
                      }}
                    >
                      Check the file
                    </button>
                  </div>
                </div>
              </li>
            ))}
            <li>
              <Notice err={v.err} />
            </li>
          </ul>
        )
      }
    </Loaded>
  );
}

export default function StudentMobileCentre() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("today");
  const unread = useGet<Feed>(`${B}/notifications?limit=1&unread=1`);
  const n = unread.data?.unread ?? 0;
  const tabs = TABS.map((t) => (t.id === "inbox" && n ? { ...t, label: `${t.label} (${n})` } : t));
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Mobile &amp; offline</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Your phone and the college in one place: what is coming up, what is saved for offline study,
        what is waiting to sync, and the evidence you captured.
      </p>
      <div className="mt-4">
        <PortalSection title="Mobile">
          <Tabs tabs={tabs} value={tab} onChange={setTab} label="Mobile sections" />
          <div className="mt-4">
            <TabPanel id={tab}>
              {tab === "today" && <AgendaView />}
              {tab === "inbox" && <Inbox />}
              {tab === "offline" && <Offline />}
              {tab === "sync" && <Sync />}
              {tab === "uploads" && <Uploads />}
              {tab === "evidence" && <CameraEvidence />}
            </TabPanel>
          </div>
        </PortalSection>
      </div>
      <RelatedTools area="studentMobileCentre" />
    </PortalShell>
  );
}
