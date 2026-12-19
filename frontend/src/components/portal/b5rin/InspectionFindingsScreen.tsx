// B5 RIN-010 / RIN-011 — inspection findings and the college's official responses.
// Routes called: GET /registry-b5-rin/inspection-findings[/options|/:id]; POST /inspection-findings, /:id/draft, /:id/submit, /:id/judge, /:id/close
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, day, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";

const BASE = "/registry-b5-rin";
type Opts = {
  areas: { id: string; label: string }[];
  severities: string[];
  defaultDueDays: Record<string, number>;
  canIssue: boolean;
  canDraft: boolean;
  canSubmit: boolean;
};
type Clock = { state: "on_time" | "due_soon" | "overdue" | "done"; days: number };
type Finding = {
  id: string;
  code: string;
  inspectionRef: string;
  area: string;
  standardRef: string | null;
  title: string;
  description: string;
  severity: string;
  status: string;
  responseDue: string;
  clock: Clock;
  issuedBy: string;
  issuedAt: string;
  closedAt: string | null;
  closeNote: string | null;
};
type Resp = {
  id: string;
  round: number;
  body: string;
  actionPlan: { action: string; owner: string; due: string }[];
  state: string;
  draftedBy: string;
  submittedBy: string;
  submittedAt: string | null;
  inspectorNote: string | null;
  decidedBy: string;
  decidedAt: string | null;
};
type List = {
  items: Finding[];
  tally: { awaitingCollege: number; overdue: number; awaitingInspector: number };
};
const SEV: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  observation: "neutral",
  minor: "neutral",
  major: "warn",
  critical: "danger",
};
const ST: Record<string, string> = {
  issued: "Waiting for the college",
  response_drafted: "Response drafted",
  responded: "Waiting for the inspector",
  accepted: "Response accepted",
  returned: "Returned to the college",
  closed: "Closed",
};

