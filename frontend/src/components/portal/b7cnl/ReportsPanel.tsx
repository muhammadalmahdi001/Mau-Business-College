// Routes called: GET /registry-b7-cnl/reports, /reports/issued; POST /reports, /reports/:id/approve, /reports/:id/issue
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Card, Field } from "../ui56";
import { Banner, Empty } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Item, Ticks, useDo } from "../b6shared/b6kit";
import { Status, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-cnl";
type Report = {
  id: string;
  code: string;
  period: string;
  status: string;
  generatedBy: string;
  approvedBy: string | null;
  recipients: string[];
  issuedAt: string | null;
  narrative: string;
  figures: unknown;
};
type Board = {
  recipients: { id: string; label: string }[];
  canWrite: boolean;
  canSign: boolean;
  items: Report[];
};

function lastMonths(n: number) {
  const out: { id: string; label: string }[] = [];
  const d = new Date();
  d.setUTCDate(1);
  for (let i = 1; i <= n; i++) {
    d.setUTCMonth(d.getUTCMonth() - 1);
    const id = d.toISOString().slice(0, 7);
    out.push({
      id,
      label: d.toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" }),
    });
  }
  const y = new Date().getUTCFullYear();
  for (const yr of [y, y - 1])
    for (const qn of [1, 2, 3, 4]) {
      const end = new Date(Date.UTC(yr, qn * 3, 1));
      if (end.getTime() < Date.now())
        out.push({ id: `${yr}-Q${qn}`, label: `Quarter ${qn} of ${yr}` });
    }
  return out;
}

export default function ReportsPanel({ readOnly = false }: { readOnly?: boolean }) {
  const q = useGet<Board>(readOnly ? null : `${BASE}/reports`);
  const issued = useGet<{ items: Report[] }>(readOnly ? `${BASE}/reports/issued` : null);
  const [adding, setAdding] = useState(false);
  if (readOnly)
    return (
      <Loaded q={issued}>
        {(d) => (
          <div className="space-y-3">
            {d.items.length === 0 && <Empty>No wellbeing report has been issued to you yet.</Empty>}
            {d.items.map((r) => (
              <ReportCard key={r.id} r={r} d={null} reload={issued.reload} />
            ))}
          </div>
        )}
      </Loaded>
    );
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          <Banner tone="neutral" title="How reports are checked">
            A report is prepared by one counsellor, approved by a different one, and every figure is
            checked for small numbers before it is issued.
          </Banner>
          {d.canWrite && (
            <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
              {adding ? "Close" : "Prepare a report"}
            </ActionButton>
          )}
          {adding && (
            <Prepare
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && <Empty>No reports yet.</Empty>}
          {d.items.map((r) => (
            <ReportCard key={r.id} r={r} d={d} reload={q.reload} />
          ))}
        </div>
      )}
    </Loaded>
  );
}

function Prepare({ done }: { done: () => void }) {
  const act = useDo(done);
  const [period, setPeriod] = useState("");
  const [text, setText] = useState("");
  const why = firstProblem([
    [!period, "Choose the period the report covers."],
    [text.trim().length < 50, "Write a summary of at least 50 characters, with no names."],
  ]);
  return (
    <Card title="Prepare a wellbeing report">
      {act.view}
      <div className="space-y-3">
        <SelectField
          label="Period (must be finished)"
          blank="Choose"
          value={period}
          onChange={setPeriod}
          options={lastMonths(6)}
        />
        <Field
          label="Summary for leadership"
          area
          rows={4}
          max={3000}
          hint="Describe trends in plain words. Do not name or describe any student."
          value={text}
          onChange={setText}
        />
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/reports`,
              "POST",
              { period, narrative: text.trim() },
              "Report drafted with the figures for that period.",
            )
          }
        >
          Create the report
        </ActionButton>
      </div>
    </Card>
  );
}

function ReportCard({ r, d, reload }: { r: Report; d: Board | null; reload: () => void }) {
  const act = useDo(reload);
  const [recips, setRecips] = useState<string[]>([]);
  return (
    <Item
      title={`${r.code} — ${r.period}`}
      sub={`Prepared by ${r.generatedBy}${r.approvedBy ? ` · approved by ${r.approvedBy}` : ""}${r.issuedAt ? ` · issued ${when(r.issuedAt)}` : ""}`}
      badges={<Status s={r.status} text={r.status === "draft" ? "Draft" : r.status} />}
      actions={
        d && r.status === "draft" && d.canSign ? (
          <>
            {act.view}
            <ActionButton
              busy={act.busy}
              onClick={() =>
                void act.run(`${BASE}/reports/${r.id}/approve`, "POST", {}, "Approved.")
              }
            >
              Approve (not your own)
            </ActionButton>
          </>
        ) : undefined
      }
    >
      <p>{r.narrative}</p>
      {r.recipients.length > 0 && (
        <p className="text-xs text-ink/70">Sent to: {r.recipients.join(", ")}</p>
      )}
      <details>
        <summary className="min-h-[44px] cursor-pointer text-sm underline">
          Figures in this report
        </summary>
        <pre className="mt-1 max-h-72 overflow-auto bg-line/40 p-2 text-xs">
          {JSON.stringify(r.figures, null, 2)}
        </pre>
      </details>
      {d && r.status === "approved" && d.canWrite && (
        <div className="space-y-2 border-t border-line pt-2">
          {act.view}
          <Ticks label="Send to" options={d.recipients} value={recips} onChange={setRecips} />
          <ActionButton
            busy={act.busy}
            disabled={recips.length === 0}
            why="Choose at least one recipient."
            onClick={() =>
              void act.run(
                `${BASE}/reports/${r.id}/issue`,
                "POST",
                { recipients: recips },
                "Report issued.",
              )
            }
          >
            Issue the report
          </ActionButton>
        </div>
      )}
    </Item>
  );
}
