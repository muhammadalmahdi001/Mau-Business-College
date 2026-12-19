// B6 ALU-003/005/007 career-office and registrar desk: opportunity review, correction queue, graduate outcomes, who looked at analytics.
// Routes called: GET /registry-b6-alu/opportunities/review, /opportunities/:id/interested, /corrections/queue, /analytics, /analytics/access-log; POST approve/reject/close/decide
import { useState } from "react";
import { Loaded, Tabs, TabPanel, useGet, day, when, words } from "../ui51";
import { Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import { Horizontal, Item, ReasonAction, useDo } from "../b6shared/b6kit";
import { PostOpportunityForm, type Opp } from "./AlumniOpportunitiesScreen";
import { apiFetch, getRole } from "../../../lib/api";

const BASE = "/registry-b6-alu";
type Review = { items: Opp[]; tally: { pending: number; published: number } };
type Corr = {
  items: {
    id: string;
    code: string;
    alumnus: string;
    field: string;
    official: boolean;
    currentValue: string | null;
    requestedValue: string;
    reason: string;
    status: string;
    createdAt: string;
    open: boolean;
    overdue: boolean;
    daysLeft?: number;
    decidedBy: string;
    decisionNote: string | null;
    appliedAt: string | null;
  }[];
  tally: { open: number; overdue: number };
};
type Group = {
  key: string;
  label?: string;
  n: number;
  hidden?: boolean;
  employedPct?: number | null;
  studyPct?: number | null;
};
type Analytics = {
  alumni: number;
  withStatus: number;
  coverage: number;
  stale: number;
  inDirectory: number | null;
  status: { id: string; label: string; n: number | null; hidden: boolean }[];
  byProgramme: Group[];
  byYear: Group[];
  medianMonthsToJob: number | null;
  note: string;
  programmes: { id: string; name: string }[];
};
type Log = { items: { at: string; who: string; role: string; view: string }[] };

export default function AlumniStaffScreen() {
  const role = getRole();
  const career = role === "CAREER_OFFICER" || role === "SUPER_ADMIN";
  const [tab, setTab] = useState(career ? "opps" : "corr");
  const tabs = [
    ...(career
      ? [
          { id: "opps", label: "Opportunities" },
          { id: "post", label: "Post an opportunity" },
        ]
      : []),
    { id: "corr", label: "Corrections" },
    { id: "out", label: "Graduate outcomes" },
    ...(["PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"].includes(role ?? "")
      ? [{ id: "log", label: "Who looked" }]
      : []),
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Alumni desk"
        intro="Check the openings employers and staff post, answer correction requests inside 14 days, and see how graduates are doing."
      />
      <Tabs label="Alumni desk" value={tab} onChange={setTab} tabs={tabs} />
      <TabPanel id={tab}>
        {tab === "opps" ? (
          <Opps />
        ) : tab === "post" ? (
          <PostOpportunityForm />
        ) : tab === "corr" ? (
          <Corrections />
        ) : tab === "out" ? (
          <Outcomes />
        ) : (
          <AccessLog />
        )}
      </TabPanel>
    </div>
  );
}
function Opps() {
  const q = useGet<Review>(`${BASE}/opportunities/review`);
  const act = useDo(q.reload);
  const [who, setWho] = useState<{
    id: string;
    rows: { name: string; note: string | null; at: string }[];
  } | null>(null);
  const seeWho = async (id: string) => {
    try {
      const r = await apiFetch<{ items: { name: string; note: string | null; at: string }[] }>(
        `${BASE}/opportunities/${id}/interested`,
      );
      setWho({ id, rows: r.items });
    } catch {
      setWho(null);
    }
  };
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {act.view}
          <FigureRow>
            <Figure
              label="Waiting for review"
              value={d.tally.pending}
              tone={d.tally.pending ? "warn" : undefined}
            />
            <Figure label="Open to alumni" value={d.tally.published} />
          </FigureRow>
          {d.items.length === 0 && <Empty>No opportunities yet.</Empty>}
          {d.items.map((o) => (
            <Item
              key={o.id}
              title={o.title}
              sub={`${o.code} · ${o.organisation ?? o.postedBy} · closes ${day(o.applyBy)}`}
              badges={
                <>
                  <ToneBadge text={words(o.status)} tone={tone(o.status)} />
                  {o.status === "published" && (
                    <ToneBadge text={`${o.interested} interested`} tone="neutral" />
                  )}
                </>
              }
              actions={
                <>
                  {o.status === "pending" && (
                    <ActionButton
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          `${BASE}/opportunities/${o.id}/approve`,
                          "POST",
                          {},
                          "Published to alumni.",
                        )
                      }
                    >
                      Approve and publish
                    </ActionButton>
                  )}
                  {o.status === "pending" && (
                    <ReasonAction
                      label="Reject"
                      min={10}
                      placeholder="Tell the poster why."
                      busy={act.busy}
                      onGo={(note) =>
                        void act.run(
                          `${BASE}/opportunities/${o.id}/reject`,
                          "POST",
                          { note },
                          "Rejected. The poster has been told.",
                        )
                      }
                    />
                  )}
                  {o.status === "published" && (
                    <ActionButton
                      kind="plain"
                      busy={act.busy}
                      onClick={() =>
                        void act.run(`${BASE}/opportunities/${o.id}/close`, "POST", {}, "Closed.")
                      }
                    >
                      Close
                    </ActionButton>
                  )}
                  {o.status === "published" && o.interested > 0 && (
                    <button
                      type="button"
                      className="min-h-[44px] text-sm underline"
                      onClick={() => void seeWho(o.id)}
                    >
                      Who is interested
                    </button>
                  )}
                </>
              }
            >
              <p className="whitespace-pre-wrap">{o.description}</p>
              {o.reviewNote && <p className="text-xs text-ink/60">Review note: {o.reviewNote}</p>}
              {who?.id === o.id && (
                <ul className="list-disc pl-5 text-sm">
                  {who.rows.map((r, i) => (
                    <li key={i}>
                      {r.name}
                      {r.note ? ` — ${r.note}` : ""}{" "}
                      <span className="text-xs text-ink/60">({when(r.at)})</span>
                    </li>
                  ))}
                </ul>
              )}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
function Corrections() {
  const q = useGet<Corr>(`${BASE}/corrections/queue`);
  const act = useDo(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {act.view}
          <FigureRow>
            <Figure label="Open" value={d.tally.open} />
            <Figure
              label="Past the 14-day limit"
              value={d.tally.overdue}
              tone={d.tally.overdue ? "danger" : undefined}
            />
          </FigureRow>
          {d.items.length === 0 && <Empty>No correction requests.</Empty>}
          {d.items.map((c) => (
            <Item
              key={c.id}
              title={`${c.alumnus} — ${c.field}`}
              sub={`${c.code} · sent ${day(c.createdAt)}`}
              badges={
                <>
                  <ToneBadge text={words(c.status)} tone={tone(c.status)} />
                  {c.official && <ToneBadge text="College record" tone="warn" />}
                  {c.open && (
                    <ToneBadge
                      text={c.overdue ? "Overdue" : `${c.daysLeft ?? 0} days left`}
                      tone={c.overdue ? "danger" : "neutral"}
                    />
                  )}
                </>
              }
              actions={
                c.open ? (
                  <>
                    <ActionButton
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          `${BASE}/corrections/${c.id}/approve`,
                          "POST",
                          {},
                          c.official
                            ? "Approved and the college record updated."
                            : "Approved and applied.",
                        )
                      }
                    >
                      Approve and apply
                    </ActionButton>
                    <ReasonAction
                      label="Decline"
                      min={10}
                      placeholder="Tell the alumnus why."
                      busy={act.busy}
                      onGo={(note) =>
                        void act.run(
                          `${BASE}/corrections/${c.id}/reject`,
                          "POST",
                          { note },
                          "Declined. The alumnus has been told.",
                        )
                      }
                    />
                  </>
                ) : undefined
              }
            >
              <p>
                From “{c.currentValue ?? "blank"}” to “{c.requestedValue}”.
              </p>
              <p className="text-ink/70">Reason: {c.reason}</p>
              {!c.open && c.decidedBy && (
                <p className="text-xs text-ink/60">
                  Decided by {c.decidedBy}
                  {c.decisionNote ? ` — ${c.decisionNote}` : ""}
                </p>
              )}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
function Outcomes() {
  const [year, setYear] = useState("");
  const [prog, setProg] = useState("");
  const q = useGet<Analytics>(
    `${BASE}/analytics?${new URLSearchParams({ ...(year ? { year } : {}), ...(prog ? { programmeId: prog } : {}) })}`,
  );
  const cols: Column<Group>[] = [
    { key: "k", head: "Group", cell: (g) => g.label ?? g.key },
    { key: "n", head: "Graduates", cell: (g) => (g.hidden ? "Hidden" : g.n) },
    {
      key: "e",
      head: "Working",
      cell: (g) => (g.hidden || g.employedPct == null ? "—" : `${g.employedPct}%`),
    },
    {
      key: "s",
      head: "Further study",
      cell: (g) => (g.hidden || g.studyPct == null ? "—" : `${g.studyPct}%`),
    },
  ];
  return (
    <div className="space-y-3">
      <Loaded q={q}>
        {(d) => (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                label="Programme"
                value={prog}
                options={[
                  { id: "", label: "All programmes" },
                  ...d.programmes.map((p) => ({ id: p.id, label: p.name })),
                ]}
                onChange={setProg}
              />
              <SelectField
                label="Graduation year"
                value={year}
                options={[
                  { id: "", label: "All years" },
                  ...Array.from({ length: 10 }, (_, i) => String(new Date().getFullYear() - i)).map(
                    (y) => ({ id: y, label: y }),
                  ),
                ]}
                onChange={setYear}
              />
            </div>
            <FigureRow>
              <Figure label="Alumni on record" value={d.alumni} />
              <Figure
                label="Told us what they do"
                value={`${d.coverage}%`}
                hint={`${d.withStatus} people`}
              />
              <Figure label="Not confirmed this year" value={d.stale} />
              <Figure label="Median months to first job" value={d.medianMonthsToJob ?? "Too few"} />
            </FigureRow>
            <div className="space-y-1">
              {d.status.map((s) =>
                s.hidden ? (
                  <p key={s.id} className="text-sm text-ink/60">
                    {s.label}: fewer than 5, hidden
                  </p>
                ) : (
                  <Horizontal
                    key={s.id}
                    label={s.label}
                    pct={d.withStatus ? Math.round(((s.n ?? 0) / d.withStatus) * 100) : 0}
                  />
                ),
              )}
            </div>
            <h3 className="font-semibold">By programme</h3>
            <DataTable
              columns={cols}
              rows={d.byProgramme}
              rowKey={(g) => g.key}
              empty="No programme has 5 or more graduates with an answer yet."
              caption="Outcomes by programme"
            />
            <h3 className="font-semibold">By year</h3>
            <DataTable
              columns={cols}
              rows={d.byYear}
              rowKey={(g) => g.key}
              empty="No year has 5 or more graduates with an answer yet."
              caption="Outcomes by graduation year"
            />
            <Hint>{d.note}</Hint>
            <Banner tone="neutral" title="Recorded">
              Each time you open this page it is logged, so the Principal can see who has looked at
              graduate data.
            </Banner>
          </>
        )}
      </Loaded>
    </div>
  );
}
function AccessLog() {
  const q = useGet<Log>(`${BASE}/analytics/access-log`);
  return (
    <Loaded q={q}>
      {(d) => (
        <DataTable
          rows={d.items}
          rowKey={(r) => `${r.at}${r.who}`}
          empty="Nobody has opened the analytics yet."
          caption="Who looked at alumni analytics"
          columns={[
            { key: "a", head: "When", cell: (r) => when(r.at) },
            { key: "w", head: "Who", cell: (r) => r.who },
            { key: "r", head: "Role", cell: (r) => words(r.role.toLowerCase()) },
            { key: "v", head: "View", cell: (r) => words(r.view) },
          ]}
        />
      )}
    </Loaded>
  );
}
