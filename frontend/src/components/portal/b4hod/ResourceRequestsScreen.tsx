// B4 HOD-012 — programme resource requests: department head asks, Finance endorses against department headroom, the Principal decides.
// Routes called: GET /registry-b4-hod/resource-requests[/options|/:id]; POST /resource-requests, /:id/{submit,withdraw,endorse,decide,fulfil}
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, day, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { TwoStep } from "../ui56";

const BASE = "/registry-b4-hod";
const kes = (n: number | null | undefined) => `KES ${(n ?? 0).toLocaleString("en-KE")}`;
type Item = { name: string; qty: number; unitKes: number };
type Opts = {
  programmes: { id: string; name: string }[];
  department: string | null;
  kinds: { id: string; label: string }[];
  priorities: string[];
  principalOnlyAbove: number;
  canRequest: boolean;
};
type Req = {
  id: string;
  code: string;
  programme: string;
  department: string;
  kind: string;
  title: string;
  justification: string;
  items: Item[];
  totalKes: number;
  priority: string;
  studentsAffected: number;
  neededBy: string;
  status: string;
  requestedBy: string;
  endorsedBy: string;
  endorseNote: string | null;
  headroomKes: number | null;
  decidedBy: string;
  decisionNote: string | null;
  approvedKes: number | null;
};
type List = { items: Req[]; tally: { open: number; approvedKes: number } };
type Detail = Req & {
  headroom: { period: string; budget: number; spent: number; headroom: number };
  overBudget: boolean;
  noBudget: boolean;
  principalOnly: boolean;
  events: { id: string; action: string; note: string | null; by: string; at: string }[];
};
const ST: Record<string, [string, "ok" | "warn" | "danger" | "neutral"]> = {
  draft: ["Draft", "neutral"],
  submitted: ["Waiting for Finance", "warn"],
  endorsed: ["Waiting for the Principal", "warn"],
  approved: ["Approved", "ok"],
  partly_approved: ["Partly approved", "ok"],
  rejected: ["Rejected", "danger"],
  withdrawn: ["Withdrawn", "neutral"],
  fulfilled: ["Received", "ok"],
};
const PRI: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  low: "neutral",
  normal: "neutral",
  high: "warn",
  critical: "danger",
};