export default function InspectionFindingsScreen() {
  const opts = useGet<Opts>(`${BASE}/inspection-findings/options`);
  const [tab, setTab] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const list = useGet<List>(
    `${BASE}/inspection-findings?scope=${tab === "college" ? "college" : tab === "inspector" ? "inspector" : "all"}`,
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Inspection findings and responses"
        intro="The inspector records what was found and by when the college must answer. The college drafts an official response with an action plan, the Principal or Deputy Principal submits it, and the inspector accepts or returns it."
      />
      <Loaded q={list}>
        {(d) => (
          <FigureRow>
            <Figure label="Waiting for the college" value={d.tally.awaitingCollege} />
            <Figure label="Overdue" value={d.tally.overdue} />
            <Figure label="Waiting for the inspector" value={d.tally.awaitingInspector} />
          </FigureRow>
        )}
      </Loaded>
      <Loaded q={opts}>
        {(o) => (
          <>
            <Tabs
              label="Findings"
              value={tab}
              onChange={(t) => {
                setTab(t);
                setOpen(null);
              }}
              tabs={[
                { id: "all", label: "All findings" },
                { id: "college", label: "Needs a college response" },
                { id: "inspector", label: "Needs the inspector" },
                ...(o.canIssue ? [{ id: "new", label: "Issue a finding" }] : []),
              ]}
            />
            <TabPanel id={tab}>
              {tab === "new" ? (
                <Issue
                  o={o}
                  onDone={() => {
                    list.reload();
                    setTab("all");
                  }}
                />
              ) : (
                <>
                  <Loaded q={list}>
                    {(d) => {
                      const cols: Column<Finding>[] = [
                        {
                          key: "c",
                          head: "Finding",
                          cell: (f) => (
                            <button
                              type="button"
                              className="min-h-[44px] text-left underline"
                              onClick={() => setOpen(f.id)}
                            >
                              {f.code}
                              <br />
                              <span className="text-xs no-underline">{f.title}</span>
                            </button>
                          ),
                          sort: (f) => f.code,
                        },
                        {
                          key: "a",
                          head: "Area",
                          cell: (f) => o.areas.find((a) => a.id === f.area)?.label ?? words(f.area),
                        },
                        {
                          key: "v",
                          head: "Severity",
                          cell: (f) => (
                            <ToneBadge
                              text={words(f.severity)}
                              tone={SEV[f.severity] ?? "neutral"}
                            />
                          ),
                          sort: (f) => f.severity,
                        },
                        {
                          key: "d",
                          head: "Response due",
                          cell: (f) => (
                            <span>
                              {day(f.responseDue)}
                              {f.clock.state === "overdue" ? (
                                <ToneBadge text={`${-f.clock.days} days overdue`} tone="danger" />
                              ) : f.clock.state === "due_soon" ? (
                                <ToneBadge text={`${f.clock.days} days left`} tone="warn" />
                              ) : null}
                            </span>
                          ),
                          sort: (f) => f.responseDue,
                        },
                        {
                          key: "s",
                          head: "Status",
                          cell: (f) => ST[f.status] ?? words(f.status),
                          sort: (f) => f.status,
                        },
                      ];
                      return (
                        <DataTable
                          caption="Inspection findings"
                          columns={cols}
                          rows={d.items}
                          rowKey={(f) => f.id}
                          empty={
                            tab === "all" ? "No findings recorded." : "Nothing needs action here."
                          }
                        />
                      );
                    }}
                  </Loaded>
                  {open && (
                    <Detail
                      key={open}
                      id={open}
                      o={o}
                      onClose={() => setOpen(null)}
                      onChanged={list.reload}
                    />
                  )}
                </>
              )}
            </TabPanel>
          </>
        )}
      </Loaded>
    </div>
  );
}
function Issue({ o, onDone }: { o: Opts; onDone: () => void }) {
  const [f, setF] = useState({ ref: "", area: "", std: "", title: "", desc: "", sev: "", due: "" });
  const act = useAction(onDone);
  const days = f.sev ? o.defaultDueDays[f.sev] : null;
  const why =
    f.ref.trim().length < 3
      ? "Give the inspection reference."
      : !f.area
        ? "Choose the area."
        : f.title.trim().length < 5
          ? "Give a short title."
          : f.desc.trim().length < 30
            ? "Describe the finding (30 characters)."
            : !f.sev
              ? "Choose a severity."
              : "";
  return (
    <form className="max-w-2xl space-y-3" onSubmit={(e) => e.preventDefault()}>
      <Field
        label="Inspection reference"
        value={f.ref}
        onChange={(v) => setF({ ...f, ref: v })}
        max={100}
        hint="The visit or inspection this finding came from."
      />
      <SelectField
        label="Area"
        value={f.area}
        onChange={(v) => setF({ ...f, area: v })}
        blank="Choose…"
        options={o.areas}
      />
      <Field
        label="Standard or requirement (optional)"
        value={f.std}
        onChange={(v) => setF({ ...f, std: v })}
        max={200}
      />
      <Field label="Title" value={f.title} onChange={(v) => setF({ ...f, title: v })} max={200} />
      <Field
        label="What was found"
        value={f.desc}
        onChange={(v) => setF({ ...f, desc: v })}
        area
        rows={4}
        max={4000}
        hint="What you saw and where. At least 30 characters."
      />
      <SelectField
        label="Severity"
        value={f.sev}
        onChange={(v) => setF({ ...f, sev: v })}
        blank="Choose…"
        options={o.severities.map((s) => ({ id: s, label: words(s) }))}
      />
      <DateBox
        label="Response due (optional)"
        value={f.due}
        onChange={(v) => setF({ ...f, due: v })}
        hint={
          days
            ? `Left blank, it is ${days} days from today for a ${f.sev} finding.`
            : "Choose a severity to see the default."
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/inspection-findings`,
              "POST",
              {
                inspectionRef: f.ref,
                area: f.area,
                standardRef: f.std || null,
                title: f.title,
                description: f.desc,
                severity: f.sev,
                responseDue: f.due ? new Date(`${f.due}T23:59:59`).toISOString() : null,
              },
              "Finding issued. QA and the Principal have been told.",
            )
          }
        >
          Issue the finding
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </form>
  );
}
function Detail({
  id,
  o,
  onClose,
  onChanged,
}: {
  id: string;
  o: Opts;
  onClose: () => void;
  onChanged: () => void;
}) {
  const q = useGet<Finding & { responses: Resp[] }>(`${BASE}/inspection-findings/${id}`);
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    q.reload();
    onChanged();
  });
  const post = (p: string, body: unknown, ok: string) =>
    void act.run(`${BASE}/inspection-findings/${id}/${p}`, "POST", body, ok);
  return (
    <Loaded q={q}>
      {(f) => {
        const last = f.responses[f.responses.length - 1];
        const canWrite =
          o.canDraft &&
          (f.status === "issued" || f.status === "returned" || f.status === "response_drafted");
        return (
          <Card
            title={`${f.code}: ${f.title}`}
            action={
              <button type="button" className="min-h-[44px] text-sm underline" onClick={onClose}>
                Close
              </button>
            }
          >
            <p className="text-sm">{f.description}</p>
            <p className="mt-1 text-xs text-ink/70">
              {f.inspectionRef}
              {f.standardRef ? ` · ${f.standardRef}` : ""} · {words(f.severity)} · issued{" "}
              {day(f.issuedAt)} by {f.issuedBy} · response due {day(f.responseDue)}
            </p>
            {f.clock.state === "overdue" && (
              <Banner tone="danger" title={`The response is ${-f.clock.days} days overdue`} />
            )}
            {f.responses.map((r) => (
              <div key={r.id} className="mt-3 border-t pt-2">
                <p className="text-sm font-medium">
                  Response round {r.round}{" "}
                  <ToneBadge
                    text={words(r.state)}
                    tone={
                      r.state === "accepted" ? "ok" : r.state === "returned" ? "danger" : "neutral"
                    }
                  />
                </p>
                <p className="text-sm">{r.body}</p>
                {r.actionPlan.length > 0 && (
                  <table className="mt-1 w-full text-sm">
                    <caption className="sr-only">Action plan</caption>
                    <thead>
                      <tr className="text-left">
                        <th>Action</th>
                        <th>Owner</th>
                        <th>Due</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.actionPlan.map((a, i) => (
                        <tr key={i}>
                          <td>{a.action}</td>
                          <td>{a.owner}</td>
                          <td>{day(a.due)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <Hint>
                  Drafted by {r.draftedBy}
                  {r.submittedAt
                    ? ` · submitted by ${r.submittedBy} on ${when(r.submittedAt)}`
                    : ""}
                </Hint>
                {r.inspectorNote && (
                  <p className="text-sm">
                    Inspector ({r.decidedBy}): {r.inspectorNote}
                  </p>
                )}
              </div>
            ))}
            {f.closeNote && (
              <Banner tone="ok" title={`Closed ${day(f.closedAt)}`}>
                {f.closeNote}
              </Banner>
            )}
            {canWrite && (
              <DraftForm
                key={`${f.status}-${last?.id ?? "x"}`}
                f={f}
                last={last?.state === "draft" ? last : undefined}
                onSave={(body, actions) => post("draft", { body, actions }, "Draft saved.")}
                busy={act.busy}
              />
            )}
            {f.status === "response_drafted" && o.canSubmit && (
              <div className="mt-3">
                <ActionButton
                  busy={act.busy}
                  onClick={() => post("submit", {}, "Submitted to the inspector.")}
                >
                  Submit as the official response
                </ActionButton>
                <Hint>
                  Once submitted it can no longer be edited. Only the Principal or Deputy Principal
                  can submit.
                </Hint>
              </div>
            )}
            {f.status === "responded" && o.canIssue && (
              <div className="mt-3 space-y-3 border-t pt-3">
                <Field
                  label="Your note"
                  value={note}
                  onChange={setNote}
                  area
                  rows={3}
                  max={3000}
                  hint="Returning needs at least 20 characters saying what is missing."
                />
                <div className="flex flex-wrap gap-3">
                  <ActionButton
                    busy={act.busy}
                    disabled={note.trim().length < 5}
                    why="Add a short note."
                    onClick={() => post("judge", { accept: true, note }, "Accepted.")}
                  >
                    Accept the response
                  </ActionButton>
                  <ActionButton
                    kind="warn"
                    busy={act.busy}
                    disabled={note.trim().length < 20}
                    why="Say what is missing (20 characters)."
                    onClick={() =>
                      post("judge", { accept: false, note }, "Returned to the college.")
                    }
                  >
                    Return it
                  </ActionButton>
                </div>
              </div>
            )}
            {f.status === "accepted" && o.canIssue && (
              <div className="mt-3 space-y-3 border-t pt-3">
                <Field
                  label="How you confirmed the actions"
                  value={note}
                  onChange={setNote}
                  area
                  rows={2}
                  max={2000}
                  hint="At least 10 characters."
                />
                <ActionButton
                  busy={act.busy}
                  disabled={note.trim().length < 10}
                  why="Write at least 10 characters."
                  onClick={() => post("close", { note }, "Closed.")}
                >
                  Close the finding
                </ActionButton>
              </div>
            )}
            <Notice msg={act.msg} err={act.err} />
          </Card>
        );
      }}
    </Loaded>
  );
}
function DraftForm({
  f,
  last,
  onSave,
  busy,
}: {
  f: Finding;
  last?: Resp;
  onSave: (body: string, actions: { action: string; owner: string; due: string }[]) => void;
  busy: boolean;
}) {
  const [body, setBody] = useState(last?.body ?? "");
  const [rows, setRows] = useState<{ action: string; owner: string; due: string }[]>(
    last?.actionPlan.length ? last.actionPlan.map((a) => ({ ...a, due: a.due.slice(0, 10) })) : [],
  );
  const needPlan = f.severity === "major" || f.severity === "critical";
  const bad = rows.some((r) => r.action.trim().length < 10 || r.owner.trim().length < 2 || !r.due);
  const why =
    body.trim().length < 50
      ? "Write the response (50 characters)."
      : needPlan && !rows.length
        ? "A major or critical finding needs an action plan."
        : bad
          ? "Each action needs a description, an owner and a date."
          : "";
  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <p className="text-sm font-medium">
        {last ? "Edit the draft" : "Draft the official response"}
      </p>
      <Field
        label="Response"
        value={body}
        onChange={setBody}
        area
        rows={5}
        max={6000}
        hint="What the college accepts, disputes and will do. At least 50 characters."
      />
      <fieldset>
        <legend className="text-sm font-medium">Action plan{needPlan ? " (required)" : ""}</legend>
        {rows.map((r, i) => (
          <div key={i} className="mt-2 flex flex-wrap items-end gap-3">
            <Field
              label={`Action ${i + 1}`}
              value={r.action}
              onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, action: v } : x)))}
              max={500}
            />
            <Field
              label="Owner"
              value={r.owner}
              onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, owner: v } : x)))}
              max={200}
            />
            <DateBox
              label="Due"
              value={r.due}
              onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, due: v } : x)))}
            />
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="mt-2 min-h-[44px] text-sm underline"
          onClick={() => setRows([...rows, { action: "", owner: "", due: "" }])}
        >
          Add an action
        </button>
      </fieldset>
      <ActionButton
        busy={busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          onSave(
            body,
            rows.map((r) => ({
              action: r.action,
              owner: r.owner,
              due: new Date(`${r.due}T23:59:59`).toISOString(),
            })),
          )
        }
      >
        Save draft
      </ActionButton>
    </div>
  );
}
