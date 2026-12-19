// B4 DIR-007 — budget use by department, and tagging spending with a department so the figures stop being by category only.
// Routes called: GET /registry-b4-executive/budget/{periods,departments,by-department,untagged}; POST /budget/{tag,tag-suggested}
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet } from "../ui51";
import { Card, Check, Figure, FigureRow, Meter } from "../ui56";
import { DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";

const B4 = "/registry-b4-executive";
type Cat = {
  category: string;
  allocated: number;
  spent: number;
  used: number;
  remaining: number;
  flag: string;
};
type Dept = Cat & { department: string; categories: Cat[] };
type Board = {
  period: string;
  elapsedPct: number;
  departments: Dept[];
  untagged: { count: number; amount: number };
  taggedShare: number;
  hasBudgets: boolean;
};
type Loose = {
  id: string;
  category: string;
  description: string;
  amount: number;
  incurredAt: string;
  suggestion: string | null;
};
const FLAG: Record<string, [string, "ok" | "warn" | "danger" | "neutral"]> = {
  ok: ["On track", "ok"],
  warn: ["Nearly used", "warn"],
  critical: ["Over or at limit", "danger"],
  under: ["Under-spent", "warn"],
  no_budget: ["Spending with no budget", "danger"],
};
const money = (n: number) => `KES ${n.toLocaleString("en-KE", { maximumFractionDigits: 0 })}`;
const periodLabel = (p: string) =>
  p.replace("-S1", ": January to June").replace("-S2", ": July to December");

export default function ExecDepartmentSpendScreen() {
  const [tab, setTab] = useState("board");
  const [period, setPeriod] = useState("");
  const periods = useGet<string[]>(`${B4}/budget/periods`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Budget use by department"
        intro="Each department's approved budget against what it has spent. Spending counts toward a department once Finance or the executive has tagged it. Untagged spending is shown separately, never guessed."
      />
      <Loaded q={periods} empty={<Empty>No approved budget exists yet.</Empty>}>
        {(p) =>
          p.length === 0 ? (
            <Empty>No approved budget exists yet.</Empty>
          ) : (
            <SelectField
              label="Budget period"
              value={period}
              onChange={setPeriod}
              blank="Choose a period…"
              options={p.map((x) => ({ id: x, label: periodLabel(x) }))}
            />
          )
        }
      </Loaded>
      {period && (
        <>
          <Tabs
            label="Department spending"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "board", label: "By department" },
              { id: "tag", label: "Tag spending" },
            ]}
          />
          {tab === "board" && (
            <TabPanel id="board">
              <BoardView key={period} period={period} onTag={() => setTab("tag")} />
            </TabPanel>
          )}
          {tab === "tag" && (
            <TabPanel id="tag">
              <TagView key={period} period={period} />
            </TabPanel>
          )}
        </>
      )}
    </div>
  );
}

