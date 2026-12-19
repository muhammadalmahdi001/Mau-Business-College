// B2 BRD-018 — record who attended a committee meeting, check quorum and watch repeated absence.
// Routes called: GET /registry-b2-governance/committees, GET /committees/:id/meetings, GET+POST /committees/:id/meetings/:mid/attendance, GET /committees/:id/absence-watch
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Check, Figure, FigureRow } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
type C = { id: string; name: string; meetingLabel: string | null };
type Mt = {
  id: string;
  title: string;
  scheduledAt: string;
  status: string;
  hasMinutes: boolean;
  recorded: number;
};
type Sheet = {
  meeting: { title: string; scheduledAt: string; status: string };
  quorum: { needed: number; present: number; met: boolean };
  members: {
    userId: string;
    name: string;
    role: string;
    status: string | null;
    arrivedLate: boolean;
    note: string | null;
  }[];
};

export default function MeetingAttendanceScreen() {
  const cs = useGet<C[]>(`${BASE}/committees`);
  const [cid, setCid] = useState("");
  const [mid, setMid] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Meeting attendance"
        intro="Mark each member present, sent apologies, or absent. The sheet tells you at once whether the meeting has a quorum."
      />
      <Loaded q={cs} empty={<Empty>No committees yet.</Empty>}>
        {(rows) => (
          <label className="block text-sm font-medium">
            Committee
            <select
              className="input mt-1 block"
              value={cid}
              onChange={(e) => {
                setCid(e.target.value);
                setMid("");
              }}
            >
              <option value="">Choose a committee</option>
              {rows.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </Loaded>
      {cid && <Meetings key={cid} cid={cid} mid={mid} onPick={setMid} />}
    </div>
  );
}

function Meetings({ cid, mid, onPick }: { cid: string; mid: string; onPick: (m: string) => void }) {
  const q = useGet<Mt[]>(`${BASE}/committees/${cid}/meetings`, [cid]);
  const watch = useGet<{ userId: string; name: string }[]>(
    `${BASE}/committees/${cid}/absence-watch`,
    [cid],
  );
  return (
    <div className="space-y-3">
      {watch.data && watch.data.length > 0 && (
        <Banner tone="warn" title="Absent from the last three meetings">
          {watch.data.map((w) => w.name).join(", ")}
        </Banner>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Loaded
          q={q}
          empty={
            <Empty>
              No meetings are recorded for this committee. Meetings are created on the existing
              Governance screen.
            </Empty>
          }
        >
          {(rows) =>
            rows.length === 0 ? (
              <Empty>
                No meetings are recorded for this committee. Meetings are created on the existing
                Governance screen.
              </Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      aria-pressed={mid === m.id}
                      onClick={() => onPick(m.id)}
                      className={`min-h-[44px] w-full border p-3 text-left text-sm ${mid === m.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                    >
                      <span className="block font-medium">{m.title}</span>
                      <span className="block text-xs text-ink/65">
                        {day(m.scheduledAt)} · {m.status} · {m.recorded} recorded
                        {m.hasMinutes ? " · minutes filed" : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <div>
          {mid ? (
            <Sheet key={mid} cid={cid} mid={mid} onSaved={q.reload} />
          ) : (
            <Hint>Choose a meeting.</Hint>
          )}
        </div>
      </div>
    </div>
  );
}

function Sheet({ cid, mid, onSaved }: { cid: string; mid: string; onSaved: () => void }) {
  const q = useGet<Sheet>(`${BASE}/committees/${cid}/meetings/${mid}/attendance`, [cid, mid]);
  const [edits, setEdits] = useState<Record<string, { status: string; late: boolean }>>({});
  const act = useAction(() => {
    setEdits({});
    q.reload();
    onSaved();
  });
  return (
    <Loaded q={q}>
      {(s) => {
        const status = (id: string, cur: string | null) => edits[id]?.status ?? cur ?? "";
        const present = s.members.filter((m) => status(m.userId, m.status) === "present").length;
        const needed = s.quorum.needed;
        return (
          <div className="space-y-3">
            <h2 className="font-display text-lg">{s.meeting.title}</h2>
            <FigureRow>
              <Figure label="Present" value={present} tone={present >= needed ? "ok" : "warn"} />
              <Figure label="Needed for quorum" value={needed} />
              <Figure label="Members" value={s.members.length} />
            </FigureRow>
            <Banner
              tone={present >= needed ? "ok" : "warn"}
              title={present >= needed ? "Quorum is met" : "Quorum is not met yet"}
            >
              {present} of {needed} needed are present.
            </Banner>
            <ul className="space-y-2">
              {s.members.map((m) => (
                <li key={m.userId} className="border border-line bg-white p-3 text-sm">
                  <p className="font-medium">
                    {m.name} <ToneBadge text={m.role} tone="neutral" />
                  </p>
                  <div
                    role="radiogroup"
                    aria-label={`Attendance for ${m.name}`}
                    className="mt-1 flex flex-wrap gap-2"
                  >
                    {["present", "apology", "absent"].map((st) => (
                      <button
                        key={st}
                        type="button"
                        role="radio"
                        aria-checked={status(m.userId, m.status) === st}
                        className={`min-h-[44px] border px-3 ${status(m.userId, m.status) === st ? "border-navy bg-navy text-white" : "border-line"}`}
                        onClick={() =>
                          setEdits({
                            ...edits,
                            [m.userId]: {
                              status: st,
                              late: edits[m.userId]?.late ?? m.arrivedLate,
                            },
                          })
                        }
                      >
                        {st === "apology" ? "Apologies" : st[0].toUpperCase() + st.slice(1)}
                      </button>
                    ))}
                  </div>
                  {status(m.userId, m.status) === "present" && (
                    <Check
                      label="Arrived late"
                      checked={edits[m.userId]?.late ?? m.arrivedLate}
                      onChange={(v) =>
                        setEdits({ ...edits, [m.userId]: { status: "present", late: v } })
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={act.busy || Object.keys(edits).length === 0}
              className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
              onClick={() =>
                void act.run(
                  `${BASE}/committees/${cid}/meetings/${mid}/attendance`,
                  "POST",
                  {
                    entries: Object.entries(edits).map(([userId, v]) => ({
                      userId,
                      status: v.status,
                      arrivedLate: v.late,
                    })),
                  },
                  "Attendance saved.",
                )
              }
            >
              Save attendance
            </button>
            <Notice msg={act.msg} err={act.err} />
          </div>
        );
      }}
    </Loaded>
  );
}
