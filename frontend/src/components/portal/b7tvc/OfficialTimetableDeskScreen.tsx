// Official timetable desk (TVC-034). Routes called: GET /registry-b7-tvc/timetable, /timetable/choices, /timetable/versions/:id; POST /timetable/versions, /timetable/versions/:id/slots|publish|discard, /timetable/slots/:id/remove, /timetable/keys, /timetable/keys/:id/revoke
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Item, ReasonAction, useDo } from "../b6shared/b6kit";
import { TwoStep } from "../ui56";
import { apiFetch } from "../../../lib/api";
import { Status, firstProblem } from "../b7shared/b7kit";
import TimetableLoadPanel from "./TimetableLoadPanel";

const BASE = "/registry-b7-tvc";
type Version = {
  id: string;
  term: string;
  versionNo: number;
  status: string;
  slots: number;
  hash: string | null;
  note: string;
  createdBy: string;
  publishedBy: string | null;
  publishedAt: string | null;
};
type Key = {
  id: string;
  name: string;
  revoked: boolean;
  lastUsedAt: string | null;
  lastAckVersion: number | null;
  lastAckAt: string | null;
  behind: boolean;
};
type Board = {
  canWork: boolean;
  canPublish: boolean;
  days: string[];
  versions: Version[];
  keys: Key[];
};
type Slot = {
  id: string;
  course: string;
  courseId: string;
  trainer: string | null;
  room: string;
  day: number;
  dayLabel: string;
  start: string;
  end: string;
  mode: string;
  cohort: string;
  clash: boolean;
};
type View = {
  version: { id: string; term: string; versionNo: number; status: string };
  slots: Slot[];
  clashes: { kind: string; detail: string }[];
  changes: { added: number; removed: number; against: number | null };
};
type Choices = {
  courses: { id: string; label: string; trainerId: string | null }[];
  trainers: { id: string; label: string }[];
  days: { id: number; label: string }[];
};

export default function OfficialTimetableDeskScreen() {
  const q = useGet<Board>(`${BASE}/timetable`);
  const act = useDo(q.reload);
  const [open, setOpen] = useState("");
  const [term, setTerm] = useState("");
  const [note, setNote] = useState("");
  const badTerm = term !== "" && !/^\d{4}-T[1-3]$/.test(term);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Official timetable desk"
        intro="One published timetable that every screen and display reads from. Clashes must be fixed before it can be published."
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            {act.view}
            <FigureRow>
              <Figure label="Versions" value={d.versions.length} />
              <Figure
                label="Published"
                value={d.versions.filter((v) => v.status === "published").length}
              />
              <Figure
                label="Display keys behind"
                value={d.keys.filter((k) => !k.revoked && k.behind).length}
                tone={d.keys.some((k) => !k.revoked && k.behind) ? "warn" : undefined}
              />
            </FigureRow>
            {d.canWork && (
              <Card title="Start a new version">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field
                    label="Term (for example 2027-T1)"
                    value={term}
                    max={7}
                    onChange={setTerm}
                  />
                  <Field label="Note" value={note} max={300} onChange={setNote} />
                </div>
                {badTerm && (
                  <p role="alert" className="text-xs text-red-700">
                    Use the form 2027-T1, T1 to T3.
                  </p>
                )}
                <div className="mt-2">
                  <ActionButton
                    busy={act.busy}
                    disabled={!/^\d{4}-T[1-3]$/.test(term)}
                    why="Enter the term as year-T1, T2 or T3."
                    onClick={() =>
                      void act.run(
                        `${BASE}/timetable/versions`,
                        "POST",
                        { term, note: note.trim() },
                        "Draft created. Slots from the published version were copied.",
                      )
                    }
                  >
                    Create draft
                  </ActionButton>
                </div>
              </Card>
            )}
            {d.versions.length === 0 && <Empty>No timetable versions yet.</Empty>}
            {d.versions.map((v) => (
              <Item
                key={v.id}
                title={`${v.term} — version ${v.versionNo}`}
                sub={`${v.slots} slot(s) · by ${v.createdBy}${v.note ? ` · ${v.note}` : ""}${v.publishedAt ? ` · published ${when(v.publishedAt)} by ${v.publishedBy}` : ""}`}
                badges={<Status s={v.status} />}
                actions={
                  <button
                    type="button"
                    className="min-h-[44px] text-sm underline"
                    onClick={() => setOpen(open === v.id ? "" : v.id)}
                  >
                    {open === v.id ? "Hide" : "Open"}
                  </button>
                }
              >
                {v.hash && <p className="font-mono text-xs text-ink/60">Fingerprint {v.hash}</p>}
                {open === v.id && <VersionView v={v} d={d} reload={q.reload} />}
              </Item>
            ))}
            <Keys d={d} reload={q.reload} />
            <Card title="Workload and room use">
              <TimetableLoadPanel />
            </Card>
          </div>
        )}
      </Loaded>
    </div>
  );
}

