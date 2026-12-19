// B5 STD-017 — student view: see open scholarship opportunities, check eligibility, apply, follow and withdraw applications.
// Routes called: GET /registry-b5-std/scholarships/calls, /scholarships/mine; POST /scholarships/calls/:id/apply, /scholarships/applications/:id/withdraw
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, day, when, words } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, NumberBox } from "../b3shared";

const BASE = "/registry-b5-std";
const kes = (n: number | null | undefined) => `KES ${(n ?? 0).toLocaleString("en-KE")}`;
type Call = {
  id: string;
  code: string;
  title: string;
  sponsorName: string;
  kind: string;
  amountKes: number;
  places: number;
  placesLeft: number;
  semester: string;
  criteria: string;
  needBased: boolean;
  opensAt: string;
  closesAt: string;
  status: string;
  mine: { status: string; code: string } | null;
  eligibility: { ok: boolean; reasons: string[] };
};
type Mine = {
  id: string;
  code: string;
  callTitle: string;
  amountKes: number;
  status: string;
  statement: string;
  createdAt: string;
  reviewNote: string | null;
  reviewedBy: string;
  reviewedAt: string | null;
  awardedKes: number | null;
  events: { id: string; action: string; note: string | null; at: string }[];
};
const TONE: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  submitted: "warn",
  shortlisted: "warn",
  awarded: "ok",
  declined: "danger",
  withdrawn: "neutral",
};
const LABEL: Record<string, string> = {
  submitted: "Waiting for the committee",
  shortlisted: "Shortlisted",
  awarded: "Awarded",
  declined: "Not successful",
  withdrawn: "Withdrawn",
};

