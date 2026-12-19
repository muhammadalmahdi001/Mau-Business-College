// B3 DIR-018 — institutional policies from draft through approval, publication, review and retirement.
// Routes called: GET /registry-b3-workflow/policies{,/summary,/workflows,/:id}; POST /policies, /policies/:id/{edit,submit,publish,retire,reopen}
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, when, day, words } from "../ui51";
import { Card, Chip, Field, Figure, FigureRow, SearchBox } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";

const BASE = "/registry-b3-workflow";
type Row = {
  id: string;
  title: string;
  category: string;
  status: string;
  statusText: string;
  version: number;
  owner: string;
  review: string;
  nextReviewAt: string | null;
  updatedAt: string;
};
type Detail = {
  id: string;
  title: string;
  category: string;
  summary: string;
  documentUrl: string;
  status: string;
  statusText: string;
  version: number;
  reviewEveryMonths: number;
  nextReviewAt: string | null;
  review: string;
  owner: string;
  publishedBy: string;
  retireReason: string | null;
  approval: { status: string; stage: number } | null;
  events: { id: string; action: string; note: string | null; by: string; at: string }[];
};
type Summary = {
  draft: number;
  inReview: number;
  approved: number;
  published: number;
  retired: number;
  overdue: number;
};
type Flow = { id: string; name: string; category: string };
const CATS = ["academic", "financial", "hr", "it", "safeguarding", "quality", "other"].map((c) => ({
  id: c,
  label: words(c),
}));
const TABS = [
  { id: "list", label: "All policies" },
  { id: "new", label: "New policy" },
];
const STATUSES = ["", "draft", "in_review", "approved", "published", "rejected", "retired"];

