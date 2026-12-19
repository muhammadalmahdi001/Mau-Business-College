// B4 DPR-033 — retention exceptions: records the retention job must keep past their normal period, with an end date, regular review and a second approver.
// Routes called: GET /registry-b4-dpr/retention-exceptions[/options|/:id]; POST /retention-exceptions, /retention-exceptions/sweep, /:id/{decide,review,release,revoke}
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, day, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { TwoStep } from "../ui56";

const BASE = "/registry-b4-dpr";
type Opts = {
  classes: { recordClass: string; retainDays: number; action: string; enabled: boolean }[];
  legalBases: string[];
  maxDays: number;
};
type Ex = {
  id: string;
  code: string;
  recordClass: string;
  scopeNote: string;
  reason: string;
  legalBasis: string;
  reference: string | null;
  proposedUntil: string;
  nextReviewAt: string;
  reviewEveryDays: number;
  status: string;
  state: string;
  requestedBy: string;
  decidedBy: string;
  decisionNote: string | null;
  daysLeft: number;
  endNote: string | null;
};
type List = {
  items: Ex[];
  tally: { requested: number; active: number; reviewDue: number; lapsed: number; ended: number };
};
type Detail = Ex & {
  rule: { retainDays: number; action: string; enabled: boolean } | null;
  events: { id: string; action: string; note: string | null; by: string; at: string }[];
};
const STATE: Record<string, [string, "ok" | "warn" | "danger" | "neutral"]> = {
  requested: ["Waiting for a decision", "warn"],
  active: ["Active", "ok"],
  review_due: ["Review due", "warn"],
  lapsed: ["Past its end date", "danger"],
  rejected: ["Rejected", "neutral"],
  released: ["Released", "neutral"],
  revoked: ["Revoked", "neutral"],
  expired: ["Expired", "neutral"],
};
const BASIS: Record<string, string> = {
  legal_claim: "Legal claim or court case",
  regulatory_request: "Regulator request",
  audit: "Audit in progress",
  public_interest_archive: "Public-interest archive",
  contract_dispute: "Contract dispute",
  other: "Other lawful reason",
};
const FILTERS = [
  { id: "attention", label: "Needs attention" },
  { id: "active", label: "Active" },
  { id: "all", label: "All" },
];

export default function RetentionExceptionsScreen() {
  const [tab, setTab] = useState("list");
  const [filter, setFilter] = useState("attention");
  const [open, setOpen] = useState<string | null>(null);
  const list = useGet<List>(`${BASE}/retention-exceptions?filter=${filter}`);
  const sweep = useAction(() => list.reload());
  return (
    <div className="space-y-4">
      <PageHeader
        title="Retention exceptions"
        intro="Normally the retention job deletes or archives records at the end of their period. An exception keeps a defined set of records longer for a stated lawful reason. Every exception has an end date, is reviewed on a schedule, and is approved by someone other than the person who asked."
      />
      <Loaded q={list}>
        {(d) => (
          <>
            <FigureRow>
              <Figure
                label="Waiting for a decision"
                value={d.tally.requested}
                tone={d.tally.requested ? "warn" : "ok"}
              />
              <Figure label="Active" value={d.tally.active} />
              <Figure
                label="Review due"
                value={d.tally.reviewDue}
                tone={d.tally.reviewDue ? "warn" : "ok"}
              />
              <Figure
                label="Past end date"
                value={d.tally.lapsed}
                tone={d.tally.lapsed ? "danger" : "ok"}
                hint="Records are still held; extend or release them"
              />
            </FigureRow>
            {d.tally.lapsed > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <ActionButton
                  kind="plain"
                  busy={sweep.busy}
                  onClick={() =>
                    void sweep.run(
                      `${BASE}/retention-exceptions/sweep`,
                      "POST",
                      {},
                      "Lapsed exceptions are now marked expired and no longer hold records.",
                    )
                  }
                >
                  Mark lapsed exceptions as expired
                </ActionButton>
                <Notice msg={sweep.msg} err={sweep.err} />
              </div>
            )}
          </>
        )}
      </Loaded>
      <Tabs
        label="Retention exceptions"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "list", label: "Exceptions" },
          { id: "new", label: "Ask for an exception" },
        ]}
      />
      {tab === "list" && (
        <TabPanel id="list">
          <div role="group" aria-label="Filter" className="mb-3 flex gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                className={`min-h-[44px] border px-3 text-sm ${filter === f.id ? "border-navy bg-navy text-white" : "border-line bg-white"}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <Loaded q={list} empty={<Empty>No exceptions.</Empty>}>
            {(d) =>
              d.items.length === 0 ? (
                <Empty>
                  {filter === "attention" ? "Nothing needs attention." : "No exceptions match."}
                </Empty>
              ) : (
                <ExTable rows={d.items} onOpen={setOpen} />
              )
            }
          </Loaded>
          {open && (
            <ExDetail key={open} id={open} onClose={() => setOpen(null)} onChanged={list.reload} />
          )}
        </TabPanel>
      )}
      {tab === "new" && (
        <TabPanel id="new">
          <NewException
            onDone={() => {
              list.reload();
              setTab("list");
              setFilter("all");
            }}
          />
        </TabPanel>
      )}
    </div>
  );
}

