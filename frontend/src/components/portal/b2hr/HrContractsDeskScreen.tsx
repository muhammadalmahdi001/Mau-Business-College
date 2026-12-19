// B2 HRM-005 / HRM-019 — contracts that are expiring or expired, renewal proposals and the Principal's decision.
// Routes called: GET /registry-b2-hr/contracts/expiring, POST /contracts/expire-due, POST /contracts/:id/renewals, GET /renewals, POST /renewals/:id/decide
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, day } from "../ui51";
import { Card, Field } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import { tone } from "./hrShared";

const BASE = "/registry-b2-hr";
type Exp = {
  id: string;
  who: string;
  type: string;
  endDate: string | null;
  state: string;
  daysLeft: number | null;
  renewalOpen: boolean;
};
type Ren = {
  id: string;
  who: string;
  currentType: string;
  currentEnd: string | null;
  proposedEndDate: string;
  proposedType: string | null;
  recommendation: string;
  proposedBy: string;
  status: string;
  decidedBy: string;
  decisionNote: string | null;
};

export default function HrContractsDeskScreen() {
  const [tab, setTab] = useState("expiring");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Contracts and renewals"
        intro="Fixed-term contracts ending within 90 days. The person who proposes a renewal cannot approve it."
      />
      <Tabs
        tabs={[
          { id: "expiring", label: "Expiring or expired" },
          { id: "proposed", label: "Renewals waiting" },
          { id: "completed", label: "Renewed" },
          { id: "declined", label: "Declined" },
        ]}
        value={tab}
        onChange={setTab}
        label="Contracts"
      />
      {tab === "expiring" ? <Expiring /> : <Renewals status={tab} />}
    </div>
  );
}

function Expiring() {
  const q = useGet<Exp[]>(`${BASE}/contracts/expiring`);
  const [f, setF] = useState<Record<string, { end: string; why: string }>>({});
  const act = useAction(q.reload);
  return (
    <div className="space-y-3">
      <button
        type="button"
        disabled={act.busy}
        className="min-h-[44px] border border-navy px-4 text-navy"
        onClick={() =>
          void act.run(
            `${BASE}/contracts/expire-due`,
            "POST",
            undefined,
            "Contracts past their end date were marked expired.",
          )
        }
      >
        Mark contracts past their end date as expired
      </button>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>No contracts are close to ending.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No contracts are close to ending.</Empty>
          ) : (
            rows.map((c) => {
              const v = f[c.id] ?? { end: "", why: "" };
              return (
                <Card
                  key={c.id}
                  title={`${c.who} · ${c.type.replace("_", " ")}`}
                  action={
                    <ToneBadge
                      text={c.state === "expired" ? "Past end date" : `${c.daysLeft} days left`}
                      tone={c.state === "expired" ? "danger" : "warn"}
                    />
                  }
                >
                  <p className="text-sm">Ends {c.endDate ? day(c.endDate) : "—"}</p>
                  {c.renewalOpen ? (
                    <p className="text-sm text-ink/70">A renewal is waiting for a decision.</p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      <Field
                        label="Proposed new end date"
                        type="date"
                        value={v.end}
                        onChange={(x) => setF({ ...f, [c.id]: { ...v, end: x } })}
                      />
                      <Field
                        label="Why renew? (the Principal will read this)"
                        value={v.why}
                        onChange={(x) => setF({ ...f, [c.id]: { ...v, why: x } })}
                        area
                        rows={2}
                        max={1000}
                      />
                      <button
                        type="button"
                        disabled={act.busy || !v.end}
                        className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/contracts/${c.id}/renewals`,
                            "POST",
                            {
                              proposedEndDate: new Date(`${v.end}T00:00:00`).toISOString(),
                              recommendation: v.why,
                            },
                            "Renewal proposed. The Principal has been told.",
                          )
                        }
                      >
                        Propose a renewal
                      </button>
                    </div>
                  )}
                </Card>
              );
            })
          )
        }
      </Loaded>
    </div>
  );
}

function Renewals({ status }: { status: string }) {
  const q = useGet<Ren[]>(`${BASE}/renewals?status=${status}`, [status]);
  const [note, setNote] = useState<Record<string, string>>({});
  const act = useAction(q.reload);
  return (
    <div className="space-y-3">
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>Nothing here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            rows.map((r) => (
              <Card
                key={r.id}
                title={`${r.who} · ${r.currentType?.replace("_", " ")}`}
                action={
                  <ToneBadge
                    text={r.status === "completed" ? "renewed" : r.status}
                    tone={tone(r.status)}
                  />
                }
              >
                <p className="text-sm">
                  Now ends {r.currentEnd ? day(r.currentEnd) : "—"}; proposed to{" "}
                  {day(r.proposedEndDate)}
                  {r.proposedType ? ` as ${r.proposedType.replace("_", " ")}` : ""}. Proposed by{" "}
                  {r.proposedBy}.
                </p>
                <p className="text-sm text-ink/75">{r.recommendation}</p>
                {r.decisionNote && (
                  <p className="text-xs">
                    {r.decidedBy}: {r.decisionNote}
                  </p>
                )}
                {r.status === "proposed" && (
                  <div className="mt-2 space-y-2">
                    <Field
                      label="Note (needed to decline)"
                      value={note[r.id] ?? ""}
                      onChange={(v) => setNote({ ...note, [r.id]: v })}
                      max={400}
                    />
                    <div className="flex gap-3">
                      <button
                        type="button"
                        disabled={act.busy}
                        className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/renewals/${r.id}/decide`,
                            "POST",
                            { approve: true, note: note[r.id] || undefined },
                            "Renewed. A new contract was created.",
                          )
                        }
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={act.busy || (note[r.id] ?? "").trim().length < 5}
                        className="min-h-[44px] border border-red-700 px-4 text-red-700 disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/renewals/${r.id}/decide`,
                            "POST",
                            { approve: false, note: note[r.id] },
                            "Declined.",
                          )
                        }
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )}
              </Card>
            ))
          )
        }
      </Loaded>
    </div>
  );
}
