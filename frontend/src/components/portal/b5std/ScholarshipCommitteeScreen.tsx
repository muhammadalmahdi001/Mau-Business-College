// B5 STD-017 — staff view: open and close opportunities, rank applications, shortlist, award or decline.
// Routes called: GET /registry-b5-std/scholarships/options, /scholarships/calls, /scholarships/calls/:id/applications; POST /scholarships/calls, /scholarships/calls/:id/close, /scholarships/applications/:id/decide
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, day, words } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, DataTable, Empty, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";

const BASE = "/registry-b5-std";
const kes = (n: number | null | undefined) => `KES ${(n ?? 0).toLocaleString("en-KE")}`;
type Opts = {
  programmes: { id: string; name: string }[];
  kinds: { id: string; label: string }[];
  canManage: boolean;
  principalOnlyAbove: number;
};
type Call = {
  id: string;
  code: string;
  title: string;
  sponsorName: string;
  kind: string;
  amountKes: number;
  places: number;
  placesLeft: number;
  semester: string;
  needBased: boolean;
  closesAt: string;
  status: string;
  applications: number;
  awarded: number;
};
type App = {
  id: string;
  code: string;
  rank: number;
  statement: string;
  householdIncomeKes: number | null;
  dependants: number;
  referee: string | null;
  status: string;
  reviewNote: string | null;
  reviewedBy: string;
  awardedKes: number | null;
  createdAt: string;
  student: { fullName: string; studentNumber: string; programme: string } | null;
};
type Apps = { call: Call; items: App[] };
const TONE: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  submitted: "warn",
  shortlisted: "warn",
  awarded: "ok",
  declined: "danger",
  withdrawn: "neutral",
  open: "ok",
  closed: "neutral",
  cancelled: "neutral",
};

