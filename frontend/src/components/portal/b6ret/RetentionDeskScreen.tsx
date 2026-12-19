// B6 ATT-015 attachment-evidence retention and CNL-012 counselling case closure and retention.
// Routes called: GET /registry-b6-ret/retention/policies, /retention/attachment/due, /retention/counselling/cases, /retention/counselling/due, /retention/proposals;
// POST /retention/policies, /retention/attachment/propose, /retention/counselling/cases/:id/close|hold, /retention/counselling/propose, /retention/proposals/:id/approve|reject|execute
import { useState } from "react";
import { Loaded, Tabs, TabPanel, useGet, day, words } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, NumberBox, SelectField, tone } from "../b3shared";
import { Item, ReasonAction, useDo } from "../b6shared/b6kit";
import { getRole } from "../../../lib/api";

const BASE = "/registry-b6-ret";
type Pol = {
  items: {
    area: string;
    label: string;
    periodMonths: number;
    basis: string;
    configured: boolean;
  }[];
  canSet: boolean;
  ranges: { area: string; min: number; max: number }[];
};
type AttDue = {
  policy: { periodMonths: number };
  items: {
    id: string;
    student: string;
    studentNumber: string;
    employer: string;
    endedOn: string;
    dueOn: string;
    logbookEntries: number;
    visits: number;
    incidents: number;
    blocks: string[];
    queued: boolean;
  }[];
  tally: { eligible: number; blocked: number; queued: number };
};
type CnlDue = {
  policy: { periodMonths: number };
  items: {
    id: string;
    ref: string;
    closedAt: string;
    retainedUntil: string;
    blocks: string[];
    queued: boolean;
  }[];
  tally: { eligible: number; blocked: number; queued: number };
};
type CnlCases = {
  categories: { id: string; label: string }[];
  items: {
    id: string;
    ref: string;
    status: string;
    openedAt: string;
    closed: boolean;
    category: string | null;
    retainUntil: string | null;
    legalHold: boolean;
    disposed: boolean;
  }[];
  tally: { toClose: number; open: number; closed: number; disposed: number };
};
type Prop = {
  id: string;
  code: string;
  area: string;
  status: string;
  items: { id: string; label: string; reason: string }[];
  heldItems: { id: string; label: string; why: string }[];
  note: string | null;
  proposedBy: string;
  decidedBy: string;
  decisionNote: string | null;
  executedAt: string | null;
  certificate: string | null;
  approvalValidUntil: string | null;
};

