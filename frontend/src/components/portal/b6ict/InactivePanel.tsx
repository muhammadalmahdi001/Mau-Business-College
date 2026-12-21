// Routes called: GET /registry-b6-ict/inactive, /inactive/preview?days=; POST /inactive, /inactive/:id/approve|refuse|cancel|execute
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useGet, day, words } from "../ui51";
import { Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Empty, ToneBadge } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-ict";
type C = {
  userId: string;
  email: string;
  role: string;
  lastSeen: string;
  daysIdle: number;
  neverSignedIn: boolean;
};
type Sweep = {
  id: string;
  code: string;
  thresholdDays: number;
  status: string;
  createdAt: string;
  createdBy: string;
  decidedBy: string | null;
  executedAt: string | null;
  disabledCount: number;
  candidates: C[];
  skipped: { email: string; reason: string }[];
};
type L = {
  items: Sweep[];
  thresholds: { id: number; label: string }[];
  canWork: boolean;
  canApprove: boolean;
};
type Pv = {
  days: number;
  candidates: C[];
  held: { email: string; reason: string }[];
  protectedCount: number;
  byRole: Record<string, number>;
  active: number;
};

export default function InactivePanel() {
  const q = useGet<L>(`${BASE}/inactive`);
  const act = useDo(q.reload);
  const [days, setDays] = useState("90");
  const pv = useGet<Pv>(`${BASE}/inactive/preview?days=${days}`);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <Banner tone="neutral" title="How this works">
            Accounts nobody has used are disabled, not deleted, and their sessions end at once.
            Students, alumni and employers get a longer allowance. A second person must approve, and
            anyone who signs in before the sweep runs is skipped.
          </Banner>
          <Loaded q={pv}>
            {(p) => (
              <div className="space-y-3">
                <div className="max-w-xs">
                  <SelectField
                    label="Unused for at least"
                    value={days}
                    options={d.thresholds.map((t) => ({ id: String(t.id), label: t.label }))}
                    onChange={setDays}
                  />
                </div>
                <FigureRow>
                  <Figure label="Would be disabled" value={p.candidates.length} />
                  <Figure label="Kept on hold" value={p.held.length} />
                  <Figure label="Accounts in total" value={p.active} />
                </FigureRow>
                {p.held.length > 0 && (
                  <p className="text-xs text-ink/60">
                    Kept: {p.held.map((h) => `${h.email} (${h.reason})`).join("; ")}
                  </p>
                )}
                <DataTable<C>
                  rows={p.candidates}
                  rowKey={(c) => c.userId}
                  caption="Accounts that would be disabled"
                  empty="No accounts are that idle."
                  pageSize={8}
                  columns={[
                    { key: "e", head: "Account", cell: (c) => c.email },
                    { key: "r", head: "Role", cell: (c) => words(c.role.toLowerCase()) },
                    {
                      key: "i",
                      head: "Unused",
                      cell: (c) =>
                        c.neverSignedIn
                          ? `never signed in (${c.daysIdle} days old)`
                          : `${c.daysIdle} days`,
                    },
                  ]}
                />
                {d.canWork && p.candidates.length > 0 && (
                  <ActionButton
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${BASE}/inactive`,
                        "POST",
                        { days: Number(days) },
                        "Sent for approval.",
                      )
                    }
                  >
                    Propose this sweep for approval
                  </ActionButton>
                )}
              </div>
            )}
          </Loaded>
          <h2 className="text-lg font-semibold">Sweeps</h2>
          {d.items.length === 0 && <Empty>No sweeps yet.</Empty>}
          {d.items.map((s) => (
            <Item
              key={s.id}
              title={`${s.code} — ${s.candidates.length} accounts`}
              sub={`${s.thresholdDays} days · proposed ${day(s.createdAt)} by ${s.createdBy}${s.decidedBy ? ` · decided by ${s.decidedBy}` : ""}`}
              badges={<ToneBadge text={words(s.status)} tone={tone(s.status)} />}
              actions={
                <>
                  {s.status === "proposed" && d.canApprove && (
                    <>
                      <ActionButton
                        busy={act.busy}
                        onClick={() =>
                          void act.run(`${BASE}/inactive/${s.id}/approve`, "POST", {}, "Approved.")
                        }
                      >
                        Approve
                      </ActionButton>
                      <ActionButton
                        kind="warn"
                        busy={act.busy}
                        onClick={() =>
                          void act.run(`${BASE}/inactive/${s.id}/refuse`, "POST", {}, "Refused.")
                        }
                      >
                        Refuse
                      </ActionButton>
                    </>
                  )}
                  {s.status === "approved" && d.canWork && (
                    <ActionButton
                      busy={act.busy}
                      onClick={async () => {
                        if (await confirmAction(`Disable up to ${s.candidates.length} accounts now?`))
                          void act
                            .run(`${BASE}/inactive/${s.id}/execute`, "POST", {}, "Sweep run.")
                            .then(() => q.reload());
                      }}
                    >
                      Run the sweep
                    </ActionButton>
                  )}
                  {["proposed", "approved"].includes(s.status) && d.canWork && (
                    <ActionButton
                      kind="plain"
                      busy={act.busy}
                      onClick={() =>
                        void act.run(`${BASE}/inactive/${s.id}/cancel`, "POST", {}, "Cancelled.")
                      }
                    >
                      Cancel
                    </ActionButton>
                  )}
                </>
              }
            >
              {s.status === "executed" && (
                <p>
                  {s.disabledCount} disabled
                  {s.skipped.length ? `, ${s.skipped.length} skipped` : ""}.
                </p>
              )}
              {s.skipped.length > 0 && (
                <p className="text-xs text-ink/60">
                  Skipped: {s.skipped.map((k) => `${k.email} (${k.reason})`).join("; ")}
                </p>
              )}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
