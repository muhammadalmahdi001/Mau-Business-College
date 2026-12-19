// A64 ASN — pieces every assignments panel shares: choosing an assignment (staff and student), choosing one hand-in, and sending a recording.
// Real routes used here (outside /registry-assignments, read-only lookups): GET /trainer-self/course-options, GET /me/courses,
// GET /assignments/course/:courseId, GET /assignments/:id/submissions, POST /media (via uploadMedia).
import { useCallback, useEffect, useMemo, useState } from "react";
import { uploadMedia } from "../../../lib/api";
import { apiFetch } from "../../../lib/api";
import { useGet } from "../ui51";
import { Field } from "../ui56";
import { Banner, asArr, num, rec, str, type Rec } from "../ui57";
import { AssignmentPick, useTeachingCourses, type CourseOpt } from "../ui59";
import { Choose1, type Opt } from "../ui61";

/** A counter that panels bump to reload what they show after a change. */
export function useBump(): [number, () => void] {
  const [n, setN] = useState(0);
  const bump = useCallback(() => setN((x) => x + 1), []);
  return [n, bump];
}

export type StaffAssignment = {
  id: string;
  title: string;
  totalMarks: number;
  courseId: string;
  courseTitle: string;
};

/** The course and assignment a trainer or officer is working on, remembered for the visit. */
export function useStaffAssignment(storeKey: string) {
  const t = useTeachingCourses();
  const [courseId, setCourse] = useState(() => sessionStorage.getItem(`${storeKey}-c`) ?? "");
  const [assignmentId, setAssignment] = useState(
    () => sessionStorage.getItem(`${storeKey}-a`) ?? "",
  );
  const setCourseId = (v: string) => {
    setCourse(v);
    setAssignment("");
    sessionStorage.setItem(`${storeKey}-c`, v);
    sessionStorage.removeItem(`${storeKey}-a`);
  };
  const setAssignmentId = (v: string) => {
    setAssignment(v);
    sessionStorage.setItem(`${storeKey}-a`, v);
  };
  const course = t.courses.find((c) => c.id === courseId);
  const found = course?.assignments.find((a) => a.id === assignmentId);
  const assignment: StaffAssignment | null =
    course && found
      ? {
          id: found.id,
          title: found.title,
          totalMarks: found.totalMarks,
          courseId: course.id,
          courseTitle: course.title,
        }
      : null;
  return {
    courses: t.courses as CourseOpt[],
    busy: t.busy,
    err: t.err,
    courseId,
    setCourseId,
    assignmentId,
    setAssignmentId,
    assignment,
  };
}

export type StaffPick = ReturnType<typeof useStaffAssignment>;

/** The bar at the top of every staff panel: pick the course, then the assignment. */
export function StaffAssignmentBar({ pick }: { pick: StaffPick }) {
  if (pick.err) return <Banner tone="danger">Your courses could not be loaded: {pick.err}</Banner>;
  if (!pick.busy && pick.courses.length === 0)
    return (
      <Banner tone="warn">
        You are not teaching any course with assignments yet, so there is nothing to pick here.
      </Banner>
    );
  return (
    <div className="rounded border border-line bg-white p-3">
      <AssignmentPick
        courses={pick.courses}
        courseId={pick.courseId}
        setCourseId={pick.setCourseId}
        assignmentId={pick.assignmentId}
        setAssignmentId={pick.setAssignmentId}
      />
    </div>
  );
}

/** Panels that need an assignment show this until one is chosen. */
export function NeedAssignment({
  pick,
  children,
}: {
  pick: StaffPick;
  children: (a: StaffAssignment) => React.ReactNode;
}) {
  if (!pick.assignment)
    return (
      <Banner>
        Choose a course and an assignment above. Everything on this tab is about that assignment.
      </Banner>
    );
  return <>{children(pick.assignment)}</>;
}

export type MyAssignment = {
  id: string;
  title: string;
  courseId: string;
  courseTitle: string;
  mode: string;
  dueAt: string;
  totalMarks: number;
  windowState: string;
  allowText: boolean;
  allowFiles: boolean;
  submissionId: string;
  handedIn: boolean;
  graded: boolean;
  isDraft: boolean;
};

