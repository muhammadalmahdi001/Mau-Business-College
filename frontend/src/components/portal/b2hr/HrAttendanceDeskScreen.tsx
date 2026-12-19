// B2 HRM-014 (HR desk) — today's staff register, corrections and the monthly report.
// Routes called: GET /registry-b2-hr/attendance/register, POST /attendance/correct, GET /attendance/report
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, when } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import { tone } from "./hrShared";

const BASE = "/registry-b2-hr";
type Reg = {
  userId: string;
  name: string;
  role: string;
  status: string;
  clockIn: string | null;
  clockOut: string | null;
  hours: number | null;
  note: string | null;
};
type Rep = {
  workingDays: number;
  rows: {
    userId: string;
    name: string;
    present: number;
    late: number;
    absent: number;
    leave: number;
    rate: number;
    hours: number;
  }[];
};

export default function HrAttendanceDeskScreen() {
  const [tab, setTab] = useState("register");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff attendance"
        intro="Who is in today, fix a wrong entry (with a reason that is kept), and see who is late most often."
      />
      <Tabs
        tabs={[
          { id: "register", label: "Daily register" },
          { id: "report", label: "Monthly report" },
        ]}
        value={tab}
        onChange={setTab}
        label="Attendance"
      />
      {tab === "register" ? <Register /> : <Report />}
    </div>
  );
}

function Register() {
  const [d, setD] = useState(() => new Date().toISOString().slice(0, 10));
  const q = useGet<Reg[]>(`${BASE}/attendance/register?day=${d}`, [d]);
  const [fix, setFix] = useState<Reg | null>(null);
  const [status, setStatus] = useState("present");
  const [reason, setReason] = useState("");
  const act = useAction(() => {
    setFix(null);
    setReason("");
    q.reload();
  });
  return (
    <div className="space-y-3">
      <Field label="Day" type="date" value={d} onChange={setD} />
      <Loaded q={q} empty={<Empty>No staff found.</Empty>}>
        {(rows) => (
          <div className="space-y-3">
            <FigureRow>
              <Figure
                label="In"
                value={rows.filter((r) => ["present", "late"].includes(r.status)).length}
                tone="ok"
              />
              <Figure
                label="Late"
                value={rows.filter((r) => r.status === "late").length}
                tone="warn"
              />
              <Figure label="On leave" value={rows.filter((r) => r.status === "leave").length} />
              <Figure
                label="Not recorded"
                value={rows.filter((r) => r.status === "not_recorded").length}
                tone="warn"
              />
            </FigureRow>
            <ul className="divide-y divide-line border border-line bg-white text-sm">
              {rows.map((r) => (
                <li
                  key={r.userId}
                  className="flex flex-wrap items-center justify-between gap-2 p-2"
                >
                  <span>
                    <strong>{r.name}</strong>{" "}
                    <span className="text-xs text-ink/60">
                      {r.clockIn
                        ? `in ${new Date(r.clockIn).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                        : ""}
                      {r.clockOut
                        ? ` out ${new Date(r.clockOut).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                        : ""}
                      {r.note ? ` · ${r.note}` : ""}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <ToneBadge
                      text={r.status.replace("_", " ")}
                      tone={r.status === "not_recorded" ? "warn" : tone(r.status)}
                    />
                    <button
                      type="button"
                      className="text-sm underline"
                      onClick={() => {
                        setFix(r);
                        setStatus(r.status === "not_recorded" ? "present" : r.status);
                      }}
                    >
                      Correct
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Loaded>
      {fix && (
        <Card title={`Correct ${fix.name} for ${d}`}>
          <div className="space-y-2">
            <label className="block text-sm font-medium">
              Status
              <select
                className="input mt-1 block"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {["present", "late", "absent", "leave", "holiday"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <Field
              label="Reason (kept in the audit log)"
              value={reason}
              onChange={setReason}
              max={300}
            />
            <div className="flex gap-3">
              <button
                type="button"
                disabled={act.busy || reason.trim().length < 5}
                className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                onClick={() =>
                  void act.run(
                    `${BASE}/attendance/correct`,
                    "POST",
                    { userId: fix.userId, day: d, status, reason },
                    "Corrected.",
                  )
                }
              >
                Save correction
              </button>
              <button type="button" className="underline" onClick={() => setFix(null)}>
                Cancel
              </button>
            </div>
            <Notice msg={act.msg} err={act.err} />
          </div>
        </Card>
      )}
      <p className="hidden">{when(d)}</p>
    </div>
  );
}

function Report() {
  const q = useGet<Rep>(`${BASE}/attendance/report`);
  return (
    <Loaded q={q}>
      {(r) =>
        r.rows.length === 0 ? (
          <Empty>No attendance recorded this month.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border border-line bg-white text-left text-sm">
              <caption className="p-2 text-left text-xs text-ink/60">
                {r.workingDays} working days so far this month
              </caption>
              <thead className="bg-cream/60">
                <tr>
                  <th className="p-2">Name</th>
                  <th className="p-2">Present</th>
                  <th className="p-2">Late</th>
                  <th className="p-2">Absent</th>
                  <th className="p-2">Leave</th>
                  <th className="p-2">Rate</th>
                  <th className="p-2">Hours</th>
                </tr>
              </thead>
              <tbody>
                {r.rows.map((x) => (
                  <tr key={x.userId} className="border-t border-line">
                    <td className="p-2">{x.name}</td>
                    <td className="p-2">{x.present}</td>
                    <td className="p-2">{x.late}</td>
                    <td className="p-2">{x.absent}</td>
                    <td className="p-2">{x.leave}</td>
                    <td className="p-2">{x.rate}%</td>
                    <td className="p-2">{x.hours}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </Loaded>
  );
}
