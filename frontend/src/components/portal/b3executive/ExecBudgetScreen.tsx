// B3 DIR-007 — approved budgets against actual spending, by category. Read-only: Finance owns the figures.
// Routes called: GET /registry-b3-executive/budget/periods, /budget, /budget/thresholds; POST /budget/thresholds
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet } from "../ui51";
import { Card, Figure, FigureRow, Meter } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, NumberBox, SelectField } from "../b3shared";

const BASE = "/registry-b3-executive";
type Line = {
  category: string;
  allocated: number;
  spent: number;
  used: number;
  remaining: number;
  flag: string;
};
type Board = {
  period: string;
  elapsedPct: number;
  thresholds: { warnPercent: number; criticalPercent: number; underPercent: number };
  totals: { allocated: number; spent: number; remaining: number };
  lines: Line[];
  hasBudgets: boolean;
  note: string;
};
const FLAG: Record<string, [string, "ok" | "warn" | "danger" | "neutral"]> = {
  ok: ["On track", "ok"],
  warn: ["Nearly used", "warn"],
  critical: ["Over or at limit", "danger"],
  under: ["Under-spent", "warn"],
  no_budget: ["Spending with no budget", "danger"],
};
const money = (n: number) => `KES ${n.toLocaleString("en-KE", { maximumFractionDigits: 0 })}`;

export default function ExecBudgetScreen() {
  const [tab, setTab] = useState("board");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Budget use"
        intro="Approved budgets against what has been spent, by category, for the chosen half-year. This desk only reads figures. Changes are made by Finance."
      />
      <Tabs
        label="Budget"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "board", label: "Utilisation" },
          { id: "levels", label: "Warning levels" },
        ]}
      />
      {tab === "board" && (
        <TabPanel id="board">
          <BoardView />
        </TabPanel>
      )}
      {tab === "levels" && (
        <TabPanel id="levels">
          <Levels />
        </TabPanel>
      )}
    </div>
  );
}

function BoardView() {
  const periods = useGet<string[]>(`${BASE}/budget/periods`);
  const [period, setPeriod] = useState("");
  return (
    <Loaded q={periods} empty={<Empty>No approved budget exists yet.</Empty>}>
      {(p) =>
        p.length === 0 ? (
          <Empty>No approved budget exists yet.</Empty>
        ) : (
          <>
            <SelectField
              label="Budget period"
              value={period}
              onChange={setPeriod}
              blank="Choose a period…"
              options={p.map((x) => ({
                id: x,
                label: x.replace("-S1", ": January to June").replace("-S2", ": July to December"),
              }))}
            />
            {period && <Detail key={period} period={period} />}
          </>
        )
      }
    </Loaded>
  );
}

function Detail({ period }: { period: string }) {
  const q = useGet<Board>(`${BASE}/budget?period=${encodeURIComponent(period)}`, [period]);
  return (
    <Loaded q={q}>
      {(b) => (
        <>
          <FigureRow>
            <Figure label="Allocated" value={money(b.totals.allocated)} />
            <Figure label="Spent" value={money(b.totals.spent)} />
            <Figure
              label="Remaining"
              value={money(b.totals.remaining)}
              tone={b.totals.remaining < 0 ? "danger" : "ok"}
            />
            <Figure label="Period gone" value={`${b.elapsedPct}%`} />
          </FigureRow>
          <Hint>{b.note}</Hint>
          {b.lines.length === 0 ? (
            <Empty>No budget lines or spending in this period.</Empty>
          ) : (
            <ul className="space-y-3">
              {b.lines.map((l) => (
                <li key={l.category}>
                  <Card title={l.category.replace(/_/g, " ")}>
                    <p className="text-sm">
                      <ToneBadge text={FLAG[l.flag][0]} tone={FLAG[l.flag][1]} /> {money(l.spent)}{" "}
                      of {money(l.allocated)}
                    </p>
                    <Meter
                      label={`${l.used}% used; ${b.elapsedPct}% of the period has passed`}
                      value={Math.min(100, l.used)}
                    />
                  </Card>
                </li>
              ))}
            </ul>
          )}
          {!b.hasBudgets && (
            <Hint>
              No approved budget lines exist for this period, so all spending is shown as
              unbudgeted.
            </Hint>
          )}
        </>
      )}
    </Loaded>
  );
}

function Levels() {
  const q = useGet<{ warnPercent: number; criticalPercent: number; underPercent: number }>(
    `${BASE}/budget/thresholds`,
  );
  return <Loaded q={q}>{(t) => <LevelForm start={t} onDone={q.reload} />}</Loaded>;
}

function LevelForm({
  start,
  onDone,
}: {
  start: { warnPercent: number; criticalPercent: number; underPercent: number };
  onDone: () => void;
}) {
  const [warn, setWarn] = useState(String(start.warnPercent));
  const [crit, setCrit] = useState(String(start.criticalPercent));
  const [under, setUnder] = useState(String(start.underPercent));
  const act = useAction(onDone);
  const w = Number(warn),
    c = Number(crit),
    u = Number(under);
  const why = ![w, c, u].every(Number.isInteger)
    ? "Use whole numbers."
    : w >= c
      ? "The warning level must be below the critical level."
      : u >= w
        ? "The under-spend level must be below the warning level."
        : "";
  return (
    <Card title="When a category is flagged">
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberBox label="Nearly used at (%)" value={warn} onChange={setWarn} min={1} max={199} />
        <NumberBox label="At limit from (%)" value={crit} onChange={setCrit} min={2} max={200} />
        <NumberBox
          label="Under-spent below (%)"
          value={under}
          onChange={setUnder}
          min={0}
          max={99}
          hint="Only once 70% of the period has passed."
        />
      </div>
      <div className="mt-2">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/budget/thresholds`,
              "POST",
              { warnPercent: w, criticalPercent: c, underPercent: u },
              "Levels saved.",
            )
          }
        >
          Save levels
        </ActionButton>
      </div>
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
