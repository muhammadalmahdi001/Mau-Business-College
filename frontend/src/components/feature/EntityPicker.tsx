// A51 — pickers for the ids people should never have to paste: people, students, assessments, lessons and questions.
// Each kind tries its list routes in order and uses the first one this role may read; if none works the field stays a plain box.
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../../lib/api";

type Row = Record<string, unknown>;
export type Opt = { id: string; label: string };
const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const arr = (d: unknown): Row[] => (Array.isArray(d) ? (d as Row[]) : []);
const get = (p: string) => apiFetch<unknown>(p).catch(() => null);

async function myCourses(): Promise<Row[]> {
  return arr(await get("/trainer-self/courses"));
}
async function rosters(): Promise<Row[]> {
  const cs = (await myCourses()).slice(0, 12);
  const all = await Promise.all(
    cs.map(async (c) =>
      arr(await get(`/trainer-self/roster/${encodeURIComponent(s(c.id))}`)).map((r) => ({
        ...r,
        courseTitle: s(c.title),
      })),
    ),
  );
  return all.flat();
}
const uniq = (o: Opt[]) => {
  const seen = new Set<string>();
  return o.filter((x) => x.id && !seen.has(x.id) && seen.add(x.id));
};

const SOURCES: Record<string, Array<() => Promise<Opt[]>>> = {
  user: [
    async () =>
      arr(await get("/users")).map((u) => ({
        id: s(u.id),
        label: `${s(u.email)} · ${s(u.role).replace(/_/g, " ").toLowerCase()}${(u.student as Row | null)?.studentNumber ? ` · ${s((u.student as Row).studentNumber)}` : ""}`,
      })),
    async () =>
      uniq(
        (await rosters()).map((r) => ({
          id: s(r.userId),
          label: `${s(r.fullName)} · ${s(r.studentNumber)}`,
        })),
      ),
  ],
  student: [
    async () =>
      arr(await get("/students")).map((x) => ({
        id: s(x.id),
        label: `${s(x.fullName)} · ${s(x.studentNumber)}`,
      })),
    async () =>
      uniq(
        (await rosters()).map((r) => ({
          id: s(r.studentId),
          label: `${s(r.fullName)} · ${s(r.studentNumber)}`,
        })),
      ),
  ],
  assessment: [
    async () =>
      arr(await get("/exams/calendar")).map((a) => ({
        id: s(a.id),
        label: `${s(a.title)} · ${s(a.courseTitle)}${a.type ? ` · ${s(a.type).toLowerCase()}` : ""}`,
      })),
    async () =>
      arr(await get("/exams/available/mine")).map((a) => ({
        id: s(a.id),
        label: `${s(a.title)} · ${s(a.courseTitle)}`,
      })),
  ],
  course: [
    async () => arr(await get("/courses")).map((c) => ({ id: s(c.id), label: s(c.title) })),
    async () =>
      arr(await get("/trainer-self/course-options")).map((c) => ({
        id: s(c.id),
        label: s(c.title),
      })),
    async () =>
      arr(await get("/me/courses")).map((c) => ({ id: s(c.courseId), label: s(c.title) })),
  ],
  lesson: [
    async () =>
      (await myCourses()).flatMap((c) =>
        arr(c.modules).flatMap((m) =>
          arr(m.lessons).map((l) => ({ id: s(l.id), label: `${s(l.title)} · ${s(c.title)}` })),
        ),
      ),
  ],
  question: [
    async () => {
      const cs = (await myCourses()).slice(0, 8);
      const all = await Promise.all(
        cs.map(async (c) =>
          arr(await get(`/quizzes/bank/${encodeURIComponent(s(c.id))}`)).map((q) => ({
            id: s(q.id),
            label: `${s(q.prompt).slice(0, 80)} · ${s(c.title)}`,
          })),
        ),
      );
      return all.flat();
    },
  ],
};

/** Which picker, if any, a field name gets. */
export function pickerKind(name: string): keyof typeof SOURCES | null {
  if (name === "assessmentId") return "assessment";
  if (name === "lessonId") return "lesson";
  if (name === "questionId") return "question";
  if (name === "studentId") return "student";
  if (
    name === "userId" ||
    /^(student|trainer|owner|reviewer|learner|target|assignee|examiner)?UserId$/.test(name)
  )
    return "user";
  return null;
}

const cache = new Map<string, Promise<Opt[]>>();
export function load(kind: keyof typeof SOURCES): Promise<Opt[]> {
  if (!cache.has(kind))
    cache.set(
      kind,
      (async () => {
        for (const src of SOURCES[kind]) {
          try {
            const o = await src();
            if (o.length) return o;
          } catch {
            /* try the next source */
          }
        }
        return [];
      })(),
    );
  return cache.get(kind)!;
}

export default function EntityPicker({
  kind,
  p,
  v,
  set,
}: {
  kind: keyof typeof SOURCES;
  p: Record<string, unknown>;
  v: string;
  set: (v: string) => void;
}) {
  const [opts, setOpts] = useState<Opt[] | null>(null);
  const [find, setFind] = useState("");
  useEffect(() => {
    let live = true;
    void load(kind).then((o) => live && setOpts(o));
    return () => {
      live = false;
    };
  }, [kind]);
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    const base = q ? (opts ?? []).filter((o) => o.label.toLowerCase().includes(q)) : (opts ?? []);
    const sel = (opts ?? []).find((o) => o.id === v);
    return sel && !base.includes(sel) ? [sel, ...base] : base;
  }, [opts, find, v]);
  if (!opts?.length)
    return (
      <input
        {...p}
        className="input"
        type="text"
        placeholder={
          opts === null ? "Loading the list…" : "Paste the ID (the list could not be loaded)"
        }
        value={v}
        onChange={(e) => set(e.target.value)}
      />
    );
  return (
    <div className="space-y-1">
      {opts.length > 10 && (
        <input
          type="search"
          className="input w-full"
          aria-label="Search the list"
          placeholder="Type to narrow the list"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
      )}
      <select {...p} className="input w-full" value={v} onChange={(e) => set(e.target.value)}>
        <option value="">Choose…</option>
        {shown.slice(0, 300).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {find && (
        <p className="text-xs text-ink/55" role="status">
          {shown.length} match{shown.length === 1 ? "" : "es"}
        </p>
      )}
    </div>
  );
}
