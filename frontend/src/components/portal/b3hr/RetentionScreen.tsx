// B3 HRM-026 — retention schedule, disposal proposals (two people), and certificates of disposal.
// Routes called: GET /registry-b3-hr/retention/{schedule,proposals,certificates}; POST /retention/policy, /retention/proposals, /retention/proposals/:id/{decide,dispose}
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Field } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, NumberBox, tone } from "../b3shared";

const BASE = "/registry-b3-hr";
type Row = {
  key: string;
  label: string;
  months: number;
  basis: string;
  custom: boolean;
  due: number;
  held: number;
  openProposals: number;
};
type Proposal = {
  id: string;
  recordClass: string;
  count: number;
  summary: string;
  status: string;
  proposedBy: string;
  decidedBy: string;
  decisionNote: string | null;
  disposedBy: string;
  at: string;
  disposedAt: string | null;
};
type Cert = {
  id: string;
  certificateNo: string;
  recordClass: string;
  count: number;
  method: string;
  digest: string;
  disposedBy: string;
  approvedBy: string;
  at: string;
};

export default function RetentionScreen() {
  const [tab, setTab] = useState("schedule");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Retention and disposal"
        intro="How long each kind of HR record is kept, what is now due, and the two-person process for disposing of it. Disposal blanks the personal details but keeps the case number and counts."
      />
      <Tabs
        label="Retention"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "schedule", label: "Schedule" },
          { id: "proposals", label: "Proposals" },
          { id: "certs", label: "Certificates" },
        ]}
      />
      {tab === "schedule" && (
        <TabPanel id="schedule">
          <Schedule />
        </TabPanel>
      )}
      {tab === "proposals" && (
        <TabPanel id="proposals">
          <Proposals />
        </TabPanel>
      )}
      {tab === "certs" && (
        <TabPanel id="certs">
          <Certs />
        </TabPanel>
      )}
    </div>
  );
}

function Schedule() {
  const list = useGet<Row[]>(`${BASE}/retention/schedule`);
  return (
    <Loaded q={list} empty={<Empty>No record classes.</Empty>}>
      {(rows) => (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.key}>
              <ClassCard r={r} onDone={list.reload} />
            </li>
          ))}
        </ul>
      )}
    </Loaded>
  );
}

function ClassCard({ r, onDone }: { r: Row; onDone: () => void }) {
  const [months, setMonths] = useState(String(r.months));
  const [basis, setBasis] = useState(r.basis);
  const save = useAction(onDone);
  const propose = useAction(onDone);
  const m = Number(months);
  const why =
    !Number.isInteger(m) || m < 1
      ? "Enter whole months, 1 or more."
      : basis.trim().length < 10
        ? "State the basis in at least 10 characters."
        : "";
  return (
    <Card title={r.label}>
      <p className="text-sm">
        <ToneBadge text={`${r.due} due`} tone={r.due ? "warn" : "ok"} />{" "}
        {r.held > 0 && <ToneBadge text={`${r.held} on legal hold`} tone="danger" />}{" "}
        {r.openProposals > 0 && <ToneBadge text="Proposal open" tone="warn" />}{" "}
        {r.custom ? "Custom period" : "Default period"}
      </p>
      <div className="mt-2 grid gap-3 sm:grid-cols-[10rem_1fr]">
        <NumberBox
          label="Keep for (months)"
          value={months}
          onChange={setMonths}
          min={1}
          max={600}
        />
        <Field label="Legal or business basis" value={basis} onChange={setBasis} max={400} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <ActionButton
          kind="plain"
          busy={save.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void save.run(
              `${BASE}/retention/policy`,
              "POST",
              { recordClass: r.key, months: m, basis },
              "Retention period saved.",
            )
          }
        >
          Save period
        </ActionButton>
        <ActionButton
          busy={propose.busy}
          disabled={r.due - r.held <= 0 || r.openProposals > 0}
          why={
            r.openProposals > 0
              ? "Finish the open proposal first."
              : "Nothing is due and free of legal hold."
          }
          onClick={() =>
            void propose.run(
              `${BASE}/retention/proposals`,
              "POST",
              { recordClass: r.key },
              "Proposal created. Waiting for the Principal.",
            )
          }
        >
          Propose disposal of {Math.max(0, r.due - r.held)}
        </ActionButton>
      </div>
      <Notice msg={save.msg || propose.msg} err={save.err || propose.err} />
    </Card>
  );
}