export default function ScholarshipCommitteeScreen() {
  const opts = useGet<Opts>(`${BASE}/scholarships/options`);
  const calls = useGet<{ items: Call[] }>(`${BASE}/scholarships/calls`);
  const [tab, setTab] = useState("calls");
  const [callId, setCallId] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Scholarship committee"
        intro="Open scholarship opportunities, review the ranked applications and decide. An award creates the scholarship on the student's fee record. Awards above the Principal's limit need the Principal."
      />
      <Loaded q={calls}>
        {(d) => (
          <FigureRow>
            <Figure
              label="Open opportunities"
              value={d.items.filter((c) => c.status === "open").length}
            />
            <Figure
              label="Applications received"
              value={d.items.reduce((a, c) => a + c.applications, 0)}
            />
            <Figure label="Awarded" value={d.items.reduce((a, c) => a + c.awarded, 0)} />
          </FigureRow>
        )}
      </Loaded>
      <Loaded q={opts}>
        {(o) => (
          <>
            <Tabs
              label="Committee"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "calls", label: "Opportunities" },
                ...(o.canManage ? [{ id: "new", label: "Open a new one" }] : []),
                { id: "apps", label: "Applications" },
              ]}
            />
            <TabPanel id={tab}>
              {tab === "new" && (
                <NewCall
                  o={o}
                  onDone={() => {
                    calls.reload();
                    setTab("calls");
                  }}
                />
              )}
              {tab === "calls" && (
                <CallsTable
                  q={calls}
                  canManage={o.canManage}
                  onOpen={(id) => {
                    setCallId(id);
                    setTab("apps");
                  }}
                  onChanged={calls.reload}
                />
              )}
              {tab === "apps" && (
                <Applications
                  calls={calls.data?.items ?? []}
                  callId={callId}
                  setCallId={setCallId}
                  canManage={o.canManage}
                  principalOnlyAbove={o.principalOnlyAbove}
                  onChanged={calls.reload}
                />
              )}
            </TabPanel>
          </>
        )}
      </Loaded>
    </div>
  );
}
function CallsTable({
  q,
  canManage,
  onOpen,
  onChanged,
}: {
  q: ReturnType<typeof useGet<{ items: Call[] }>>;
  canManage: boolean;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const [note, setNote] = useState("");
  const act = useAction(onChanged);
  const cols: Column<Call>[] = [
    {
      key: "t",
      head: "Opportunity",
      cell: (c) => (
        <span>
          <strong>{c.title}</strong>
          <br />
          <span className="text-xs">
            {c.code} · {c.sponsorName} · {c.semester}
          </span>
        </span>
      ),
    },
    {
      key: "a",
      head: "Amount",
      cell: (c) => kes(c.amountKes),
      align: "right",
      sort: (c) => c.amountKes,
    },
    { key: "p", head: "Places", cell: (c) => `${c.awarded}/${c.places}`, align: "right" },
    {
      key: "n",
      head: "Applications",
      cell: (c) => (
        <button type="button" className="underline min-h-[44px]" onClick={() => onOpen(c.id)}>
          {c.applications} — review
        </button>
      ),
      align: "right",
      sort: (c) => c.applications,
    },
    { key: "c", head: "Closes", cell: (c) => day(c.closesAt), sort: (c) => c.closesAt },
    {
      key: "s",
      head: "Status",
      cell: (c) => (
        <span className="flex items-center gap-2">
          <ToneBadge text={words(c.status)} tone={TONE[c.status] ?? "neutral"} />
          {canManage && c.status === "open" && (
            <TwoStep
              label="Close"
              sure="Yes, close"
              disabled={note.trim().length < 5}
              onYes={() =>
                void act.run(
                  `${BASE}/scholarships/calls/${c.id}/close`,
                  "POST",
                  { note },
                  "Closed.",
                )
              }
            />
          )}
        </span>
      ),
    },
  ];
  return (
    <div className="space-y-2">
      {canManage && (
        <Field
          label="Reason, if you are closing one"
          value={note}
          onChange={setNote}
          max={500}
          hint="At least 5 characters before a Close button works."
        />
      )}
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(d) => (
          <DataTable
            caption="Scholarship opportunities"
            columns={cols}
            rows={d.items}
            rowKey={(c) => c.id}
            empty="No opportunities yet."
          />
        )}
      </Loaded>
    </div>
  );
}
function NewCall({ o, onDone }: { o: Opts; onDone: () => void }) {
  const [f, setF] = useState({
    title: "",
    sponsor: "",
    kind: "scholarship",
    amount: "",
    places: "1",
    semester: "",
    criteria: "",
    need: false,
    opens: "",
    closes: "",
  });
  const [progs, setProgs] = useState<string[]>([]);
  const act = useAction(onDone);
  const why =
    f.title.trim().length < 5
      ? "Give a title."
      : f.sponsor.trim().length < 2
        ? "Name the sponsor."
        : !(Number(f.amount) >= 1000)
          ? "Enter the amount per student (at least KES 1,000)."
          : f.semester.trim().length < 3
            ? "Say which semester it covers."
            : f.criteria.trim().length < 20
              ? "Describe who qualifies (20 characters)."
              : !f.opens || !f.closes
                ? "Choose both dates."
                : f.closes <= f.opens
                  ? "It must close after it opens."
                  : "";
  return (
    <form className="max-w-2xl space-y-3" onSubmit={(e) => e.preventDefault()}>
      <Field label="Title" value={f.title} onChange={(v) => setF({ ...f, title: v })} max={200} />
      <Field
        label="Sponsor"
        value={f.sponsor}
        onChange={(v) => setF({ ...f, sponsor: v })}
        max={200}
      />
      <SelectField
        label="Kind of support"
        value={f.kind}
        onChange={(v) => setF({ ...f, kind: v })}
        options={o.kinds}
      />
      <NumberBox
        label="Amount per student (KES)"
        value={f.amount}
        onChange={(v) => setF({ ...f, amount: v })}
        min={1000}
      />
      <NumberBox
        label="Number of places"
        value={f.places}
        onChange={(v) => setF({ ...f, places: v })}
        min={1}
      />
      <Field
        label="Semester or year covered"
        value={f.semester}
        onChange={(v) => setF({ ...f, semester: v })}
        max={100}
      />
      <Field
        label="Who qualifies"
        value={f.criteria}
        onChange={(v) => setF({ ...f, criteria: v })}
        area
        rows={3}
        max={4000}
        hint="Shown to students."
      />
      <label className="flex min-h-[44px] items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={f.need}
          onChange={(e) => setF({ ...f, need: e.target.checked })}
        />{" "}
        Rank applicants by household need (income per person)
      </label>
      <fieldset>
        <legend className="text-sm font-medium">
          Programmes (leave all unticked for every programme)
        </legend>
        <div className="mt-1 grid max-h-48 gap-1 overflow-auto sm:grid-cols-2">
          {o.programmes.map((p) => (
            <label key={p.id} className="flex min-h-[44px] items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={progs.includes(p.id)}
                onChange={(e) =>
                  setProgs(e.target.checked ? [...progs, p.id] : progs.filter((x) => x !== p.id))
                }
              />{" "}
              {p.name}
            </label>
          ))}
        </div>
      </fieldset>
      <DateBox
        label="Applications open"
        value={f.opens}
        onChange={(v) => setF({ ...f, opens: v })}
      />
      <DateBox
        label="Applications close"
        value={f.closes}
        onChange={(v) => setF({ ...f, closes: v })}
      />
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/scholarships/calls`,
              "POST",
              {
                title: f.title,
                sponsorName: f.sponsor,
                kind: f.kind,
                amountKes: Math.floor(Number(f.amount)),
                places: Math.floor(Number(f.places)),
                semester: f.semester,
                criteria: f.criteria,
                needBased: f.need,
                eligibleProgrammeIds: progs,
                opensAt: new Date(f.opens).toISOString(),
                closesAt: new Date(`${f.closes}T23:59:59`).toISOString(),
              },
              "Opportunity opened.",
            )
          }
        >
          Open for applications
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </form>
  );
}
function Applications({
  calls,
  callId,
  setCallId,
  canManage,
  principalOnlyAbove,
  onChanged,
}: {
  calls: Call[];
  callId: string | null;
  setCallId: (v: string | null) => void;
  canManage: boolean;
  principalOnlyAbove: number;
  onChanged: () => void;
}) {
  const q = useGet<Apps>(callId ? `${BASE}/scholarships/calls/${callId}/applications` : null);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <SelectField
        label="Opportunity"
        value={callId ?? ""}
        onChange={(v) => {
          setCallId(v || null);
          setOpen(null);
        }}
        blank="Choose an opportunity…"
        options={calls.map((c) => ({
          id: c.id,
          label: `${c.code} ${c.title} (${c.applications})`,
        }))}
      />
      {!callId ? (
        <Empty>Choose an opportunity to see its applications.</Empty>
      ) : (
        <Loaded q={q}>
          {(d) => {
            const cols: Column<App>[] = [
              { key: "r", head: "Rank", cell: (a) => a.rank, align: "right", sort: (a) => a.rank },
              {
                key: "s",
                head: "Student",
                cell: (a) => (
                  <button
                    type="button"
                    className="min-h-[44px] text-left underline"
                    onClick={() => setOpen(a.id)}
                  >
                    {a.student?.fullName ?? "Unknown"}
                    <br />
                    <span className="text-xs no-underline">
                      {a.student?.studentNumber} · {a.student?.programme}
                    </span>
                  </button>
                ),
              },
              ...(d.call.needBased
                ? [
                    {
                      key: "i",
                      head: "Income / dependants",
                      cell: (a: App) =>
                        a.householdIncomeKes == null
                          ? "—"
                          : `${kes(a.householdIncomeKes)} / ${a.dependants}`,
                    },
                  ]
                : []),
              {
                key: "st",
                head: "Status",
                cell: (a) => (
                  <ToneBadge text={words(a.status)} tone={TONE[a.status] ?? "neutral"} />
                ),
              },
              {
                key: "aw",
                head: "Awarded",
                cell: (a) => (a.awardedKes == null ? "—" : kes(a.awardedKes)),
                align: "right",
              },
            ];
            const cur = d.items.find((a) => a.id === open);
            return (
              <>
                <Banner
                  tone="neutral"
                  title={`${d.call.title}: ${d.call.awarded} of ${d.call.places} places awarded`}
                >
                  {d.call.needBased
                    ? "Ranked by household income per person, lowest first."
                    : "Ranked by application date, earliest first."}
                </Banner>
                <DataTable
                  caption="Applications"
                  columns={cols}
                  rows={d.items}
                  rowKey={(a) => a.id}
                  empty="No applications yet."
                />
                {cur && (
                  <Decide
                    key={cur.id}
                    app={cur}
                    call={d.call}
                    canManage={canManage}
                    principalOnlyAbove={principalOnlyAbove}
                    onClose={() => setOpen(null)}
                    onChanged={() => {
                      q.reload();
                      onChanged();
                    }}
                  />
                )}
              </>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}
function Decide({
  app,
  call,
  canManage,
  principalOnlyAbove,
  onClose,
  onChanged,
}: {
  app: App;
  call: Call;
  canManage: boolean;
  principalOnlyAbove: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState(String(call.amountKes));
  const act = useAction(onChanged);
  const decidable = app.status === "submitted" || app.status === "shortlisted";
  const n10 = note.trim().length >= 10;
  const post = (outcome: string, ok: string) =>
    void act.run(
      `${BASE}/scholarships/applications/${app.id}/decide`,
      "POST",
      { outcome, awardedKes: outcome === "awarded" ? Math.floor(Number(amount)) : null, note },
      ok,
    );
  return (
    <Card
      title={`${app.code}: ${app.student?.fullName ?? ""}`}
      action={
        <button type="button" className="text-sm underline min-h-[44px]" onClick={onClose}>
          Close
        </button>
      }
    >
      <p className="text-sm">{app.statement}</p>
      <p className="mt-1 text-xs text-ink/70">
        {app.referee ? `Referee: ${app.referee} · ` : ""}Applied {day(app.createdAt)}
      </p>
      {app.reviewNote && (
        <p className="mt-2 text-sm">
          Decision ({app.reviewedBy}): {app.reviewNote}
        </p>
      )}
      {canManage && decidable && (
        <div className="mt-3 space-y-3 border-t pt-3">
          <Field
            label="Decision note"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={2000}
            hint="At least 10 characters. The student sees this."
          />
          <NumberBox
            label={`Amount to award (KES, up to ${call.amountKes.toLocaleString("en-KE")}${Number(amount) > principalOnlyAbove ? "; needs the Principal" : ""})`}
            value={amount}
            onChange={setAmount}
            min={1}
          />
          <div className="flex flex-wrap items-center gap-3">
            {app.status === "submitted" && (
              <ActionButton
                kind="plain"
                busy={act.busy}
                disabled={!n10}
                why="Write a note."
                onClick={() => post("shortlisted", "Shortlisted.")}
              >
                Shortlist
              </ActionButton>
            )}
            <ActionButton
              busy={act.busy}
              disabled={!n10 || !(Number(amount) > 0)}
              why="Write a note and the amount."
              onClick={() =>
                post("awarded", "Awarded. The scholarship is on the student's record.")
              }
            >
              Award
            </ActionButton>
            <TwoStep
              label="Decline"
              sure="Yes, decline"
              danger
              disabled={!n10}
              onYes={() => post("declined", "Declined.")}
            />
            <Notice msg={act.msg} err={act.err} />
          </div>
        </div>
      )}
    </Card>
  );
}
