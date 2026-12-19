// A62 COL — choosing what to work on in the forums: a course, then a discussion topic or a group.
// Real routes (under /registry-col44): GET /courses/:id/topics, GET /groups/mine.
import { useMemo, type ReactNode } from "react";
import { useGet } from "../ui51";
import { Banner, asArr, label as words, rec, str, type Rec } from "../ui57";
import { Select } from "../ui60";
import { useCourseList } from "../ui61";

const B = "/registry-col44";

export type TopicRow = {
  id: string;
  title: string;
  graded: boolean;
  locked: boolean;
  archived: boolean;
  raw: Rec;
};
export type GroupRow = { id: string; name: string; kind: string; raw: Rec };

export function useTopics(courseId: string) {
  const q = useGet<unknown>(courseId ? `${B}/courses/${courseId}/topics` : null, [courseId]);
  const topics = useMemo<TopicRow[]>(
    () =>
      asArr<Rec>(rec(q.data).topics ?? q.data).map((t) => ({
        id: str(t.id),
        title: str(t.title ?? t.name),
        graded: t.graded === true,
        locked: t.locked === true,
        archived: !!t.archivedAt,
        raw: t,
      })),
    [q.data],
  );
  return { topics, busy: q.busy && !q.data, err: q.err, reload: q.reload };
}

export function useGroups(courseId: string) {
  const q = useGet<unknown>(courseId ? `${B}/groups/mine?courseId=${courseId}` : null, [courseId]);
  const groups = useMemo<GroupRow[]>(
    () =>
      asArr<Rec>(rec(q.data).groups ?? q.data).map((g) => ({
        id: str(g.id ?? g.groupId),
        name: str(g.name ?? rec(g.group).name),
        kind: str(g.kind ?? rec(g.group).kind),
        raw: g,
      })),
    [q.data],
  );
  return { groups, busy: q.busy && !q.data, err: q.err, reload: q.reload };
}

export type Pick2 = { courseId: string; itemId: string };

/** Course, then one topic. */
export function TopicScope({
  value,
  onChange,
  children,
}: {
  value: Pick2;
  onChange: (v: Pick2) => void;
  children: (t: TopicRow, courseId: string) => ReactNode;
}) {
  const courses = useCourseList();
  const { topics, busy, err } = useTopics(value.courseId);
  const cur = topics.find((t) => t.id === value.itemId);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Course"
          value={value.courseId}
          onChange={(v) => onChange({ courseId: v, itemId: "" })}
          options={courses.options}
          none={courses.busy ? "Loading courses…" : "Choose a course"}
        />
        <Select
          label="Discussion topic"
          value={value.itemId}
          onChange={(v) => onChange({ courseId: value.courseId, itemId: v })}
          options={topics.map((t) => ({
            id: t.id,
            label: `${t.title}${t.graded ? " (graded)" : ""}${t.locked ? " (locked)" : ""}${t.archived ? " (archived)" : ""}`,
          }))}
          none={
            !value.courseId
              ? "Choose a course first"
              : busy
                ? "Loading topics…"
                : topics.length
                  ? "Choose a topic"
                  : "This course has no topics yet"
          }
          disabled={!value.courseId}
        />
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
      {cur ? (
        children(cur, value.courseId)
      ) : (
        <p className="text-sm text-ink/60">
          {value.courseId ? "Now choose a topic." : "Choose a course to begin."}
        </p>
      )}
    </div>
  );
}

/** Course, then one group. */
export function GroupScope({
  value,
  onChange,
  children,
}: {
  value: Pick2;
  onChange: (v: Pick2) => void;
  children: (g: GroupRow, courseId: string) => ReactNode;
}) {
  const courses = useCourseList();
  const { groups, busy, err } = useGroups(value.courseId);
  const cur = groups.find((g) => g.id === value.itemId);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Course"
          value={value.courseId}
          onChange={(v) => onChange({ courseId: v, itemId: "" })}
          options={courses.options}
          none={courses.busy ? "Loading courses…" : "Choose a course"}
        />
        <Select
          label="Group"
          value={value.itemId}
          onChange={(v) => onChange({ courseId: value.courseId, itemId: v })}
          options={groups.map((g) => ({
            id: g.id,
            label: `${g.name}${g.kind ? ` (${words(g.kind)})` : ""}`,
          }))}
          none={
            !value.courseId
              ? "Choose a course first"
              : busy
                ? "Loading groups…"
                : groups.length
                  ? "Choose a group"
                  : "No groups in this course yet"
          }
          disabled={!value.courseId}
        />
      </div>
      {err && <Banner tone="danger">{err}</Banner>}
      {cur ? (
        children(cur, value.courseId)
      ) : (
        <p className="text-sm text-ink/60">
          {value.courseId ? "Now choose a group." : "Choose a course to begin."}
        </p>
      )}
    </div>
  );
}

/** The assignments of one course, from the trainer's course options. */
export function useAssignmentsOf(courseId: string) {
  const q = useGet<unknown>("/trainer-self/course-options", []);
  return useMemo(() => {
    const c = asArr<Rec>(q.data).find((x) => str(x.id) === courseId);
    return asArr<Rec>(c?.assignments).map((a) => ({
      id: str(a.id),
      label: `${str(a.title)} (${asArr([a.totalMarks]).length ? `${str(a.totalMarks)} marks` : "no marks"})`,
    }));
  }, [q.data, courseId]);
}
