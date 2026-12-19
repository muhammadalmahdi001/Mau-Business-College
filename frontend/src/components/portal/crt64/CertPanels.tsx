// A64 CRT — certificates and badges: wording templates, who qualifies, who may issue, requests to issue, the audit trail and export, badge criteria and evidence, and a learner's own certificates.
// Real routes (under /certificate-ops): GET|POST /templates, PATCH|DELETE /templates/:id, POST /templates/:id/default, GET|PUT /rules/:courseId, GET /eligibility/:courseId/:studentId,
// GET|PUT /policy, GET /issue-requests, POST /issue-requests/:id/decide, GET /trail, GET /download/:certificateId, GET /mine, GET /export.csv,
// GET /badge-criteria, PUT|DELETE /badge-criteria/:badgeId, GET|POST /badge-evidence, GET /badge-evidence/mine.   Also reads GET /badges.
import { useEffect, useRef, useState } from "react";
import { downloadFrom } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, Toggle, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useCourseList } from "../ui61";
import { NumBox, Section, whole } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { C } from "./crtRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const FIELDS = [
  { id: "student", label: "Learner’s name", sample: "Amina Wanjiru" },
  { id: "studentNumber", label: "Student number", sample: "ST-2026-0142" },
  { id: "course", label: "Course", sample: "Certificate in Business Operations" },
  { id: "grade", label: "Result", sample: "Distinction (82%)" },
  { id: "date", label: "Date", sample: "14 March 2026" },
  { id: "code", label: "Verification code", sample: "K7M2-9QXA" },
  { id: "institution", label: "Institution", sample: "MAU Business College" },
  { id: "signatory", label: "Signed by", sample: "The Principal" },
];
const filled = (s: string) => FIELDS.reduce((t, f) => t.split(`{{${f.id}}}`).join(f.sample), s);