export default function StudentScholarshipsScreen() {
  const calls = useGet<{ items: Call[] }>(`${BASE}/scholarships/calls`);
  const mine = useGet<{ items: Mine[] }>(`${BASE}/scholarships/mine`);
  const [tab, setTab] = useState("open");
  const [applyTo, setApplyTo] = useState<string | null>(null);
  const reload = () => {
    calls.reload();
    mine.reload();
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title="Scholarships"
        intro="Apply for scholarships, sponsorships and fee discounts the college is offering. Each opportunity shows whether you can apply and, if not, why."
      />
      <Tabs
        label="Scholarships"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "open", label: "Opportunities" },
          { id: "mine", label: "My applications" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "open" ? (
          <Loaded q={calls}>
            {(d) =>
              d.items.length === 0 ? (
                <Empty>No scholarship opportunities are open right now.</Empty>
              ) : (
                <ul className="space-y-3">
                  {d.items.map((c) => (
                    <li key={c.id}>
                      <Card
                        title={`${c.title} (${c.code})`}
                        action={
                          c.mine ? (
                            <ToneBadge
                              text={LABEL[c.mine.status] ?? words(c.mine.status)}
                              tone={TONE[c.mine.status] ?? "neutral"}
                            />
                          ) : (
                            <ToneBadge
                              text={c.eligibility.ok ? "You can apply" : "Not available"}
                              tone={c.eligibility.ok ? "ok" : "neutral"}
                            />
                          )
                        }
                      >
                        <p className="text-sm">
                          {c.sponsorName} · {words(c.kind)} · {kes(c.amountKes)} per student ·{" "}
                          {c.placesLeft} of {c.places} places left · covers {c.semester}
                        </p>
                        <p className="mt-1 text-sm">{c.criteria}</p>
                        <p className="mt-1 text-xs text-ink/60">
                          Open {day(c.opensAt)} to {day(c.closesAt)}
                          {c.needBased ? " · looks at household need" : ""}
                        </p>
                        {!c.eligibility.ok && !c.mine && (
                          <ul className="mt-2 list-disc pl-5 text-sm text-ink/80">
                            {c.eligibility.reasons.map((r) => (
                              <li key={r}>{r}</li>
                            ))}
                          </ul>
                        )}
                        {c.eligibility.ok && applyTo !== c.id && (
                          <div className="mt-2">
                            <ActionButton onClick={() => setApplyTo(c.id)}>Apply</ActionButton>
                          </div>
                        )}
                        {applyTo === c.id && (
                          <ApplyForm
                            call={c}
                            onCancel={() => setApplyTo(null)}
                            onDone={() => {
                              setApplyTo(null);
                              setTab("mine");
                              reload();
                            }}
                          />
                        )}
                      </Card>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        ) : (
          <Loaded q={mine}>
            {(d) =>
              d.items.length === 0 ? (
                <Empty>You have not applied for anything yet.</Empty>
              ) : (
                <ul className="space-y-3">
                  {d.items.map((a) => (
                    <li key={a.id}>
                      <MineCard a={a} onChanged={reload} />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </TabPanel>
    </div>
  );
}
function ApplyForm({
  call,
  onCancel,
  onDone,
}: {
  call: Call;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [statement, setStatement] = useState("");
  const [income, setIncome] = useState("");
  const [dep, setDep] = useState("0");
  const [ref, setRef] = useState("");
  const act = useAction(onDone);
  const why =
    statement.trim().length < 100
      ? `Write at least 100 characters (${statement.trim().length} so far).`
      : call.needBased && income.trim() === ""
        ? "Enter your household's monthly income."
        : "";
  return (
    <form className="mt-3 max-w-2xl space-y-3 border-t pt-3" onSubmit={(e) => e.preventDefault()}>
      <Field
        label="Why are you applying?"
        value={statement}
        onChange={setStatement}
        area
        rows={5}
        max={3000}
        hint="At least 100 characters. Say what the support would let you do."
      />
      {call.needBased && (
        <Banner tone="neutral" title="This opportunity looks at need">
          Your income and dependants are seen only by the committee.
        </Banner>
      )}
      <NumberBox
        label={`Household monthly income (KES)${call.needBased ? "" : " — optional"}`}
        value={income}
        onChange={setIncome}
        min={0}
      />
      <NumberBox
        label="People who depend on that income"
        value={dep}
        onChange={setDep}
        min={0}
        max={30}
      />
      <Field
        label="Referee (optional)"
        value={ref}
        onChange={setRef}
        max={200}
        hint="A teacher, trainer or community leader who can vouch for you."
      />
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/scholarships/calls/${call.id}/apply`,
              "POST",
              {
                statement,
                householdIncomeKes: income.trim() === "" ? null : Math.floor(Number(income)),
                dependants: Math.floor(Number(dep)) || 0,
                referee: ref.trim() || null,
              },
              "Application sent.",
            )
          }
        >
          Send application
        </ActionButton>
        <ActionButton kind="plain" onClick={onCancel}>
          Cancel
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </form>
  );
}
function MineCard({ a, onChanged }: { a: Mine; onChanged: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(onChanged);
  const open = a.status === "submitted" || a.status === "shortlisted";
  return (
    <Card
      title={`${a.code}: ${a.callTitle}`}
      action={
        <ToneBadge text={LABEL[a.status] ?? words(a.status)} tone={TONE[a.status] ?? "neutral"} />
      }
    >
      <p className="text-sm">{a.statement}</p>
      {a.status === "awarded" && (
        <Banner tone="ok" title={`Awarded ${kes(a.awardedKes)}`}>
          It will show on your fee statement.
        </Banner>
      )}
      {a.reviewNote && (
        <p className="mt-2 text-sm">
          Committee ({a.reviewedBy}, {day(a.reviewedAt)}): {a.reviewNote}
        </p>
      )}
      <ol className="mt-2 space-y-1 text-xs text-ink/70" aria-label="History">
        {a.events.map((e) => (
          <li key={e.id}>
            {when(e.at)} · {words(e.action)}
            {e.note ? ` — ${e.note}` : ""}
          </li>
        ))}
      </ol>
      {open && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field
            label="Reason for withdrawing (optional)"
            value={note}
            onChange={setNote}
            max={500}
          />
          <TwoStep
            label="Withdraw application"
            sure="Yes, withdraw"
            danger
            onYes={() =>
              void act.run(
                `${BASE}/scholarships/applications/${a.id}/withdraw`,
                "POST",
                { note },
                "Withdrawn.",
              )
            }
          />
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
      <Hint>
        Sent {day(a.createdAt)} · worth up to {kes(a.amountKes)}
      </Hint>
    </Card>
  );
}
