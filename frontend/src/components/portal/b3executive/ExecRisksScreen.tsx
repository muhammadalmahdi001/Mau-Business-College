// B3 DIR-015 — risk register with heat map, scoring history and actions, plus incidents that escalate to the Principal.
// Routes called: GET /registry-b3-executive/risks{,/options,/legacy,/:id,/my-actions}, /incidents; POST /risks, /risks/:id/{rescore,status,close,actions}, /risks/legacy/:id/adopt, /risks/actions/:id/finish, /incidents, /incidents/:id/step
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "../b2hr/hrShared";
import { ActionButton, DateBox, SelectField } from "../b3shared";

const BASE = "/registry-b3-executive";
type Opt = { categories: string[]; incidentCategories: string[]; severities: string[] };
type Heat = { likelihood: number; impact: number; count: number; rating: string };
type Risk = {
  id: string;
  title: string;
  category: string;
  likelihood: number;
  impact: number;
  score: number;
  rating: string;
  owner: string;
  status: string;
  reviewDate: string;
  reviewOverdue: boolean;
  openActions: number;
  overdueActions: number;
};
type Register = {
  heatmap: Heat[];
  counts: { extreme: number; high: number; overdueReviews: number };
  rows: Risk[];
};
type Detail = {
  id: string;
  description: string;
  mitigation: string | null;
  likelihood: number;
  impact: number;
  closeNote: string | null;
  status: string;
  changes: {
    id: string;
    from: number | null;
    to: number;
    reason: string;
    by: string;
    at: string;
  }[];
  actions: {
    id: string;
    title: string;
    detail: string | null;
    owner: string;
    dueDate: string;
    status: string;
    outcome: string | null;
    overdue: boolean;
  }[];
  incidents: { id: string; ref: string; title: string; severity: string; status: string }[];
};
type Incident = {
  id: string;
  ref: string;
  title: string;
  description: string;
  category: string;
  severity: string;
  status: string;
  occurredAt: string;
  reportedBy: string;
  resolution: string | null;
  steps: { action: string; note: string | null; by: string; at: string }[];
};
const RT: Record<string, "ok" | "warn" | "danger"> = {
  low: "ok",
  medium: "warn",
  high: "danger",
  extreme: "danger",
};
const HEAT: Record<string, string> = {
  low: "bg-green-100",
  medium: "bg-yellow-100",
  high: "bg-orange-200",
  extreme: "bg-red-300",
};
const SEV: Record<string, "ok" | "warn" | "danger"> = {
  low: "ok",
  medium: "warn",
  high: "danger",
  critical: "danger",
};
const nums = [1, 2, 3, 4, 5].map((n) => ({ id: String(n), label: `${n}` }));

