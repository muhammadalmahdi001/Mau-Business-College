// A65 ATT — Attendance disputes, evidence and reconciliation. Real routes (under /registry-attendance): GET|POST /disputes/mine, GET /disputes, POST /disputes/:id/review, POST /disputes/:id/decide,
// POST /evidence, POST /evidence/mine, GET /evidence, POST /reconcile, GET /reconcile/history. Courses come from GET /courses and GET /trainer-self/course-options.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, FactList, nice, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder } from "../enr64/enrShared";
import type { StudentRow } from "../enr64/enrShared";
import { T5 } from "./attRoutes";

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
const iso = (d: string) => new Date(`${d}T00:00:00`).toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const EVIDENCE_KIND = [
  { id: "text", label: "A written note" },
  { id: "url", label: "A web link" },
];
function evidenceProblem(kind: string, ref: string) {
  const r = ref.trim();
  return kind === "text" && r.length < 10
    ? "Describe the evidence in at least a sentence."
    : kind === "url" && !/^https?:\/\/\S{4,500}$/i.test(r)
      ? "Give a full link starting with http:// or https://."
      : r.length > 1000
        ? "Keep it under 1000 characters."
        : "";
}

export function MyDisputesPanel() {
  const courses = useCourseList();
  const [n, setN] = useState(0);
  const q = useGet<unknown>(T5.getDisputesMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [course, setCourse] = useState("");
  const [day, setDay] = useState("");
  const [why, setWhy] = useState("");
  const [ek, setEk] = useState("text");
  const [er, setEr] = useState("");
  const rows = rowsOf(q.data, "items", "disputes");
  const eBad = er.trim() ? evidenceProblem(ek, er) : "";
  const problem = !course
    ? "Choose the course."
    : !day
      ? "Choose the day of the class."
      : day > today()
        ? "That day has not happened yet."
        : why.trim().length < 10
          ? "Explain what is wrong (10+ letters)."
          : eBad;
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner>
        If your attendance record is wrong, tell us which day and why. A staff member will look at
        it and answer you here.
      </Banner>
      <Section title="Your disputes">
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>You have not raised a dispute.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((d) => (
                  <li key={str(d.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {str(d.courseTitle ?? rec(d.course).title) || "Course"} ·{" "}
                        {dayOnly(str(d.sessionDate))}
                      </span>
                      <StatusPill status={str(d.status)} />
                    </div>
                    <div className="text-xs text-ink/70">{str(d.reason)}</div>
                    {str(d.decisionNote) && (
                      <div className="mt-1 text-xs">Answer: {str(d.decisionNote)}</div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Raise a dispute"
        submit="Send the dispute"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            !(await act.run(
              T5.postDisputesMine,
              "POST",
              { courseId: course, sessionDate: iso(day), reason: why.trim() },
              "Dispute sent.",
            ))
          )
            return;
          if (er.trim())
            await act.run(
              T5.postEvidenceMine,
              "POST",
              { courseId: course, sessionDate: iso(day), refType: ek, ref: er.trim() },
              "Dispute and evidence sent.",
            );
          setWhy("");
          setEr("");
          setDay("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Choose a course…"
          wide
        />
        <Field label="Day of the class" type="date" value={day} onChange={setDay} />
        <Field label="What is wrong" value={why} onChange={setWhy} area max={1000} />
        <Select
          label="Evidence you can give (optional)"
          value={ek}
          onChange={setEk}
          options={EVIDENCE_KIND}
        />
        <Field
          label={ek === "url" ? "Link to the evidence" : "Describe the evidence"}
          value={er}
          onChange={setEr}
          max={1000}
        />
      </FormCard>
    </div>
  );
}

const DECISIONS = [
  { id: "upheld", label: "The student is right. Change the record." },
  { id: "dismissed", label: "The record stands." },
];
const STATUSES = [
  { id: "PRESENT", label: "Present" },
  { id: "LATE", label: "Late" },
  { id: "ABSENT", label: "Absent" },
  { id: "EXCUSED", label: "Excused" },
];
export function DisputeQueuePanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [state, setState] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(
    `${T5.getDisputes}?${state ? `status=${state}&` : ""}${course ? `courseId=${course}` : ""}`,
    [state, course, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [outcome, setOutcome] = useState("upheld");
  const [to, setTo] = useState("PRESENT");
  const [note, setNote] = useState("");
  const rows = rowsOf(q.data, "items", "disputes");
  const evid = useGet<unknown>(open ? `${T5.getEvidence}?disputeId=${open}` : null, [open, n]);
  const noteBad = note.trim().length < 5 ? "Give a short reason (5+ letters)." : "";
  return (
    <div className="space-y-3">
      <Status act={act} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Segmented
          name="att-state"
          value={state}
          onChange={setState}
          options={[
            { id: "", label: "All" },
            { id: "OPEN", label: "New" },
            { id: "IN_REVIEW", label: "In review" },
            { id: "UPHELD", label: "Upheld" },
            { id: "DISMISSED", label: "Dismissed" },
          ]}
        />
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Every course"
        />
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No dispute in this view.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((d) => {
                const id = str(d.id);
                const st = str(d.status).toUpperCase();
                const isOpen = open === id;
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <button
                      type="button"
                      className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 text-left"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? "" : id)}
                    >
                      <span>
                        <span className="font-medium">
                          {str(d.studentName ?? rec(d.student).name) || "Learner"}
                        </span>{" "}
                        · {str(d.courseTitle ?? rec(d.course).title)} ·{" "}
                        {dayOnly(str(d.sessionDate))}
                      </span>
                      <StatusPill status={st} />
                    </button>
                    {isOpen && (
                      <div className="mt-2 space-y-2">
                        <p>{str(d.reason)}</p>
                        <Loaded q={evid}>
                          {() => {
                            const ev = rowsOf(evid.data, "items", "evidence");
                            return ev.length === 0 ? (
                              <p className="text-xs text-ink/60">No evidence attached.</p>
                            ) : (
                              <ul className="list-disc pl-5 text-xs">
                                {ev.map((e) => (
                                  <li key={str(e.id)}>
                                    {str(e.refType) === "url" ? (
                                      <a
                                        className="text-brand underline"
                                        href={str(e.ref)}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        {str(e.ref)}
                                      </a>
                                    ) : (
                                      str(e.ref)
                                    )}
                                  </li>
                                ))}
                              </ul>
                            );
                          }}
                        </Loaded>
                        {st === "OPEN" && (
                          <Go
                            busy={act.busy}
                            onClick={() =>
                              void act.run(
                                T5.postDisputesReview(id),
                                "POST",
                                {},
                                "You took this for review.",
                              )
                            }
                          >
                            Take it for review
                          </Go>
                        )}
                        {st === "IN_REVIEW" && (
                          <div className="space-y-2 border-t border-line pt-2">
                            <Select
                              label="Decision"
                              value={outcome}
                              onChange={setOutcome}
                              options={DECISIONS}
                            />
                            {outcome === "upheld" && (
                              <Select
                                label="Correct the record to"
                                value={to}
                                onChange={setTo}
                                options={STATUSES}
                              />
                            )}
                            <Field
                              label="Reason the student will see"
                              value={note}
                              onChange={setNote}
                              max={500}
                              area
                            />
                            {noteBad && (
                              <p className="text-xs text-ink/60">
                                Deciding is off because: {noteBad}
                              </p>
                            )}
                            <TwoStep
                              label="Record the decision"
                              sure={
                                outcome === "upheld"
                                  ? "Yes, change the attendance record"
                                  : "Yes, dismiss the dispute"
                              }
                              disabled={!!noteBad}
                              onYes={async () => {
                                if (
                                  await act.run(
                                    T5.postDisputesDecide(id),
                                    "POST",
                                    {
                                      outcome,
                                      toStatus: outcome === "upheld" ? to : null,
                                      note: note.trim(),
                                    },
                                    "Decision recorded.",
                                  )
                                ) {
                                  setNote("");
                                  setOpen("");
                                }
                              }}
                            />
                          </div>
                        )}
                      </div>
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

export function AddEvidencePanel() {
  const courses = useCourseList();
  const act = useAction();
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [course, setCourse] = useState("");
  const [day, setDay] = useState("");
  const [kind, setKind] = useState("text");
  const [ref, setRef] = useState("");
  const [desc, setDesc] = useState("");
  const [list, setList] = useState("");
  const q = useGet<unknown>(list ? `${T5.getEvidence}?courseId=${list}` : null, [list, act.msg]);
  const bad = !stu
    ? "Find the learner."
    : !course
      ? "Choose the course."
      : !day
        ? "Choose the class day."
        : day > today()
          ? "That day has not happened yet."
          : evidenceProblem(kind, ref) || (!ref.trim() ? "Add the evidence." : "");
  const rows = rowsOf(q.data, "items", "evidence");
  return (
    <div className="space-y-4">
      <FormCard
        title="Add evidence for a learner's attendance"
        submit="Save evidence"
        busy={act.busy}
        disabled={!!bad}
        onSubmit={async () => {
          if (
            await act.run(
              T5.postEvidence,
              "POST",
              {
                studentId: stu!.id,
                courseId: course,
                sessionDate: iso(day),
                refType: kind,
                ref: ref.trim(),
                description: desc.trim() || undefined,
              },
              "Evidence saved.",
            )
          ) {
            setRef("");
            setDesc("");
          }
        }}
      >
        <Status act={act} />
        {bad && <p className="text-xs text-ink/60">Saving is off because: {bad}</p>}
        <StudentFinder value={stu} onChange={setStu} />
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Choose a course…"
          wide
        />
        <Field label="Day of the class" type="date" value={day} onChange={setDay} />
        <Select label="Kind of evidence" value={kind} onChange={setKind} options={EVIDENCE_KIND} />
        <Field
          label={kind === "url" ? "Link" : "What happened"}
          value={ref}
          onChange={setRef}
          max={1000}
          area={kind === "text"}
        />
        <Field label="Short label (optional)" value={desc} onChange={setDesc} max={300} />
      </FormCard>
      <Section title="Evidence on file for a course">
        <Choose1
          label="Course"
          value={list}
          onChange={setList}
          options={courses.options}
          none="Choose a course…"
          wide
        />
        {list && (
          <Loaded q={q}>
            {() =>
              rows.length === 0 ? (
                <Empty>No evidence on file.</Empty>
              ) : (
                <AutoTable
                  rows={rows}
                  caption="Attendance evidence"
                  skip={[
                    "id",
                    "studentId",
                    "courseId",
                    "correctionRequestId",
                    "excuseRequestId",
                    "disputeId",
                  ]}
                />
              )
            }
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function ReconcilePanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(course ? `${T5.getReconcileHistory}?courseId=${course}` : null, [
    course,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const [last, setLast] = useState<unknown>(null);
  const problem = !course
    ? "Choose the course."
    : !from || !to
      ? "Choose both dates."
      : to < from
        ? "The end date is before the start date."
        : to > today()
          ? "The end date cannot be in the future."
          : "";
  const rows = rowsOf(hist.data, "items", "runs");
  return (
    <div className="space-y-4">
      <Banner>
        Compares attendance with what the class registers and sign-ins show, and lists the
        differences. It does not change any record.
      </Banner>
      <Status act={act} />
      <FormCard
        title="Run a reconciliation"
        submit="Run it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          const r = await act.run(
            T5.postReconcile,
            "POST",
            { courseId: course, from: iso(from), to: iso(to) },
            "Reconciliation finished.",
          );
          if (r) setLast(r);
        }}
      >
        {problem && <p className="text-xs text-ink/60">Running is off because: {problem}</p>}
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Choose a course…"
          wide
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="From" type="date" value={from} onChange={setFrom} />
          <Field label="To" type="date" value={to} onChange={setTo} />
        </div>
      </FormCard>
      {last != null && typeof last === "object" && (
        <Section title="This result">
          <Tally
            items={Object.entries(last as Rec)
              .filter(([, v]) => typeof v === "number")
              .map(([k, v]) => ({ k: nice(k), v: num(v) }))}
          />
          <FactList data={last} skip={["id", "courseId"]} />
        </Section>
      )}
      {course && (
        <Section title="Earlier runs">
          <Loaded q={hist}>
            {() =>
              rows.length === 0 ? (
                <Empty>No run for this course.</Empty>
              ) : (
                <AutoTable
                  rows={rows}
                  caption="Earlier reconciliations"
                  skip={["id", "courseId"]}
                />
              )
            }
          </Loaded>
        </Section>
      )}
      <p className="text-xs text-ink/60">Last updated {stamp(new Date().toISOString())}</p>
    </div>
  );
}
