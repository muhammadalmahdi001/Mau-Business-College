// Routes called: GET /registry-b7-qa/equality/analysis, /equality/people, /equality/actions; POST /equality/actions, /equality/actions/:id/update
import { useState } from "react";
import { Tabs, TabPanel, Loaded, useGet, day } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, ReasonAction, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-qa";
type Group = { label: string; n: number | null; rate: number | null; shown: boolean };
type Gap = {
  metric: string;
  characteristic: string;
  group: string;
  reference: string;
  ratio: number;
  groupRate: number;
  referenceRate: number;
};
type Result = { metric: string; characteristic: string; groups: Group[]; gap: Gap | null };
type Analysis = {
  coverage: number;
  declared: number;
  reliable: boolean;
  results: Result[];
  students: number;
  minGroup: number;
  minCoverage: number;
  ratioLimit: number;
  metrics: { id: string; label: string }[];
  programmes: { id: string; label: string }[];
  canWork: boolean;
};
type Review = {
  id: string;
  period: string;
  metric: string;
  characteristic: string;
  finding: string;
  action: string;
  owner: string;
  dueAt: string;
  status: string;
  late: boolean;
  outcomeNote: string | null;
};

export default function EqualityMonitoringScreen() {
  const [tab, setTab] = useState("analysis");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Equality monitoring"
        intro="Do learners with different backgrounds do equally well? Figures come from voluntary declarations and are never shown for small groups."
      />
      <Tabs
        label="Equality monitoring"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "analysis", label: "Outcomes by group" },
          { id: "actions", label: "Actions" },
        ]}
      />
      <TabPanel id={tab}>{tab === "analysis" ? <AnalysisPanel /> : <ActionsPanel />}</TabPanel>
    </div>
  );
}