/** Every assignment on the courses the learner is enrolled in, each with the id of their own hand-in when there is one. */
export function useMyAssignments(reloadKey = 0) {
  const courses = useGet<unknown>("/me/courses", [reloadKey]);
  const [rows, setRows] = useState<MyAssignment[]>([]);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState("");
  useEffect(() => {
    const list = asArr<Rec>(courses.data);
    if (courses.busy) return;
    if (courses.err) {
      setErr(courses.err);
      setBusy(false);
      return;
    }
    let live = true;
    setBusy(true);
    Promise.all(
      list.map((c) =>
        apiFetch<unknown>(`/assignments/course/${str(c.courseId ?? c.id)}`)
          .then((cards) =>
            asArr<Rec>(cards).map((a): MyAssignment => {
              const mine = rec(a.mine);
              const win = rec(a.window);
              return {
                id: str(a.id),
                title: str(a.title, "Untitled assignment"),
                courseId: str(c.courseId ?? c.id),
                courseTitle: str(c.title),
                mode: str(a.mode, "INDIVIDUAL"),
                dueAt: str(a.dueAt),
                totalMarks: num(a.totalMarks),
                windowState: str(win.state),
                allowText: a.allowText !== false,
                allowFiles: a.allowFiles !== false,
                submissionId: str(mine.id),
                handedIn: !!mine.id && mine.isDraft !== true,
                graded: mine.graded === true,
                isDraft: mine.isDraft === true,
              };
            }),
          )
          .catch(() => [] as MyAssignment[]),
      ),
    )
      .then((all) => {
        if (!live) return;
        setRows(all.flat());
        setErr("");
      })
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [courses.data, courses.busy, courses.err]);
  return { rows, busy, err };
}

export type MyPick = ReturnType<typeof useMyPick>;

export function useMyPick(storeKey: string, reloadKey = 0) {
  const all = useMyAssignments(reloadKey);
  const [id, setIdState] = useState(() => sessionStorage.getItem(storeKey) ?? "");
  const setId = (v: string) => {
    setIdState(v);
    sessionStorage.setItem(storeKey, v);
  };
  const current = all.rows.find((r) => r.id === id) ?? null;
  return { ...all, id, setId, current };
}

export function MyAssignmentBar({
  pick,
  only,
}: {
  pick: MyPick;
  only?: (a: MyAssignment) => boolean;
}) {
  const rows = only ? pick.rows.filter(only) : pick.rows;
  const options: Opt[] = useMemo(
    () => rows.map((r) => ({ id: r.id, label: `${r.courseTitle} — ${r.title}` })),
    [rows],
  );
  if (pick.err)
    return <Banner tone="danger">Your assignments could not be loaded: {pick.err}</Banner>;
  if (!pick.busy && options.length === 0) return <Banner>You have no assignments here yet.</Banner>;
  return (
    <div className="rounded border border-line bg-white p-3">
      <Choose1
        label="Which assignment is this about?"
        value={pick.id}
        onChange={pick.setId}
        options={options}
        none={pick.busy ? "Loading your assignments…" : "Choose an assignment…"}
        wide
      />
    </div>
  );
}

export type HandIn = { id: string; label: string; student: string; code: string; status: string };

/** The hand-ins of one assignment, named the way the marker is allowed to see them. */
export function useHandIns(assignmentId: string, reloadKey = 0) {
  const q = useGet<unknown>(assignmentId ? `/assignments/${assignmentId}/submissions` : null, [
    assignmentId,
    reloadKey,
  ]);
  const rows = useMemo<HandIn[]>(() => {
    const raw = Array.isArray(q.data) ? (q.data as Rec[]) : asArr<Rec>(q.data, "rows", "items");
    return raw
      .filter((r) => str(r.submissionId ?? r.id))
      .map((r) => {
        const sid = str(r.submissionId ?? r.id);
        const name = str(r.fullName ?? r.studentName);
        const code = str(r.blindCode ?? r.code);
        const number = str(r.studentNumber);
        const who = name || (code ? `Candidate ${code}` : "Hand-in");
        return {
          id: sid,
          student: name,
          code,
          status: str(r.status),
          label: `${who}${number ? ` (${number})` : ""}${r.graded === true || r.gradedAt ? " — marked" : ""}`,
        };
      });
  }, [q.data]);
  return { rows, busy: q.busy, err: q.err, reload: q.reload };
}

export function HandInPick({
  assignmentId,
  value,
  onChange,
  reloadKey = 0,
  label = "Which hand-in?",
}: {
  assignmentId: string;
  value: string;
  onChange: (v: string) => void;
  reloadKey?: number;
  label?: string;
}) {
  const h = useHandIns(assignmentId, reloadKey);
  if (h.err) return <Banner tone="danger">Hand-ins could not be loaded: {h.err}</Banner>;
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={h.rows.map((r) => ({ id: r.id, label: r.label }))}
      none={
        h.busy
          ? "Loading hand-ins…"
          : h.rows.length
            ? "Choose a hand-in…"
            : "No one has handed in yet"
      }
      wide
    />
  );
}