export default function RetentionDeskScreen() {
  const role = getRole();
  const counsellor = role === "COUNSELLOR";
  const principal = role === "PRINCIPAL";
  const [tab, setTab] = useState(counsellor ? "cnl-cases" : "att");
  const tabs = counsellor
    ? [
        { id: "cnl-cases", label: "Close cases" },
        { id: "cnl-due", label: "Past retention" },
        { id: "cnl-prop", label: "Proposals" },
        { id: "pol", label: "Retention periods" },
      ]
    : [
        { id: "att", label: "Attachment evidence" },
        { id: "att-prop", label: "Attachment proposals" },
        ...(principal ? [{ id: "cnl-prop", label: "Counselling proposals" }] : []),
        { id: "pol", label: "Retention periods" },
      ];
  return (
    <div className="space-y-4">
      <PageHeader
        title={counsellor ? "Counselling case closure and retention" : "Retention and disposal"}
        intro={
          counsellor
            ? "Close finished cases and dispose of their content when the retention period ends. Nothing here shows names or what was discussed."
            : "Records are kept for a set period, then proposed for disposal, approved by the Principal and removed with evidence. Open incidents, holds and exceptions always keep a record."
        }
      />
      <Tabs label="Retention" value={tab} onChange={setTab} tabs={tabs} />
      <TabPanel id={tab}>
        {tab === "att" && <AttDue />}
        {tab === "att-prop" && <Proposals area="attachment_evidence" />}
        {tab === "cnl-cases" && <Cases />}
        {tab === "cnl-due" && <CnlDueList />}
        {tab === "cnl-prop" && <Proposals area="counselling_case" />}
        {tab === "pol" && <Policies />}
      </TabPanel>
    </div>
  );
}
function Policies() {
  const q = useGet<Pol>(`${BASE}/retention/policies`);
  const act = useDo(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {act.view}
          {d.items.map((p) => (
            <PolicyCard
              key={p.area}
              p={p}
              canSet={d.canSet}
              range={d.ranges.find((r) => r.area === p.area)!}
              act={act}
            />
          ))}
        </div>
      )}
    </Loaded>
  );
}
function PolicyCard({
  p,
  canSet,
  range,
  act,
}: {
  p: Pol["items"][number];
  canSet: boolean;
  range: { min: number; max: number };
  act: ReturnType<typeof useDo>;
}) {
  const [m, setM] = useState(String(p.periodMonths));
  const [b, setB] = useState(p.basis);
  return (
    <Card
      title={p.label}
      action={
        <ToneBadge text={p.configured ? "Set" : "Default"} tone={p.configured ? "ok" : "neutral"} />
      }
    >
      <p className="text-sm">
        Kept for <strong>{p.periodMonths} months</strong> after{" "}
        {p.area === "attachment_evidence" ? "the placement ends" : "the case is closed"}.
      </p>
      <p className="text-xs text-ink/60">{p.basis}</p>
      {canSet && (
        <div className="mt-3 space-y-2">
          <NumberBox
            label={`Months (${range.min} to ${range.max})`}
            value={m}
            onChange={setM}
            min={range.min}
            max={range.max}
          />
          <Field label="Reason for this period" area value={b} onChange={setB} max={1000} />
          <ActionButton
            busy={act.busy}
            disabled={b.trim().length < 30 || Number(m) < range.min || Number(m) > range.max}
            why={`Months ${range.min} to ${range.max}; reason of 30+ characters.`}
            onClick={() =>
              void act.run(
                `${BASE}/retention/policies`,
                "POST",
                { area: p.area, months: Number(m), basis: b },
                "Retention period saved.",
              )
            }
          >
            Save period
          </ActionButton>
        </div>
      )}
    </Card>
  );
}
function AttDue() {
  const q = useGet<AttDue>(`${BASE}/retention/attachment/due`);
  const [ticked, setTicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const act = useDo(() => {
    setTicked([]);
    setNote("");
    q.reload();
  });
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {act.view}
          <FigureRow>
            <Figure label="Retention period" value={`${d.policy.periodMonths} months`} />
            <Figure
              label="Ready to propose"
              value={d.tally.eligible}
              tone={d.tally.eligible ? "ok" : undefined}
            />
            <Figure
              label="Must be kept"
              value={d.tally.blocked}
              tone={d.tally.blocked ? "warn" : undefined}
            />
            <Figure label="Already proposed" value={d.tally.queued} />
          </FigureRow>
          <DataTable
            caption="Placements past their retention date"
            rows={d.items}
            rowKey={(i) => i.id}
            empty="No placement evidence is past its retention date."
            columns={[
              {
                key: "t",
                head: "",
                cell: (i) => (
                  <input
                    type="checkbox"
                    aria-label={`Select ${i.student}`}
                    disabled={!!i.blocks.length || i.queued}
                    checked={ticked.includes(i.id)}
                    onChange={() =>
                      setTicked(
                        ticked.includes(i.id)
                          ? ticked.filter((x) => x !== i.id)
                          : [...ticked, i.id],
                      )
                    }
                  />
                ),
              },
              {
                key: "s",
                head: "Student",
                cell: (i) => (
                  <span>
                    {i.student}
                    <br />
                    <span className="text-xs text-ink/60">
                      {i.studentNumber} · {i.employer}
                    </span>
                  </span>
                ),
                sort: (i) => i.student,
              },
              { key: "e", head: "Ended", cell: (i) => day(i.endedOn), sort: (i) => i.endedOn },
              { key: "d", head: "Held since", cell: (i) => day(i.dueOn) },
              {
                key: "c",
                head: "Evidence",
                cell: (i) =>
                  `${i.logbookEntries} logbook, ${i.visits} visits, ${i.incidents} incidents`,
              },
              {
                key: "b",
                head: "Status",
                cell: (i) =>
                  i.queued ? (
                    <ToneBadge text="In a proposal" tone="neutral" />
                  ) : i.blocks.length ? (
                    <span className="text-xs text-red-700">Keep: {i.blocks.join("; ")}</span>
                  ) : (
                    <ToneBadge text="Can be proposed" tone="ok" />
                  ),
              },
            ]}
          />
          <Card title="Propose disposal">
            <Field
              label="Why these are being proposed"
              area
              value={note}
              onChange={setNote}
              max={2000}
            />
            <ActionButton
              busy={act.busy}
              disabled={!ticked.length || note.trim().length < 20}
              why={
                !ticked.length
                  ? "Tick at least one placement."
                  : "Explain in at least 20 characters."
              }
              onClick={() =>
                void act.run(
                  `${BASE}/retention/attachment/propose`,
                  "POST",
                  { placementIds: ticked, note },
                  "Proposal sent to the Principal.",
                )
              }
            >
              Send {ticked.length || ""} for approval
            </ActionButton>
          </Card>
        </div>
      )}
    </Loaded>
  );
}
function Cases() {
  const q = useGet<CnlCases>(`${BASE}/retention/counselling/cases`);
  const act = useDo(q.reload);
  const [cat, setCat] = useState("goals_met");
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {act.view}
          <FigureRow>
            <Figure
              label="Finished, not closed"
              value={d.tally.toClose}
              tone={d.tally.toClose ? "warn" : undefined}
            />
            <Figure label="Still open" value={d.tally.open} />
            <Figure label="Closed" value={d.tally.closed} />
            <Figure label="Content disposed" value={d.tally.disposed} />
          </FigureRow>
          <Hint>
            Cases are shown by reference only. The reason for closing is a category, never a
            description.
          </Hint>
          <SelectField
            label="Reason to use when closing"
            value={cat}
            options={d.categories}
            onChange={setCat}
          />
          {d.items.length === 0 && <Empty>No cases.</Empty>}
          {d.items.map((c) => (
            <Item
              key={c.id}
              title={c.ref}
              sub={`Opened ${day(c.openedAt)}`}
              badges={
                <>
                  <ToneBadge text={words(c.status)} tone={tone(c.status)} />
                  {c.closed && (
                    <ToneBadge
                      text={c.disposed ? "Content disposed" : `Keep until ${day(c.retainUntil)}`}
                      tone={c.disposed ? "neutral" : "ok"}
                    />
                  )}
                  {c.legalHold && <ToneBadge text="Legal hold" tone="danger" />}
                </>
              }
              actions={
                <>
                  {!c.closed && ["completed", "referred"].includes(c.status) && (
                    <TwoStep
                      label="Close case"
                      sure="Yes, close and tell the student"
                      onYes={() =>
                        void act.run(
                          `${BASE}/retention/counselling/cases/${c.id}/close`,
                          "POST",
                          { category: cat, followUpOffered: true },
                          "Case closed.",
                        )
                      }
                    />
                  )}
                  {c.closed && !c.disposed && (
                    <TwoStep
                      label={c.legalHold ? "Release hold" : "Set legal hold"}
                      sure="Yes"
                      onYes={() =>
                        void act.run(
                          `${BASE}/retention/counselling/cases/${c.id}/hold`,
                          "POST",
                          { hold: !c.legalHold },
                          c.legalHold ? "Hold released." : "Hold set.",
                        )
                      }
                    />
                  )}
                </>
              }
            />
          ))}
        </div>
      )}
    </Loaded>
  );
}
function CnlDueList() {
  const q = useGet<CnlDue>(`${BASE}/retention/counselling/due`);
  const [ticked, setTicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const act = useDo(() => {
    setTicked([]);
    setNote("");
    q.reload();
  });
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {act.view}
          <FigureRow>
            <Figure label="Retention period" value={`${d.policy.periodMonths} months`} />
            <Figure label="Ready to propose" value={d.tally.eligible} />
            <Figure label="Must be kept" value={d.tally.blocked} />
            <Figure label="Already proposed" value={d.tally.queued} />
          </FigureRow>
          <DataTable
            caption="Closed cases past their retention date"
            rows={d.items}
            rowKey={(i) => i.id}
            empty="No case is past its retention date."
            columns={[
              {
                key: "t",
                head: "",
                cell: (i) => (
                  <input
                    type="checkbox"
                    aria-label={`Select ${i.ref}`}
                    disabled={!!i.blocks.length || i.queued}
                    checked={ticked.includes(i.id)}
                    onChange={() =>
                      setTicked(
                        ticked.includes(i.id)
                          ? ticked.filter((x) => x !== i.id)
                          : [...ticked, i.id],
                      )
                    }
                  />
                ),
              },
              { key: "r", head: "Case", cell: (i) => i.ref },
              { key: "d", head: "Keep until", cell: (i) => day(i.retainedUntil) },
              {
                key: "b",
                head: "Status",
                cell: (i) =>
                  i.queued ? (
                    "In a proposal"
                  ) : i.blocks.length ? (
                    <span className="text-xs text-red-700">Keep: {i.blocks.join("; ")}</span>
                  ) : (
                    <ToneBadge text="Can be proposed" tone="ok" />
                  ),
              },
            ]}
          />
          <Card title="Propose disposal of the content">
            <Field
              label="Why"
              area
              value={note}
              onChange={setNote}
              max={2000}
              hint="Do not write names or details of any case."
            />
            <ActionButton
              busy={act.busy}
              disabled={!ticked.length || note.trim().length < 20}
              why="Tick at least one case and write 20+ characters."
              onClick={() =>
                void act.run(
                  `${BASE}/retention/counselling/propose`,
                  "POST",
                  { caseIds: ticked, note },
                  "Proposal sent to the Principal.",
                )
              }
            >
              Send {ticked.length || ""} for approval
            </ActionButton>
          </Card>
        </div>
      )}
    </Loaded>
  );
}
function Proposals({ area }: { area: string }) {
  const q = useGet<{ items: Prop[]; canPropose: boolean; canDecide: boolean }>(
    `${BASE}/retention/proposals?area=${area}`,
  );
  const act = useDo(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {act.view}
          {d.items.length === 0 && <Empty>No proposals yet.</Empty>}
          {d.items.map((p) => (
            <Item
              key={p.id}
              title={`${p.code}: ${p.items.length} ${area === "attachment_evidence" ? "placement record set(s)" : "case(s)"}`}
              sub={`Proposed by ${p.proposedBy}`}
              badges={<ToneBadge text={words(p.status)} tone={tone(p.status)} />}
              actions={
                <>
                  {p.status === "proposed" && d.canDecide && (
                    <>
                      <TwoStep
                        label="Approve disposal"
                        sure="Yes, approve"
                        onYes={() =>
                          void act.run(
                            `${BASE}/retention/proposals/${p.id}/approve`,
                            "POST",
                            {},
                            "Approved. The officer has 30 days to carry it out.",
                          )
                        }
                      />
                      <ReasonAction
                        label="Reject"
                        onGo={(n) =>
                          void act.run(
                            `${BASE}/retention/proposals/${p.id}/reject`,
                            "POST",
                            { note: n },
                            "Rejected.",
                          )
                        }
                      />
                    </>
                  )}
                  {p.status === "approved" && d.canPropose && (
                    <TwoStep
                      danger
                      label="Carry out disposal"
                      sure="Yes, remove the records now"
                      onYes={() =>
                        void act.run(
                          `${BASE}/retention/proposals/${p.id}/execute`,
                          "POST",
                          {},
                          "Disposal carried out.",
                        )
                      }
                    />
                  )}
                </>
              }
            >
              {p.note && <p className="text-ink/80">{p.note}</p>}
              <ul className="list-disc pl-5">
                {p.items.map((i) => (
                  <li key={i.id}>
                    {i.label} <span className="text-xs text-ink/60">({i.reason})</span>
                  </li>
                ))}
              </ul>
              {p.heldItems.length > 0 && (
                <Banner tone="warn" title="Left out or stopped">
                  {p.heldItems.map((h) => `${h.label}: ${h.why}`).join(" | ")}
                </Banner>
              )}
              {p.approvalValidUntil && (
                <Hint>Approval valid until {day(p.approvalValidUntil)}.</Hint>
              )}
              {p.certificate && (
                <Hint>
                  Disposal certificate (SHA-256): <code className="break-all">{p.certificate}</code>
                </Hint>
              )}
              {p.decisionNote && (
                <p className="text-xs text-ink/60">Principal's note: {p.decisionNote}</p>
              )}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
