// B3 HRM-028 — what each role may see on a staff record, and the data-quality audit of the staff list.
// Routes called: GET /registry-b3-hr/minimisation/{policy,summary,findings}; POST /minimisation/audit, /minimisation/findings/:id/close
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field, Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";

const BASE = "/registry-b3-hr";
type Policy = {
  role: string;
  hiddenFromYou: string[];
  fields: { key: string; label: string; why: string; roles: string[]; youSeeIt: boolean }[];
};
type Summary = { open: number; resolved: number; accepted: number; maskedViewsLast30Days: number };
type Finding = {
  id: string;
  kind: string;
  kindText: string;
  detail: string;
  person: string;
  status: string;
  createdAt?: string;
};

export default function MinimisationScreen() {
  const [tab, setTab] = useState("policy");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff data minimisation"
        intro="People see only the parts of a staff record they need for their job. HR sees everything. Everyone else gets a reduced view, and each reduced view is logged."
      />
      <Tabs
        label="Minimisation"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "policy", label: "What I can see" },
          { id: "audit", label: "Data-quality audit" },
        ]}
      />
      {tab === "policy" && (
        <TabPanel id="policy">
          <PolicyView />
        </TabPanel>
      )}
      {tab === "audit" && (
        <TabPanel id="audit">
          <Audit />
        </TabPanel>
      )}
    </div>
  );
}

function PolicyView() {
  const q = useGet<Policy>(`${BASE}/minimisation/policy`);
  return (
    <Loaded q={q}>
      {(p) => (
        <>
          {p.hiddenFromYou.length > 0 ? (
            <Banner tone="neutral" title="Hidden from your role">
              {p.hiddenFromYou.join(", ")}
            </Banner>
          ) : (
            <Banner tone="ok" title="Nothing is hidden from your role">
              You see the full staff record.
            </Banner>
          )}
          <DataTable
            caption="Fields and who sees them"
            rows={p.fields}
            rowKey={(f) => f.key}
            columns={[
              { key: "f", head: "Detail", cell: (f) => f.label, sort: (f) => f.label },
              { key: "w", head: "Why it is kept", cell: (f) => f.why },
              {
                key: "r",
                head: "Who sees it",
                cell: (f) => f.roles.map((x) => words(x)).join(", "),
              },
              {
                key: "y",
                head: "You",
                cell: (f) => (
                  <ToneBadge
                    text={f.youSeeIt ? "Yes" : "No"}
                    tone={f.youSeeIt ? "ok" : "neutral"}
                  />
                ),
              },
            ]}
          />
        </>
      )}
    </Loaded>
  );
}

function Audit() {
  const [status, setStatus] = useState("open");
  const sum = useGet<Summary>(`${BASE}/minimisation/summary`);
  const list = useGet<Finding[]>(`${BASE}/minimisation/findings?status=${status}`, [status]);
  const refresh = () => {
    sum.reload();
    list.reload();
  };
  const run = useAction(refresh);
  return (
    <>
      <Loaded q={sum}>
        {(s) => (
          <FigureRow>
            <Figure label="Open findings" value={s.open} tone={s.open ? "warn" : "ok"} />
            <Figure label="Fixed" value={s.resolved} />
            <Figure label="Accepted as is" value={s.accepted} />
            <Figure label="Reduced views, 30 days" value={s.maskedViewsLast30Days} />
          </FigureRow>
        )}
      </Loaded>
      <div className="flex flex-wrap items-center gap-2">
        <ActionButton
          busy={run.busy}
          onClick={() =>
            void run.run(`${BASE}/minimisation/audit`, "POST", undefined, "Audit finished.")
          }
        >
          Run the audit now
        </ActionButton>
        {[
          { id: "open", label: "Open" },
          { id: "resolved", label: "Fixed" },
          { id: "accepted", label: "Accepted" },
        ].map((f) => (
          <Chip key={f.id} on={status === f.id} onClick={() => setStatus(f.id)}>
            {f.label}
          </Chip>
        ))}
      </div>
      <Notice msg={run.msg} err={run.err} />
      <Loaded q={list} empty={<Empty>No findings here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No findings here.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((f) => (
                <li key={f.id}>
                  <FindingCard f={f} onDone={refresh} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function FindingCard({ f, onDone }: { f: Finding; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [to, setTo] = useState("resolved");
  const act = useAction(() => {
    setNote("");
    onDone();
  });
  return (
    <Card title={`${f.person}: ${f.kindText}`}>
      <p className="text-sm">
        <ToneBadge text={words(f.status)} tone={tone(f.status)} />{" "}
        {f.createdAt ? when(f.createdAt) : ""}
      </p>
      <p className="mt-1 text-sm">{f.detail}</p>
      {f.status === "open" && (
        <div className="mt-2 space-y-2">
          <SelectField
            label="Outcome"
            value={to}
            onChange={setTo}
            options={[
              { id: "resolved", label: "Fixed in the record" },
              { id: "accepted", label: "Accepted as it is" },
            ]}
          />
          <Field
            label="What was done, or why it is accepted"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={500}
          />
          <ActionButton
            busy={act.busy}
            disabled={note.trim().length < 5}
            why="Write a short note."
            onClick={() =>
              void act.run(
                `${BASE}/minimisation/findings/${f.id}/close`,
                "POST",
                { to, note },
                "Finding closed.",
              )
            }
          >
            Close finding
          </ActionButton>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