export type Recording = { assetId: string; name: string; seconds: number };

function readDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(file.type.startsWith("video") ? "video" : "audio");
    const done = (n: number) => {
      URL.revokeObjectURL(url);
      resolve(n);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () =>
      done(Number.isFinite(el.duration) ? Math.max(1, Math.round(el.duration)) : 0);
    el.onerror = () => done(0);
    el.src = url;
  });
}

/** Choose an audio or video file, send it, and hand back the stored recording with its length. */
export function RecordingUpload({
  kind,
  courseId,
  value,
  onChange,
  label,
}: {
  kind: "audio" | "video";
  courseId: string | null;
  value: Recording | null;
  onChange: (r: Recording | null) => void;
  label: string;
}) {
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [secs, setSecs] = useState("");
  async function choose(file: File | undefined) {
    if (!file) return;
    setErr("");
    if (
      !file.type.startsWith(kind) &&
      !/\.(mp3|m4a|wav|oga|opus|mp4|m4v|mov|webm|ogv)$/i.test(file.name)
    ) {
      setErr(`That does not look like ${kind === "audio" ? "an audio" : "a video"} file.`);
      return;
    }
    setPct(0);
    try {
      const seconds = await readDuration(file);
      const up = await uploadMedia(file, courseId, setPct);
      if (seconds > 0) onChange({ assetId: up.id, name: up.name || file.name, seconds });
      else {
        onChange({ assetId: up.id, name: up.name || file.name, seconds: 0 });
      }
    } catch (e) {
      setErr((e as Error).message || "The file could not be sent.");
      onChange(null);
    } finally {
      setPct(null);
    }
  }
  const needLength = value !== null && value.seconds === 0;
  return (
    <div className="space-y-2 rounded border border-line bg-white p-3">
      <label className="block text-sm font-medium">
        {label}
        <input
          type="file"
          accept={
            kind === "audio"
              ? "audio/*,.mp3,.m4a,.wav,.oga,.opus"
              : "video/*,.mp4,.m4v,.mov,.webm,.ogv"
          }
          className="mt-1 block min-h-[44px] w-full text-sm"
          onChange={(e) => void choose(e.target.files?.[0])}
          disabled={pct !== null}
        />
      </label>
      {pct !== null && (
        <p role="status" className="text-xs text-ink/70">
          Sending… {pct}%
        </p>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {value && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>
            {value.name}
            {value.seconds > 0 && ` · ${Math.floor(value.seconds / 60)}m ${value.seconds % 60}s`}
          </span>
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => {
              onChange(null);
              setSecs("");
            }}
          >
            Remove
          </button>
        </div>
      )}
      {needLength && (
        <Field
          label="How long is it, in seconds?"
          hint="Your browser could not read the length, so please type it."
          value={secs}
          onChange={(v) => {
            const clean = v.replace(/[^0-9]/g, "");
            setSecs(clean);
            onChange({ ...value, seconds: Number(clean) || 0 });
          }}
        />
      )}
    </div>
  );
}

export const mmss = (s: unknown) => {
  const n = Math.max(0, Math.round(Number(s) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
};