function ExTable({ rows, onOpen }: { rows: Ex[]; onOpen: (id: string) => void }) {
  const cols: Column<Ex>[] = [
    {
      key: "code",
      head: "Reference",
      cell: (e) => (
        <button type="button" className="underline" onClick={() => onOpen(e.id)}>
          {e.code}
        </button>
      ),
      sort: (e) => e.code,
    },
    {
      key: "class",
      head: "Records held",
      cell: (e) => (
        <span>
          <strong>{words(e.recordClass)}</strong>
          <br />
          <span className="text-xs">{e.scopeNote}</span>
        </span>
      ),
      sort: (e) => e.recordClass,
    },
    { key: "basis", head: "Basis", cell: (e) => BASIS[e.legalBasis] ?? words(e.legalBasis) },
    {
      key: "until",
      head: "Held until",
      cell: (e) => (
        <span>
          {day(e.proposedUntil)}
          <br />
          <span className="text-xs">
            {e.state === "lapsed" ? `${-e.daysLeft} days over` : `${e.daysLeft} days left`}
          </span>
        </span>
      ),
      sort: (e) => e.proposedUntil,
    },
    {
      key: "state",
      head: "State",
      cell: (e) => (
        <ToneBadge
          text={(STATE[e.state] ?? [words(e.state)])[0]}
          tone={(STATE[e.state] ?? ["", "neutral"])[1] as "ok"}
        />
      ),
      sort: (e) => e.state,
    },
    { key: "by", head: "Asked by", cell: (e) => e.requestedBy },
  ];
  return (
    <DataTable caption="Retention exceptions" columns={cols} rows={rows} rowKey={(e) => e.id} />
  );
}

function NewException({ onDone }: { onDone: () => void }) {
  const opts = useGet<Opts>(`${BASE}/retention-exceptions/options`);
  const [f, setF] = useState({
    recordClass: "",
    scopeNote: "",
    reason: "",
    legalBasis: "",
    reference: "",
    until: "",
    every: "90",
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const act = useAction(onDone);
  const needsRef = ["legal_claim", "regulatory_request", "audit"].includes(f.legalBasis);
  const why = !f.recordClass
    ? "Choose the record class."
    : f.scopeNote.trim().length < 10
      ? "Say which records are covered."
      : f.reason.trim().length < 20
        ? "Give the reason (at least 20 characters)."
        : !f.legalBasis
          ? "Choose the legal basis."
          : needsRef && !f.reference.trim()
            ? "This basis needs a reference."
            : !f.until
              ? "Choose the end date."
              : "";
  return (
    <Loaded q={opts} empty={<Empty>No retention rules exist yet.</Empty>}>
      {(o) =>
        o.classes.length === 0 ? (
          <Empty>No retention rules exist yet, so there is nothing to make an exception to.</Empty>
        ) : (
          <form
            className="max-w-2xl space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
            }}
          >
            <SelectField
              label="Record class"
              value={f.recordClass}
              onChange={set("recordClass")}
              blank="Choose…"
              options={o.classes.map((c) => ({
                id: c.recordClass,
                label: `${words(c.recordClass)} (normally ${c.retainDays} days, then ${c.action})${c.enabled ? "" : " — rule switched off"}`,
              }))}
            />
            <Field
              label="Which records or people are covered"
              value={f.scopeNote}
              onChange={set("scopeNote")}
              max={1000}
              area
              rows={2}
              hint="For example: all 2021 intake files for the disputed fee case."
            />
            <Field
              label="Why must they be kept"
              value={f.reason}
              onChange={set("reason")}
              max={2000}
              area
            />
            <SelectField
              label="Legal basis"
              value={f.legalBasis}
              onChange={set("legalBasis")}
              blank="Choose…"
              options={o.legalBases.map((b) => ({ id: b, label: BASIS[b] ?? words(b) }))}
            />
            {needsRef && (
              <Field
                label="Case, request or audit reference"
                value={f.reference}
                onChange={set("reference")}
                max={200}
                required
              />
            )}
            <DateBox
              label="Hold until"
              value={f.until}
              onChange={set("until")}
              hint={`At most ${o.maxDays} days from today. It can be renewed.`}
            />
            <NumberBox
              label="Review every (days)"
              value={f.every}
              onChange={set("every")}
              min={30}
              max={180}
            />
            <div className="flex flex-wrap items-center gap-3">
              <ActionButton
                busy={act.busy}
                disabled={!!why}
                why={why}
                onClick={() =>
                  void act.run(
                    `${BASE}/retention-exceptions`,
                    "POST",
                    {
                      recordClass: f.recordClass,
                      scopeNote: f.scopeNote,
                      reason: f.reason,
                      legalBasis: f.legalBasis,
                      reference: f.reference || null,
                      proposedUntil: new Date(`${f.until}T23:59:59`).toISOString(),
                      reviewEveryDays: Number(f.every),
                    },
                    "Sent to the Principal for a decision.",
                  )
                }
              >
                Send for approval
              </ActionButton>
              <Notice msg={act.msg} err={act.err} />
            </div>
            <Hint>Nothing is kept longer until the Principal or Deputy Principal approves it.</Hint>
          </form>
        )
      }
    </Loaded>
  );
}

