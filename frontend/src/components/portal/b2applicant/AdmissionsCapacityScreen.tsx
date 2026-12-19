// B2 ADS-015 — how many places each programme has per intake and how many are committed.
// Routes called: GET /registry-b2-applicant/capacity, PUT /registry-b2-applicant/capacity, GET /registry-b2-applicant/capacity/waitlist/:id
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Card, Field, Meter } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-applicant";
type Row = {
  programmeId: string;
  programme: string;
  intakeKey: string;
  intake: string;
  capacity: number | null;
  issued: number;
  accepted: number;
  remaining: number | null;
  utilisation: number | null;
  level: string;
  note: string | null;
  updatedBy: string;
};
type Board = {
  intakes: { key: string; label: string }[];
  programmes: { id: string; name: string }[];
  rows: Row[];
};
type WL = {
  id: string;
  refNumber: string;
  fullName: string;
  kcseGrade: string | null;
  createdAt: string;
  rank: number;
};

export default function AdmissionsCapacityScreen() {
  const q = useGet<Board>(`${BASE}/capacity`);
  const [pid, setPid] = useState("");
  const [intake, setIntake] = useState("");
  const [cap, setCap] = useState("");
  const [note, setNote] = useState("");
  const [wl, setWl] = useState("");
  const act = useAction(() => {
    setCap("");
    setNote("");
    q.reload();
  });
  const list = useGet<WL[]>(wl ? `${BASE}/capacity/waitlist/${wl}` : null, [wl]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Intake capacity"
        intro="Set the number of places per programme and intake. Offers are checked against this number."
      />
      <Loaded q={q}>
        {(b) => (
          <div className="space-y-4">
            <Card title="Set or change a capacity">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm font-medium">
                  Programme
                  <select
                    className="input mt-1 w-full"
                    value={pid}
                    onChange={(e) => setPid(e.target.value)}
                  >
                    <option value="">Choose</option>
                    {b.programmes.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium">
                  Intake
                  <select
                    className="input mt-1 w-full"
                    value={intake}
                    onChange={(e) => setIntake(e.target.value)}
                  >
                    <option value="">Choose</option>
                    {b.intakes.map((i) => (
                      <option key={i.key} value={i.key}>
                        {i.label}
                      </option>
                    ))}
                  </select>
                </label>
                <Field label="Places" type="number" value={cap} onChange={setCap} />
              </div>
              <Field label="Note (optional)" value={note} onChange={setNote} max={300} />
              <button
                type="button"
                disabled={act.busy || !pid || !intake || cap === ""}
                className="mt-2 min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                onClick={() =>
                  void act.run(
                    `${BASE}/capacity`,
                    "PUT",
                    {
                      programmeId: pid,
                      intakeKey: intake,
                      capacity: Number(cap),
                      note: note || undefined,
                    },
                    "Capacity saved.",
                  )
                }
              >
                Save
              </button>
              <Notice msg={act.msg} err={act.err} />
            </Card>
            {b.rows.length === 0 ? (
              <Empty>No capacity set yet.</Empty>
            ) : (
              <div className="space-y-2">
                {b.rows.map((r) => (
                  <Card
                    key={`${r.programmeId}-${r.intakeKey}`}
                    title={`${r.programme} · ${r.intake}`}
                    tone={r.level === "full" ? "danger" : r.level === "warn" ? "warn" : undefined}
                    action={
                      <button
                        type="button"
                        className="text-sm underline"
                        onClick={() => setWl(r.programmeId)}
                      >
                        Waitlist
                      </button>
                    }
                  >
                    {r.capacity === null ? (
                      <Hint>No limit set. {r.issued + r.accepted} places committed.</Hint>
                    ) : (
                      <div className="space-y-1">
                        <Meter
                          value={r.utilisation ?? 0}
                          label={`${r.issued + r.accepted} of ${r.capacity} places committed`}
                        />
                        <p className="text-xs text-ink/65">
                          {r.accepted} accepted · {r.issued} waiting for a reply · {r.remaining}{" "}
                          left{" "}
                          <ToneBadge
                            text={
                              r.level === "full"
                                ? "Full"
                                : r.level === "warn"
                                  ? "Nearly full"
                                  : "Open"
                            }
                            tone={
                              r.level === "full" ? "danger" : r.level === "warn" ? "warn" : "ok"
                            }
                          />
                        </p>
                        {r.note && (
                          <p className="text-xs">
                            {r.note}
                            {r.updatedBy ? ` · ${r.updatedBy}` : ""}
                          </p>
                        )}
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </Loaded>
      {wl && (
        <Card title="Waitlist (oldest application first)">
          <Loaded q={list} empty={<Empty>Nobody is waitlisted for this programme.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>Nobody is waitlisted for this programme.</Empty>
              ) : (
                <ol className="divide-y divide-line text-sm">
                  {rows.map((w) => (
                    <li key={w.id} className="py-2">
                      {w.rank}. {w.fullName} · {w.refNumber} · KCSE {w.kcseGrade ?? "—"} · applied{" "}
                      {day(w.createdAt)}
                    </li>
                  ))}
                </ol>
              )
            }
          </Loaded>
        </Card>
      )}
    </div>
  );
}