export default function PolicyApprovalsScreen() {
  const [tab, setTab] = useState("list");
  const [status, setStatus] = useState("");
  const [text, setText] = useState("");
  const [picked, setPicked] = useState("");
  const summary = useGet<Summary>(`${BASE}/policies/summary`);
  const list = useGet<Row[]>(`${BASE}/policies${status ? `?status=${status}` : ""}`, [status]);
  const refresh = () => {
    list.reload();
    summary.reload();
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title="Policy approvals"
        intro="Write a policy, send it through the approval workflow, publish it, and keep its review date."
      />
      <Loaded q={summary}>
        {(s) => (
          <FigureRow>
            <Figure label="In approval" value={s.inReview} tone={s.inReview ? "warn" : "neutral"} />
            <Figure
              label="Approved, to publish"
              value={s.approved}
              tone={s.approved ? "warn" : "neutral"}
            />
            <Figure label="In force" value={s.published} tone="ok" />
            <Figure label="Review overdue" value={s.overdue} tone={s.overdue ? "danger" : "ok"} />
          </FigureRow>
        )}
      </Loaded>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Policies" />
      {tab === "new" && (
        <PolicyForm
          onSaved={(id) => {
            setTab("list");
            setPicked(id);
            refresh();
          }}
        />
      )}
      {tab === "list" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <div className="space-y-2">
            <SearchBox label="Find a policy" value={text} onChange={setText} />
            <div className="flex flex-wrap gap-1">
              {STATUSES.map((s) => (
                <Chip key={s || "all"} on={status === s} onClick={() => setStatus(s)}>
                  {s ? words(s) : "All"}
                </Chip>
              ))}
            </div>
            <Loaded q={list} empty={<Empty>No policies yet.</Empty>}>
              {(rows) => {
                const shown = rows.filter((r) =>
                  r.title.toLowerCase().includes(text.trim().toLowerCase()),
                );
                return shown.length === 0 ? (
                  <Empty>No policies match.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {shown.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          aria-pressed={picked === p.id}
                          onClick={() => setPicked(p.id)}
                          className={`min-h-[44px] w-full border p-3 text-left text-sm ${picked === p.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                        >
                          <span className="block font-medium">{p.title}</span>
                          <span className="block text-xs text-ink/65">
                            {words(p.category)} · version {p.version} · {p.owner}
                          </span>
                          <ToneBadge text={p.statusText} tone={tone(p.status)} />
                          {p.review === "overdue" && (
                            <ToneBadge text="Review overdue" tone="danger" />
                          )}
                          {p.review === "due_soon" && (
                            <ToneBadge text="Review due soon" tone="warn" />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                );
              }}
            </Loaded>
          </div>
          <div>
            {picked ? (
              <PolicyCase key={picked} id={picked} onChanged={refresh} />
            ) : (
              <Hint>Choose a policy to read it and see what you can do next.</Hint>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type Draft = {
  title: string;
  category: string;
  summary: string;
  documentUrl: string;
  months: string;
};
function PolicyForm({
  initial,
  onSaved,
  editId,
}: {
  initial?: Draft;
  onSaved: (id: string) => void;
  editId?: string;
}) {
  const [d, setD] = useState<Draft>(
    initial ?? { title: "", category: "academic", summary: "", documentUrl: "", months: "12" },
  );
  const [saved, setSaved] = useState("");
  const act = useAction();
  const set = (k: keyof Draft) => (v: string) => setD((x) => ({ ...x, [k]: v }));
  const months = Number(d.months);
  const why =
    d.title.trim().length < 5
      ? "Title needs at least 5 characters."
      : d.summary.trim().length < 20
        ? "Summary needs at least 20 characters."
        : !d.documentUrl.trim()
          ? "Add the document link."
          : !Number.isInteger(months) || months < 1 || months > 60
            ? "Review cycle is 1 to 60 months."
            : "";
  const save = async () => {
    const body = {
      title: d.title,
      category: d.category,
      summary: d.summary,
      documentUrl: d.documentUrl,
      reviewEveryMonths: months,
    };
    const ok = await act.run(
      editId ? `${BASE}/policies/${editId}/edit` : `${BASE}/policies`,
      "POST",
      body,
      "Policy saved.",
    );
    if (ok) {
      setSaved("done");
      onSaved(editId ?? "");
    }
  };
  return (
    <div className="max-w-2xl space-y-3">
      <Field label="Title" value={d.title} onChange={set("title")} max={160} required />
      <SelectField label="Category" value={d.category} onChange={set("category")} options={CATS} />
      <Field
        label="What is this policy for?"
        value={d.summary}
        onChange={set("summary")}
        area
        rows={4}
        max={2000}
        required
      />
      <Field
        label="Document link"
        value={d.documentUrl}
        onChange={set("documentUrl")}
        hint="A link to the policy document, or its path in the document store."
        required
      />
      <Field
        label="Review every (months)"
        value={d.months}
        onChange={set("months")}
        type="number"
      />
      <ActionButton busy={act.busy} disabled={!!why} why={why} onClick={() => void save()}>
        {editId ? "Save changes" : "Save as draft"}
      </ActionButton>
      <Notice msg={saved ? undefined : act.msg} err={act.err} />
    </div>
  );
}

function PolicyCase({ id, onChanged }: { id: string; onChanged: () => void }) {
  const q = useGet<Detail>(`${BASE}/policies/${id}`, [id]);
  const flows = useGet<Flow[]>(`${BASE}/policies/workflows`);
  const [flow, setFlow] = useState("");
  const [reason, setReason] = useState("");
  const [editing, setEditing] = useState(false);
  const act = useAction(() => {
    setReason("");
    setEditing(false);
    q.reload();
    onChanged();
  });
  const flowOpts = (flows.data ?? []).map((f) => ({
    id: f.id,
    label: `${f.name} (${words(f.category)})`,
  }));
  return (
    <Loaded q={q}>
      {(p) => (
        <div className="space-y-3">
          <h2 className="font-display text-lg">
            {p.title} <span className="text-sm text-ink/60">version {p.version}</span>
          </h2>
          <p className="text-sm text-ink/70">
            {words(p.category)} · owner {p.owner} ·{" "}
            <ToneBadge text={p.statusText} tone={tone(p.status)} />
          </p>
          {p.review === "overdue" && (
            <Banner tone="danger" title="Review overdue">
              The review date was {day(p.nextReviewAt)}. Reopen the policy for review.
            </Banner>
          )}
          {p.status === "published" && p.nextReviewAt && p.review !== "overdue" && (
            <Hint>
              Next review {day(p.nextReviewAt)} (every {p.reviewEveryMonths} months).
            </Hint>
          )}
          <Card title="What it is for">
            <p className="whitespace-pre-wrap text-sm">{p.summary}</p>
            <a
              className="mt-2 inline-block min-h-[44px] text-sm text-navy underline"
              href={p.documentUrl}
              target="_blank"
              rel="noreferrer"
            >
              Open the document
            </a>
          </Card>
          {p.approval && (
            <Hint>
              Approval request: {words(p.approval.status)}
              {p.approval.status === "in_progress" ? `, at stage ${p.approval.stage}` : ""}.
            </Hint>
          )}
          {p.retireReason && <Banner title="Retired because">{p.retireReason}</Banner>}
          {editing && (
            <PolicyForm
              editId={p.id}
              initial={{
                title: p.title,
                category: p.category,
                summary: p.summary,
                documentUrl: p.documentUrl,
                months: String(p.reviewEveryMonths),
              }}
              onSaved={() => {
                setEditing(false);
                q.reload();
                onChanged();
              }}
            />
          )}
          {!editing && (p.status === "draft" || p.status === "rejected") && (
            <ActionButton kind="plain" onClick={() => setEditing(true)}>
              Edit this policy
            </ActionButton>
          )}
          {(p.status === "draft" || p.status === "published") && (
            <Card title={p.status === "draft" ? "Send for approval" : "Reopen for review"}>
              <SelectField
                label="Approval workflow"
                value={flow}
                onChange={setFlow}
                options={flowOpts}
                blank="Choose the workflow"
              />
              <div className="mt-2">
                <ActionButton
                  busy={act.busy}
                  disabled={!flow}
                  why="Choose the approval workflow."
                  onClick={() =>
                    void act.run(
                      `${BASE}/policies/${p.id}/${p.status === "draft" ? "submit" : "reopen"}`,
                      "POST",
                      { definitionId: flow },
                      "Sent for approval.",
                    )
                  }
                >
                  {p.status === "draft" ? "Send for approval" : "Reopen and send for approval"}
                </ActionButton>
              </div>
            </Card>
          )}
          {p.status === "approved" && (
            <ActionButton
              busy={act.busy}
              onClick={() =>
                void act.run(
                  `${BASE}/policies/${p.id}/publish`,
                  "POST",
                  undefined,
                  "Published. The review date is set.",
                )
              }
            >
              Publish this policy
            </ActionButton>
          )}
          {p.status !== "retired" && p.status !== "in_review" && (
            <Card title="Retire this policy">
              <Field
                label="Why is it being retired?"
                value={reason}
                onChange={setReason}
                area
                rows={2}
                max={500}
              />
              <div className="mt-2">
                <ActionButton
                  kind="warn"
                  busy={act.busy}
                  disabled={reason.trim().length < 10}
                  why="Say why, in at least 10 characters."
                  onClick={() =>
                    void act.run(
                      `${BASE}/policies/${p.id}/retire`,
                      "POST",
                      { reason },
                      "Policy retired.",
                    )
                  }
                >
                  Retire policy
                </ActionButton>
              </div>
            </Card>
          )}
          <Notice msg={act.msg} err={act.err} />
          <Card title="History">
            <ul className="divide-y divide-line text-sm">
              {p.events.map((e) => (
                <li key={e.id} className="py-2">
                  <strong>{words(e.action)}</strong> · {e.by} · {when(e.at)}
                  {e.note && <span className="block text-ink/70">{e.note}</span>}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </Loaded>
  );
}
