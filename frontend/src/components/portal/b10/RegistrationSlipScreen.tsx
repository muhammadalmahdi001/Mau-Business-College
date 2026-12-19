// B10 — registration confirmation slip. Routes: GET /registry-b10-engage/slip; POST /registry-b10-engage/slip/issue
import { Loaded, Notice, day, useAction, useGet, words } from "../ui51";
import { Empty, PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton } from "../b3shared";
import { Pill } from "../b9/b9ui";
import { Tbl } from "./b10ui";

const BASE = "/registry-b10-engage";
type U = { code: string; title?: string; credits: number }[];
type Slip = {
  term: { label: string; start: string; end: string } | null;
  student?: { name: string; number: string; programme: string };
  units: (U[number] & { title: string })[];
  totalCredits: number;
  invoice: { due: number; paid: number } | null;
  slips: {
    reference: string;
    version: number;
    status: string;
    issuedAt: string;
    units: U;
    totalCredits: number;
  }[];
  canIssue: boolean;
  changedSinceIssue?: boolean;
  reason: string;
};

export default function RegistrationSlipScreen() {
  const q = useGet<Slip>(`${BASE}/slip`);
  const act = useAction(() => q.reload());
  return (
    <div className="space-y-4">
      <PageHeader
        title="Registration confirmation"
        intro="Proof that you are registered for this term. Each slip has a reference the college can check."
      />
      <Loaded q={q}>
        {(s) =>
          !s.term ? (
            <Empty>{s.reason}</Empty>
          ) : (
            <div className="space-y-3">
              <Card title={`${s.term.label} · ${s.student?.name} (${s.student?.number})`}>
                <p className="text-sm">
                  {s.student?.programme} · {day(s.term.start)} to {day(s.term.end)}
                </p>
                <Tbl
                  caption="Units registered this term"
                  empty="You have not registered for any units this term yet."
                  rows={s.units}
                  cols={[
                    { head: "Unit", cell: (r) => r.code },
                    { head: "Title", cell: (r) => r.title },
                    { head: "Credits", cell: (r) => r.credits },
                  ]}
                />
                <p className="mt-2 text-sm">
                  Total credits: <strong>{s.totalCredits}</strong>
                  {s.invoice
                    ? ` · Fees due ${s.invoice.due.toLocaleString()}, paid ${s.invoice.paid.toLocaleString()}`
                    : ""}
                </p>
                {s.changedSinceIssue && (
                  <Notice err="Your registration has changed since your last slip. Get a new one." />
                )}
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <ActionButton
                    onClick={() =>
                      void act.run(
                        `${BASE}/slip/issue`,
                        "POST",
                        {},
                        "Your confirmation slip is ready below.",
                      )
                    }
                    disabled={!s.canIssue}
                    why={s.reason}
                    busy={act.busy}
                  >
                    Get my confirmation slip
                  </ActionButton>
                  <Notice msg={act.msg} err={act.err} />
                </div>
              </Card>
              {s.slips.map((x) => (
                <Card key={x.reference} title={`Slip ${x.reference}`}>
                  <p className="text-sm">
                    <Pill text={words(x.status)} tone={x.status === "current" ? "ok" : "neutral"} />{" "}
                    Version {x.version} · issued {day(x.issuedAt)} · {x.totalCredits} credits
                  </p>
                  <p className="text-sm">{x.units.map((u) => u.code).join(", ")}</p>
                  {x.status === "current" && (
                    <ActionButton kind="plain" onClick={() => window.print()}>
                      Print this slip
                    </ActionButton>
                  )}
                </Card>
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