function Proposals() {
  const list = useGet<Proposal[]>(`${BASE}/retention/proposals`);
  return (
    <>
      <Banner tone="neutral" title="Two different people">
        The person who proposes cannot approve. Only the Principal or Deputy Principal approves.
        Records put under legal hold are skipped, and checked again before disposal.
      </Banner>
      <Loaded q={list} empty={<Empty>No disposal has been proposed.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No disposal has been proposed.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((p) => (
                <li key={p.id}>
                  <ProposalCard p={p} onDone={list.reload} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function ProposalCard({ p, onDone }: { p: Proposal; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    onDone();
  });
  return (
    <Card title={`${p.recordClass}: ${p.count} record${p.count === 1 ? "" : "s"}`}>
      <p className="text-sm">
        <ToneBadge
          text={words(p.status)}
          tone={tone(p.status === "disposed" ? "done" : p.status)}
        />{" "}
        proposed by {p.proposedBy} · {when(p.at)}
      </p>
      <p className="mt-1 text-sm">{p.summary}</p>
      {p.decidedBy && (
        <p className="text-sm text-ink/70">
          {p.decidedBy}
          {p.decisionNote ? `: ${p.decisionNote}` : ""}
        </p>
      )}
      {p.disposedAt && (
        <p className="text-sm text-ink/70">
          Disposed by {p.disposedBy} · {when(p.disposedAt)}
        </p>
      )}
      {p.status === "proposed" && (
        <div className="mt-2 space-y-2">
          <Field
            label="Decision note"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={500}
            hint="Required when rejecting."
          />
          <div className="flex flex-wrap gap-2">
            <ActionButton
              busy={act.busy}
              onClick={() =>
                void act.run(
                  `${BASE}/retention/proposals/${p.id}/decide`,
                  "POST",
                  { decision: "approve", note },
                  "Approved.",
                )
              }
            >
              Approve
            </ActionButton>
            <ActionButton
              kind="warn"
              busy={act.busy}
              disabled={note.trim().length < 5}
              why="Say why you are rejecting."
              onClick={() =>
                void act.run(
                  `${BASE}/retention/proposals/${p.id}/decide`,
                  "POST",
                  { decision: "reject", note },
                  "Rejected.",
                )
              }
            >
              Reject
            </ActionButton>
          </div>
          <Hint>Approval is for the Principal or Deputy Principal. Others will be refused.</Hint>
        </div>
      )}
      {p.status === "approved" && (
        <div className="mt-2">
          <Hint>
            Carrying this out blanks the personal details permanently and cannot be undone.
          </Hint>
          <ActionButton
            kind="warn"
            busy={act.busy}
            onClick={() =>
              void act.run(
                `${BASE}/retention/proposals/${p.id}/dispose`,
                "POST",
                undefined,
                "Disposed. A certificate was issued.",
              )
            }
          >
            Carry out disposal
          </ActionButton>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}

function Certs() {
  const list = useGet<Cert[]>(`${BASE}/retention/certificates`);
  return (
    <Loaded q={list} empty={<Empty>No disposal has been carried out.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No disposal has been carried out.</Empty>
        ) : (
          <DataTable
            caption="Certificates of disposal"
            rows={rows}
            rowKey={(r) => r.id}
            columns={[
              {
                key: "no",
                head: "Certificate",
                cell: (r) => r.certificateNo,
                sort: (r) => r.certificateNo,
              },
              { key: "at", head: "Date", cell: (r) => when(r.at), sort: (r) => r.at },
              { key: "class", head: "Records", cell: (r) => `${r.count} · ${r.recordClass}` },
              { key: "by", head: "Carried out by", cell: (r) => r.disposedBy },
              { key: "app", head: "Approved by", cell: (r) => r.approvedBy },
              {
                key: "dig",
                head: "Fingerprint",
                cell: (r) => <code className="text-xs">{r.digest.slice(0, 16)}…</code>,
              },
            ]}
          />
        )
      }
    </Loaded>
  );
}
