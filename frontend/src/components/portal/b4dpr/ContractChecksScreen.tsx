// B4 DPR-049 — processor contract renewal and termination checks.
// Routes called: GET /registry-b4-dpr/contract-checks, /contract-checks/:id/events; POST /contract-checks, /:id/{item,complete,waive}
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, day, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow, Meter } from "../ui56";
import { DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";

const BASE = "/registry-b4-dpr";
type Item = {
  key: string;
  label: string;
  mandatory: boolean;
  state: "pending" | "pass" | "fail" | "na";
  note?: string;
};
type Summary = {
  total: number;
  pending: number;
  passed: number;
  failed: number;
  failedMandatory: string[];
  complete: boolean;
  percent: number;
};
type Proc = {
  id: string;
  name: string;
  service: string;
  country: string;
  riskTier: string;
  status: string;
  dpaExpiresOn: string | null;
  band: string;
  hasOpenCheck: boolean;
  renewBy: string | null;
};
type Check = {
  id: string;
  code: string;
  kind: "renewal" | "termination";
  status: string;
  dueOn: string;
  overdue: boolean;
  processor: Proc | null;
  items: Item[];
  summary: Summary;
  outcome: string | null;
  conditions: string | null;
  newExpiresOn: string | null;
  openedBy: string;
  completedBy: string;
  completedAt: string | null;
};
type Board = {
  processors: Proc[];
  needsRenewal: Proc[];
  checks: Check[];
  tally: { open: number; overdue: number; noExpiry: number };
};
const BAND: Record<string, [string, "ok" | "warn" | "danger" | "neutral"]> = {
  expired: ["Agreement expired", "danger"],
  within_30: ["Expires within 30 days", "danger"],
  within_90: ["Expires within 90 days", "warn"],
  ok: ["Agreement current", "ok"],
  none: ["No expiry recorded", "warn"],
};
const OUTCOME: Record<string, string> = {
  renew: "Renewed",
  renew_with_conditions: "Renewed with conditions",
  do_not_renew: "Not renewed",
  terminated: "Terminated",
};

export default function ContractChecksScreen() {
  const [tab, setTab] = useState("due");
  const [open, setOpen] = useState<string | null>(null);
  const q = useGet<Board>(`${BASE}/contract-checks`);
  const start = useAction(() => q.reload());
  const begin = (p: Proc, kind: "renewal" | "termination") =>
    void start
      .run(
        `${BASE}/contract-checks`,
        "POST",
        { processorId: p.id, kind },
        `${kind === "renewal" ? "Renewal" : "Termination"} check opened for ${p.name}.`,
      )
      .then((ok) => ok && setTab("open"));
  return (
    <div className="space-y-4">
      <PageHeader
        title="Processor contract checks"
        intro="Before a processor's data processing agreement is renewed, or when a processor is dropped, work through a fixed checklist. A renewal needs every mandatory item to pass, or conditions written down. A termination is not closed until the data is returned or deleted and access is revoked."
      />
      <Loaded q={q}>
        {(b) => (
          <>
            <FigureRow>
              <Figure label="Checks open" value={b.tally.open} />
              <Figure
                label="Past their due date"
                value={b.tally.overdue}
                tone={b.tally.overdue ? "danger" : "ok"}
              />
              <Figure
                label="Need a renewal check"
                value={b.needsRenewal.length}
                tone={b.needsRenewal.length ? "warn" : "ok"}
              />
              <Figure
                label="Active with no expiry date"
                value={b.tally.noExpiry}
                tone={b.tally.noExpiry ? "warn" : "ok"}
                hint="Record the agreement dates in the processor register"
              />
            </FigureRow>
            <Notice msg={start.msg} err={start.err} />
            <Tabs
              label="Contract checks"
              value={tab}
              onChange={(t) => {
                setTab(t);
                setOpen(null);
              }}
              tabs={[
                { id: "due", label: "Due for renewal" },
                { id: "open", label: "Open checks" },
                { id: "done", label: "Closed" },
                { id: "all", label: "All processors" },
              ]}
            />
            {tab === "due" && (
              <TabPanel id="due">
                {b.needsRenewal.length === 0 ? (
                  <Empty>
                    No active processor is within 90 days of expiry without an open check.
                  </Empty>
                ) : (
                  <ProcTable rows={b.needsRenewal} begin={begin} busy={start.busy} />
                )}
              </TabPanel>
            )}
            {tab === "all" && (
              <TabPanel id="all">
                {b.processors.length === 0 ? (
                  <Empty>The processor register is empty.</Empty>
                ) : (
                  <ProcTable rows={b.processors} begin={begin} busy={start.busy} />
                )}
              </TabPanel>
            )}
            {tab === "open" && (
              <TabPanel id="open">
                <CheckList
                  rows={b.checks.filter((c) => c.status === "open")}
                  open={open}
                  setOpen={setOpen}
                  reload={q.reload}
                  empty="No open checks."
                />
              </TabPanel>
            )}
            {tab === "done" && (
              <TabPanel id="done">
                <CheckList
                  rows={b.checks.filter((c) => c.status !== "open")}
                  open={open}
                  setOpen={setOpen}
                  reload={q.reload}
                  empty="No closed checks."
                />
              </TabPanel>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

function ProcTable({
  rows,
  begin,
  busy,
}: {
  rows: Proc[];
  begin: (p: Proc, k: "renewal" | "termination") => void;
  busy: boolean;
}) {
  const cols: Column<Proc>[] = [
    {
      key: "name",
      head: "Processor",
      cell: (p) => (
        <span>
          <strong>{p.name}</strong>
          <br />
          <span className="text-xs">
            {p.service} · {p.country}
          </span>
        </span>
      ),
      sort: (p) => p.name,
    },
    { key: "risk", head: "Risk", cell: (p) => words(p.riskTier), sort: (p) => p.riskTier },
    {
      key: "exp",
      head: "Agreement",
      cell: (p) => (
        <span>
          <ToneBadge text={BAND[p.band]?.[0]} tone={BAND[p.band]?.[1]} />
          <br />
          <span className="text-xs">{day(p.dpaExpiresOn)}</span>
        </span>
      ),
      sort: (p) => p.dpaExpiresOn ?? "",
    },
    { key: "st", head: "Status", cell: (p) => words(p.status) },
    {
      key: "act",
      head: "Start a check",
      cell: (p) =>
        p.status === "retired" ? (
          "—"
        ) : p.hasOpenCheck ? (
          "A check is open"
        ) : (
          <span className="flex gap-3">
            <button
              type="button"
              disabled={busy}
              className="min-h-[44px] underline"
              onClick={() => begin(p, "renewal")}
            >
              Renewal
            </button>
            <button
              type="button"
              disabled={busy}
              className="min-h-[44px] text-red-700 underline"
              onClick={() => begin(p, "termination")}
            >
              Termination
            </button>
          </span>
        ),
    },
  ];
  return <DataTable caption="Processors" columns={cols} rows={rows} rowKey={(p) => p.id} />;
}

function CheckList({
  rows,
  open,
  setOpen,
  reload,
  empty,
}: {
  rows: Check[];
  open: string | null;
  setOpen: (id: string | null) => void;
  reload: () => void;
  empty: string;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="space-y-3">
      {rows.map((c) => (
        <li key={c.id}>
          <Card
            title={`${c.code}: ${c.kind === "renewal" ? "Renewal" : "Termination"} — ${c.processor?.name ?? "Unknown processor"}`}
            tone={c.overdue ? "danger" : undefined}
            action={
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                aria-expanded={open === c.id}
                onClick={() => setOpen(open === c.id ? null : c.id)}
              >
                {open === c.id ? "Hide" : c.status === "open" ? "Work on it" : "View"}
              </button>
            }
          >
            <p className="text-sm">
              {c.status === "open"
                ? `Due ${day(c.dueOn)}${c.overdue ? " (overdue)" : ""}`
                : `${words(c.status)}${c.outcome ? `: ${OUTCOME[c.outcome] ?? c.outcome}` : ""} on ${day(c.completedAt)} by ${c.completedBy}`}
            </p>
            <Meter
              label="Checklist done"
              value={c.summary.total - c.summary.pending}
              max={c.summary.total}
              tone={c.summary.failed ? "warn" : "ok"}
            />
            {open === c.id && <CheckWork c={c} reload={reload} />}
          </Card>
        </li>
      ))}
    </ul>
  );
}

function CheckWork({ c, reload }: { c: Check; reload: () => void }) {
  const live = c.status === "open";
  const act = useAction(reload);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [outcome, setOutcome] = useState("");
  const [cond, setCond] = useState("");
  const [exp, setExp] = useState("");
  const [waive, setWaive] = useState("");
  const events = useGet<
    { id: string; action: string; note: string | null; by: string; at: string }[]
  >(`${BASE}/contract-checks/${c.id}/events`);
  const mark = (key: string, state: string) =>
    void act.run(
      `${BASE}/contract-checks/${c.id}/item`,
      "POST",
      { key, state, note: notes[key] || undefined },
      "Saved.",
    );
  const kind = c.kind;
  const why = !c.summary.complete
    ? `${c.summary.pending} item(s) still pending.`
    : !outcome
      ? "Choose an outcome."
      : outcome === "renew_with_conditions" && cond.trim().length < 20
        ? "State the conditions."
        : kind === "renewal" && outcome !== "do_not_renew" && !exp
          ? "Give the new expiry date."
          : "";
  return (
    <div className="mt-3 space-y-4 border-t pt-3">
      <ul className="space-y-3">
        {c.items.map((i) => (
          <li key={i.key} className="border p-3">
            <p className="text-sm font-medium">
              {i.label}
              {i.mandatory ? "" : " (optional)"}{" "}
              <ToneBadge
                text={
                  i.state === "pending"
                    ? "Not checked"
                    : i.state === "pass"
                      ? "Pass"
                      : i.state === "fail"
                        ? "Fail"
                        : "Not applicable"
                }
                tone={i.state === "pass" ? "ok" : i.state === "fail" ? "danger" : "neutral"}
              />
            </p>
            {i.note && <p className="text-sm text-ink/70">{i.note}</p>}
            {live && (
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <Field
                  label="Note (needed for fail, or for not applicable on a mandatory item)"
                  value={notes[i.key] ?? ""}
                  onChange={(v) => setNotes({ ...notes, [i.key]: v })}
                  max={1000}
                />
                {(["pass", "fail", "na"] as const).map((s) => (
                  <ActionButton
                    key={s}
                    kind={s === "fail" ? "warn" : "plain"}
                    busy={act.busy}
                    onClick={() => mark(i.key, s)}
                  >
                    {s === "pass" ? "Pass" : s === "fail" ? "Fail" : "Not applicable"}
                  </ActionButton>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {live && (
        <div className="space-y-3 border-t pt-3">
          <SelectField
            label="Outcome"
            value={outcome}
            onChange={setOutcome}
            blank="Choose…"
            options={
              kind === "renewal"
                ? [
                    { id: "renew", label: "Renew" },
                    { id: "renew_with_conditions", label: "Renew with conditions" },
                    { id: "do_not_renew", label: "Do not renew" },
                  ]
                : [
                    {
                      id: "terminated",
                      label: "Terminated: data returned or deleted, access revoked",
                    },
                  ]
            }
          />
          {outcome === "renew_with_conditions" && (
            <Field
              label="Conditions"
              value={cond}
              onChange={setCond}
              area
              rows={2}
              max={2000}
              hint="What the processor must fix, and by when."
            />
          )}
          {kind === "renewal" && outcome && outcome !== "do_not_renew" && (
            <DateBox
              label="New agreement expiry"
              value={exp}
              onChange={setExp}
              hint="At most three years from today."
            />
          )}
          {c.summary.failedMandatory.length > 0 && (
            <Hint>
              Failed mandatory: {c.summary.failedMandatory.join("; ")}. A plain renewal is not
              allowed.
            </Hint>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <ActionButton
              busy={act.busy}
              disabled={!!why}
              why={why}
              onClick={() =>
                void act.run(
                  `${BASE}/contract-checks/${c.id}/complete`,
                  "POST",
                  {
                    outcome: kind === "termination" ? "terminated" : outcome,
                    conditions: cond || null,
                    newExpiresOn: exp ? new Date(`${exp}T23:59:59`).toISOString() : null,
                  },
                  "Check completed and the processor register updated.",
                )
              }
            >
              Complete check
            </ActionButton>
          </div>
          <Field
            label="Waive this check (Principal only; give a reason)"
            value={waive}
            onChange={setWaive}
            max={2000}
          />
          <ActionButton
            kind="warn"
            busy={act.busy}
            disabled={waive.trim().length < 20}
            why="A waiver needs a reason of at least 20 characters."
            onClick={() =>
              void act.run(
                `${BASE}/contract-checks/${c.id}/waive`,
                "POST",
                { reason: waive },
                "Waived.",
              )
            }
          >
            Waive
          </ActionButton>
        </div>
      )}
      {!live && c.conditions && <p className="text-sm">Conditions or reason: {c.conditions}</p>}
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={events}>
        {(ev) => (
          <ol className="space-y-1 text-sm" aria-label="History">
            {ev.map((x) => (
              <li key={x.id}>
                {when(x.at)} · {words(x.action)} · {x.by}
                {x.note ? ` — ${x.note}` : ""}
              </li>
            ))}
          </ol>
        )}
      </Loaded>
    </div>
  );
}