function BoardView({ period, onTag }: { period: string; onTag: () => void }) {
  const q = useGet<Board>(`${B4}/budget/by-department?period=${encodeURIComponent(period)}`);
  return (
    <Loaded q={q}>
      {(b) => (
        <>
          <FigureRow>
            <Figure label="Departments with a budget" value={b.departments.length} />
            <Figure
              label="Untagged spending"
              value={money(b.untagged.amount)}
              hint={`${b.untagged.count} expense${b.untagged.count === 1 ? "" : "s"}`}
              tone={b.untagged.count ? "warn" : "ok"}
            />
            <Figure
              label="Spending tagged"
              value={`${b.taggedShare}%`}
              hint={`${b.elapsedPct}% of the period has passed`}
              tone={b.taggedShare >= 90 ? "ok" : "warn"}
            />
          </FigureRow>
          {b.untagged.count > 0 && (
            <Hint>
              {b.untagged.count} expenses have no department yet.{" "}
              <button type="button" className="underline" onClick={onTag}>
                Tag them
              </button>{" "}
              so these figures are complete.
            </Hint>
          )}
          {b.departments.length === 0 ? (
            <Empty>No department has an approved budget or tagged spending in this period.</Empty>
          ) : (
            <ul className="space-y-3">
              {b.departments.map((d) => (
                <li key={d.department}>
                  <DeptCard d={d} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Loaded>
  );
}

function DeptCard({ d }: { d: Dept }) {
  const [open, setOpen] = useState(false);
  const [text, tone] = FLAG[d.flag] ?? ["", "neutral" as const];
  const cols: Column<Cat>[] = [
    { key: "category", head: "Category", cell: (c) => c.category, sort: (c) => c.category },
    {
      key: "allocated",
      head: "Budget",
      cell: (c) => money(c.allocated),
      sort: (c) => c.allocated,
      align: "right",
    },
    {
      key: "spent",
      head: "Spent",
      cell: (c) => money(c.spent),
      sort: (c) => c.spent,
      align: "right",
    },
    { key: "used", head: "Used", cell: (c) => `${c.used}%`, sort: (c) => c.used, align: "right" },
    {
      key: "flag",
      head: "Status",
      cell: (c) => (
        <ToneBadge
          text={(FLAG[c.flag] ?? [""])[0]}
          tone={(FLAG[c.flag] ?? ["", "neutral"])[1] as "ok"}
        />
      ),
    },
  ];
  return (
    <Card
      title={d.department}
      tone={tone === "danger" ? "danger" : tone === "warn" ? "warn" : undefined}
    >
      <p className="text-sm">
        <ToneBadge text={text} tone={tone} /> {money(d.spent)} of {money(d.allocated)} ({d.used}%) ·{" "}
        {money(d.remaining)} left
      </p>
      <Meter
        label={`${d.department} budget used`}
        value={d.spent}
        max={d.allocated || 1}
        tone={tone === "neutral" ? "ok" : tone}
      />
      <button
        type="button"
        className="mt-2 text-sm underline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide categories" : "Show categories"}
      </button>
      {open && (
        <DataTable
          caption={`${d.department} by category`}
          columns={cols}
          rows={d.categories}
          rowKey={(c) => c.category}
        />
      )}
    </Card>
  );
}

function TagView({ period }: { period: string }) {
  const q = useGet<Loose[]>(`${B4}/budget/untagged?period=${encodeURIComponent(period)}`);
  const depts = useGet<string[]>(`${B4}/budget/departments`);
  const [picked, setPicked] = useState<string[]>([]);
  const [dept, setDept] = useState("");
  const act = useAction(() => {
    setPicked([]);
    q.reload();
  });
  const toggle = (id: string, on: boolean) =>
    setPicked(on ? [...picked, id] : picked.filter((x) => x !== id));
  return (
    <Loaded q={q} empty={<Empty>Nothing to tag.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>Every expense in this period has a department.</Empty>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <Loaded q={depts}>
                {(d) => (
                  <SelectField
                    label="Department for the chosen expenses"
                    value={dept}
                    onChange={setDept}
                    blank="Choose…"
                    options={d.map((x) => ({ id: x, label: x }))}
                  />
                )}
              </Loaded>
              <ActionButton
                busy={act.busy}
                disabled={!picked.length || !dept}
                why={!picked.length ? "Tick at least one expense." : "Choose the department."}
                onClick={() =>
                  void act.run(
                    `${B4}/budget/tag`,
                    "POST",
                    { expenseIds: picked, department: dept },
                    `Tagged ${picked.length}.`,
                  )
                }
              >
                Tag {picked.length || ""} selected
              </ActionButton>
              <ActionButton
                kind="plain"
                busy={act.busy}
                disabled={!rows.some((r) => r.suggestion)}
                why="No expense has a single obvious department."
                onClick={() =>
                  void act.run(
                    `${B4}/budget/tag-suggested`,
                    "POST",
                    { period },
                    "Applied every unambiguous suggestion.",
                  )
                }
              >
                Accept all suggestions
              </ActionButton>
            </div>
            <Notice msg={act.msg} err={act.err} />
            <Hint>
              A suggestion appears only when exactly one department has a budget for that category.
            </Hint>
            <ul className="divide-y border border-line bg-white">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 p-3">
                  <Check
                    label={`${r.description} (${r.category}, ${money(r.amount)}, ${new Date(r.incurredAt).toLocaleDateString()})`}
                    checked={picked.includes(r.id)}
                    onChange={(v) => toggle(r.id, v)}
                  />
                  {r.suggestion && (
                    <button
                      type="button"
                      className="text-sm underline"
                      onClick={() => setDept(r.suggestion as string)}
                    >
                      Suggested: {r.suggestion}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )
      }
    </Loaded>
  );
}
