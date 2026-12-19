// B3 DIR-003 / DIR-004 — programme delivery and student retention as aggregates. No student is named; small groups are hidden.
// Routes called: GET /registry-b3-executive/delivery, /retention
import { useState } from "react";
import { Loaded, Tabs, TabPanel, useGet } from "../ui51";
import { Card, Figure, FigureRow, Meter } from "../ui56";
import { DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { SelectField } from "../b3shared";

const BASE = "/registry-b3-executive";
type Line = {
  programmeId: string;
  name: string;
  active: number;
  graduated: number | string;
  left: number | string;
  unitsCompleted: number;
  unitsFailed: number;
  unitsWithdrawn: number;
  unitsInProgress: number;
  passPct: number;
  flag: string;
};
type Delivery = {
  totals: { programmes: number; active: number; graduated: number; flagged: number };
  lines: Line[];
  truncated: boolean;
};
type Ret = {
  programmeName: string;
  programmes: { id: string; name: string }[];
  lines: {
    intake: string;
    students: number;
    stayed: number;
    left: number | string;
    retentionPct: number;
    band: string;
  }[];
  overallPct: number;
};
const BAND: Record<string, "ok" | "warn" | "danger"> = {
  good: "ok",
  watch: "warn",
  poor: "danger",
};

export default function ExecDeliveryScreen() {
  const [tab, setTab] = useState("delivery");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Programme delivery and retention"
        intro="How each programme is performing and how many students stay. These are totals. Groups smaller than 5 show as 'fewer than 5' so no individual can be identified."
      />
      <Tabs
        label="Delivery"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "delivery", label: "Delivery" },
          { id: "retention", label: "Retention" },
        ]}
      />
      {tab === "delivery" && (
        <TabPanel id="delivery">
          <Delivery />
        </TabPanel>
      )}
      {tab === "retention" && (
        <TabPanel id="retention">
          <Retention />
        </TabPanel>
      )}
    </div>
  );
}

function Delivery() {
  const q = useGet<Delivery>(`${BASE}/delivery`);
  return (
    <Loaded q={q} empty={<Empty>No programme data.</Empty>}>
      {(d) => (
        <>
          <FigureRow>
            <Figure label="Programmes with students" value={d.totals.programmes} />
            <Figure label="Active students" value={d.totals.active} />
            <Figure label="Graduated" value={d.totals.graduated} />
            <Figure
              label="Flagged"
              value={d.totals.flagged}
              tone={d.totals.flagged ? "warn" : "ok"}
            />
          </FigureRow>
          {d.truncated && (
            <Hint>Very large data set: unit counts cover the most recent records only.</Hint>
          )}
          <DataTable
            caption="Programme delivery"
            rows={d.lines}
            rowKey={(l) => l.programmeId}
            empty="No programmes."
            columns={[
              { key: "n", head: "Programme", cell: (l) => l.name, sort: (l) => l.name },
              {
                key: "a",
                head: "Active",
                cell: (l) => l.active,
                align: "right",
                sort: (l) => l.active,
              },
              { key: "g", head: "Graduated", cell: (l) => l.graduated, align: "right" },
              { key: "l", head: "Left", cell: (l) => l.left, align: "right" },
              {
                key: "p",
                head: "Unit pass rate",
                cell: (l) => `${l.passPct}%`,
                align: "right",
                sort: (l) => l.passPct,
              },
              {
                key: "c",
                head: "Units passed / failed / withdrawn",
                cell: (l) => `${l.unitsCompleted} / ${l.unitsFailed} / ${l.unitsWithdrawn}`,
              },
              {
                key: "f",
                head: "Flag",
                cell: (l) => (l.flag ? <ToneBadge text={l.flag} tone="warn" /> : ""),
              },
            ]}
          />
        </>
      )}
    </Loaded>
  );
}

function Retention() {
  const [pid, setPid] = useState("");
  const q = useGet<Ret>(`${BASE}/retention${pid ? `?programmeId=${pid}` : ""}`, [pid]);
  return (
    <Loaded q={q}>
      {(r) => (
        <>
          <SelectField
            label="Programme"
            value={pid}
            onChange={setPid}
            blank="All programmes"
            options={r.programmes.map((p) => ({ id: p.id, label: p.name }))}
          />
          <Card title={r.programmeName}>
            <Meter
              label={`${r.overallPct}% of students are still with us or have graduated`}
              value={r.overallPct}
            />
          </Card>
          <DataTable
            caption="Retention by intake"
            rows={r.lines}
            rowKey={(l) => l.intake}
            empty="No students in this selection."
            columns={[
              { key: "i", head: "Intake", cell: (l) => l.intake, sort: (l) => l.intake },
              {
                key: "s",
                head: "Students",
                cell: (l) => l.students,
                align: "right",
                sort: (l) => l.students,
              },
              { key: "k", head: "Still with us", cell: (l) => l.stayed, align: "right" },
              { key: "l", head: "Left", cell: (l) => l.left, align: "right" },
              {
                key: "r",
                head: "Retention",
                cell: (l) => <ToneBadge text={`${l.retentionPct}%`} tone={BAND[l.band]} />,
                sort: (l) => l.retentionPct,
              },
            ]}
          />
        </>
      )}
    </Loaded>
  );
}
