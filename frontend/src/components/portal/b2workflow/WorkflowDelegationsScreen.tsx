// B2 workflow desk — delegate your approvals to a colleague for a period, and see who has delegated to you.
// Routes called: GET /workflows/my-delegations, GET /workflows/delegations, POST /workflows/delegations,
//   POST /workflows/delegations/:id/revoke, GET /workflows/definitions/catalogue
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Field } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Select } from "../ui60";

const BASE = "/workflows";
type D = {
  id: string;
  fromName: string;
  toName: string;
  workflow: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  state: "active" | "scheduled" | "ended" | "revoked";
};
type Mine = { given: D[]; received: D[] };
type Cat = { id: string; name: string }[];

const tone = (s: D["state"]) => (s === "active" ? "ok" : s === "scheduled" ? "warn" : "neutral");
const todayLocal = (plusDays = 0) => {
  const d = new Date(Date.now() + plusDays * 86_400_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export default function WorkflowDelegationsScreen() {
  const mine = useGet<Mine>(`${BASE}/my-delegations`);
  const all = useGet<D[]>(`${BASE}/delegations`);
  const cat = useGet<Cat>(`${BASE}/definitions/catalogue`);
  const dir = useDirectory();
  const act = useAction(() => {
    mine.reload();
    all.reload();
  });
  const [to, setTo] = useState("");
  const [defId, setDefId] = useState("");
  const [from, setFrom] = useState(todayLocal());
  const [until, setUntil] = useState(todayLocal(7));
  const [reason, setReason] = useState("");
  const startIso = from ? new Date(`${from}T00:00:00`).toISOString() : "";
  const endIso = until ? new Date(`${until}T23:59:59`).toISOString() : "";
  const issues = [
    !to && "Choose who receives your approvals.",
    !from && "Choose a start date.",
    !until && "Choose an end date.",
    until && from && until < from && "The end date is before the start.",
    reason.trim().length < 3 && "Say why (for example: on leave).",
  ].filter(Boolean) as string[];

  async function create() {
    const ok = await act.run(
      `${BASE}/delegations`,
      "POST",
      {
        toUserId: to,
        definitionId: defId || null,
        startsAt: startIso,
        endsAt: endIso,
        reason: reason.trim(),
      },
      "Your approvals are delegated.",
    );
    if (ok) {
      setTo("");
      setReason("");
      setDefId("");
    }
  }
  const List = ({ rows, mineGiven }: { rows: D[]; mineGiven: boolean }) =>
    rows.length === 0 ? (
      <Empty>
        {mineGiven ? "You have not delegated anything." : "Nobody has delegated to you."}
      </Empty>
    ) : (
      <ul className="divide-y divide-line text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              {mineGiven ? (
                <>
                  To <strong>{r.toName}</strong>
                </>
              ) : (
                <>
                  From <strong>{r.fromName}</strong>
                </>
              )}{" "}
              · {r.workflow}
              <span className="block text-xs text-ink/65">
                {when(r.startsAt)} → {when(r.endsAt)} · {r.reason}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <ToneBadge text={r.state} tone={tone(r.state)} />
              {mineGiven && (r.state === "active" || r.state === "scheduled") && (
                <button
                  type="button"
                  className="min-h-[44px] px-2 text-sm text-red-700 underline"
                  onClick={() =>
                    void act.run(
                      `${BASE}/delegations/${r.id}/revoke`,
                      "POST",
                      undefined,
                      "Delegation revoked.",
                    )
                  }
                >
                  Revoke
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Delegations"
        intro="Going on leave? Hand your workflow approvals to a colleague for a set period. They approve “on your behalf” and it is recorded that way. They can never approve a request they started themselves."
      />
      <Card title="Delegate my approvals">
        <div className="space-y-3">
          <PersonPicker
            labelText="Who should receive them?"
            value={to}
            onChange={setTo}
            people={dir.people.filter((p) => p.active)}
            ok={dir.ok}
          />
          <Loaded q={cat}>
            {(rows) => (
              <Select
                label="Which workflow"
                value={defId}
                onChange={setDefId}
                none="All workflows I approve"
                options={rows.map((r) => ({ id: r.id, label: r.name }))}
              />
            )}
          </Loaded>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From" type="date" value={from} onChange={setFrom} />
            <Field
              label="Until"
              type="date"
              value={until}
              onChange={setUntil}
              hint="At most 90 days."
            />
          </div>
          <Field label="Reason" value={reason} onChange={setReason} />
          <button
            type="button"
            className="min-h-[44px] bg-navy px-4 text-sm text-white disabled:opacity-50"
            disabled={act.busy || issues.length > 0}
            onClick={create}
          >
            Delegate
          </button>
          {issues.length > 0 && <Hint>Delegate is off: {issues[0]}</Hint>}
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={mine}>
        {(m) => (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="I delegated">
              <List rows={m.given} mineGiven />
            </Card>
            <Card title="Delegated to me">
              <List rows={m.received} mineGiven={false} />
            </Card>
          </div>
        )}
      </Loaded>
      {all.data && (
        <Card title="All delegations (administrators and auditors)">
          {all.data.length === 0 ? (
            <Empty>No delegations have been made.</Empty>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {all.data.map((r) => (
                <li key={r.id} className="py-2">
                  {r.fromName} → {r.toName} · {r.workflow} · {when(r.startsAt)} to {when(r.endsAt)}{" "}
                  · <ToneBadge text={r.state} tone={tone(r.state)} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {all.err && !all.data && (
        <Banner tone="neutral" title="Everyone's delegations">
          Only administrators and auditors can see the full list.
        </Banner>
      )}
    </div>
  );
}
