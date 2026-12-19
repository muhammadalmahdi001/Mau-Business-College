// B4 QMS-018 — root-cause analysis for corrective actions: five whys, cause diagram, root-cause statement, review by a second person.
// Routes called: GET /registry-b4-qa/root-cause/{actions,patterns,action/:id}; POST /root-cause/action/:id/save, /root-cause/:id/{submit,review}
import { useEffect, useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, day, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow, Check } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";

const BASE = "/registry-b4-qa";
type Why = { question: string; answer: string };
type Cause = { category: string; cause: string; evidence: string; isRoot: boolean };
type Row = {
  id: string;
  description: string;
  status: string;
  dueDate: string | null;
  overdue: boolean;
  assignee: string;
  analysisId: string | null;
  analysisCode: string | null;
  analysisStatus: string;
};
type Actions = {
  items: Row[];
  tally: { none: number; draft: number; submitted: number; accepted: number };
};
type Analysis = {
  id: string;
  code: string;
  problem: string;
  method: string;
  whys: Why[];
  causes: Cause[];
  rootCause: string;
  rootCategory: string | null;
  verification: string;
  recurrenceRisk: string;
  status: string;
  analyst: string;
  reviewer: string;
  reviewNote: string | null;
  warnings: string[];
  events: { id: string; action: string; note: string | null; by: string; at: string }[];
};
type ForAction = {
  action: {
    id: string;
    description: string;
    status: string;
    dueDate: string | null;
    assignee: string;
  };
  analysis: Analysis | null;
  categories: { id: string; label: string }[];
  canReview: boolean;
};
const STATUS: Record<string, [string, "ok" | "warn" | "danger" | "neutral"]> = {
  none: ["No analysis yet", "warn"],
  draft: ["Draft", "neutral"],
  returned: ["Returned for changes", "danger"],
  submitted: ["With reviewer", "warn"],
  accepted: ["Accepted", "ok"],
};

export default function RootCauseScreen() {
  const [tab, setTab] = useState("actions");
  const [open, setOpen] = useState<string | null>(null);
  const list = useGet<Actions>(`${BASE}/root-cause/actions`);
  const pat = useGet<{
    accepted: number;
    byCategory: { category: string; label: string; count: number }[];
    highRisk: number;
  }>(`${BASE}/root-cause/patterns`);
  const cols: Column<Row>[] = [
    {
      key: "d",
      head: "Corrective action",
      cell: (r) => (
        <button type="button" className="text-left underline" onClick={() => setOpen(r.id)}>
          {r.description}
        </button>
      ),
      sort: (r) => r.description,
    },
    { key: "a", head: "Assigned to", cell: (r) => r.assignee },
    {
      key: "due",
      head: "Due",
      cell: (r) => (
        <span>
          {day(r.dueDate)}
          {r.overdue ? " (overdue)" : ""}
        </span>
      ),
      sort: (r) => r.dueDate ?? "",
    },
    {
      key: "s",
      head: "Analysis",
      cell: (r) => (
        <ToneBadge
          text={(STATUS[r.analysisStatus] ?? [words(r.analysisStatus)])[0]}
          tone={(STATUS[r.analysisStatus] ?? ["", "neutral"])[1] as "ok"}
        />
      ),
      sort: (r) => r.analysisStatus,
    },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Root-cause analysis"
        intro="A corrective action that treats a symptom will come back. For each action, find the underlying cause with five whys or a cause diagram, say how you will confirm the fix, and have a second person review it."
      />
      <Loaded q={list}>
        {(d) => (
          <FigureRow>
            <Figure
              label="Actions with no analysis"
              value={d.tally.none}
              tone={d.tally.none ? "warn" : "ok"}
            />
            <Figure label="Drafts or returned" value={d.tally.draft} />
            <Figure
              label="Waiting for review"
              value={d.tally.submitted}
              tone={d.tally.submitted ? "warn" : "ok"}
            />
            <Figure label="Accepted" value={d.tally.accepted} />
          </FigureRow>
        )}
      </Loaded>
      <Tabs
        label="Root cause"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "actions", label: "Corrective actions" },
          { id: "patterns", label: "Patterns" },
        ]}
      />
      {tab === "actions" && (
        <TabPanel id="actions">
          <Loaded q={list} empty={<Empty>No open corrective actions.</Empty>}>
            {(d) =>
              d.items.length === 0 ? (
                <Empty>No open corrective actions.</Empty>
              ) : (
                <DataTable
                  caption="Corrective actions"
                  columns={cols}
                  rows={d.items}
                  rowKey={(r) => r.id}
                />
              )
            }
          </Loaded>
          {open && (
            <Workbench
              key={open}
              actionId={open}
              onClose={() => setOpen(null)}
              onChanged={list.reload}
            />
          )}
        </TabPanel>
      )}
      {tab === "patterns" && (
        <TabPanel id="patterns">
          <Loaded q={pat}>
            {(p) =>
              p.accepted === 0 ? (
                <Empty>No accepted analysis yet, so no pattern to show.</Empty>
              ) : (
                <Card title={`Where root causes sit (${p.accepted} accepted)`}>
                  <ul className="space-y-1 text-sm">
                    {p.byCategory.map((c) => (
                      <li key={c.category}>
                        {c.label}: <strong>{c.count}</strong>
                      </li>
                    ))}
                  </ul>
                  {p.highRisk > 0 && (
                    <Hint>{p.highRisk} accepted analyses rate the risk of recurrence as high.</Hint>
                  )}
                </Card>
              )
            }
          </Loaded>
        </TabPanel>
      )}
    </div>
  );
}

