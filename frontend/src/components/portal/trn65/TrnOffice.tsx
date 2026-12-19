// A65 TRN — Trainer oversight desk (heads of department, examinations, registry, support): permissions, sensitive records, grade-change decisions, referrals, flagged evaluations, workload.
// Real routes (under /registry-trn): GET /workload/department, PUT /exam-creation/requirement, POST /permissions, POST /permissions/:id/revoke, GET /permissions/mine, GET /permissions/can-create,
// PUT /sensitive-records/restriction, POST|GET /sensitive-records/grants, POST /sensitive-records/grants/:id/revoke, GET /grade-changes/queue, POST /grade-changes/:id/decide,
// GET /referrals/queue, PUT /referrals/:id, GET /students/:id/referrals, GET /evaluation/flagged, GET /trainers/:id/activity.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Section } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { T } from "./trnRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);
const iso = (v: string) => (v ? new Date(`${v}T23:59:00`).toISOString() : "");
const today = () => new Date().toISOString().slice(0, 10);
const PERMS = [
  { id: "exam.create", label: "Create exams" },
  { id: "exam.publish", label: "Publish exams" },
  { id: "grades.override", label: "Override grades" },
];
const REC = [
  { id: "accommodation", label: "Learning accommodations" },
  { id: "disciplinary", label: "Disciplinary" },
  { id: "support_referral", label: "Support referrals" },
  { id: "finance", label: "Fees and finance" },
  { id: "welfare", label: "Welfare" },
];

