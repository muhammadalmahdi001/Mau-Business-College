// B3 HRM-027 — who may handle a grievance, test a case, and route waiting ones.
// Routes called: GET /registry-b3-hr/routing/{rules,unrouted,log}; POST /routing/test, /routing/cases/:id
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { apiFetch } from "../../../lib/api";
import { Card } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "../b2hr/hrShared";
import { ActionButton, SelectField } from "../b3shared";

const BASE = "/registry-b3-hr";
type Route = { handlerRoles: string[]; conflicts: string[]; reason: string };
type Rule = {
  category: string;
  raisedByStaff: Route;
  hrOfficerInvolved: Route;
  principalNamed: Route;
};
type Result = Route & { suggestedId: string | null; suggestedName: string; eligiblePeople: number };
type Waiting = {
  id: string;
  caseNumber: string;
  category: string;
  raisedBy: string;
  against: string;
  at: string;
};
type LogRow = {
  id: string;
  caseNumber: string;
  roles: string[];
  conflicts: string[];
  suggested: string;
  by: string;
  at: string;
};
const CATS = ["workload", "conduct", "pay", "safety", "discrimination", "other"].map((c) => ({
  id: c,
  label: words(c),
}));
const roleText = (r: string[]) => r.map((x) => words(x.toLowerCase())).join(", ");

export default function GrievanceRoutingScreen() {
  const [tab, setTab] = useState("waiting");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Grievance routing"
        intro="A grievance must never be handled by someone who is part of it. These rules decide which roles may handle each case and suggest the person with the lightest workload."
      />
      <Tabs
        label="Routing"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "waiting", label: "Waiting to route" },
          { id: "test", label: "Test a case" },
          { id: "rules", label: "The rules" },
          { id: "log", label: "Routing log" },
        ]}
      />
      {tab === "waiting" && (
        <TabPanel id="waiting">
          <Waiting />
        </TabPanel>
      )}
      {tab === "test" && (
        <TabPanel id="test">
          <TestCase />
        </TabPanel>
      )}
      {tab === "rules" && (
        <TabPanel id="rules">
          <Rules />
        </TabPanel>
      )}
      {tab === "log" && (
        <TabPanel id="log">
          <Log />
        </TabPanel>
      )}
    </div>
  );
}