export default function ResourceRequestsScreen() {
  const opts = useGet<Opts>(`${BASE}/resource-requests/options`);
  const [tab, setTab] = useState("mine");
  const [open, setOpen] = useState<string | null>(null);
  const scope = "all";
  const list = useGet<List>(
    `${BASE}/resource-requests?scope=${tab === "queue" ? "queue" : tab === "mine" ? "mine" : scope}`,
  );
  const cols: Column<Req>[] = [
    {
      key: "c",
      head: "Reference",
      cell: (r) => (
        <button type="button" className="underline" onClick={() => setOpen(r.id)}>
          {r.code}
        </button>
      ),
      sort: (r) => r.code,
    },
    {
      key: "t",
      head: "Request",
      cell: (r) => (
        <span>
          <strong>{r.title}</strong>
          <br />
          <span className="text-xs">
            {r.programme} · {r.department}
          </span>
        </span>
      ),
    },
    {
      key: "k",
      head: "Cost",
      cell: (r) => kes(r.totalKes),
      sort: (r) => r.totalKes,
      align: "right",
    },
    {
      key: "p",
      head: "Priority",
      cell: (r) => <ToneBadge text={words(r.priority)} tone={PRI[r.priority] ?? "neutral"} />,
    },
    { key: "n", head: "Needed by", cell: (r) => day(r.neededBy), sort: (r) => r.neededBy },
    {
      key: "s",
      head: "Status",
      cell: (r) => (
        <ToneBadge
          text={(ST[r.status] ?? [words(r.status)])[0]}
          tone={(ST[r.status] ?? ["", "neutral"])[1] as "ok"}
        />
      ),
      sort: (r) => r.status,
    },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Programme resource requests"
        intro="Ask for equipment, materials, software or other resources for a programme. Finance checks the department's budget headroom, then the Principal decides. Requests above KES 200,000 need the Principal personally."
      />
      <Loaded q={list}>
        {(d) => (
          <FigureRow>
            <Figure label="Waiting for a decision" value={d.tally.open} />
            <Figure label="Approved so far in this list" value={kes(d.tally.approvedKes)} />
          </FigureRow>
        )}
      </Loaded>
      <Loaded q={opts}>
        {(o) => (
          <>
            <Tabs
              label="Resource requests"
              value={tab}
              onChange={(t) => {
                setTab(t);
                setOpen(null);
              }}
              tabs={[
                { id: "mine", label: "My requests" },
                ...(o.canRequest ? [{ id: "new", label: "New request" }] : []),
                { id: "queue", label: "Needs my action" },
                { id: "all", label: "Everything I can see" },
              ]}
            />
            {tab === "new" ? (
              <TabPanel id="new">
                <NewRequest
                  o={o}
                  onDone={() => {
                    list.reload();
                    setTab("mine");
                  }}
                />
              </TabPanel>
            ) : (
              <TabPanel id={tab}>
                {tab === "all" && (
                  <div className="mb-2">
                    <Hint>
                      Department heads see their own department; Finance and the Principal see every
                      department.
                    </Hint>
                  </div>
                )}
                <Loaded q={list} empty={<Empty>Nothing here.</Empty>}>
                  {(d) =>
                    d.items.length === 0 ? (
                      <Empty>
                        {tab === "queue" ? "Nothing needs your action." : "No requests."}
                      </Empty>
                    ) : (
                      <DataTable
                        caption="Resource requests"
                        columns={cols}
                        rows={d.items}
                        rowKey={(r) => r.id}
                      />
                    )
                  }
                </Loaded>
                {open && (
                  <RequestDetail
                    key={open}
                    id={open}
                    onClose={() => setOpen(null)}
                    onChanged={list.reload}
                  />
                )}
              </TabPanel>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

function NewRequest({ o, onDone }: { o: Opts; onDone: () => void }) {
  const [f, setF] = useState({
    programmeId: "",
    kind: "",
    title: "",
    justification: "",
    priority: "normal",
    students: "0",
    needed: "",
  });
  const [items, setItems] = useState<{ name: string; qty: string; unit: string }[]>([
    { name: "", qty: "1", unit: "" },
  ]);
  const act = useAction(onDone);
  const total = items.reduce(
    (a, i) => a + (Math.floor(Number(i.qty)) || 0) * (Math.floor(Number(i.unit)) || 0),
    0,
  );
  const need = total > 100_000 ? 100 : 30;
  const why = !f.programmeId
    ? "Choose the programme."
    : !f.kind
      ? "Choose the kind of resource."
      : f.title.trim().length < 5
        ? "Give a short title."
        : items.some((i) => i.name.trim().length < 2 || !(Number(i.qty) >= 1))
          ? "Each item needs a name and a quantity."
          : total <= 0
            ? "Enter unit costs."
            : f.justification.trim().length < need
              ? `The justification needs at least ${need} characters.`
              : !f.needed
                ? "Choose the date it is needed."
                : f.priority === "critical" && !(Number(f.students) > 0)
                  ? "A critical request must say how many students are affected."
                  : "";
  const send = (submit: boolean) =>
    void act.run(
      `${BASE}/resource-requests`,
      "POST",
      {
        programmeId: f.programmeId,
        kind: f.kind,
        title: f.title,
        justification: f.justification,
        items: items.map((i) => ({
          name: i.name,
          qty: Math.floor(Number(i.qty)),
          unitKes: Math.floor(Number(i.unit) || 0),
        })),
        priority: f.priority,
        studentsAffected: Math.floor(Number(f.students) || 0),
        neededBy: new Date(`${f.needed}T12:00:00`).toISOString(),
        submit,
      },
      submit ? "Sent to Finance." : "Saved as a draft.",
    );
  return (
    <form className="max-w-3xl space-y-3" onSubmit={(e) => e.preventDefault()}>
      <p className="text-sm text-ink/70">
        Department: <strong>{o.department}</strong>
      </p>
      <SelectField
        label="Programme"
        value={f.programmeId}
        onChange={(v) => setF({ ...f, programmeId: v })}
        blank="Choose…"
        options={o.programmes.map((p) => ({ id: p.id, label: p.name }))}
      />
      <SelectField
        label="What kind of resource"
        value={f.kind}
        onChange={(v) => setF({ ...f, kind: v })}
        blank="Choose…"
        options={o.kinds}
      />
      <Field label="Title" value={f.title} onChange={(v) => setF({ ...f, title: v })} max={200} />
      <fieldset>
        <legend className="text-sm font-medium">Items</legend>
        {items.map((it, i) => (
          <div key={i} className="mt-2 flex flex-wrap items-end gap-3">
            <Field
              label={`Item ${i + 1}`}
              value={it.name}
              onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, name: v } : x)))}
              max={200}
            />
            <NumberBox
              label="Quantity"
              value={it.qty}
              onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, qty: v } : x)))}
              min={1}
            />
            <NumberBox
              label="Cost each (KES)"
              value={it.unit}
              onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, unit: v } : x)))}
              min={0}
            />
            {items.length > 1 && (
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                onClick={() => setItems(items.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="mt-2 min-h-[44px] text-sm underline"
          onClick={() => setItems([...items, { name: "", qty: "1", unit: "" }])}
        >
          Add an item
        </button>
        <p className="mt-1 text-sm font-medium" aria-live="polite">
          Total: {kes(total)}
          {total > o.principalOnlyAbove ? " (needs the Principal)" : ""}
        </p>
      </fieldset>
      <Field
        label="Why is it needed"
        value={f.justification}
        onChange={(v) => setF({ ...f, justification: v })}
        area
        rows={3}
        max={4000}
        hint={`At least ${need} characters.`}
      />
      <SelectField
        label="Priority"
        value={f.priority}
        onChange={(v) => setF({ ...f, priority: v })}
        options={o.priorities.map((p) => ({ id: p, label: words(p) }))}
      />
      <NumberBox
        label="Students affected"
        value={f.students}
        onChange={(v) => setF({ ...f, students: v })}
        min={0}
      />
      <DateBox label="Needed by" value={f.needed} onChange={(v) => setF({ ...f, needed: v })} />
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton busy={act.busy} disabled={!!why} why={why} onClick={() => send(true)}>
          Send to Finance
        </ActionButton>
        <ActionButton
          kind="plain"
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() => send(false)}
        >
          Save as draft
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </form>
  );
}

function RequestDetail({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const q = useGet<Detail>(`${BASE}/resource-requests/${id}`);
  const [note, setNote] = useState("");
  const [part, setPart] = useState("");
  const act = useAction(() => {
    setNote("");
    setPart("");
    q.reload();
    onChanged();
  });
  const post = (p: string, body: unknown, ok: string) =>
    void act.run(`${BASE}/resource-requests/${id}/${p}`, "POST", body, ok);
  const n10 = note.trim().length >= 10;
  return (
    <Loaded q={q}>
      {(r) => (
        <Card
          title={`${r.code}: ${r.title}`}
          action={
            <button type="button" className="text-sm underline" onClick={onClose}>
              Close
            </button>
          }
        >
          <p className="text-sm">{r.justification}</p>
          <p className="mt-1 text-sm text-ink/70">
            {r.programme} · {r.department} · by {r.requestedBy} · needed {day(r.neededBy)} ·{" "}
            {r.studentsAffected} students
          </p>
          <table className="mt-2 w-full text-sm">
            <caption className="sr-only">Items</caption>
            <thead>
              <tr className="text-left">
                <th>Item</th>
                <th className="text-right">Qty</th>
                <th className="text-right">Each</th>
                <th className="text-right">Line</th>
              </tr>
            </thead>
            <tbody>
              {r.items.map((i, k) => (
                <tr key={k}>
                  <td>{i.name}</td>
                  <td className="text-right">{i.qty}</td>
                  <td className="text-right">{kes(i.unitKes)}</td>
                  <td className="text-right">{kes(i.qty * i.unitKes)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={3} className="text-right">
                  Total
                </th>
                <td className="text-right font-semibold">{kes(r.totalKes)}</td>
              </tr>
            </tfoot>
          </table>
          {r.noBudget ? (
            <Banner tone="warn" title="No approved budget for this department">
              There is no approved {r.headroom.period} budget recorded for {r.department}.
            </Banner>
          ) : (
            <Banner
              tone={r.overBudget ? "warn" : "ok"}
              title={`Department headroom for ${r.headroom.period}: ${kes(r.headroom.headroom)}`}
            >
              Budget {kes(r.headroom.budget)}, spent {kes(r.headroom.spent)} (tagged expenses).
              {r.overBudget ? " This request is more than the headroom." : ""}
            </Banner>
          )}
          {r.endorseNote && (
            <p className="mt-2 text-sm">
              Finance ({r.endorsedBy}): {r.endorseNote}
            </p>
          )}
          {r.decisionNote && (
            <p className="mt-1 text-sm">
              Decision ({r.decidedBy}): {r.decisionNote}
              {r.approvedKes != null ? ` Approved ${kes(r.approvedKes)}.` : ""}
            </p>
          )}
          <div className="mt-3 space-y-3 border-t pt-3">
            {["draft", "submitted", "endorsed", "approved", "partly_approved"].includes(
              r.status,
            ) && (
              <Field
                label="Note"
                value={note}
                onChange={setNote}
                area
                rows={2}
                max={2000}
                hint="At least 10 characters for a decision, 5 for a withdrawal or receipt."
              />
            )}
            {r.status === "endorsed" && (
              <NumberBox
                label="Amount to approve if approving only part (KES)"
                value={part}
                onChange={setPart}
                min={1}
              />
            )}
            <div className="flex flex-wrap items-center gap-3">
              {r.status === "draft" && (
                <ActionButton
                  busy={act.busy}
                  onClick={() => post("submit", {}, "Sent to Finance.")}
                >
                  Send to Finance
                </ActionButton>
              )}
              {r.status === "submitted" && (
                <>
                  <ActionButton
                    busy={act.busy}
                    disabled={!n10}
                    why="Write a note."
                    onClick={() =>
                      post(
                        "endorse",
                        { endorse: true, note },
                        "Endorsed. The Principal has been told.",
                      )
                    }
                  >
                    Endorse (Finance)
                  </ActionButton>
                  <ActionButton
                    kind="warn"
                    busy={act.busy}
                    disabled={!n10}
                    why="Write a note."
                    onClick={() => post("endorse", { endorse: false, note }, "Rejected.")}
                  >
                    Reject (Finance)
                  </ActionButton>
                </>
              )}
              {r.status === "endorsed" && (
                <>
                  <ActionButton
                    busy={act.busy}
                    disabled={!n10}
                    why="Write a note."
                    onClick={() => post("decide", { outcome: "approved", note }, "Approved.")}
                  >
                    Approve in full
                  </ActionButton>
                  <ActionButton
                    kind="plain"
                    busy={act.busy}
                    disabled={!n10 || !(Number(part) > 0)}
                    why="Write a note and the amount."
                    onClick={() =>
                      post(
                        "decide",
                        { outcome: "partly_approved", approvedKes: Math.floor(Number(part)), note },
                        "Part approved.",
                      )
                    }
                  >
                    Approve part
                  </ActionButton>
                  <ActionButton
                    kind="warn"
                    busy={act.busy}
                    disabled={!n10}
                    why="Write a note."
                    onClick={() => post("decide", { outcome: "rejected", note }, "Rejected.")}
                  >
                    Reject
                  </ActionButton>
                </>
              )}
              {["approved", "partly_approved"].includes(r.status) && (
                <ActionButton
                  busy={act.busy}
                  disabled={note.trim().length < 5}
                  why="Say what was received."
                  onClick={() => post("fulfil", { note }, "Marked as received.")}
                >
                  Mark as received
                </ActionButton>
              )}
              {["draft", "submitted", "endorsed"].includes(r.status) && (
                <TwoStep
                  label="Withdraw"
                  sure="Yes, withdraw"
                  danger
                  disabled={note.trim().length < 5}
                  onYes={() => post("withdraw", { note }, "Withdrawn.")}
                />
              )}
            </div>
            <Notice msg={act.msg} err={act.err} />
          </div>
          <ol className="mt-3 space-y-1 text-sm" aria-label="History">
            {r.events.map((x) => (
              <li key={x.id}>
                {when(x.at)} · {words(x.action)} · {x.by}
                {x.note ? ` — ${x.note}` : ""}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </Loaded>
  );
}