export function TrainerPermissionsPanel() {
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const mine = useGet<unknown>(T.getPermissionsMine, [n]);
  const can = useGet<Rec>(T.getPermissionsCanCreate, [n]);
  const dir = useDirectory();
  const [req, setReq] = useState<boolean | null>(null);
  const [user, setUser] = useState("");
  const [perm, setPerm] = useState("exam.create");
  const [why, setWhy] = useState("");
  const list = rowsOf(mine.data, "permissions", "items");
  const problem = !user ? "Choose the trainer." : why.trim().length < 5 ? "Give a reason." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Panel
        title="Do trainers need permission to create exams?"
        note="When on, only trainers who are granted it below can make final exams, CATs and practicals."
      >
        <Segmented
          name="exam-req"
          value={req === null ? "" : req ? "on" : "off"}
          onChange={(v) => setReq(v === "on")}
          options={[
            { id: "on", label: "Permission needed" },
            { id: "off", label: "Anyone may create" },
          ]}
        />
        <TwoStep
          label="Save this setting"
          sure="Yes, change the rule"
          disabled={req === null}
          onYes={() =>
            void act.run(T.putExamCreationRequirement, "PUT", { required: req }, "Setting saved.")
          }
        />
        {req === null && (
          <p className="text-xs text-ink/60">Saving is off until you choose a setting.</p>
        )}
      </Panel>
      <Section title="What I am allowed to do">
        <Loaded q={can}>
          {(c) => (
            <p className="text-sm">
              {bool(c.allowed ?? c.canCreate)
                ? "You can create exams."
                : `You cannot create exams${str(c.reason) ? `: ${str(c.reason)}` : "."}`}
            </p>
          )}
        </Loaded>
        <Loaded q={mine}>
          {() =>
            list.length === 0 ? (
              <Empty>You hold no special permissions.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {list.map((p) => (
                  <li key={str(p.id)} className="rounded border border-line bg-white p-2">
                    {PERMS.find((x) => x.id === str(p.permission))?.label ?? str(p.permission)}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Give a trainer a permission"
        submit="Grant it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              T.postPermissions,
              "POST",
              { userId: user, permission: perm, reason: why.trim() },
              "Permission granted.",
            )
          )
            setWhy("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Granting is off because: {problem}</p>}
        <PersonPicker
          labelText="Trainer"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
          roles={["TRAINER"]}
        />
        <Select label="Permission" value={perm} onChange={setPerm} options={PERMS} />
        <Field label="Reason" value={why} onChange={setWhy} max={300} />
      </FormCard>
    </div>
  );
}

export function SensitiveRecordsPanel() {
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const grants = useGet<unknown>(T.getSensitiveRecordsGrants, [n]);
  const dir = useDirectory();
  const [restricted, setRestricted] = useState<boolean | null>(null);
  const [trainer, setTrainer] = useState("");
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [type, setType] = useState("accommodation");
  const [why, setWhy] = useState("");
  const [until, setUntil] = useState("");
  const list = rowsOf(grants.data, "grants", "items");
  const name = (id: string) => dir.people.find((p) => p.id === id)?.email ?? "Trainer";
  const problem = !trainer
    ? "Choose the trainer."
    : why.trim().length < 10
      ? "Give a reason (10+ letters)."
      : !until || until <= today()
        ? "Choose an end date after today."
        : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Records on accommodations, discipline, welfare and fees can be limited to trainers who have
        been given access for a reason and a time.
      </Banner>
      <Status act={act} />
      <Panel title="Limit sensitive records">
        <Segmented
          name="sens"
          value={restricted === null ? "" : restricted ? "on" : "off"}
          onChange={(v) => setRestricted(v === "on")}
          options={[
            { id: "on", label: "Trainers need a grant" },
            { id: "off", label: "Trainers see them as before" },
          ]}
        />
        <TwoStep
          label="Save this setting"
          sure="Yes, change the rule"
          disabled={restricted === null}
          onYes={() =>
            void act.run(T.putSensitiveRecordsRestriction, "PUT", { restricted }, "Setting saved.")
          }
        />
        {restricted === null && (
          <p className="text-xs text-ink/60">Saving is off until you choose a setting.</p>
        )}
      </Panel>
      <Section title="Access given to trainers">
        <Loaded q={grants}>
          {() =>
            list.length === 0 ? (
              <Empty>No grants are active.</Empty>
            ) : (
              <ul className="space-y-2">
                {list.map((g) => (
                  <li key={str(g.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {name(str(g.trainerUserId))} ·{" "}
                        {REC.find((r) => r.id === str(g.recordType))?.label ?? str(g.recordType)}
                        {str(g.studentName) ? ` · ${str(g.studentName)}` : " · all learners"}
                      </span>
                      <span className="text-xs">until {dayOnly(str(g.expiresAt))}</span>
                    </div>
                    <p className="text-xs text-ink/65">{str(g.reason)}</p>
                    {!str(g.revokedAt) && (
                      <TwoStep
                        label="Take access away"
                        sure="Yes, revoke"
                        danger
                        onYes={() =>
                          void act.run(
                            T.postSensitiveRecordsGrantsRevoke(str(g.id)),
                            "POST",
                            {},
                            "Access revoked.",
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Give a trainer access"
        submit="Give access"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              T.postSensitiveRecordsGrants,
              "POST",
              {
                trainerUserId: trainer,
                studentId: stu?.id ?? null,
                recordType: type,
                reason: why.trim(),
                expiresAt: iso(until),
              },
              "Access given.",
            )
          ) {
            setWhy("");
            setStu(null);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Giving access is off because: {problem}</p>}
        <PersonPicker
          labelText="Trainer"
          value={trainer}
          onChange={setTrainer}
          people={dir.people}
          ok={dir.ok}
          roles={["TRAINER"]}
        />
        <Select label="Kind of record" value={type} onChange={setType} options={REC} />
        <StudentFinder
          value={stu}
          onChange={setStu}
          label="One learner only (leave empty for all)"
        />
        <Field label="Reason" value={why} onChange={setWhy} area rows={2} max={500} />
        <Field label="Access ends" type="date" value={until} onChange={setUntil} />
      </FormCard>
    </div>
  );
}

export function GradeChangeQueuePanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(T.getGradeChangesQueue, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [note, setNote] = useState<Record<string, string>>({});
  const list = rowsOf(q.data, "items", "changes", "queue");
  return (
    <div className="space-y-4">
      <Banner>The trainer who asked cannot decide their own request.</Banner>
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          list.length === 0 ? (
            <Empty>No grade changes are waiting.</Empty>
          ) : (
            <ul className="space-y-3">
              {list.map((c) => {
                const id = str(c.id);
                const w = note[id] ?? "";
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <p className="font-medium">
                      {str(c.learnerName ?? c.studentName ?? "Learner")}: {str(c.oldScore)} →{" "}
                      {str(c.newScore)}
                    </p>
                    <p className="text-xs text-ink/65">
                      Asked by {str(c.requestedByName ?? c.trainerName ?? "a trainer")} ·{" "}
                      {stamp(str(c.createdAt))}
                    </p>
                    <p>{str(c.reason)}</p>
                    <Field
                      label="Your note (needed to refuse)"
                      value={w}
                      onChange={(v) => setNote({ ...note, [id]: v })}
                      max={500}
                    />
                    <div className="mt-1 flex flex-wrap gap-2">
                      <Go
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            T.postGradeChangesDecide(id),
                            "POST",
                            { approve: true, note: w.trim() || null },
                            "Approved. The mark is updated.",
                          )
                        }
                      >
                        Approve
                      </Go>
                      <TwoStep
                        label="Refuse"
                        sure="Yes, refuse"
                        danger
                        disabled={w.trim().length < 5}
                        onYes={() =>
                          void act.run(
                            T.postGradeChangesDecide(id),
                            "POST",
                            { approve: false, note: w.trim() },
                            "Refused.",
                          )
                        }
                      />
                    </div>
                    {w.trim().length < 5 && (
                      <p className="text-xs text-ink/60">
                        Refusing is off until you write why (5+ letters).
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

const FLOW: Record<string, { id: string; label: string }[]> = {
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
export function ReferralQueuePanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(T.getReferralsQueue, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [out, setOut] = useState<Record<string, string>>({});
  const [stu, setStu] = useState<StudentRow | null>(null);
  const history = useGet<unknown>(stu ? T.getStudentsReferrals(stu.id) : null, [stu?.id]);
  const list = rowsOf(q.data, "items", "referrals", "queue");
  const hist = rowsOf(history.data, "items", "referrals");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Waiting for the support team">
        <Loaded q={q}>
          {() =>
            list.length === 0 ? (
              <Empty>No referrals are open.</Empty>
            ) : (
              <ul className="space-y-3">
                {list.map((r) => {
                  const id = str(r.id);
                  const steps = FLOW[str(r.status)] ?? [];
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {str(r.studentName ?? r.learnerName ?? "Learner")} ·{" "}
                          {str(r.category).replace(/_/g, " ")}
                        </span>
                        <span className="flex gap-1">
                          {str(r.urgency) === "urgent" && <StatusPill status="urgent" />}
                          <StatusPill status={str(r.status)} />
                        </span>
                      </div>
                      <p>{str(r.reason)}</p>
                      <p className="text-xs text-ink/65">
                        From {str(r.trainerName ?? "a trainer")} · {stamp(str(r.createdAt))}
                      </p>
                      <Field
                        label="Outcome (required to close)"
                        value={out[id] ?? ""}
                        onChange={(v) => setOut({ ...out, [id]: v })}
                        area
                        rows={2}
                        max={2000}
                      />
                      <div className="mt-1 flex flex-wrap gap-2">
                        {steps.map((s) => (
                          <Go
                            key={s.id}
                            quiet={s.id !== "closed"}
                            busy={act.busy}
                            disabled={s.id === "closed" && (out[id] ?? "").trim().length < 10}
                            onClick={() =>
                              void act.run(
                                T.putReferrals(id),
                                "PUT",
                                { status: s.id, outcome: (out[id] ?? "").trim() || null },
                                "Updated.",
                              )
                            }
                          >
                            {s.label}
                          </Go>
                        ))}
                      </div>
                      {steps.some((s) => s.id === "closed") &&
                        (out[id] ?? "").trim().length < 10 && (
                          <p className="text-xs text-ink/60">
                            Closing is off until the outcome has 10+ letters.
                          </p>
                        )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="History for one learner">
        <StudentFinder value={stu} onChange={setStu} />
        {stu && (
          <Loaded q={history}>
            {() =>
              hist.length === 0 ? (
                <Empty>No referrals for this learner.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {hist.map((r) => (
                    <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                      {stamp(str(r.createdAt))} · {str(r.category).replace(/_/g, " ")} ·{" "}
                      <StatusPill status={str(r.status)} />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function WorkloadOversightPanel() {
  const dept = useGet<unknown>(T.getWorkloadDepartment);
  const flagged = useGet<unknown>(T.getEvaluationFlagged);
  const dir = useDirectory();
  const [tr, setTr] = useState("");
  const act = useGet<Rec>(tr ? T.getTrainersActivity(tr) : null, [tr]);
  const rows = rowsOf(dept.data, "trainers", "items", "rows");
  const fl = rowsOf(flagged.data, "items", "courses", "flagged");
  return (
    <div className="space-y-4">
      <Section title="Workload across the department">
        <Loaded q={dept}>
          {() =>
            rows.length === 0 ? (
              <Empty>No workload to compare.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r, i) => (
                  <li
                    key={str(r.userId, String(i))}
                    className="flex flex-wrap justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>{str(r.fullName ?? r.name)}</span>
                    <span className="text-xs">
                      {Object.entries(r)
                        .filter(([k, v]) => typeof v === "number" && k !== "userId")
                        .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()} ${v}`)
                        .join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Courses with poor learner evaluations">
        <Loaded q={flagged}>
          {() =>
            fl.length === 0 ? (
              <Empty>No course is flagged.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {fl.map((c, i) => (
                  <li
                    key={str(c.courseId ?? c.id, String(i))}
                    className="rounded border border-line bg-white p-2"
                  >
                    {str(c.title ?? c.courseTitle)} · average {str(c.average ?? c.score)}
                    {str(c.reason) ? ` · ${str(c.reason)}` : ""}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="One trainer’s activity">
        <PersonPicker
          labelText="Trainer"
          value={tr}
          onChange={setTr}
          people={dir.people}
          ok={dir.ok}
          roles={["TRAINER"]}
        />
        {tr && (
          <Loaded q={act}>
            {(a) => (
              <Tally
                items={Object.entries(a)
                  .filter(([, v]) => typeof v === "number")
                  .slice(0, 8)
                  .map(([k, v]) => ({
                    k: k.replace(/([A-Z])/g, " $1").toLowerCase(),
                    v: v as number,
                  }))}
              />
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}