type Form = {
  problem: string;
  method: string;
  whys: Why[];
  causes: Cause[];
  rootCause: string;
  rootCategory: string;
  verification: string;
  recurrenceRisk: string;
};
const fresh = (problem: string): Form => ({
  problem,
  method: "five_whys",
  whys: [
    { question: "Why did this happen?", answer: "" },
    { question: "", answer: "" },
    { question: "", answer: "" },
  ],
  causes: [],
  rootCause: "",
  rootCategory: "",
  verification: "",
  recurrenceRisk: "medium",
});

function Workbench({
  actionId,
  onClose,
  onChanged,
}: {
  actionId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const q = useGet<ForAction>(`${BASE}/root-cause/action/${actionId}`);
  const [f, setF] = useState<Form | null>(null);
  const [rnote, setRnote] = useState("");
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  useEffect(() => {
    const d = q.data;
    if (!d || f) return;
    const a = d.analysis;
    setF(
      a
        ? {
            problem: a.problem,
            method: a.method,
            whys: a.whys.length ? a.whys : fresh("").whys,
            causes: a.causes,
            rootCause: a.rootCause,
            rootCategory: a.rootCategory ?? "",
            verification: a.verification,
            recurrenceRisk: a.recurrenceRisk,
          }
        : fresh(d.action.description),
    );
  }, [q.data, f]);
  return (
    <Loaded q={q}>
      {(d) => {
        const a = d.analysis;
        const locked = !!a && !["draft", "returned"].includes(a.status);
        const set = <K extends keyof Form>(k: K, v: Form[K]) => f && setF({ ...f, [k]: v });
        const body = f && {
          problem: f.problem,
          method: f.method,
          whys: f.whys.filter((w) => w.question.trim() || w.answer.trim()),
          causes: f.causes,
          rootCause: f.rootCause,
          rootCategory: f.rootCategory || null,
          verification: f.verification,
          recurrenceRisk: f.recurrenceRisk,
        };
        const why = !f
          ? ""
          : f.problem.trim().length < 20
            ? "Describe the problem (at least 20 characters)."
            : "";
        return (
          <Card
            title={`${a ? `${a.code}: ` : ""}${d.action.description}`}
            action={
              <button type="button" className="text-sm underline" onClick={onClose}>
                Close
              </button>
            }
          >
            <p className="text-sm text-ink/70">
              Assigned to {d.action.assignee} · due {day(d.action.dueDate)}
            </p>
            {a && (
              <p className="mt-1 text-sm">
                <ToneBadge
                  text={(STATUS[a.status] ?? [a.status])[0]}
                  tone={(STATUS[a.status] ?? ["", "neutral"])[1] as "ok"}
                />{" "}
                {a.reviewNote && `Reviewer ${a.reviewer || ""}: ${a.reviewNote}`}
              </p>
            )}
            {a && a.warnings.length > 0 && (
              <Banner tone="warn" title="Points a reviewer will question">
                {a.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </Banner>
            )}
            {f && (
              <fieldset disabled={locked} className="mt-3 space-y-3">
                <Field
                  label="The problem, in one or two sentences"
                  value={f.problem}
                  onChange={(v) => set("problem", v)}
                  area
                  rows={2}
                  max={3000}
                />
                <SelectField
                  label="Method"
                  value={f.method}
                  onChange={(v) => set("method", v)}
                  options={[
                    { id: "five_whys", label: "Five whys" },
                    { id: "fishbone", label: "Cause diagram (categories)" },
                    { id: "both", label: "Both" },
                  ]}
                />
                {f.method !== "fishbone" && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Why chain</p>
                    {f.whys.map((w, i) => (
                      <div key={i} className="grid gap-2 border p-2 sm:grid-cols-2">
                        <Field
                          label={`Why ${i + 1}: question`}
                          value={w.question}
                          onChange={(v) =>
                            set(
                              "whys",
                              f.whys.map((x, j) => (j === i ? { ...x, question: v } : x)),
                            )
                          }
                          max={400}
                        />
                        <Field
                          label="Answer"
                          value={w.answer}
                          onChange={(v) =>
                            set(
                              "whys",
                              f.whys.map((x, j) => (j === i ? { ...x, answer: v } : x)),
                            )
                          }
                          max={1000}
                        />
                      </div>
                    ))}
                    <div className="flex gap-3">
                      {f.whys.length < 8 && (
                        <button
                          type="button"
                          className="min-h-[44px] text-sm underline"
                          onClick={() =>
                            set("whys", [
                              ...f.whys,
                              { question: `Why ${f.whys.length + 1}?`, answer: "" },
                            ])
                          }
                        >
                          Add another why
                        </button>
                      )}
                      {f.whys.length > 3 && (
                        <button
                          type="button"
                          className="min-h-[44px] text-sm underline"
                          onClick={() => set("whys", f.whys.slice(0, -1))}
                        >
                          Remove the last
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {f.method !== "five_whys" && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Possible causes by category</p>
                    {f.causes.map((c, i) => (
                      <div key={i} className="grid gap-2 border p-2 sm:grid-cols-3">
                        <SelectField
                          label="Category"
                          value={c.category}
                          onChange={(v) =>
                            set(
                              "causes",
                              f.causes.map((x, j) => (j === i ? { ...x, category: v } : x)),
                            )
                          }
                          blank="Choose…"
                          options={d.categories.map((x) => ({ id: x.id, label: x.label }))}
                        />
                        <Field
                          label="Cause"
                          value={c.cause}
                          onChange={(v) =>
                            set(
                              "causes",
                              f.causes.map((x, j) => (j === i ? { ...x, cause: v } : x)),
                            )
                          }
                          max={600}
                        />
                        <Field
                          label="Evidence"
                          value={c.evidence}
                          onChange={(v) =>
                            set(
                              "causes",
                              f.causes.map((x, j) => (j === i ? { ...x, evidence: v } : x)),
                            )
                          }
                          max={600}
                        />
                        <Check
                          label="This is the root cause"
                          checked={c.isRoot}
                          onChange={(on) =>
                            set(
                              "causes",
                              f.causes.map((x, j) => (j === i ? { ...x, isRoot: on } : x)),
                            )
                          }
                        />
                        <button
                          type="button"
                          className="min-h-[44px] text-left text-sm underline"
                          onClick={() =>
                            set(
                              "causes",
                              f.causes.filter((_, j) => j !== i),
                            )
                          }
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="min-h-[44px] text-sm underline"
                      onClick={() =>
                        set("causes", [
                          ...f.causes,
                          { category: "", cause: "", evidence: "", isRoot: false },
                        ])
                      }
                    >
                      Add a cause
                    </button>
                  </div>
                )}
                <Field
                  label="Root cause (what underlying condition produced the problem)"
                  value={f.rootCause}
                  onChange={(v) => set("rootCause", v)}
                  area
                  rows={2}
                  max={1500}
                />
                <SelectField
                  label="Category of the root cause"
                  value={f.rootCategory}
                  onChange={(v) => set("rootCategory", v)}
                  blank="Choose…"
                  options={d.categories.map((x) => ({ id: x.id, label: x.label }))}
                />
                <Field
                  label="How will you confirm the fix worked"
                  value={f.verification}
                  onChange={(v) => set("verification", v)}
                  area
                  rows={2}
                  max={1500}
                  hint="A measure and a date, for example: no repeat in the next two intakes."
                />
                <SelectField
                  label="Risk it happens again"
                  value={f.recurrenceRisk}
                  onChange={(v) => set("recurrenceRisk", v)}
                  options={[
                    { id: "low", label: "Low" },
                    { id: "medium", label: "Medium" },
                    { id: "high", label: "High" },
                  ]}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <ActionButton
                    busy={act.busy}
                    disabled={!!why}
                    why={why}
                    onClick={() =>
                      void act.run(
                        `${BASE}/root-cause/action/${actionId}/save`,
                        "POST",
                        body,
                        "Saved.",
                      )
                    }
                  >
                    Save draft
                  </ActionButton>
                  {a && (
                    <ActionButton
                      kind="plain"
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          `${BASE}/root-cause/${a.id}/submit`,
                          "POST",
                          {},
                          "Sent for review.",
                        )
                      }
                    >
                      Send for review
                    </ActionButton>
                  )}
                  {!a && <Hint>Save the draft first, then send it for review.</Hint>}
                </div>
              </fieldset>
            )}
            {a?.status === "submitted" && d.canReview && (
              <div className="mt-4 space-y-3 border-t pt-3">
                <Field
                  label="Review note"
                  value={rnote}
                  onChange={setRnote}
                  area
                  rows={2}
                  max={2000}
                  hint="At least 10 characters."
                />
                <div className="flex gap-3">
                  <ActionButton
                    busy={act.busy}
                    disabled={rnote.trim().length < 10}
                    why="Write a review note."
                    onClick={() =>
                      void act.run(
                        `${BASE}/root-cause/${a.id}/review`,
                        "POST",
                        { accept: true, note: rnote },
                        "Accepted.",
                      )
                    }
                  >
                    Accept
                  </ActionButton>
                  <ActionButton
                    kind="warn"
                    busy={act.busy}
                    disabled={rnote.trim().length < 10}
                    why="Write a review note."
                    onClick={() =>
                      void act.run(
                        `${BASE}/root-cause/${a.id}/review`,
                        "POST",
                        { accept: false, note: rnote },
                        "Returned to the analyst.",
                      )
                    }
                  >
                    Return for changes
                  </ActionButton>
                </div>
              </div>
            )}
            <Notice msg={act.msg} err={act.err} />
            {a && (
              <ol className="mt-3 space-y-1 text-sm" aria-label="History">
                {a.events.map((x) => (
                  <li key={x.id}>
                    {when(x.at)} · {words(x.action)} · {x.by}
                    {x.note ? ` — ${x.note}` : ""}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        );
      }}
    </Loaded>
  );
}