function VersionView({ v, d, reload }: { v: Version; d: Board; reload: () => void }) {
  const q = useGet<View>(`${BASE}/timetable/versions/${v.id}`);
  const ch = useGet<Choices>(
    d.canWork && v.status === "draft" ? `${BASE}/timetable/choices` : null,
  );
  const act = useDo(() => {
    q.reload();
    reload();
  });
  return (
    <Loaded q={q}>
      {(x) => (
        <div className="space-y-3 border-t border-line pt-2">
          {act.view}
          {x.changes.against !== null && (
            <p className="text-xs text-ink/70">
              Against version {x.changes.against}: {x.changes.added} added, {x.changes.removed}{" "}
              removed.
            </p>
          )}
          {x.clashes.length > 0 && (
            <Banner tone="danger" title={`${x.clashes.length} clash(es) to fix before publishing`}>
              <ul className="list-disc pl-5">
                {x.clashes.map((c, i) => (
                  <li key={i}>{c.detail}</li>
                ))}
              </ul>
            </Banner>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-ink/60">
                <th className="py-1">Day</th>
                <th className="py-1">Time</th>
                <th className="py-1">Course</th>
                <th className="py-1">Class</th>
                <th className="py-1">Trainer</th>
                <th className="py-1">Room</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {x.slots.map((s) => (
                <tr key={s.id} className={`border-t border-line ${s.clash ? "bg-red-50" : ""}`}>
                  <td className="py-1">{s.dayLabel}</td>
                  <td className="py-1">
                    {s.start}–{s.end}
                  </td>
                  <td className="py-1">{s.course}</td>
                  <td className="py-1">{s.cohort}</td>
                  <td className="py-1">{s.trainer ?? "—"}</td>
                  <td className="py-1">{s.mode === "live_online" ? "Online" : s.room}</td>
                  <td className="py-1 text-right">
                    {v.status === "draft" && d.canWork && (
                      <TwoStep
                        label="Remove"
                        danger
                        onYes={() =>
                          void act.run(
                            `${BASE}/timetable/slots/${s.id}/remove`,
                            "POST",
                            {},
                            "Slot removed.",
                          )
                        }
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {x.slots.length === 0 && <p className="text-sm text-ink/70">No slots yet.</p>}
          {v.status === "draft" && d.canWork && ch.data && (
            <SlotForm
              v={v}
              c={ch.data}
              days={d.days}
              done={() => {
                q.reload();
                reload();
              }}
            />
          )}
          {v.status === "draft" && (
            <div className="flex flex-wrap items-start gap-4">
              {d.canPublish && (
                <ActionButton
                  busy={act.busy}
                  disabled={x.clashes.length > 0 || x.slots.length === 0}
                  why={x.slots.length === 0 ? "Add at least one slot." : "Fix the clashes first."}
                  onClick={() =>
                    void act.run(
                      `${BASE}/timetable/versions/${v.id}/publish`,
                      "POST",
                      {},
                      "Published. Displays will pick it up on their next check.",
                    )
                  }
                >
                  Publish this version
                </ActionButton>
              )}
              {d.canWork && (
                <TwoStep
                  label="Discard this draft"
                  danger
                  sure="Yes, discard it"
                  onYes={() =>
                    void act.run(
                      `${BASE}/timetable/versions/${v.id}/discard`,
                      "POST",
                      {},
                      "Draft discarded.",
                    )
                  }
                />
              )}
            </div>
          )}
        </div>
      )}
    </Loaded>
  );
}

function SlotForm({
  v,
  c,
  days,
  done,
}: {
  v: Version;
  c: Choices;
  days: string[];
  done: () => void;
}) {
  const act = useDo(done);
  const [f, setF] = useState({
    course: "",
    trainer: "",
    room: "",
    day: "1",
    start: "09:00",
    end: "11:00",
    mode: "in_person",
    cohort: "",
  });
  const course = c.courses.find((x) => x.id === f.course);
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const why = firstProblem([
    [!f.course, "Choose the course."],
    [mins(f.end) - mins(f.start) < 30, "A session is at least 30 minutes."],
    [mins(f.end) - mins(f.start) > 240, "A session is at most 4 hours; split it."],
    [mins(f.start) < 360 || mins(f.end) > 1320, "Sessions run between 06:00 and 22:00."],
    [f.mode === "in_person" && f.room.trim().length < 2, "Name the room."],
    [f.cohort.trim().length < 2, "Name the class."],
  ]);
  return (
    <Card title="Add a slot">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label="Course"
          blank="Choose"
          value={f.course}
          onChange={(x) =>
            setF({ ...f, course: x, trainer: c.courses.find((y) => y.id === x)?.trainerId ?? "" })
          }
          options={c.courses}
        />
        <SelectField
          label="Trainer"
          blank={course ? "Course trainer" : "None"}
          value={f.trainer}
          onChange={(x) => setF({ ...f, trainer: x })}
          options={c.trainers}
        />
        <SelectField
          label="Day"
          value={f.day}
          onChange={(x) => setF({ ...f, day: x })}
          options={c.days.map((x) => ({ id: String(x.id), label: x.label }))}
        />
        <Field
          label="Starts"
          type="time"
          value={f.start}
          onChange={(x) => setF({ ...f, start: x })}
        />
        <Field label="Ends" type="time" value={f.end} onChange={(x) => setF({ ...f, end: x })} />
        <SelectField
          label="Delivery"
          value={f.mode}
          onChange={(x) => setF({ ...f, mode: x })}
          options={[
            { id: "in_person", label: "In person" },
            { id: "live_online", label: "Live online" },
          ]}
        />
        {f.mode === "in_person" && (
          <Field label="Room" value={f.room} max={60} onChange={(x) => setF({ ...f, room: x })} />
        )}
        <Field
          label="Class"
          value={f.cohort}
          max={60}
          onChange={(x) => setF({ ...f, cohort: x })}
        />
      </div>
      <p className="mt-1 text-xs text-ink/60">
        {days.length} days in the week are available. Clashes show up above as soon as you add the
        slot.
      </p>
      <div className="mt-2">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/timetable/versions/${v.id}/slots`,
              "POST",
              {
                courseId: f.course,
                trainerId: f.trainer || null,
                room: f.mode === "in_person" ? f.room.trim() : "",
                day: Number(f.day),
                start: f.start,
                end: f.end,
                mode: f.mode,
                cohort: f.cohort.trim(),
              },
              "Slot added.",
            )
          }
        >
          Add slot
        </ActionButton>
      </div>
    </Card>
  );
}

function Keys({ d, reload }: { d: Board; reload: () => void }) {
  const act = useDo(reload);
  const [name, setName] = useState("");
  const [shown, setShown] = useState<{ token: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <Card title="Display and system keys">
      {act.view}
      <p className="mb-2 text-xs text-ink/60">
        Wall displays and other systems read the published timetable with a key. Each key can be
        revoked on its own, and we show which keys have not yet picked up the latest version.
      </p>
      {shown && (
        <Banner tone="warn" title="Copy this key now. It is shown once.">
          <code className="break-all text-sm">{shown.token}</code>
        </Banner>
      )}
      <ul className="mt-2 space-y-1">
        {d.keys.length === 0 && <li className="text-sm text-ink/70">No keys yet.</li>}
        {d.keys.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{k.name}</span>
            {k.revoked ? (
              <Status s="rejected" text="Revoked" />
            ) : k.behind ? (
              <Status s="due_soon" text="Behind" />
            ) : (
              <Status s="approved" text="Up to date" />
            )}
            <span className="text-xs text-ink/60">
              {k.lastUsedAt ? `Last used ${when(k.lastUsedAt)}` : "Never used"}
              {k.lastAckVersion ? ` · confirmed version ${k.lastAckVersion}` : ""}
            </span>
            {!k.revoked && d.canWork && (
              <ReasonAction
                label="Revoke"
                min={0}
                busy={act.busy}
                placeholder="Reason (optional)"
                onGo={() =>
                  void act.run(`${BASE}/timetable/keys/${k.id}/revoke`, "POST", {}, "Key revoked.")
                }
              />
            )}
          </li>
        ))}
      </ul>
      {d.canWork && (
        <div className="mt-3 grid items-end gap-2 sm:grid-cols-[1fr_auto]">
          <Field
            label="Name for a new key (for example Reception display)"
            value={name}
            max={80}
            onChange={setName}
          />
          <ActionButton
            busy={busy}
            disabled={name.trim().length < 3}
            why="Name the system that will use it (3+ characters)."
            onClick={() => {
              setBusy(true);
              setErr("");
              apiFetch<{ token: string; note: string }>(`${BASE}/timetable/keys`, {
                method: "POST",
                body: JSON.stringify({ name: name.trim() }),
              })
                .then((r) => {
                  setShown(r);
                  setName("");
                  reload();
                })
                .catch((e) => setErr((e as Error).message))
                .finally(() => setBusy(false));
            }}
          >
            Create key
          </ActionButton>
        </div>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
    </Card>
  );
}