function Waiting() {
  const list = useGet<Waiting[]>(`${BASE}/routing/unrouted`);
  return (
    <Loaded q={list} empty={<Empty>Every grievance has someone looking at it.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>Every grievance has someone looking at it.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((g) => (
              <li key={g.id}>
                <WaitingCard g={g} onDone={list.reload} />
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

function WaitingCard({ g, onDone }: { g: Waiting; onDone: () => void }) {
  const [result, setResult] = useState<Result | null>(null);
  const act = useAction(onDone);
  const preview = async () => {
    const ok = await act.run(
      `${BASE}/routing/cases/${g.id}`,
      "POST",
      { assignNow: false },
      "Routing checked and logged.",
    );
    if (ok) setResult(null);
  };
  return (
    <Card title={`${g.caseNumber} · ${words(g.category)}`}>
      <p className="text-sm">
        Raised by {g.raisedBy}
        {g.against ? `, about ${g.against}` : ""} · {when(g.at)}
      </p>
      {result && <ResultView r={result} />}
      <div className="mt-2 flex flex-wrap gap-2">
        <ActionButton kind="plain" busy={act.busy} onClick={() => void preview()}>
          Check routing and log it
        </ActionButton>
        <ActionButton
          busy={act.busy}
          onClick={() =>
            void act.run(
              `${BASE}/routing/cases/${g.id}`,
              "POST",
              { assignNow: true },
              "Assigned to the suggested person.",
            )
          }
        >
          Route and assign now
        </ActionButton>
      </div>
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}

function ResultView({ r }: { r: Result }) {
  return (
    <div className="mt-2 space-y-2">
      <p className="text-sm">
        <strong>May be handled by:</strong> {roleText(r.handlerRoles)}
      </p>
      <p className="text-sm">{r.reason}</p>
      {r.conflicts.map((c) => (
        <Banner key={c} tone="warn" title="Conflict of interest">
          {c}
        </Banner>
      ))}
      <p className="text-sm">
        {r.suggestedName ? (
          <>
            Suggested: <strong>{r.suggestedName}</strong> (lightest workload of {r.eligiblePeople})
          </>
        ) : (
          "Nobody eligible is available yet."
        )}
      </p>
    </div>
  );
}

function TestCase() {
  const [raiser, setRaiser] = useState<Person | null>(null);
  const [subject, setSubject] = useState<Person | null>(null);
  const [category, setCategory] = useState("conduct");
  const [out, setOut] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const show = async () => {
    setBusy(true);
    setErr("");
    try {
      setOut(
        await apiFetch<Result>(`${BASE}/routing/test`, {
          method: "POST",
          body: JSON.stringify({
            raisedById: raiser?.id,
            againstUserId: subject?.id ?? null,
            category,
          }),
        }),
      );
    } catch (e) {
      setOut(null);
      setErr((e as Error).message || "Could not check this case.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Try a case without filing it">
      <Hint>Nothing is saved. Use this to see where a sensitive case would go.</Hint>
      <div className="mt-2 grid gap-4 md:grid-cols-2">
        <div>
          <p className="text-sm font-medium">Who raises it {raiser ? `: ${raiser.name}` : ""}</p>
          <StaffPicker
            base={BASE}
            label="Find the person raising it"
            picked={raiser?.id}
            onPick={setRaiser}
          />
        </div>
        <div>
          <p className="text-sm font-medium">
            Who it is about {subject ? `: ${subject.name}` : "(optional)"}
          </p>
          <StaffPicker
            base={BASE}
            label="Find the person named"
            picked={subject?.id}
            onPick={setSubject}
          />
          {subject && (
            <ActionButton kind="plain" onClick={() => setSubject(null)}>
              Nobody is named
            </ActionButton>
          )}
        </div>
      </div>
      <div className="mt-3 max-w-xs">
        <SelectField label="Category" value={category} onChange={setCategory} options={CATS} />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={busy}
          disabled={!raiser}
          why="Choose who raises it."
          onClick={() => void show()}
        >
          Show the routing
        </ActionButton>
      </div>
      <Notice err={err} />
      {out && <ResultView r={out} />}
    </Card>
  );
}

function Rules() {
  const list = useGet<Rule[]>(`${BASE}/routing/rules`);
  return (
    <Loaded q={list} empty={<Empty>No rules.</Empty>}>
      {(rows) => (
        <DataTable
          caption="Who handles what"
          rows={rows}
          rowKey={(r) => r.category}
          columns={[
            { key: "cat", head: "Category", cell: (r) => words(r.category) },
            { key: "a", head: "Normal case", cell: (r) => roleText(r.raisedByStaff.handlerRoles) },
            {
              key: "b",
              head: "An HR officer is a party",
              cell: (r) => roleText(r.hrOfficerInvolved.handlerRoles),
            },
            {
              key: "c",
              head: "The Principal is named",
              cell: (r) => roleText(r.principalNamed.handlerRoles),
            },
          ]}
        />
      )}
    </Loaded>
  );
}

function Log() {
  const list = useGet<LogRow[]>(`${BASE}/routing/log`);
  return (
    <Loaded q={list} empty={<Empty>Nothing has been routed yet.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>Nothing has been routed yet.</Empty>
        ) : (
          <DataTable
            caption="Routing log"
            rows={rows}
            rowKey={(r) => r.id}
            initialSort={{ key: "at", dir: -1 }}
            columns={[
              { key: "at", head: "When", cell: (r) => when(r.at), sort: (r) => r.at },
              { key: "case", head: "Case", cell: (r) => r.caseNumber },
              { key: "roles", head: "Handled by", cell: (r) => roleText(r.roles) },
              {
                key: "conf",
                head: "Conflicts",
                cell: (r) =>
                  r.conflicts.length ? (
                    <ToneBadge text={`${r.conflicts.length}`} tone="warn" />
                  ) : (
                    "None"
                  ),
              },
              { key: "sug", head: "Suggested", cell: (r) => r.suggested || "—" },
              { key: "by", head: "Checked by", cell: (r) => r.by },
            ]}
          />
        )
      }
    </Loaded>
  );
}
