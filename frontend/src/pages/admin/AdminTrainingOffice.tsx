// A59 TRN022, TRN026, TRN030, TRN034, TRN041, TRN044 — the training office desk for registry, examinations office and heads of department:
// decide grade-change requests, grant and withdraw exam permissions, give short-lived access to sensitive learner records, see courses whose evaluations are flagged,
// compare trainer workload across the department, and work the learner support referral queue.
// Real routes (under /registry-trn): GET /grade-changes/queue, POST /grade-changes/:id/decide, POST /permissions, POST /permissions/:id/revoke,
// POST|GET /sensitive-records/grants, POST /sensitive-records/grants/:id/revoke, PUT /sensitive-records/restriction, GET /evaluation/flagged,
// GET /workload/department, GET /referrals/queue, PUT /referrals/:id. The server decides who may act.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import { Field, Figure, FigureRow, TwoStep } from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  DataTable,
  PageHeader,
  Segmented,
  ToneBadge,
  asArr,
  bool,
  label,
  num,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain, PersonPicker, useDirectory } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  NoteBox,
  Panel,
  daysUntil,
  idOf,
  num0,
  pick,
  stampOf,
  whoIs,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-trn";
const TABS = [
  { id: "changes", label: "Grade changes" },
  { id: "perms", label: "Exam permissions" },
  { id: "records", label: "Sensitive records" },
  { id: "evals", label: "Flagged evaluations" },
  { id: "load", label: "Department workload" },
  { id: "refer", label: "Support referrals" },
];
const PERMS = [
  { id: "exam.create", label: "Create exams" },
  { id: "exam.publish", label: "Publish exams" },
  { id: "grades.override", label: "Override a grade" },
];
const RECORDS = [
  { id: "accommodation", label: "Learning accommodations" },
  { id: "disciplinary", label: "Disciplinary record" },
  { id: "support_referral", label: "Support referrals" },
  { id: "finance", label: "Fees and finance" },
  { id: "welfare", label: "Welfare notes" },
];
const REF_NEXT: Record<string, { id: string; label: string }[]> = {
  open: [
    { id: "acknowledged", label: "Acknowledge" },
    { id: "in_progress", label: "Start work" },
    { id: "closed", label: "Close" },
  ],
  acknowledged: [
    { id: "in_progress", label: "Start work" },
    { id: "closed", label: "Close" },
  ],
  in_progress: [{ id: "closed", label: "Close" }],
};
const REF_WORDS: Record<string, string> = {
  literacy_numeracy: "Reading, writing or numbers",
  attendance_engagement: "Attendance or engagement",
  disability_access: "Disability or access needs",
  wellbeing: "Wellbeing",
  language: "Language support",
  study_skills: "Study skills",
  other: "Something else",
};

