// A65 RGS — Registrar enrolment actions and record archive. Real routes (under /registry): GET /enrolment-options, POST /course-registration, POST /course-registration/bulk,
// POST /enrollments/:id/withdraw, GET /record-changes/:studentId, GET /records-archive, GET /awarding-bodies, PATCH /programmes/:id/awarding-body.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, nice } from "../ui61";
import { Section } from "../ui62";
import { EnrolmentPicker, StudentFinder } from "../enr64/enrShared";
import type { EnrolRow, StudentRow } from "../enr64/enrShared";
import { useProgrammes } from "../cmp64/MapPanels";
import { Y5 } from "./rgsRoutes";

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

function useUnitCourses() {
  const q = useGet<unknown>(Y5.getEnrolmentOptions);
  const units = rowsOf(q.data, "items", "units");
  return {
    q,
    units,
    unitOptions: units.map((u) => ({
      id: str(u.id),
      label: `${str(u.code)} ${str(u.title)}${str(rec(u.programme).name) ? ` — ${str(rec(u.programme).name)}` : ""}`,
    })),
    coursesOf: (unitId: string) =>
      rowsOf(units.find((u) => str(u.id) === unitId)?.courses).map((c) => ({
        id: str(c.id),
        label: str(c.title),
      })),
  };
}
const semesterBad = (s: string) =>
  s.trim().length < 2 ? "Enter the semester, for example 2026 Semester 1." : "";

export function EnrolPanel() {
  const uc = useUnitCourses();
  const act = useAction();
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [unit, setUnit] = useState("");
  const [course, setCourse] = useState("");
  const [sem, setSem] = useState("");
  const [override, setOverride] = useState(false);
  const problem = !stu ? "Find the learner." : !unit ? "Choose the unit." : semesterBad(sem);
  const body = {
    studentId: stu?.id,
    unitId: unit,
    courseId: course || undefined,
    semester: sem.trim(),
  };
  const path = `${Y5.postCourseRegistration}${override ? "?overridePrerequisite=true" : ""}`;
  return (
    <FormCard
      title="Enrol one learner"
      submit="Enrol"
      busy={act.busy}
      disabled={!!problem}
      onSubmit={async () => {
        if (await act.run(path, "POST", body, "Learner enrolled.")) {
          setStu(null);
          setCourse("");
        }
      }}
    >
      <Status act={act} />
      {problem && <p className="text-xs text-ink/60">Enrolling is off because: {problem}</p>}
      <StudentFinder value={stu} onChange={setStu} />
      <Loaded q={uc.q}>
        {() => (
          <Choose1
            label="Unit"
            value={unit}
            onChange={(v) => {
              setUnit(v);
              setCourse("");
            }}
            options={uc.unitOptions}
            none="Choose a unit…"
            wide
          />
        )}
      </Loaded>
      {unit && (
        <Select
          label="Course (optional)"
          value={course}
          onChange={setCourse}
          options={uc.coursesOf(unit)}
          none="Any course of this unit"
        />
      )}
      <Field label="Semester" value={sem} onChange={setSem} hint="For example 2026 Semester 1" />
      <label className="flex min-h-[44px] items-center gap-2 text-sm">
        <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />{" "}
        Allow this even if the learner has not passed the prerequisite
      </label>
    </FormCard>
  );
}

export function BulkEnrolPanel() {
  const uc = useUnitCourses();
  const act = useAction();
  const [nums, setNums] = useState("");
  const [unit, setUnit] = useState("");
  const [course, setCourse] = useState("");
  const [sem, setSem] = useState("");
  const [override, setOverride] = useState(false);
  const [res, setRes] = useState<Rec | null>(null);
  const list = nums
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const dup = list.length - new Set(list).size;
  const problem =
    list.length === 0
      ? "Paste at least one student number."
      : !unit
        ? "Choose the unit."
        : semesterBad(sem);
  const failed = rowsOf(res?.failed ?? res?.refused ?? res?.errors);
  return (
    <div className="space-y-4">
      <Banner>
        Paste student numbers separated by spaces, commas or new lines. The result lists who was
        enrolled and who was refused, with the reason.
      </Banner>
      <Status act={act} />
      <FormCard
        title="Enrol many learners"
        submit={`Enrol ${list.length || ""} learners`.trim()}
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          const r = await act.run(
            `${Y5.postCourseRegistrationBulk}${override ? "?overridePrerequisite=true" : ""}`,
            "POST",
            {
              studentNumbers: nums,
              unitId: unit,
              courseId: course || undefined,
              semester: sem.trim(),
            },
            "Batch finished.",
          );
          if (r && typeof r === "object") setRes(r as unknown as Rec);
        }}
      >
        {problem && <p className="text-xs text-ink/60">Enrolling is off because: {problem}</p>}
        <Field label="Student numbers" value={nums} onChange={setNums} area />
        <p className="text-xs text-ink/60">
          {list.length} number{list.length === 1 ? "" : "s"}
          {dup > 0 ? `, ${dup} repeated` : ""}
        </p>
        <Loaded q={uc.q}>
          {() => (
            <Choose1
              label="Unit"
              value={unit}
              onChange={(v) => {
                setUnit(v);
                setCourse("");
              }}
              options={uc.unitOptions}
              none="Choose a unit…"
              wide
            />
          )}
        </Loaded>
        {unit && (
          <Select
            label="Course (optional)"
            value={course}
            onChange={setCourse}
            options={uc.coursesOf(unit)}
            none="Any course of this unit"
          />
        )}
        <Field label="Semester" value={sem} onChange={setSem} />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={override}
            onChange={(e) => setOverride(e.target.checked)}
          />{" "}
          Allow missing prerequisites
        </label>
      </FormCard>
      {res && (
        <Section title="Result">
          <Tally
            items={Object.entries(res)
              .filter(([, v]) => typeof v === "number")
              .map(([k, v]) => ({ k: nice(k), v: num(v) }))}
          />
          {failed.length > 0 && <AutoTable rows={failed} caption="Not enrolled" />}
        </Section>
      )}
    </div>
  );
}