export function TemplatesPanel() {
  const [archived, setArchived] = useState(false);
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${C.getTemplates}${archived ? "?archived=1" : ""}`, [archived, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [editing, setEditing] = useState("");
  const [name, setName] = useState("");
  const [body, setBody] = useState(
    "This certifies that {{student}} ({{studentNumber}}) has successfully completed {{course}} with a result of {{grade}} on {{date}}. Verification code: {{code}}.",
  );
  const [footer, setFooter] = useState("");
  const [sig, setSig] = useState("");
  const [sigTitle, setSigTitle] = useState("");
  const [asDefault, setAsDefault] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const rows = rowsOf(list.data, "items", "templates");
  const unknownFields = [...body.matchAll(/\{\{(\w+)\}\}/g)]
    .map((m) => m[1])
    .filter((k) => !FIELDS.some((f) => f.id === k));
  const problem =
    name.trim().length < 3
      ? "Give the template a name."
      : body.trim().length < 20
        ? "Write the certificate wording (at least 20 letters)."
        : body.length > 2000
          ? "The wording is over 2000 letters."
          : !body.includes("{{code}}")
            ? "The wording should include {{code}} so certificates can be verified."
            : unknownFields.length
              ? `Unknown field: {{${unknownFields[0]}}}.`
              : footer.length > 300
                ? "The footer is at most 300 letters."
                : "";

  function insert(tag: string) {
    const el = bodyRef.current;
    if (!el) return setBody(body + tag);
    const s = el.selectionStart ?? body.length;
    const e = el.selectionEnd ?? s;
    setBody(body.slice(0, s) + tag + body.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + tag.length, s + tag.length);
    });
  }
  function edit(t: Rec) {
    setEditing(str(t.id));
    setName(str(t.name));
    setBody(str(t.bodyText));
    setFooter(str(t.footerText));
    setSig(str(t.signatoryName));
    setSigTitle(str(t.signatoryTitle));
  }
  const reset = () => {
    setEditing("");
    setName("");
    setFooter("");
    setSig("");
    setSigTitle("");
    setAsDefault(false);
  };

  return (
    <div className="space-y-4">
      <Banner>
        A template sets the wording on every certificate. Put <code>{"{{student}}"}</code>-style
        fields where details should appear. Changing a template changes certificates made
        afterwards, not ones already issued.
      </Banner>
      <FormCard
        title={editing ? "Edit the template" : "Write a new template"}
        submit={editing ? "Save the changes" : "Create the template"}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const common = {
            name: name.trim(),
            bodyText: body.trim(),
            footerText: footer.trim() || null,
            signatoryName: sig.trim() || null,
            signatoryTitle: sigTitle.trim() || null,
          };
          const ok = editing
            ? await act.run(C.patchTemplates(editing), "PATCH", common, "Template saved.")
            : await act.run(
                C.postTemplates,
                "POST",
                { ...common, isDefault: asDefault },
                "Template created.",
              );
          if (ok) reset();
        }}
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <Field label="Template name" value={name} onChange={setName} max={80} />
        <div className="space-y-1">
          <label className="block text-sm font-medium" htmlFor="crt-body">
            Wording
          </label>
          <textarea
            id="crt-body"
            ref={bodyRef}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={5}
            maxLength={2000}
            className="block w-full rounded border border-line p-2 text-sm"
          />
          <div className="flex flex-wrap gap-2" aria-label="Insert a field">
            {FIELDS.map((f) => (
              <button
                key={f.id}
                type="button"
                className="min-h-[44px] rounded border border-line px-2 text-xs"
                onClick={() => insert(`{{${f.id}}}`)}
              >
                + {f.label}
              </button>
            ))}
          </div>
        </div>
        <Field
          label="Small print at the bottom (optional)"
          value={footer}
          onChange={setFooter}
          max={300}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Signed by (name)" value={sig} onChange={setSig} max={100} />
          <Field label="Signer’s title" value={sigTitle} onChange={setSigTitle} max={100} />
        </div>
        {!editing && (
          <Check
            label="Use it for all new certificates"
            checked={asDefault}
            onChange={setAsDefault}
          />
        )}
        <Panel title="How it will look">
          <p className="rounded bg-sand p-3 text-sm">{filled(body)}</p>
          {footer && <p className="text-xs text-ink/60">{footer}</p>}
          {sig && (
            <p className="text-sm">
              {sig}
              {sigTitle && `, ${sigTitle}`}
            </p>
          )}
        </Panel>
        {editing && (
          <Go quiet onClick={reset}>
            Cancel editing
          </Go>
        )}
      </FormCard>
      <Section title="Templates">
        <Check label="Show archived templates" checked={archived} onChange={setArchived} />
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No templates yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((t) => (
                  <li key={str(t.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {str(t.name)}
                        {bool(t.isDefault) && (
                          <span className="ml-2 rounded bg-sand px-1.5 py-0.5 text-xs">In use</span>
                        )}
                      </span>
                      {str(t.archivedAt) && <StatusPill status="archived" />}
                    </div>
                    <p className="mt-1 text-xs text-ink/70">{str(t.bodyText).slice(0, 160)}…</p>
                    {!str(t.archivedAt) && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Go quiet onClick={() => edit(t)}>
                          Edit
                        </Go>
                        {!bool(t.isDefault) && (
                          <Go
                            quiet
                            busy={act.busy}
                            onClick={() =>
                              void act.run(
                                C.postTemplatesDefault(str(t.id)),
                                "POST",
                                undefined,
                                "This template is now in use.",
                              )
                            }
                          >
                            Use this one
                          </Go>
                        )}
                        {!bool(t.isDefault) && (
                          <TwoStep
                            label="Archive"
                            sure="Yes, archive"
                            danger
                            onYes={() =>
                              void act.run(
                                C.deleteTemplates(str(t.id)),
                                "DELETE",
                                undefined,
                                "Archived.",
                              )
                            }
                          />
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function QualifyPanel({ canEdit }: { canEdit: boolean }) {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const q = useGet<unknown>(courseId ? C.getRules(courseId) : null, [courseId]);
  const act = useAction(q.reload);
  const [req, setReq] = useState(false);
  const [grade, setGrade] = useState("");
  const [att, setAtt] = useState("");
  const [hold, setHold] = useState(true);
  const [student, setStudent] = useState<StudentRow | null>(null);
  const elig = useGet<unknown>(
    courseId && student ? C.getEligibility(courseId, student.id) : null,
    [courseId, student?.id],
  );
  const d = rec(q.data);
  useEffect(() => {
    if (q.data === null) return;
    setReq(bool(d.requireCompletion));
    setGrade(
      d.minGradePercent === null || d.minGradePercent === undefined
        ? ""
        : String(num(d.minGradePercent)),
    );
    setAtt(
      d.minAttendancePercent === null || d.minAttendancePercent === undefined
        ? ""
        : String(num(d.minAttendancePercent)),
    );
    setHold(d.blockOnHold !== false);
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const g = grade === "" ? null : whole(grade);
  const a = att === "" ? null : whole(att);
  const problem =
    (grade !== "" && (g === null || g < 0 || g > 100)) ||
    (att !== "" && (a === null || a < 0 || a > 100))
      ? "Percentages are whole numbers from 0 to 100."
      : "";
  const e = rec(elig.data);
  const problems = asArr<unknown>(e.problems ?? e.reasons).map(String);
  return (
    <div className="space-y-4">
      <Banner>
        Decide what a learner must have achieved to earn a certificate for a course, then check
        whether one particular learner qualifies and why not.
      </Banner>
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {courseId && (
        <Loaded q={q}>
          {() => (
            <FormCard
              title="What a learner needs"
              submit="Save the rules"
              busy={act.busy}
              msg={act.msg}
              err={act.err}
              disabled={!canEdit || !!problem}
              onSubmit={() =>
                act.run(
                  C.putRules(courseId),
                  "PUT",
                  {
                    requireCompletion: req,
                    minGradePercent: g,
                    minAttendancePercent: a,
                    blockOnHold: hold,
                  },
                  "Rules saved.",
                )
              }
            >
              {!canEdit && (
                <p className="text-xs text-ink/60">
                  Only the registrar, principal, super admin or programme coordinator can change
                  these rules.
                </p>
              )}
              {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
              <Toggle
                label="The learner must have completed the course"
                on={req}
                onChange={setReq}
                disabled={!canEdit}
              />
              <NumBox
                label="Lowest grade allowed"
                value={grade}
                onChange={setGrade}
                min={0}
                max={100}
                suffix="%"
                hint="Leave empty for no minimum."
              />
              <NumBox
                label="Lowest attendance allowed"
                value={att}
                onChange={setAtt}
                min={0}
                max={100}
                suffix="%"
                hint="Leave empty for no minimum."
              />
              <Toggle
                label="Do not issue while an access hold is in force"
                on={hold}
                onChange={setHold}
                disabled={!canEdit}
              />
            </FormCard>
          )}
        </Loaded>
      )}
      {courseId && (
        <Section title="Does this learner qualify?">
          <StudentFinder value={student} onChange={setStudent} />
          {student && (
            <Loaded q={elig}>
              {() =>
                bool(e.eligible) || problems.length === 0 ? (
                  <State tone="ok">{student.name} meets every rule for this course.</State>
                ) : (
                  <div className="space-y-1">
                    <State tone="warn">{student.name} does not qualify yet:</State>
                    <ul className="list-disc space-y-1 pl-5 text-sm">
                      {problems.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  </div>
                )
              }
            </Loaded>
          )}
        </Section>
      )}
    </div>
  );
}

const ISSUERS = [
  "REGISTRAR",
  "PRINCIPAL",
  "SUPER_ADMIN",
  "EXAMINATION_OFFICER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "TRAINER",
];

export function IssuingPanel({ canEdit }: { canEdit: boolean }) {
  const pol = useGet<unknown>(C.getPolicy);
  const act = useAction(pol.reload);
  const [auto, setAuto] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [approve, setApprove] = useState(true);
  const [status, setStatus] = useState<"pending" | "approved" | "refused">("pending");
  const reqs = useGet<unknown>(`${C.getIssueRequests}?status=${status}`, [status]);
  const decide = useAction(reqs.reload);
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const p = rec(pol.data);
  useEffect(() => {
    if (pol.data === null) return;
    setAuto(bool(p.autoIssue));
    setRoles(asArr<unknown>(p.directIssuerRoles).map(String));
    setApprove(p.requireApprovalForOthers !== false);
  }, [pol.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = rowsOf(reqs.data, "items", "requests");
  return (
    <div className="space-y-4">
      <Banner>
        Choose who may issue a certificate straight away, and whether everyone else must ask first.
        Requests from others wait here for a decision.
      </Banner>
      <Loaded q={pol}>
        {() => (
          <FormCard
            title="Who may issue certificates"
            submit="Save"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!canEdit || roles.length === 0}
            onSubmit={() =>
              act.run(
                C.putPolicy,
                "PUT",
                { autoIssue: auto, directIssuerRoles: roles, requireApprovalForOthers: approve },
                "Saved.",
              )
            }
          >
            {!canEdit && (
              <p className="text-xs text-ink/60">
                Only the principal or super admin can change this.
              </p>
            )}
            {roles.length === 0 && <p className="text-xs text-ink/60">Choose at least one role.</p>}
            <Toggle
              label="Issue automatically when a learner qualifies"
              on={auto}
              onChange={setAuto}
              disabled={!canEdit}
            />
            <Toggle
              label="Everyone else must ask for approval"
              on={approve}
              onChange={setApprove}
              disabled={!canEdit}
            />
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">Roles that can issue without asking</legend>
              {ISSUERS.map((r) => (
                <Check
                  key={r}
                  label={r.replace(/_/g, " ").toLowerCase()}
                  checked={roles.includes(r)}
                  disabled={!canEdit}
                  onChange={(v) => setRoles(v ? [...roles, r] : roles.filter((x) => x !== r))}
                />
              ))}
            </fieldset>
          </FormCard>
        )}
      </Loaded>
      <Section title="Requests to issue">
        <Segmented
          name="iss-status"
          value={status}
          onChange={(v) => setStatus(v as typeof status)}
          options={[
            { id: "pending", label: "Waiting" },
            { id: "approved", label: "Approved" },
            { id: "refused", label: "Refused" },
          ]}
        />
        <Loaded q={reqs}>
          {() =>
            rows.length === 0 ? (
              <Empty>No requests here.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {str(r.studentName)}{" "}
                        <span className="text-xs text-ink/60">{str(r.courseTitle)}</span>
                      </span>
                      <StatusPill status={str(r.status)} />
                    </div>
                    <p className="text-xs text-ink/60">
                      Asked by {str(r.requestedByName ?? r.requestedById).slice(0, 30)} ·{" "}
                      {stamp(str(r.createdAt))}
                    </p>
                    {str(r.status) === "pending" &&
                      canEdit &&
                      (open === str(r.id) ? (
                        <div className="mt-2 space-y-2 border-t border-line pt-2">
                          <Field
                            label="Note (required if refusing)"
                            value={note}
                            onChange={setNote}
                            max={500}
                          />
                          <div className="flex flex-wrap gap-2">
                            <Go
                              busy={decide.busy}
                              onClick={async () => {
                                if (
                                  await decide.run(
                                    C.postIssueRequestsDecide(str(r.id)),
                                    "POST",
                                    { approve: true, note: note.trim() || null },
                                    "Approved. The certificate is issued.",
                                  )
                                )
                                  setOpen("");
                              }}
                            >
                              Approve and issue
                            </Go>
                            <Go
                              quiet
                              danger
                              busy={decide.busy}
                              disabled={!note.trim()}
                              onClick={async () => {
                                if (
                                  await decide.run(
                                    C.postIssueRequestsDecide(str(r.id)),
                                    "POST",
                                    { approve: false, note: note.trim() },
                                    "Refused.",
                                  )
                                )
                                  setOpen("");
                              }}
                            >
                              Refuse
                            </Go>
                            <Go quiet onClick={() => setOpen("")}>
                              Cancel
                            </Go>
                          </div>
                        </div>
                      ) : canEdit ? (
                        <Go
                          quiet
                          onClick={() => {
                            setOpen(str(r.id));
                            setNote("");
                          }}
                        >
                          Decide
                        </Go>
                      ) : null)}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        {decide.err && <State tone="danger">{decide.err}</State>}
      </Section>
    </div>
  );
}

export function TrailPanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [withdrawn, setWithdrawn] = useState(false);
  const qs = new URLSearchParams();
  if (courseId) qs.set("courseId", courseId);
  if (student) qs.set("studentId", student.id);
  const trail = useGet<unknown>(`${C.getTrail}?${qs.toString()}`, [courseId, student?.id]);
  const rows = rowsOf(trail.data, "items", "events");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const bad = from && to && to < from;
  return (
    <div className="space-y-4">
      <Banner>
        Every certificate event is written down: issued, downloaded, withdrawn, included in an
        export. Filter the list, or download certificates as a spreadsheet.
      </Banner>
      <div className="grid gap-3 sm:grid-cols-2">
        <Choose1
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="Any course"
          wide
        />
        <StudentFinder value={student} onChange={setStudent} label="Learner" />
      </div>
      <Loaded q={trail}>
        {() => (
          <AutoTable
            caption="Certificate events"
            rows={rows.map((r) => ({
              When: stamp(str(r.createdAt)),
              Event: str(r.label ?? r.event ?? r.kind).replace(/_/g, " "),
              Certificate: str(r.code ?? r.certificateId).slice(0, 14),
              By: str(r.actorName ?? r.actorId).slice(0, 24),
            }))}
            empty="No events match."
            max={4}
          />
        )}
      </Loaded>
      <Panel title="Download a spreadsheet of certificates">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Issued from
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
            />
          </label>
          <label className="block text-sm font-medium">
            Issued to
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
            />
          </label>
        </div>
        <Check label="Include withdrawn certificates" checked={withdrawn} onChange={setWithdrawn} />
        {bad && <p className="text-xs text-red-700">The end date is before the start date.</p>}
        <Go
          busy={busy}
          disabled={!!bad}
          onClick={async () => {
            setBusy(true);
            setErr("");
            const p = new URLSearchParams();
            if (courseId) p.set("courseId", courseId);
            if (from) p.set("from", from);
            if (to) p.set("to", to);
            if (withdrawn) p.set("withdrawn", "1");
            try {
              await downloadFrom(`${C.getExportCsv}?${p.toString()}`, "certificates.csv");
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Download the spreadsheet
        </Go>
        {err && <State tone="danger">{err}</State>}
      </Panel>
    </div>
  );
}

const CRITERIA = [
  { id: "course_completion", label: "Complete a course" },
  { id: "grade_at_least", label: "Reach a grade" },
  { id: "attendance_at_least", label: "Reach an attendance level" },
  { id: "manual", label: "Awarded by a person, with evidence" },
];
const EVIDENCE = [
  { id: "certificate", label: "A certificate" },
  { id: "assessment", label: "An assessment result" },
  { id: "attendance", label: "Attendance record" },
  { id: "portfolio", label: "Portfolio work" },
  { id: "instructor_observation", label: "Trainer’s observation" },
  { id: "external", label: "Outside evidence" },
];

export function BadgesPanel({ canEdit }: { canEdit: boolean }) {
  const badges = useGet<unknown>("/badges");
  const [n, setN] = useState(0);
  const crit = useGet<unknown>(C.getBadgeCriteria, [n]);
  const courses = useCourseList();
  const act = useAction(() => setN((x) => x + 1));
  const [badgeId, setBadgeId] = useState("");
  const [kind, setKind] = useState("course_completion");
  const [threshold, setThreshold] = useState("");
  const [courseId, setCourseId] = useState("");
  const list = rowsOf(badges.data, "items", "badges");
  const rows = rowsOf(crit.data, "items", "criteria");
  const t = threshold === "" ? null : whole(threshold);
  const needsT = kind === "grade_at_least" || kind === "attendance_at_least";
  const needsC =
    kind === "course_completion" || kind === "grade_at_least" || kind === "attendance_at_least";
  const problem = !badgeId
    ? "Choose the badge."
    : needsT && (t === null || t < 1 || t > 100)
      ? "Give a level from 1 to 100."
      : needsC && !courseId
        ? "Choose the course."
        : "";
  const nameOf = (id: string) =>
    str(
      list.find((b) => str(b.id) === id)?.name ?? list.find((b) => str(b.id) === id)?.title,
      id.slice(0, 8),
    );
  return (
    <div className="space-y-4">
      <Banner>
        Decide how each badge is earned. Badges with automatic criteria are given as soon as the
        learner meets them; “awarded by a person” badges need evidence recorded on the next tab.
      </Banner>
      {canEdit && (
        <FormCard
          title="Set how a badge is earned"
          submit="Save the criteria"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          onSubmit={async () => {
            const ok = await act.run(
              C.putBadgeCriteria(badgeId),
              "PUT",
              { kind, threshold: needsT ? t : null, courseId: needsC ? courseId : null },
              "Saved.",
            );
            if (ok) setThreshold("");
          }}
        >
          {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
          <Choose1
            label="Badge"
            value={badgeId}
            onChange={setBadgeId}
            options={list.map((b) => ({ id: str(b.id), label: str(b.name ?? b.title) }))}
            none={badges.busy ? "Loading…" : "Choose a badge…"}
            wide
          />
          <Select label="Earned by" value={kind} onChange={setKind} options={CRITERIA} />
          {needsC && (
            <Choose1
              label="Course"
              value={courseId}
              onChange={setCourseId}
              options={courses.options}
              none="Choose a course…"
              wide
            />
          )}
          {needsT && (
            <NumBox
              label={kind === "grade_at_least" ? "Grade needed" : "Attendance needed"}
              value={threshold}
              onChange={setThreshold}
              min={1}
              max={100}
              suffix="%"
            />
          )}
        </FormCard>
      )}
      <Section title="Badge criteria in force">
        <Loaded q={crit}>
          {() =>
            rows.length === 0 ? (
              <Empty>No badge has criteria yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.badgeId)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">{nameOf(str(r.badgeId))}</span>
                      <span className="block text-xs text-ink/60">
                        {CRITERIA.find((c) => c.id === str(r.kind))?.label ?? str(r.kind)}
                        {r.threshold !== null && r.threshold !== undefined
                          ? ` (${num(r.threshold)}%)`
                          : ""}
                      </span>
                    </span>
                    {canEdit && (
                      <TwoStep
                        label="Remove"
                        sure="Yes, remove"
                        danger
                        onYes={() =>
                          void act.run(
                            C.deleteBadgeCriteria(str(r.badgeId)),
                            "DELETE",
                            undefined,
                            "Removed.",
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
    </div>
  );
}

export function BadgeEvidencePanel() {
  const badges = useGet<unknown>("/badges");
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [badgeId, setBadgeId] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(
    student
      ? `${C.getBadgeEvidence}?studentId=${student.id}${badgeId ? `&badgeId=${badgeId}` : ""}`
      : null,
    [student?.id, badgeId, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const [type, setType] = useState("assessment");
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const options = rowsOf(badges.data, "items", "badges").map((b) => ({
    id: str(b.id),
    label: str(b.name ?? b.title),
  }));
  const rows = rowsOf(list.data, "items", "evidence");
  const problem = !student
    ? "Find the learner."
    : !badgeId
      ? "Choose the badge."
      : ref.trim().length < 3
        ? "Say where the evidence is (at least 3 letters)."
        : ref.length > 300
          ? "Keep the reference under 300 letters."
          : note.length > 500
            ? "Keep the note under 500 letters."
            : "";
  return (
    <div className="space-y-4">
      <Banner>
        For badges awarded by a person: record what shows the learner earned it, such as an
        assessment, a portfolio piece or your own observation.
      </Banner>
      <FormCard
        title="Record evidence"
        submit="Record it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            C.postBadgeEvidence,
            "POST",
            {
              studentId: student?.id,
              badgeId,
              evidenceType: type,
              reference: ref.trim(),
              note: note.trim() || null,
            },
            "Evidence recorded.",
          );
          if (ok) {
            setRef("");
            setNote("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <StudentFinder value={student} onChange={setStudent} />
        <Choose1
          label="Badge"
          value={badgeId}
          onChange={setBadgeId}
          options={options}
          none="Choose a badge…"
          wide
        />
        <Select label="Kind of evidence" value={type} onChange={setType} options={EVIDENCE} />
        <Field
          label="Where the evidence is"
          value={ref}
          onChange={setRef}
          max={300}
          hint="For example: “Assessment: Cash handling practical, 14 March”."
        />
        <Field label="Note (optional)" value={note} onChange={setNote} area rows={2} max={500} />
      </FormCard>
      {student && (
        <Section title={`Evidence for ${student.name}`}>
          <Loaded q={list}>
            {() => (
              <AutoTable
                caption="Evidence"
                rows={rows.map((r) => ({
                  Badge:
                    options.find((o) => o.id === str(r.badgeId))?.label ??
                    str(r.badgeId).slice(0, 8),
                  Kind:
                    EVIDENCE.find((e) => e.id === str(r.evidenceType))?.label ??
                    str(r.evidenceType),
                  Reference: str(r.reference),
                  By: str(r.recordedByName ?? r.recordedById).slice(0, 24),
                  When: stamp(str(r.createdAt)),
                }))}
                empty="No evidence recorded."
              />
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function MyCertificatesPanel() {
  const q = useGet<unknown>(C.getMine);
  const ev = useGet<unknown>(C.getBadgeEvidenceMine);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const rows = rowsOf(q.data, "items", "certificates");
  const evidence = rowsOf(ev.data, "items", "evidence");
  async function get(id: string, format: "html" | "txt", code: string) {
    setBusy(`${id}-${format}`);
    setErr("");
    try {
      await downloadFrom(
        `${C.getDownload(id)}?format=${format}`,
        `certificate-${code || id.slice(0, 8)}.${format}`,
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="space-y-4">
      <Banner>
        Your certificates. Download one to print or share; the verification code on it lets anyone
        check it is genuine. If you think one should be here and is not, ask the registry.
      </Banner>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>You have no certificates yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((c) => (
                <li key={str(c.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{str(c.courseTitle ?? c.title)}</span>
                    <StatusPill status={str(c.status, "issued")} />
                  </div>
                  <p className="text-xs text-ink/60">
                    Code {str(c.code)} · issued {stamp(str(c.issuedAt ?? c.createdAt))}
                    {str(c.grade) && ` · ${str(c.grade)}`}
                  </p>
                  {str(c.status) !== "revoked" && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Go
                        busy={busy === `${str(c.id)}-html`}
                        onClick={() => void get(str(c.id), "html", str(c.code))}
                      >
                        Download to print
                      </Go>
                      <Go
                        quiet
                        busy={busy === `${str(c.id)}-txt`}
                        onClick={() => void get(str(c.id), "txt", str(c.code))}
                      >
                        Plain text
                      </Go>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {err && <State tone="danger">{err}</State>}
      <Section title="Evidence for my badges">
        <Loaded q={ev}>
          {() => (
            <AutoTable
              caption="Evidence"
              rows={evidence.map((r) => ({
                Badge: str(r.badgeName ?? r.badgeId).slice(0, 24),
                Kind:
                  EVIDENCE.find((e) => e.id === str(r.evidenceType))?.label ?? str(r.evidenceType),
                Reference: str(r.reference),
                When: stamp(str(r.createdAt)),
              }))}
              empty="No evidence is recorded for your badges."
            />
          )}
        </Loaded>
      </Section>
      <Tally items={[{ k: "Certificates", v: rows.length }]} />
    </div>
  );
}