/* ---------- grade changes ---------- */
function ChangesTab() {
  const q = useGet<unknown>(`${B}/grade-changes/queue`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const rows = asArr<Rec>(q.data, "rows", "queue", "requests");
  const waiting = rows.filter((r) => str(r.status, "pending") === "pending");
  const stale = waiting.filter((r) => (daysUntil(r.createdAt) ?? 0) <= -3);
  return (
    <div className="space-y-4">
      <Explain title="Your decision is final for the trainer">
        Approving changes the mark learners see and tells them. Declining leaves the mark as it is
        and tells the trainer why. A trainer cannot approve their own request, so the server refuses
        that.
      </Explain>
      <FigureRow>
        <Figure label="Waiting" value={waiting.length} tone={waiting.length ? "warn" : "ok"} />
        <Figure
          label="Waiting over 3 days"
          value={stale.length}
          tone={stale.length ? "danger" : "ok"}
        />
        <Figure
          label="Biggest change"
          value={Math.max(0, ...waiting.map((r) => Math.abs(num(r.newScore) - num(r.oldScore))))}
        />
      </FigureRow>
      <Panel title="Requests to decide">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={waiting}
              empty="No grade changes are waiting for a decision."
              tone={(r) => ((daysUntil(r.createdAt) ?? 0) <= -3 ? "danger" : undefined)}
              title={(r) =>
                `${whoIs(r, "studentName", "student") || "Learner"} — ${pick(r, "assignmentTitle", "assessmentTitle", "title")}`
              }
              status={() => "pending"}
              meta={(r) => [
                { k: "Mark now", v: str(r.oldScore) },
                { k: "Wanted", v: str(r.newScore) },
                {
                  k: "Change",
                  v:
                    str(r.newScore) && str(r.oldScore)
                      ? `${num(r.newScore) - num(r.oldScore) > 0 ? "+" : ""}${num(r.newScore) - num(r.oldScore)}`
                      : "",
                },
                { k: "Asked by", v: whoIs(r, "trainerName", "requestedByName", "requester") },
                { k: "Reason given", v: label(str(r.reasonCategory)) },
                { k: "Asked", v: stampOf(r.createdAt) },
              ]}
              body={(r) => <p className="whitespace-pre-wrap text-ink/80">{pick(r, "reason")}</p>}
              actions={(r) =>
                open === idOf(r) ? (
                  <div className="w-full space-y-2 border-t border-line pt-2">
                    <NoteBox
                      labelText="Note to the trainer (needed to decline)"
                      submit="Decline the change"
                      danger
                      min={10}
                      busy={act.busy}
                      onSubmit={async (t) => {
                        await act.run(
                          `${B}/grade-changes/${idOf(r)}/decide`,
                          "POST",
                          { approve: false, note: t },
                          "Declined. The trainer has been told.",
                        );
                        setOpen("");
                      }}
                    />
                    <Go
                      busy={act.busy}
                      onClick={async () => {
                        await act.run(
                          `${B}/grade-changes/${idOf(r)}/decide`,
                          "POST",
                          { approve: true },
                          "Approved. The learner now sees the new mark.",
                        );
                        setOpen("");
                      }}
                    >
                      Approve instead
                    </Go>
                  </div>
                ) : (
                  <Go onClick={() => setOpen(idOf(r))}>Decide</Go>
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
    </div>
  );
}

/* ---------- exam permissions ---------- */
function PermsTab() {
  const dir = useDirectory();
  const [user, setUser] = useState("");
  const [perm, setPerm] = useState("");
  const [why, setWhy] = useState("");
  const give = useAction(() => {
    setWhy("");
    setUser("");
  });
  const trainers = dir.people.filter((p) => /TRAINER|DEPARTMENT_HEAD/.test(p.role));
  return (
    <div className="space-y-4">
      <Explain title="Who needs this">
        Trainers may not create or publish exams unless the examinations office has allowed it. Give
        the permission to the one trainer who needs it, with a reason. Trainers can see what they
        hold on their practice desk.
      </Explain>
      <Panel title="Give a permission">
        <PersonPicker
          labelText="Trainer"
          value={user}
          onChange={setUser}
          people={trainers}
          ok={dir.ok}
          roles={["TRAINER", "DEPARTMENT_HEAD"]}
        />
        <Pick
          label="Permission"
          value={perm}
          onChange={setPerm}
          options={PERMS}
          none="Choose a permission…"
        />
        <Field
          label="Reason"
          value={why}
          onChange={setWhy}
          area
          rows={3}
          max={300}
          hint="This is kept in the audit log."
        />
        <Go
          busy={give.busy}
          disabled={!user || !perm || why.trim().length < 5}
          onClick={() =>
            void give.run(
              `${B}/permissions`,
              "POST",
              { userId: user, permission: perm, reason: why.trim() },
              "Permission given. The trainer can use it now.",
            )
          }
        >
          Give permission
        </Go>
        <Notice msg={give.msg} err={give.err} />
      </Panel>
    </div>
  );
}

/* ---------- sensitive records ---------- */
function RecordsTab() {
  const dir = useDirectory();
  const [trainer, setTrainer] = useState("");
  const grants = useGet<unknown>(
    trainer ? `${B}/sensitive-records/grants?trainerUserId=${encodeURIComponent(trainer)}` : null,
    [trainer],
  );
  const [student, setStudent] = useState("");
  const [type, setType] = useState("");
  const [days, setDays] = useState("7");
  const [why, setWhy] = useState("");
  const give = useAction(() => {
    grants.reload();
    setWhy("");
    setStudent("");
  });
  const revoke = useAction(grants.reload);
  const lock = useAction();
  const [restrict, setRestrict] = useState<"on" | "off">("on");
  const trainers = dir.people.filter((p) => /TRAINER|DEPARTMENT_HEAD/.test(p.role));
  const learners = dir.people.filter((p) => /STUDENT/.test(p.role));
  const d = num0(days, 7);
  const rows = asArr<Rec>(grants.data, "rows", "grants");
  return (
    <div className="space-y-4">
      <Explain title="Short access, always logged">
        Trainers see sensitive learner records only while they hold a grant. A grant ends by itself
        after at most 30 days, names a reason, and each time the record is opened that is logged for
        the learner’s support team.
      </Explain>
      <Panel
        title="Restrict sensitive records college-wide"
        note="When on, trainers cannot open sensitive records without a grant. Leave this on unless the principal has decided otherwise."
      >
        <Segmented
          name="Sensitive records"
          value={restrict}
          onChange={setRestrict}
          options={[
            { id: "on", label: "Restricted" },
            { id: "off", label: "Open to trainers" },
          ]}
        />
        <Go
          busy={lock.busy}
          onClick={() =>
            void lock.run(
              `${B}/sensitive-records/restriction`,
              "PUT",
              { restricted: restrict === "on" },
              restrict === "on"
                ? "Sensitive records are restricted."
                : "Sensitive records are open to trainers.",
            )
          }
        >
          Save this setting
        </Go>
        <Notice msg={lock.msg} err={lock.err} />
      </Panel>
      <Panel title="Give a trainer access">
        <PersonPicker
          labelText="Trainer"
          value={trainer}
          onChange={setTrainer}
          people={trainers}
          ok={dir.ok}
          roles={["TRAINER"]}
        />
        <PersonPicker
          labelText="Learner (leave empty for every learner they teach)"
          value={student}
          onChange={setStudent}
          people={learners}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick
            label="Kind of record"
            value={type}
            onChange={setType}
            options={RECORDS}
            none="Choose…"
          />
          <Field label="Days of access (1 to 30)" type="number" value={days} onChange={setDays} />
        </div>
        <Field
          label="Why do they need it?"
          value={why}
          onChange={setWhy}
          area
          rows={3}
          max={500}
          hint="At least 15 characters."
        />
        {(d < 1 || d > 30) && (
          <p role="alert" className="text-sm text-red-700">
            Access can last 1 to 30 days.
          </p>
        )}
        <Go
          busy={give.busy}
          disabled={!trainer || !type || why.trim().length < 15 || d < 1 || d > 30}
          onClick={() =>
            void give.run(
              `${B}/sensitive-records/grants`,
              "POST",
              {
                trainerUserId: trainer,
                studentId: student || null,
                recordType: type,
                reason: why.trim(),
                expiresAt: new Date(Date.now() + d * 86400000).toISOString(),
              },
              `Access given for ${d} days.`,
            )
          }
        >
          Give access
        </Go>
        <Notice msg={give.msg} err={give.err} />
      </Panel>
      {trainer && (
        <Panel title="This trainer’s current access">
          <Loaded q={grants}>
            {() => (
              <ItemList
                rows={rows}
                empty="This trainer has no active access."
                tone={(r) => ((daysUntil(r.expiresAt) ?? 99) <= 2 ? "warn" : undefined)}
                title={(r) =>
                  RECORDS.find((x) => x.id === str(r.recordType))?.label ?? label(str(r.recordType))
                }
                status={() => "active"}
                meta={(r) => [
                  {
                    k: "Learner",
                    v:
                      whoIs(r, "studentName") ||
                      (str(r.studentId) ? "one learner" : "all they teach"),
                  },
                  { k: "Ends", v: stampOf(r.expiresAt) },
                  { k: "Reason", v: pick(r, "reason") },
                  { k: "Given by", v: whoIs(r, "grantedByName") },
                ]}
                actions={(r) => (
                  <TwoStep
                    danger
                    label="Withdraw access"
                    sure="Yes, withdraw"
                    onYes={() =>
                      void revoke.run(
                        `${B}/sensitive-records/grants/${idOf(r)}/revoke`,
                        "POST",
                        undefined,
                        "Access withdrawn.",
                      )
                    }
                  />
                )}
              />
            )}
          </Loaded>
          <Notice msg={revoke.msg} err={revoke.err} />
        </Panel>
      )}
    </div>
  );
}

/* ---------- flagged evaluations ---------- */
function EvalsTab() {
  const q = useGet<unknown>(`${B}/evaluation/flagged`);
  const rows = asArr<Rec>(q.data, "rows", "courses", "flagged");
  return (
    <div className="space-y-4">
      <Explain title="What gets flagged">
        A course is flagged when enough learners have responded and the average is low, or when
        ratings have fallen over several months. Individual learners are never named here.
      </Explain>
      <FigureRow>
        <Figure label="Flagged courses" value={rows.length} tone={rows.length ? "warn" : "ok"} />
        <Figure
          label="Lowest average"
          value={rows.length ? Math.min(...rows.map((r) => num(r.average, 5))).toFixed(1) : "—"}
        />
        <Figure
          label="Responses behind these"
          value={rows.reduce((s, r) => s + num(r.responses, num(r.count)), 0)}
        />
      </FigureRow>
      <Panel title="Courses to look at">
        <Loaded q={q}>
          {() => (
            <DataTable
              caption="Courses with flagged evaluations"
              rows={rows}
              rowKey={(r, i) => idOf(r) || str(r.courseId) || String(i)}
              empty="No course is flagged. Evaluations look healthy."
              columns={[
                {
                  key: "c",
                  head: "Course",
                  sort: (r) => pick(r, "title", "courseTitle"),
                  cell: (r) => pick(r, "title", "courseTitle"),
                },
                {
                  key: "t",
                  head: "Trainer",
                  sort: (r) => whoIs(r, "trainerName"),
                  cell: (r) => whoIs(r, "trainerName") || "—",
                },
                {
                  key: "a",
                  head: "Average",
                  align: "right",
                  sort: (r) => num(r.average),
                  cell: (r) =>
                    r.average === null || r.average === undefined ? (
                      "—"
                    ) : (
                      <ToneBadge
                        text={num(r.average).toFixed(1)}
                        tone={num(r.average) < 3 ? "danger" : "warn"}
                      />
                    ),
                },
                {
                  key: "n",
                  head: "Responses",
                  align: "right",
                  sort: (r) => num(r.responses, num(r.count)),
                  cell: (r) => num(r.responses, num(r.count)),
                },
                {
                  key: "why",
                  head: "Why flagged",
                  cell: (r) => pick(r, "reason", "flag") || label(str(r.kind)),
                },
                {
                  key: "rep",
                  head: "Trainer replied",
                  cell: (r) => (bool(r.replied) ? "Yes" : "Not yet"),
                },
              ]}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- department workload ---------- */
function LoadTab() {
  const q = useGet<unknown>(`${B}/workload/department`);
  const rows = asArr<Rec>(q.data, "rows", "trainers", "comparison");
  const heavy = rows.filter((r) => bool(r.overloaded) || str(r.flag) !== "");
  const mean = rows.length
    ? rows.reduce((s, r) => s + num(r.hours, num(r.load)), 0) / rows.length
    : 0;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Trainers compared" value={rows.length} />
        <Figure label="Flagged as heavy" value={heavy.length} tone={heavy.length ? "warn" : "ok"} />
        <Figure label="Average weekly hours" value={rows.length ? mean.toFixed(1) : "—"} />
      </FigureRow>
      <Panel
        title="Trainers side by side"
        note="Use this to even out classes before a term starts, not to judge individuals."
      >
        <Loaded q={q}>
          {() => (
            <DataTable
              caption="Workload by trainer"
              rows={rows}
              rowKey={(r, i) => idOf(r) || str(r.userId) || String(i)}
              pageSize={15}
              empty="No workload figures yet."
              columns={[
                {
                  key: "n",
                  head: "Trainer",
                  sort: (r) => whoIs(r, "trainerName"),
                  cell: (r) => whoIs(r, "trainerName") || "Trainer",
                },
                {
                  key: "c",
                  head: "Courses",
                  align: "right",
                  sort: (r) => num(r.courses),
                  cell: (r) => num(r.courses),
                },
                {
                  key: "l",
                  head: "Learners",
                  align: "right",
                  sort: (r) => num(r.learners, num(r.students)),
                  cell: (r) => num(r.learners, num(r.students)),
                },
                {
                  key: "g",
                  head: "To grade",
                  align: "right",
                  sort: (r) => num(r.toGrade, num(r.ungraded)),
                  cell: (r) => num(r.toGrade, num(r.ungraded)),
                },
                {
                  key: "h",
                  head: "Weekly hours",
                  align: "right",
                  sort: (r) => num(r.hours, num(r.load)),
                  cell: (r) => num(r.hours, num(r.load)),
                },
                {
                  key: "f",
                  head: "Note",
                  cell: (r) =>
                    bool(r.overloaded) ? (
                      <ToneBadge text="heavy" tone="warn" />
                    ) : (
                      pick(r, "flag") || "—"
                    ),
                },
              ]}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- support referrals ---------- */
function ReferTab() {
  const q = useGet<unknown>(`${B}/referrals/queue`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const rows = asArr<Rec>(q.data, "rows", "queue", "referrals");
  const live = rows.filter((r) => str(r.status) !== "closed");
  const urgent = live.filter((r) => str(r.urgency) === "urgent");
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Open" value={live.length} tone={live.length ? "warn" : "ok"} />
        <Figure label="Urgent" value={urgent.length} tone={urgent.length ? "danger" : "ok"} />
        <Figure
          label="Not yet acknowledged"
          value={live.filter((r) => str(r.status) === "open").length}
          tone={live.some((r) => str(r.status) === "open") ? "warn" : "ok"}
        />
        <Figure label="Closed" value={rows.length - live.length} />
      </FigureRow>
      <Panel
        title="Referrals from trainers"
        note="Urgent ones first. Closing a referral needs a note on what was done; the trainer can read it."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={[...live].sort(
                (a, b) => Number(str(b.urgency) === "urgent") - Number(str(a.urgency) === "urgent"),
              )}
              empty="No referrals are waiting."
              tone={(r) => (str(r.urgency) === "urgent" ? "danger" : undefined)}
              title={(r) =>
                `${whoIs(r, "studentName") || "Learner"} — ${REF_WORDS[str(r.category)] ?? label(str(r.category))}`
              }
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "From", v: whoIs(r, "trainerName", "referrerName") },
                { k: "Sent", v: stampOf(r.createdAt) },
                { k: "Urgency", v: str(r.urgency) === "urgent" ? "Urgent" : "" },
              ]}
              body={(r) => <p className="whitespace-pre-wrap text-ink/80">{pick(r, "reason")}</p>}
              actions={(r) =>
                open === idOf(r) ? (
                  <div className="w-full space-y-2 border-t border-line pt-2">
                    <NoteBox
                      labelText="What was done (needed to close)"
                      submit="Close the referral"
                      min={15}
                      busy={act.busy}
                      onSubmit={async (t) => {
                        await act.run(
                          `${B}/referrals/${idOf(r)}`,
                          "PUT",
                          { status: "closed", outcome: t },
                          "Referral closed.",
                        );
                        setOpen("");
                      }}
                    />
                  </div>
                ) : (
                  <>
                    {(REF_NEXT[str(r.status)] ?? [])
                      .filter((n) => n.id !== "closed")
                      .map((n) => (
                        <Go
                          key={n.id}
                          quiet
                          onClick={() =>
                            void act.run(
                              `${B}/referrals/${idOf(r)}`,
                              "PUT",
                              { status: n.id },
                              `Marked ${n.label.toLowerCase()}.`,
                            )
                          }
                        >
                          {n.label}
                        </Go>
                      ))}
                    <Go onClick={() => setOpen(idOf(r))}>Close with a note</Go>
                  </>
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
    </div>
  );
}

/* ---------- page ---------- */
export default function AdminTrainingOffice() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.training-office.tab", "changes");
  const q = useGet<unknown>(`${B}/grade-changes/queue`);
  const waiting = asArr<Rec>(q.data, "rows", "queue", "requests").filter(
    (r) => str(r.status, "pending") === "pending",
  ).length;
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Training office"
        intro="Decide grade changes, manage exam permissions and sensitive-record access, and keep an eye on evaluations, workload and learner support referrals."
      />
      {waiting > 0 && (
        <div className="mt-3">
          <Banner tone="warn">
            {waiting === 1 ? "One grade change is" : `${waiting} grade changes are`} waiting for
            your decision.
          </Banner>
        </div>
      )}
      <div className="mt-4">
        <PortalSection title="Training office">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Training office sections" />
          <TabPanel id={tab}>
            {tab === "changes" && <ChangesTab />}
            {tab === "perms" && <PermsTab />}
            {tab === "records" && <RecordsTab />}
            {tab === "evals" && <EvalsTab />}
            {tab === "load" && <LoadTab />}
            {tab === "refer" && <ReferTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