function ExDetail({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const q = useGet<Detail>(`${BASE}/retention-exceptions/${id}`);
  const [note, setNote] = useState("");
  const [extend, setExtend] = useState("");
  const act = useAction(() => {
    setNote("");
    setExtend("");
    q.reload();
    onChanged();
  });
  const post = (p: string, body: unknown, ok: string) =>
    void act.run(`${BASE}/retention-exceptions/${id}/${p}`, "POST", body, ok);
  return (
    <Loaded q={q}>
      {(e) => (
        <Card
          title={`${e.code}: ${words(e.recordClass)}`}
          action={
            <button type="button" className="text-sm underline" onClick={onClose}>
              Close
            </button>
          }
        >
          <p className="text-sm">{e.reason}</p>
          <p className="mt-1 text-sm text-ink/70">
            {BASIS[e.legalBasis] ?? e.legalBasis}
            {e.reference ? ` · ${e.reference}` : ""} · held until {day(e.proposedUntil)} · reviewed
            every {e.reviewEveryDays} days, next {day(e.nextReviewAt)}
          </p>
          {e.rule && (
            <p className="text-sm text-ink/70">
              Normal rule: {e.rule.retainDays} days, then {e.rule.action}
              {e.rule.enabled ? "" : " (rule switched off)"}.
            </p>
          )}
          {e.decisionNote && (
            <p className="mt-1 text-sm">
              Decision by {e.decidedBy}: {e.decisionNote}
            </p>
          )}
          {e.endNote && <p className="mt-1 text-sm">Ended: {e.endNote}</p>}
          <ol className="mt-3 space-y-1 text-sm" aria-label="History">
            {e.events.map((x) => (
              <li key={x.id}>
                {when(x.at)} · {words(x.action)} · {x.by}
                {x.note ? ` — ${x.note}` : ""}
              </li>
            ))}
          </ol>
          {["requested", "approved"].includes(e.status) && (
            <div className="mt-4 space-y-3 border-t pt-3">
              <Field
                label={
                  e.status === "requested"
                    ? "Decision note"
                    : "What you checked, or why you are ending it"
                }
                value={note}
                onChange={setNote}
                area
                rows={2}
                max={2000}
                hint="At least 10 characters."
              />
              {e.status === "approved" && (
                <DateBox
                  label="Extend the end date to (Principal only, optional)"
                  value={extend}
                  onChange={setExtend}
                />
              )}
              <div className="flex flex-wrap items-center gap-3">
                {e.status === "requested" && (
                  <>
                    <ActionButton
                      busy={act.busy}
                      disabled={note.trim().length < 10}
                      why="Write a decision note."
                      onClick={() => post("decide", { approve: true, note }, "Approved.")}
                    >
                      Approve
                    </ActionButton>
                    <ActionButton
                      kind="warn"
                      busy={act.busy}
                      disabled={note.trim().length < 10}
                      why="Write a decision note."
                      onClick={() => post("decide", { approve: false, note }, "Rejected.")}
                    >
                      Reject
                    </ActionButton>
                  </>
                )}
                {e.status === "approved" && (
                  <>
                    <ActionButton
                      busy={act.busy}
                      disabled={note.trim().length < 10}
                      why="Say what you checked."
                      onClick={() =>
                        post(
                          "review",
                          {
                            note,
                            extendUntil: extend
                              ? new Date(`${extend}T23:59:59`).toISOString()
                              : null,
                          },
                          extend ? "End date extended." : "Review recorded.",
                        )
                      }
                    >
                      {extend ? "Review and extend" : "Record review"}
                    </ActionButton>
                    <TwoStep
                      label="Release records to normal retention"
                      sure="Yes, release them"
                      disabled={note.trim().length < 10}
                      onYes={() => post("release", { note }, "Released.")}
                    />
                    <TwoStep
                      label="Revoke (Principal)"
                      sure="Yes, revoke"
                      danger
                      disabled={note.trim().length < 10}
                      onYes={() => post("revoke", { note }, "Revoked.")}
                    />
                  </>
                )}
                <Notice msg={act.msg} err={act.err} />
              </div>
            </div>
          )}
        </Card>
      )}
    </Loaded>
  );
}
