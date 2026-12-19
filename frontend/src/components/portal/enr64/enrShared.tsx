// A64 ENR — shared pieces for enrolment screens: find a learner by name or number, then pick one of their enrolments.
// Real routes used here: GET /students?q=, GET /students/:id (registrar and admissions), GET /registry/enrolment-options.
import { useEffect, useState } from "react";
import { useGet } from "../ui51";
import { Field } from "../ui56";
import { Banner, asArr, rec, str, type Rec } from "../ui57";
import { Choose1 } from "../ui61";

export type StudentRow = { id: string; number: string; name: string };
export type EnrolRow = {
  id: string;
  unitCode: string;
  unitTitle: string;
  semester: string;
  status: string;
  label: string;
};

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

export function useStudentSearch(q: string) {
  const term = q.trim();
  const [debounced, setDebounced] = useState(term);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term), 300);
    return () => clearTimeout(t);
  }, [term]);
  const res = useGet<unknown>(
    debounced.length >= 2 ? `/students?q=${encodeURIComponent(debounced)}` : null,
    [debounced],
  );
  const rows: StudentRow[] = rowsOf(res.data, "items", "students")
    .map((s) => ({ id: str(s.id), number: str(s.studentNumber), name: str(s.fullName) }))
    .slice(0, 30);
  return { rows, busy: res.busy, err: res.err, ready: debounced.length >= 2 };
}

export function useStudentEnrolments(studentId: string) {
  const res = useGet<unknown>(studentId ? `/students/${studentId}` : null, [studentId]);
  const s = rec(res.data);
  const rows: EnrolRow[] = asArr<Rec>(s.enrollments).map((e) => {
    const u = rec(e.unit);
    const code = str(u.code);
    return {
      id: str(e.id),
      unitCode: code,
      unitTitle: str(u.title),
      semester: str(e.semester),
      status: str(e.status),
      label: `${code} · ${str(u.title)} · ${str(e.semester)} · ${str(e.status).replace(/_/g, " ")}`,
    };
  });
  return {
    rows,
    name: str(s.fullName),
    number: str(s.studentNumber),
    busy: res.busy,
    err: res.err,
  };
}

/** Find a learner by typing part of a name or student number. */
export function StudentFinder({
  value,
  onChange,
  label = "Find the learner",
}: {
  value: StudentRow | null;
  onChange: (s: StudentRow | null) => void;
  label?: string;
}) {
  const [q, setQ] = useState("");
  const found = useStudentSearch(q);
  return (
    <div className="space-y-2">
      <Field
        label={label}
        value={value ? `${value.name} (${value.number})` : q}
        onChange={(v) => {
          if (value) onChange(null);
          setQ(v);
        }}
        placeholder="Type a name or student number"
        hint={value ? "Clear the box to search again." : "Type at least two letters."}
      />
      {!value && found.ready && (
        <div>
          {found.err && <Banner tone="danger">The search failed: {found.err}</Banner>}
          {!found.busy && !found.err && found.rows.length === 0 && (
            <p className="text-sm text-ink/60">No learner matches.</p>
          )}
          <ul className="space-y-1">
            {found.rows.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="flex min-h-[44px] w-full items-center justify-between rounded border border-line bg-white px-3 text-left text-sm"
                  onClick={() => {
                    onChange(s);
                    setQ("");
                  }}
                >
                  <span>{s.name}</span>
                  <span className="text-xs text-ink/60">{s.number}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Find a learner, then choose one of their enrolments. */
export function EnrolmentPicker({
  value,
  onChange,
}: {
  value: EnrolRow | null;
  onChange: (e: EnrolRow | null, student: StudentRow | null) => void;
}) {
  const [student, setStudent] = useState<StudentRow | null>(null);
  const enrols = useStudentEnrolments(student?.id ?? "");
  return (
    <div className="space-y-3">
      <StudentFinder
        value={student}
        onChange={(s) => {
          setStudent(s);
          onChange(null, s);
        }}
      />
      {student && (
        <>
          {enrols.err && (
            <Banner tone="danger">Enrolments could not be loaded: {enrols.err}</Banner>
          )}
          <Choose1
            label="Which enrolment?"
            value={value?.id ?? ""}
            onChange={(id) => onChange(enrols.rows.find((r) => r.id === id) ?? null, student)}
            options={enrols.rows.map((r) => ({ id: r.id, label: r.label }))}
            none={
              enrols.busy
                ? "Loading…"
                : enrols.rows.length
                  ? "Choose an enrolment…"
                  : "This learner has no enrolments"
            }
            wide
          />
        </>
      )}
    </div>
  );
}

export { rowsOf };