export function WithdrawPanel() {
  const act = useAction();
  const [pick, setPick] = useState<EnrolRow | null>(null);
  const [stu, setStu] = useState<StudentRow | null>(null);
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner tone="warn">
        Withdrawing ends the learner’s place in this unit for the semester. Their earlier results
        stay on record.
      </Banner>
      <EnrolmentPicker
        value={pick}
        onChange={(e, s) => {
          setPick(e);
          setStu(s);
        }}
      />
      {pick && (
        <p className="text-sm">
          {stu?.name} · {pick.unitCode} {pick.unitTitle} · {pick.semester}{" "}
          <StatusPill status={pick.status} />
        </p>
      )}
      {!pick && (
        <p className="text-xs text-ink/60">Withdrawing is off until you choose an enrolment.</p>
      )}
      <TwoStep
        label="Withdraw the learner from this unit"
        sure="Yes, withdraw them"
        danger
        disabled={!pick || pick.status === "withdrawn"}
        onYes={async () => {
          if (
            pick &&
            (await act.run(Y5.postEnrollmentsWithdraw(pick.id), "POST", {}, "Withdrawn."))
          )
            setPick(null);
        }}
      />
    </div>
  );
}

const CHANGE_TYPES = ["transfer", "exemption", "deferment", "withdrawal", "readmission"].map(
  (t) => ({ id: t, label: nice(t) }),
);
export function RecordArchivePanel() {
  const [type, setType] = useState("");
  const [stu, setStu] = useState<StudentRow | null>(null);
  const arch = useGet<unknown>(`${Y5.getRecordsArchive}${type ? `?type=${type}` : ""}`, [type]);
  const one = useGet<unknown>(stu ? Y5.getRecordChanges(stu.id) : null, [stu?.id]);
  const rows = rowsOf(arch.data);
  const mine = rowsOf(one.data, "items", "changes");
  return (
    <div className="space-y-4">
      <Segmented
        name="rgs-type"
        value={type}
        onChange={setType}
        options={[{ id: "", label: "All" }, ...CHANGE_TYPES]}
      />
      <Loaded q={arch}>
        {() =>
          rows.length === 0 ? (
            <Empty>No record change on file.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((r) => (
                <li
                  key={str(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                >
                  <span>
                    <span className="font-medium">{str(rec(r.student).fullName)}</span> (
                    {str(rec(r.student).studentNumber)}) · {nice(str(r.type))}
                    {str(r.reason) && ` — ${str(r.reason)}`}
                  </span>
                  <span className="text-xs text-ink/60">{dayOnly(str(r.effectiveDate))}</span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Section title="One learner’s history">
        <StudentFinder value={stu} onChange={setStu} />
        {stu && (
          <Loaded q={one}>
            {() =>
              mine.length === 0 ? (
                <Empty>No record change for this learner.</Empty>
              ) : (
                <AutoTable rows={mine} caption="Record changes" skip={["id", "studentId"]} />
              )
            }
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function AwardingBodyPanel() {
  const progs = useProgrammes();
  const bodies = useGet<unknown>(Y5.getAwardingBodies);
  const act = useAction();
  const [prog, setProg] = useState("");
  const [body, setBody] = useState("");
  const list = rowsOf(bodies.data, "items", "bodies");
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Choose1
        label="Programme"
        value={prog}
        onChange={setProg}
        options={progs.options}
        none="Choose a programme…"
        wide
      />
      <Loaded q={bodies}>
        {() => (
          <Select
            label="Awarding body"
            value={body}
            onChange={setBody}
            options={list.map((b) => ({ id: str(b.id), label: str(b.name) }))}
            none="No awarding body"
          />
        )}
      </Loaded>
      {!prog && <p className="text-xs text-ink/60">Saving is off until you choose a programme.</p>}
      <div className="flex flex-wrap gap-2">
        <Go
          busy={act.busy}
          disabled={!prog}
          onClick={() =>
            void act.run(
              Y5.patchProgrammesAwardingBody(prog),
              "PATCH",
              { awardingBodyId: body || null },
              body ? "Awarding body saved." : "Awarding body cleared.",
            )
          }
        >
          Save
        </Go>
      </div>
    </div>
  );
}