export default function ExecRisksScreen() {
  const [tab, setTab] = useState("register");
  const opts = useGet<Opt>(`${BASE}/risks/options`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Risks and incidents"
        intro="Likelihood and impact are each scored 1 to 5; their product is the score. High and critical incidents are escalated to the Principal automatically."
      />
      <Tabs
        label="Risks"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "register", label: "Risk register" },
          { id: "add", label: "Add a risk" },
          { id: "incidents", label: "Incidents" },
          { id: "report", label: "Report an incident" },
          { id: "mine", label: "My actions" },
        ]}
      />
      <Loaded q={opts}>
        {(o) => (
          <>
            {tab === "register" && (
              <TabPanel id="register">
                <RegisterView />
              </TabPanel>
            )}
            {tab === "add" && (
              <TabPanel id="add">
                <AddRisk opts={o} />
              </TabPanel>
            )}
            {tab === "incidents" && (
              <TabPanel id="incidents">
                <Incidents />
              </TabPanel>
            )}
            {tab === "report" && (
              <TabPanel id="report">
                <Report opts={o} />
              </TabPanel>
            )}
            {tab === "mine" && (
              <TabPanel id="mine">
                <Mine />
              </TabPanel>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

function RegisterView() {
  const [status, setStatus] = useState("active");
  const q = useGet<Register>(`${BASE}/risks?status=${status}`, [status]);
  const [open, setOpen] = useState("");
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {[
          ["active", "Active"],
          ["closed", "Closed"],
          ["all", "All"],
        ].map(([id, l]) => (
          <Chip key={id} on={status === id} onClick={() => setStatus(id)}>
            {l}
          </Chip>
        ))}
      </div>
      <Loaded q={q} empty={<Empty>No risks.</Empty>}>
        {(r) => (
          <>
            <FigureRow>
              <Figure
                label="Extreme"
                value={r.counts.extreme}
                tone={r.counts.extreme ? "danger" : "ok"}
              />
              <Figure label="High" value={r.counts.high} tone={r.counts.high ? "warn" : "ok"} />
              <Figure
                label="Reviews overdue"
                value={r.counts.overdueReviews}
                tone={r.counts.overdueReviews ? "warn" : "ok"}
              />
            </FigureRow>
            <Card title="Heat map (likelihood up, impact across)">
              <div className="grid grid-cols-5 gap-1" role="table" aria-label="Risk heat map">
                {r.heatmap.map((c) => (
                  <div
                    key={`${c.likelihood}-${c.impact}`}
                    role="cell"
                    className={`flex min-h-[44px] items-center justify-center text-sm ${HEAT[c.rating]}`}
                    aria-label={`Likelihood ${c.likelihood}, impact ${c.impact}: ${c.count} risks`}
                  >
                    {c.count || ""}
                  </div>
                ))}
              </div>
            </Card>
            {r.rows.length === 0 ? (
              <Empty>No risks here.</Empty>
            ) : (
              <ul className="space-y-3">
                {r.rows.map((x) => (
                  <li key={x.id}>
                    <Card title={x.title}>
                      <p className="text-sm">
                        <ToneBadge
                          text={`${words(x.rating)} · score ${x.score}`}
                          tone={RT[x.rating]}
                        />{" "}
                        {words(x.category)} · owner {x.owner} · {words(x.status)}
                      </p>
                      <p className="text-xs text-ink/65">
                        Review {when(x.reviewDate)}
                        {x.reviewOverdue ? " (overdue)" : ""} · {x.openActions} open action
                        {x.openActions === 1 ? "" : "s"}
                        {x.overdueActions ? `, ${x.overdueActions} overdue` : ""}
                      </p>
                      <ActionButton kind="plain" onClick={() => setOpen(open === x.id ? "" : x.id)}>
                        {open === x.id ? "Close" : "Open"}
                      </ActionButton>
                      {open === x.id && <RiskDetail id={x.id} onDone={q.reload} />}
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

function RiskDetail({ id, onDone }: { id: string; onDone: () => void }) {
  const q = useGet<Detail>(`${BASE}/risks/${id}`, [id]);
  const done = () => {
    q.reload();
    onDone();
  };
  return <Loaded q={q}>{(d) => <Body d={d} id={id} onDone={done} />}</Loaded>;
}

function Body({ d, id, onDone }: { d: Detail; id: string; onDone: () => void }) {
  const [l, setL] = useState(String(d.likelihood));
  const [i, setI] = useState(String(d.impact));
  const [why, setWhy] = useState("");
  const [closeNote, setCloseNote] = useState("");
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState<Person | null>(null);
  const [due, setDue] = useState("");
  const act = useAction(() => {
    setWhy("");
    setCloseNote("");
    setTitle("");
    setOwner(null);
    setDue("");
    onDone();
  });
  const closed = d.status === "closed";
  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <p className="text-sm">{d.description}</p>
      {d.mitigation && <p className="text-sm text-ink/80">Mitigation: {d.mitigation}</p>}
      {d.incidents.length > 0 && (
        <p className="text-sm">
          Linked incidents: {d.incidents.map((x) => `${x.ref} (${x.severity})`).join(", ")}
        </p>
      )}
      <div>
        <p className="text-sm font-medium">Actions</p>
        {d.actions.length === 0 ? (
          <Hint>No actions yet.</Hint>
        ) : (
          <ul className="text-sm">
            {d.actions.map((a) => (
              <li key={a.id}>
                {a.title} · {a.owner} · due {when(a.dueDate)} ·{" "}
                {a.overdue ? <ToneBadge text="Overdue" tone="danger" /> : words(a.status)}
                {a.outcome ? ` · ${a.outcome}` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="text-sm font-medium">Score history</p>
        <ul className="text-sm">
          {d.changes.map((c) => (
            <li key={c.id}>
              {when(c.at)}: {c.from ?? "new"} → {c.to} by {c.by}. {c.reason}
            </li>
          ))}
        </ul>
      </div>
      {!closed && (
        <>
          <div className="grid gap-2 sm:grid-cols-4 sm:items-end">
            <SelectField label="Likelihood" value={l} onChange={setL} options={nums} />
            <SelectField label="Impact" value={i} onChange={setI} options={nums} />
            <div className="sm:col-span-2">
              <Field label="Why is the score changing?" value={why} onChange={setWhy} max={500} />
            </div>
          </div>
          <ActionButton
            busy={act.busy}
            disabled={
              why.trim().length < 10 || (Number(l) === d.likelihood && Number(i) === d.impact)
            }
            why={
              Number(l) === d.likelihood && Number(i) === d.impact
                ? "Change the score first."
                : "Give a reason of at least 10 characters."
            }
            onClick={() =>
              void act.run(
                `${BASE}/risks/${id}/rescore`,
                "POST",
                { likelihood: Number(l), impact: Number(i), reason: why },
                "Score updated.",
              )
            }
          >
            Re-score
          </ActionButton>
          <div className="space-y-2 border-t pt-2">
            <p className="text-sm font-medium">Add an action</p>
            <Field label="What will be done" value={title} onChange={setTitle} max={200} />
            <StaffPicker base={BASE} picked={owner?.id} onPick={setOwner} />
            <DateBox label="Due on" value={due} onChange={setDue} />
            <ActionButton
              busy={act.busy}
              disabled={title.trim().length < 5 || !owner || !due}
              why="Describe the action, choose an owner and a date."
              onClick={() =>
                void act.run(
                  `${BASE}/risks/${id}/actions`,
                  "POST",
                  { title, ownerId: owner?.id, dueDate: due },
                  "Action added.",
                )
              }
            >
              Add action
            </ActionButton>
          </div>
          <div className="space-y-2 border-t pt-2">
            <Field
              label="Why can this risk be closed?"
              value={closeNote}
              onChange={setCloseNote}
              max={500}
              hint="All actions must be finished first."
            />
            <div className="flex flex-wrap gap-2">
              <ActionButton
                kind="warn"
                busy={act.busy}
                disabled={closeNote.trim().length < 10}
                why="Give a reason of at least 10 characters."
                onClick={() =>
                  void act.run(
                    `${BASE}/risks/${id}/close`,
                    "POST",
                    { note: closeNote },
                    "Risk closed.",
                  )
                }
              >
                Close risk
              </ActionButton>
              <ActionButton
                kind="plain"
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    `${BASE}/risks/${id}/status`,
                    "POST",
                    { to: "accepted" },
                    "Marked as accepted.",
                  )
                }
              >
                Accept the risk
              </ActionButton>
            </div>
          </div>
        </>
      )}
      {closed && d.closeNote && (
        <Banner tone="ok" title="Closed">
          {d.closeNote}
        </Banner>
      )}
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function AddRisk({ opts }: { opts: Opt }) {
  const legacy = useGet<
    { id: string; title: string; category: string; likelihood: string; impact: string }[]
  >(`${BASE}/risks/legacy`);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [cat, setCat] = useState("");
  const [l, setL] = useState("3");
  const [i, setI] = useState("3");
  const [mit, setMit] = useState("");
  const [review, setReview] = useState("");
  const [owner, setOwner] = useState<Person | null>(null);
  const act = useAction(() => {
    setTitle("");
    setDesc("");
    setMit("");
    setOwner(null);
    legacy.reload();
  });
  const adopt = useAction(legacy.reload);
  const why =
    title.trim().length < 5
      ? "Add a title."
      : desc.trim().length < 20
        ? "Describe the risk in at least 20 characters."
        : !cat
          ? "Choose a category."
          : !owner
            ? "Choose the owner."
            : !review
              ? "Choose the review date."
              : "";
  return (
    <>
      <Card title="Add a risk">
        <div className="space-y-3">
          <Field label="Title" value={title} onChange={setTitle} max={160} />
          <Field
            label="What could go wrong, and why it matters"
            value={desc}
            onChange={setDesc}
            area
            rows={3}
            max={1500}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              label="Category"
              value={cat}
              onChange={setCat}
              blank="Choose…"
              options={opts.categories.map((c) => ({ id: c, label: words(c) }))}
            />
            <SelectField label="Likelihood (1 to 5)" value={l} onChange={setL} options={nums} />
            <SelectField label="Impact (1 to 5)" value={i} onChange={setI} options={nums} />
          </div>
          <p className="text-sm">
            Score: <strong>{Number(l) * Number(i)}</strong>
          </p>
          <Field
            label="What is being done about it"
            value={mit}
            onChange={setMit}
            area
            rows={2}
            max={1000}
          />
          <DateBox label="Next review on" value={review} onChange={setReview} />
          <div>
            <p className="text-sm font-medium">Owner {owner ? `: ${owner.name}` : ""}</p>
            <StaffPicker base={BASE} picked={owner?.id} onPick={setOwner} />
          </div>
          <ActionButton
            busy={act.busy}
            disabled={!!why}
            why={why}
            onClick={() =>
              void act.run(
                `${BASE}/risks`,
                "POST",
                {
                  title,
                  description: desc,
                  category: cat,
                  likelihood: Number(l),
                  impact: Number(i),
                  ownerId: owner?.id,
                  mitigation: mit || undefined,
                  reviewDate: review,
                },
                "Risk added. The owner has been told.",
              )
            }
          >
            Add risk
          </ActionButton>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={legacy}>
        {(rows) =>
          rows.length === 0 ? null : (
            <Card title="Bring across from the earlier risk register">
              <Hint>
                Low, medium and high are read as 2, 3 and 4. Choose a review date, then bring each
                one across.
              </Hint>
              <div className="my-2 max-w-xs">
                <DateBox label="Review date for these" value={review} onChange={setReview} />
              </div>
              <ul className="divide-y text-sm">
                {rows.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {x.title} ({x.likelihood} / {x.impact})
                    </span>
                    <ActionButton
                      kind="plain"
                      busy={adopt.busy}
                      disabled={!review}
                      why="Choose a review date first."
                      onClick={() =>
                        void adopt.run(
                          `${BASE}/risks/legacy/${x.id}/adopt`,
                          "POST",
                          { reviewDate: review },
                          "Brought across.",
                        )
                      }
                    >
                      Bring across
                    </ActionButton>
                  </li>
                ))}
              </ul>
              <Notice msg={adopt.msg} err={adopt.err} />
            </Card>
          )
        }
      </Loaded>
    </>
  );
}

function Incidents() {
  const [status, setStatus] = useState("open");
  const q = useGet<Incident[]>(`${BASE}/incidents?status=${status}`, [status]);
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {[
          ["open", "Not resolved"],
          ["escalated", "Escalated"],
          ["resolved", "Resolved"],
          ["all", "All"],
        ].map(([id, l]) => (
          <Chip key={id} on={status === id} onClick={() => setStatus(id)}>
            {l}
          </Chip>
        ))}
      </div>
      <Loaded q={q} empty={<Empty>No incidents.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No incidents here.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((x) => (
                <li key={x.id}>
                  <IncidentCard x={x} onDone={q.reload} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function IncidentCard({ x, onDone }: { x: Incident; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    onDone();
  });
  const step = (action: string, ok: string) =>
    void act.run(`${BASE}/incidents/${x.id}/step`, "POST", { action, note }, ok);
  return (
    <Card title={`${x.ref}: ${x.title}`}>
      <p className="text-sm">
        <ToneBadge text={words(x.severity)} tone={SEV[x.severity]} /> {words(x.status)} ·{" "}
        {words(x.category)} · {when(x.occurredAt)} · reported by {x.reportedBy}
      </p>
      <p className="mt-1 text-sm">{x.description}</p>
      <ol className="mt-2 text-xs text-ink/70">
        {x.steps.map((s, n) => (
          <li key={n}>
            {when(s.at)} · {words(s.action)} · {s.by}
            {s.note ? `: ${s.note}` : ""}
          </li>
        ))}
      </ol>
      {x.status !== "resolved" && (
        <div className="mt-2 space-y-2 border-t pt-2">
          <Field
            label="Note, escalation reason or resolution"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={800}
          />
          <div className="flex flex-wrap gap-2">
            <ActionButton
              kind="plain"
              busy={act.busy}
              disabled={note.trim().length < 5}
              why="Write a note."
              onClick={() => step("note", "Note added.")}
            >
              Add note
            </ActionButton>
            {x.status !== "escalated" && (
              <ActionButton
                kind="plain"
                busy={act.busy}
                onClick={() => step("escalate", "Escalated.")}
              >
                Escalate
              </ActionButton>
            )}
            <ActionButton
              busy={act.busy}
              disabled={note.trim().length < 10}
              why="Say how it was resolved, in 10 characters or more."
              onClick={() => step("resolve", "Resolved.")}
            >
              Mark resolved
            </ActionButton>
          </div>
        </div>
      )}
      {x.resolution && (
        <Banner tone="ok" title="Resolved">
          {x.resolution}
        </Banner>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}

function Report({ opts }: { opts: Opt }) {
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [cat, setCat] = useState("");
  const [sev, setSev] = useState("");
  const [when_, setWhen] = useState("");
  const act = useAction(() => {
    setTitle("");
    setDesc("");
    setCat("");
    setSev("");
    setWhen("");
  });
  const why =
    title.trim().length < 5
      ? "Add a title."
      : desc.trim().length < 20
        ? "Describe what happened in at least 20 characters."
        : !cat
          ? "Choose a category."
          : !sev
            ? "Choose a severity."
            : !when_
              ? "Say when it happened."
              : "";
  return (
    <Card title="Report an incident">
      <div className="space-y-3">
        <Field label="Title" value={title} onChange={setTitle} max={160} />
        <Field
          label="What happened"
          value={desc}
          onChange={setDesc}
          area
          rows={4}
          max={1500}
          hint="Keep personal details out. Describe what happened and where."
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label="Kind"
            value={cat}
            onChange={setCat}
            blank="Choose…"
            options={opts.incidentCategories.map((c) => ({ id: c, label: words(c) }))}
          />
          <SelectField
            label="Severity"
            value={sev}
            onChange={setSev}
            blank="Choose…"
            options={opts.severities.map((c) => ({ id: c, label: words(c) }))}
          />
          <DateBox label="Happened on" value={when_} onChange={setWhen} />
        </div>
        <Hint>High and critical incidents go straight to the Principal and Deputy Principal.</Hint>
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/incidents`,
              "POST",
              { title, description: desc, category: cat, severity: sev, occurredAt: when_ },
              "Reported.",
            )
          }
        >
          Report incident
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function Mine() {
  const q = useGet<
    { id: string; title: string; risk: string; dueDate: string; overdue: boolean }[]
  >(`${BASE}/risks/my-actions`);
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    q.reload();
  });
  return (
    <Loaded q={q} empty={<Empty>You have no risk actions.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>You have no risk actions.</Empty>
        ) : (
          <>
            <Field
              label="What was done (for the action you close)"
              value={note}
              onChange={setNote}
              max={500}
            />
            <ul className="space-y-3">
              {rows.map((a) => (
                <li key={a.id}>
                  <Card title={a.title}>
                    <p className="text-sm">
                      {a.risk} · due {when(a.dueDate)}{" "}
                      {a.overdue && <ToneBadge text="Overdue" tone="danger" />}
                    </p>
                    <ActionButton
                      busy={act.busy}
                      disabled={note.trim().length < 5}
                      why="Write what was done first."
                      onClick={() =>
                        void act.run(
                          `${BASE}/risks/actions/${a.id}/finish`,
                          "POST",
                          { to: "done", outcome: note },
                          "Action closed.",
                        )
                      }
                    >
                      Mark done
                    </ActionButton>
                  </Card>
                </li>
              ))}
            </ul>
            <Notice msg={act.msg} err={act.err} />
          </>
        )
      }
    </Loaded>
  );
}