function AnalysisPanel() {
  const [prog, setProg] = useState("");
  const q = useGet<Analysis>(`${BASE}/equality/analysis${prog ? `?programmeId=${prog}` : ""}`);
  return (
    <Loaded q={q}>
      {(d) => {
        const label = (id: string) => d.metrics.find((m) => m.id === id)?.label ?? id;
        return (
          <div className="space-y-4">
            <FigureRow>
              <Figure label="Learners" value={d.students} />
              <Figure label="Have declared" value={d.declared} />
              <Figure
                label="Share who declared"
                value={`${Math.round(d.coverage)}%`}
                tone={d.coverage < d.minCoverage ? "warn" : "ok"}
              />
            </FigureRow>
            {!d.reliable && (
              <Banner tone="warn" title="Too few declarations to judge fairness">
                At least {d.minCoverage}% of learners must have declared, and a group needs{" "}
                {d.minGroup} people, before any gap is reported. Until then groups are hidden.
              </Banner>
            )}
            <SelectField
              label="Programme"
              blank="All programmes"
              value={prog}
              onChange={setProg}
              options={d.programmes}
            />
            {d.results.map((r) => (
              <Card
                key={`${r.metric}${r.characteristic}`}
                title={`${label(r.metric)} — by ${r.characteristic}`}
                tone={r.gap ? "danger" : undefined}
              >
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-ink/60">
                      <th className="py-1">Group</th>
                      <th className="py-1">People</th>
                      <th className="py-1">Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {asList<Group>(r.groups).map((g) => (
                      <tr key={g.label} className="border-t border-line">
                        <td className="py-1">{g.label}</td>
                        <td className="py-1">{g.shown ? g.n : `fewer than ${d.minGroup}`}</td>
                        <td className="py-1">
                          {g.shown && g.rate !== null ? `${Math.round(g.rate)}%` : "hidden"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {r.gap && (
                  <p className="mt-2 text-sm text-red-800">
                    {r.gap.group} reach {Math.round(r.gap.groupRate)}% against{" "}
                    {Math.round(r.gap.referenceRate)}% for {r.gap.reference}:{" "}
                    {Math.round(r.gap.ratio * 100)}% of the reference rate, below the{" "}
                    {Math.round(d.ratioLimit * 100)}% limit.
                  </p>
                )}
              </Card>
            ))}
          </div>
        );
      }}
    </Loaded>
  );
}

function ActionsPanel() {
  const q = useGet<{ items: Review[] }>(`${BASE}/equality/actions`);
  const an = useGet<Analysis>(`${BASE}/equality/analysis`);
  const people = useGet<{ items: { id: string; label: string }[] }>(`${BASE}/equality/people`);
  const [adding, setAdding] = useState(false);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {an.data?.canWork && (
            <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
              {adding ? "Close" : "Record a gap and an action"}
            </ActionButton>
          )}
          {adding && an.data && (
            <AddForm
              a={an.data}
              people={asList<{ id: string; label: string }>(people.data?.items)}
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && <Empty>No equality actions recorded.</Empty>}
          {d.items.map((r) => (
            <ReviewCard key={r.id} r={r} canWork={!!an.data?.canWork} reload={q.reload} />
          ))}
        </div>
      )}
    </Loaded>
  );
}

function ReviewCard({ r, canWork, reload }: { r: Review; canWork: boolean; reload: () => void }) {
  const act = useDo(reload);
  return (
    <Item
      title={`${r.metric.replace(/_/g, " ")} by ${r.characteristic}`}
      sub={`${r.period} · owner ${r.owner} · due ${day(r.dueAt)}`}
      badges={<Status s={r.late ? "late" : r.status} text={r.late ? "Late" : r.status} />}
      actions={
        canWork && r.status !== "closed" ? (
          <>
            {act.view}
            {r.status === "open" && (
              <ReasonAction
                label="Mark as actioned"
                min={15}
                kind="primary"
                busy={act.busy}
                placeholder="What was done?"
                onGo={(note) =>
                  void act.run(
                    `${BASE}/equality/actions/${r.id}/update`,
                    "POST",
                    { status: "actioned", note },
                    "Updated.",
                  )
                }
              />
            )}
            {r.status === "actioned" && (
              <ReasonAction
                label="Close with the result"
                min={15}
                kind="primary"
                busy={act.busy}
                placeholder="Did the gap narrow?"
                onGo={(note) =>
                  void act.run(
                    `${BASE}/equality/actions/${r.id}/update`,
                    "POST",
                    { status: "closed", note },
                    "Closed.",
                  )
                }
              />
            )}
          </>
        ) : undefined
      }
    >
      <p>
        <span className="font-medium">Gap:</span> {r.finding}
      </p>
      <p>
        <span className="font-medium">Action:</span> {r.action}
      </p>
      {r.outcomeNote && <p className="text-ink/70">Outcome: {r.outcomeNote}</p>}
    </Item>
  );
}

function AddForm({
  a,
  people,
  done,
}: {
  a: Analysis;
  people: { id: string; label: string }[];
  done: () => void;
}) {
  const act = useDo(done);
  const gaps = a.results.filter((r) => r.gap);
  const [f, setF] = useState({
    metric: a.metrics[0]?.id ?? "retention",
    ch: "gender",
    finding: "",
    action: "",
    owner: "",
    due: inputDate(60),
  });
  const why = firstProblem([
    [f.finding.trim().length < 20, "Describe the gap in at least 20 characters."],
    [f.action.trim().length < 20, "Describe the action in at least 20 characters."],
    [!f.owner, "Choose who owns it."],
  ]);
  return (
    <Card title="Record an action">
      {act.view}
      {gaps.length > 0 && (
        <p className="mb-2 text-xs text-ink/70">
          Current gaps:{" "}
          {gaps.map((g) => `${g.metric.replace(/_/g, " ")} (${g.characteristic})`).join("; ")}.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label="Measure"
          value={f.metric}
          options={a.metrics}
          onChange={(v) => setF({ ...f, metric: v })}
        />
        <SelectField
          label="Characteristic"
          value={f.ch}
          options={[
            { id: "gender", label: "Gender" },
            { id: "disability", label: "Disability" },
          ]}
          onChange={(v) => setF({ ...f, ch: v })}
        />
        <SelectField
          label="Owner"
          blank="Choose"
          value={f.owner}
          options={people}
          onChange={(v) => setF({ ...f, owner: v })}
        />
      </div>
      <div className="mt-3 space-y-3">
        <Field
          label="What the figures show"
          area
          rows={2}
          max={1000}
          value={f.finding}
          onChange={(v) => setF({ ...f, finding: v })}
        />
        <Field
          label="What we will do"
          area
          rows={2}
          max={1000}
          value={f.action}
          onChange={(v) => setF({ ...f, action: v })}
        />
        <DateBox label="Due" value={f.due} onChange={(v) => setF({ ...f, due: v })} />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/equality/actions`,
              "POST",
              {
                metric: f.metric,
                characteristic: f.ch,
                finding: f.finding.trim(),
                action: f.action.trim(),
                ownerId: f.owner,
                dueAt: new Date(`${f.due}T12:00:00`).toISOString(),
              },
              "Action recorded.",
            )
          }
        >
          Save action
        </ActionButton>
      </div>
    </Card>
  );
}
