// Routes called: GET /registry-b7-qa/results-checks/assessments, /results-checks/summary, /results-checks/assessments/:id/history; POST /results-checks/assessments/:id/run, /results-checks/flags/:id/resolve
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty, KeyValue } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";
import { Status, asList } from "../b7shared/b7kit";

const BASE = "/registry-b7-qa";
type Row = {
  id: string;
  title: string;
  course: string;
  type: string;
  totalMarks: number;
  lastRun: string | null;
  lastFlags: number | null;
  lastStatus: string | null;
};
type Flag = {
  id: string;
  rule: string;
  severity: string;
  detail: string;
  status: string;
  explanation: string | null;
  resolvedBy: string | null;
};
type Run = {
  id: string;
  ranAt: string;
  ranBy: string;
  status: string;
  metrics: Record<string, unknown>;
  flags: Flag[];
};
const RULES: Record<string, string> = {
  boundary_bunching: "Marks bunched just above the pass mark",
  marker_disagreement: "Two markers far apart",
  moderation_sample: "Moderation sample too small",
  marking_delay: "Work left unmarked too long",
  all_pass: "Nearly everyone passed",
  all_fail: "Nearly everyone failed",
  uniform_marks: "Marks are suspiciously uniform",
  outlier_marker: "One marker differs from the rest",
};
const METRIC_LABELS: Record<string, string> = {
  graded: "Scripts marked",
  ungraded: "Scripts waiting",
  mean: "Average mark",
  median: "Middle mark",
  passRate: "Pass rate (%)",
  sd: "Spread (standard deviation)",
  doubleMarked: "Marked by two people",
};
const fmt = (v: unknown) =>
  typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v ?? "—");

export default function ResultsChecksPanel({ canRun = true }: { canRun?: boolean }) {
  const list = useGet<{ items: Row[] }>(`${BASE}/results-checks/assessments`);
  const sum = useGet<{
    assessmentsChecked: number;
    openFindings: number;
    high: number;
    byRule: { rule: string; n: number }[];
  }>(`${BASE}/results-checks/summary`);
  const [sel, setSel] = useState("");
  return (
    <div className="space-y-4">
      <Loaded q={sum}>
        {(s) => (
          <>
            <FigureRow>
              <Figure label="Assessments checked" value={s.assessmentsChecked} />
              <Figure
                label="Findings waiting for an answer"
                value={s.openFindings}
                tone={s.openFindings ? "warn" : undefined}
              />
              <Figure
                label="Serious findings"
                value={s.high}
                tone={s.high ? "danger" : undefined}
              />
            </FigureRow>
            {asList<{ rule: string; n: number }>(s.byRule).length > 0 && (
              <Card title="Open findings by kind">
                <KeyValue
                  items={asList<{ rule: string; n: number }>(s.byRule).map((r) => ({
                    k: RULES[r.rule] ?? r.rule.replace(/_/g, " "),
                    v: r.n,
                  }))}
                />
              </Card>
            )}
          </>
        )}
      </Loaded>
      <Loaded q={list}>
        {(l) => (
          <>
            <SelectField
              label="Assessment to check"
              blank="Choose an assessment"
              value={sel}
              onChange={setSel}
              options={asList<Row>(l.items).map((a) => ({
                id: a.id,
                label: `${a.title} — ${a.course}${a.lastRun ? ` (checked ${when(a.lastRun)})` : " (never checked)"}`,
              }))}
              hint="Checks look at the marks already entered. They do not change any marks."
            />
            {l.items.length === 0 && <Empty>No assessments with marks to check yet.</Empty>}
            {sel && (
              <History
                key={sel}
                row={l.items.find((a) => a.id === sel)!}
                canRun={canRun}
                changed={() => {
                  list.reload();
                  sum.reload();
                }}
              />
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

function History({ row, canRun, changed }: { row: Row; canRun: boolean; changed: () => void }) {
  const h = useGet<{ canWork: boolean; runs: Run[] }>(
    `${BASE}/results-checks/assessments/${row.id}/history`,
  );
  const act = useDo(() => {
    h.reload();
    changed();
  });
  return (
    <Loaded q={h}>
      {(d) => (
        <div className="space-y-3">
          {act.view}
          {canRun && d.canWork && (
            <ActionButton
              busy={act.busy}
              onClick={() =>
                void act.run(
                  `${BASE}/results-checks/assessments/${row.id}/run`,
                  "POST",
                  {},
                  "Check finished.",
                )
              }
            >
              Run the checks now
            </ActionButton>
          )}
          {d.runs.length === 0 && <Empty>This assessment has not been checked yet.</Empty>}
          {d.runs.map((r, i) => (
            <Item
              key={r.id}
              title={`Check of ${when(r.ranAt)}${i === 0 ? " (latest)" : ""}`}
              sub={`Run by ${r.ranBy}`}
              badges={<Status s={r.status} />}
            >
              <KeyValue
                items={Object.entries(r.metrics)
                  .filter(([, v]) => typeof v === "number" || typeof v === "string")
                  .map(([k, v]) => ({
                    k: METRIC_LABELS[k] ?? k.replace(/([A-Z])/g, " $1").toLowerCase(),
                    v: fmt(v),
                  }))}
              />
              {r.flags.length === 0 && <p className="text-ink/70">Nothing unusual found.</p>}
              {r.flags.map((f) => (
                <FlagRow key={f.id} f={f} canWork={canRun && d.canWork} reload={h.reload} />
              ))}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}

function FlagRow({ f, canWork, reload }: { f: Flag; canWork: boolean; reload: () => void }) {
  const act = useDo(reload);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const need = f.severity === "high" ? 60 : 30;
  return (
    <div className="border border-line p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{RULES[f.rule] ?? f.rule.replace(/_/g, " ")}</span>
        <Status s={f.severity} text={f.severity} />
        <Status s={f.status} />
      </div>
      <p className="text-sm">{f.detail}</p>
      {f.explanation && (
        <p className="text-sm text-ink/70">
          {f.resolvedBy ?? "Someone"}: {f.explanation}
        </p>
      )}
      {f.status === "open" && canWork && (
        <div className="mt-2">
          {!open ? (
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setOpen(true)}
            >
              Answer this finding
            </button>
          ) : (
            <div className="space-y-2">
              {act.view}
              <Field
                label="Explanation"
                area
                rows={3}
                max={1500}
                hint={`At least ${need} characters. Say what you checked.`}
                value={text}
                onChange={setText}
              />
              <div className="flex flex-wrap gap-3">
                <ActionButton
                  busy={act.busy}
                  disabled={text.trim().length < need}
                  why={`Write at least ${need} characters.`}
                  onClick={() =>
                    void act.run(
                      `${BASE}/results-checks/flags/${f.id}/resolve`,
                      "POST",
                      { status: "explained", text: text.trim() },
                      "Recorded as explained.",
                    )
                  }
                >
                  There is a good reason
                </ActionButton>
                <ActionButton
                  kind="warn"
                  busy={act.busy}
                  disabled={text.trim().length < need}
                  why={`Write at least ${need} characters.`}
                  onClick={() =>
                    void act.run(
                      `${BASE}/results-checks/flags/${f.id}/resolve`,
                      "POST",
                      { status: "escalated", text: text.trim() },
                      "Escalated to the Principal and Deputy Principal.",
                    )
                  }
                >
                  Escalate
                </ActionButton>
                <button type="button" className="text-sm underline" onClick={() => setOpen(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
