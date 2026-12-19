// A59 TRN033, TRN036, TRN038, TRN040, TRN047 — the trainer's practice desk: a private reflection journal, a shelf of teaching resources shared with colleagues,
// workload and calendar, support referrals for learners, and the extra permissions and sensitive-record access the trainer currently holds.
// Real routes (under /registry-trn): reflections (GET/POST/PUT/DELETE, GET /overview), resources (GET/POST, PUT /:id/visibility, POST /:id/copy, DELETE),
// GET /workload, GET /calendar, GET /calendar.ics, POST /referrals, GET /referrals/mine, GET /permissions/mine, GET /permissions/can-create, GET /sensitive-records/grants.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Field,
  Figure,
  FigureRow,
  SearchBox,
  TwoStep,
  useCall,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  DataTable,
  PageHeader,
  Segmented,
  ToneBadge,
  asArr,
  bool,
  downloadFrom,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  Options,
  Panel,
  Tally,
  daysUntil,
  dayOf,
  idOf,
  pick,
  stampOf,
  useTeachingCourses,
  whoIs,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const B = "/registry-trn";
const TABS = [
  { id: "journal", label: "Reflection journal" },
  { id: "shelf", label: "Resource shelf" },
  { id: "load", label: "Workload and calendar" },
  { id: "refer", label: "Support referrals" },
  { id: "access", label: "My permissions" },
];
const MOODS = [
  { id: "1", label: "1 — A hard week" },
  { id: "2", label: "2 — Struggling" },
  { id: "3", label: "3 — Steady" },
  { id: "4", label: "4 — Going well" },
  { id: "5", label: "5 — Excellent" },
];
const KINDS = [
  { id: "link", label: "A link to something online" },
  { id: "document", label: "A document or notes" },
  { id: "lesson_plan", label: "A lesson plan" },
  { id: "activity", label: "A class activity" },
  { id: "template", label: "A template" },
  { id: "other", label: "Something else" },
];
const VIS = [
  { id: "private" as const, label: "Only me", note: "Kept on your shelf." },
  {
    id: "department" as const,
    label: "My department",
    note: "Trainers in your department can find and copy it.",
  },
  {
    id: "all_trainers" as const,
    label: "All trainers",
    note: "Every trainer at the college can find and copy it.",
  },
];
const CATEGORIES = [
  { id: "literacy_numeracy", label: "Reading, writing or numbers" },
  { id: "attendance_engagement", label: "Attendance or engagement" },
  { id: "disability_access", label: "Disability or access needs" },
  { id: "wellbeing", label: "Wellbeing" },
  { id: "language", label: "Language support" },
  { id: "study_skills", label: "Study skills" },
  { id: "other", label: "Something else" },
];
const PERM_WORDS: Record<string, string> = {
  "exam.create": "Create exams",
  "exam.publish": "Publish exams",
  "grades.override": "Override a grade",
};
const RECORD_WORDS: Record<string, string> = {
  accommodation: "Learning accommodations",
  disciplinary: "Disciplinary record",
  support_referral: "Support referrals",
  finance: "Fees and finance",
  welfare: "Welfare notes",
};

/* ---------- reflection journal ---------- */
function JournalTab({ courses }: { courses: { id: string; label: string }[] }) {
  const [courseId, setCourseId] = useState("");
  const [tag, setTag] = useState("");
  const q = `${courseId ? `courseId=${encodeURIComponent(courseId)}` : ""}${tag ? `${courseId ? "&" : ""}tag=${encodeURIComponent(tag)}` : ""}`;
  const list = useGet<unknown>(`${B}/reflections${q ? `?${q}` : ""}`, [courseId, tag]);
  const overview = useGet<unknown>(`${B}/reflections/overview`);
  const reload = () => {
    list.reload();
    overview.reload();
  };
  const act = useAction(reload);
  const [body, setBody] = useState("");
  const [forCourse, setForCourse] = useState("");
  const [tags, setTags] = useState("");
  const [mood, setMood] = useState("");
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState("");
  const add = useAction(() => {
    reload();
    setBody("");
    setTags("");
    setMood("");
  });
  const rows = asArr<Rec>(list.data, "rows", "reflections");
  const ov = rec(overview.data);
  const tagCounts = asArr<Rec>(ov, "tags", "topTags");
  const tagList = tags
    .split(/[,\n]/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  return (
    <div className="space-y-4">
      <Explain title="Private to you">
        Nobody else can read your journal, not your head of department and not the college’s
        administrators. Write what you tried, what worked and what you would change.
      </Explain>
      <Loaded q={overview}>
        {() => (
          <FigureRow>
            <Figure label="Entries" value={num(ov.total, num(ov.count, rows.length))} />
            <Figure label="This month" value={num(ov.thisMonth, num(ov.last30Days))} />
            <Figure
              label="Average mood"
              value={
                ov.averageMood === null || ov.averageMood === undefined
                  ? "—"
                  : num(ov.averageMood).toFixed(1)
              }
            />
            <Figure label="Streak (weeks)" value={num(ov.streakWeeks, num(ov.weeksInARow))} />
          </FigureRow>
        )}
      </Loaded>
      {tagCounts.length > 0 && (
        <Panel title="What you write about most">
          <BarList
            items={tagCounts
              .slice(0, 8)
              .map((t) => ({ label: pick(t, "tag", "name"), value: num(t.count) }))}
            total={Math.max(1, ...tagCounts.map((t) => num(t.count)))}
          />
        </Panel>
      )}
      <Panel title="New entry">
        <Field
          label="What happened, and what did you learn?"
          value={body}
          onChange={setBody}
          area
          rows={6}
          max={8000}
          required
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <Pick
            label="About a course (optional)"
            value={forCourse}
            onChange={setForCourse}
            options={courses}
            none="Not about one course"
          />
          <Pick
            label="How did it feel?"
            value={mood}
            onChange={setMood}
            options={MOODS}
            none="Skip"
          />
          <Field
            label="Tags"
            value={tags}
            onChange={setTags}
            hint="Separate with commas. Up to 8."
          />
        </div>
        <Go
          busy={add.busy}
          disabled={!body.trim() || tagList.length > 8}
          onClick={() =>
            void add.run(
              `${B}/reflections`,
              "POST",
              {
                body: body.trim(),
                courseId: forCourse || null,
                tags: tagList,
                mood: mood ? Number(mood) : null,
              },
              "Entry saved.",
            )
          }
        >
          Save entry
        </Go>
        <Notice msg={add.msg} err={add.err} />
      </Panel>
      <Panel title="Your entries">
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick
            label="Show entries about"
            value={courseId}
            onChange={setCourseId}
            options={courses}
            none="All courses"
          />
          <Field label="Only this tag" value={tag} onChange={setTag} />
        </div>
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No entries match. Write your first one above."
              title={(r) => stampOf(r.createdAt)}
              status={() => ""}
              meta={(r) => [
                { k: "Course", v: courses.find((c) => c.id === str(r.courseId))?.label ?? "" },
                {
                  k: "Mood",
                  v: str(r.mood)
                    ? (MOODS.find((m) => m.id === str(r.mood))?.label ?? str(r.mood))
                    : "",
                },
                {
                  k: "Tags",
                  v: asArr<unknown>(r.tags)
                    .map((t) => str(t))
                    .join(", "),
                },
              ]}
              body={(r) =>
                editing === idOf(r) ? (
                  <div className="space-y-2">
                    <Field
                      label="Edit entry"
                      value={draft}
                      onChange={setDraft}
                      area
                      rows={5}
                      max={8000}
                    />
                    <div className="flex gap-2">
                      <Go
                        busy={act.busy}
                        disabled={!draft.trim()}
                        onClick={async () => {
                          await act.run(
                            `${B}/reflections/${idOf(r)}`,
                            "PUT",
                            { body: draft.trim() },
                            "Entry updated.",
                          );
                          setEditing("");
                        }}
                      >
                        Save changes
                      </Go>
                      <Go quiet onClick={() => setEditing("")}>
                        Cancel
                      </Go>
                    </div>
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap text-ink/85">{pick(r, "body")}</p>
                )
              }
              actions={(r) =>
                editing !== idOf(r) && (
                  <>
                    <Go
                      quiet
                      onClick={() => {
                        setEditing(idOf(r));
                        setDraft(pick(r, "body"));
                      }}
                    >
                      Edit
                    </Go>
                    <TwoStep
                      danger
                      label="Delete"
                      sure="Yes, delete"
                      onYes={() =>
                        void act.run(
                          `${B}/reflections/${idOf(r)}`,
                          "DELETE",
                          undefined,
                          "Entry deleted.",
                        )
                      }
                    />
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

/* ---------- resource shelf ---------- */
function ShelfTab({ courses }: { courses: { id: string; label: string }[] }) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const params = [
    search && `q=${encodeURIComponent(search)}`,
    kind && `kind=${encodeURIComponent(kind)}`,
  ]
    .filter(Boolean)
    .join("&");
  const list = useGet<unknown>(`${B}/resources${params ? `?${params}` : ""}`, [search, kind]);
  const act = useAction(list.reload);
  const [title, setTitle] = useState("");
  const [rkind, setRkind] = useState("link");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [vis, setVis] = useState<"private" | "department" | "all_trainers">("private");
  const [forCourse, setForCourse] = useState("");
  const [tags, setTags] = useState("");
  const add = useAction(() => {
    list.reload();
    setTitle("");
    setUrl("");
    setText("");
    setTags("");
  });
  const rows = asArr<Rec>(list.data, "rows", "resources");
  const mine = rows.filter((r) => bool(r.mine) || bool(r.isMine));
  const problem =
    title.trim().length < 3
      ? "Give it a title of at least 3 characters."
      : !url.trim() && !text.trim()
        ? "Add a link or some content."
        : "";
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="On the shelf" value={rows.length} />
        <Figure label="Mine" value={mine.length} />
        <Figure label="From colleagues" value={rows.length - mine.length} />
      </FigureRow>
      <Panel title="Find a resource">
        <div className="grid gap-3 sm:grid-cols-2">
          <SearchBox
            value={search}
            onChange={setSearch}
            label="Search the shelf"
            placeholder="Title or tag"
          />
          <Pick label="Kind" value={kind} onChange={setKind} options={KINDS} none="All kinds" />
        </div>
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing on the shelf matches."
              title={(r) => pick(r, "title")}
              status={(r) => str(r.visibility)}
              meta={(r) => [
                { k: "Kind", v: label(str(r.kind)) },
                {
                  k: "By",
                  v: bool(r.mine) || bool(r.isMine) ? "You" : whoIs(r, "ownerName", "authorName"),
                },
                {
                  k: "Tags",
                  v: asArr<unknown>(r.tags)
                    .map((t) => str(t))
                    .join(", "),
                },
                { k: "Added", v: dayOf(r.createdAt) },
              ]}
              body={(r) => (
                <>
                  {pick(r, "url") && (
                    <a
                      className="break-all text-navy underline"
                      href={pick(r, "url")}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {pick(r, "url")}
                    </a>
                  )}
                  {pick(r, "body") && (
                    <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-ink/80">
                      {pick(r, "body")}
                    </p>
                  )}
                </>
              )}
              actions={(r) =>
                bool(r.mine) || bool(r.isMine) ? (
                  <>
                    {VIS.filter((v) => v.id !== str(r.visibility)).map((v) => (
                      <Go
                        key={v.id}
                        quiet
                        onClick={() =>
                          void act.run(
                            `${B}/resources/${idOf(r)}/visibility`,
                            "PUT",
                            { visibility: v.id },
                            `Now shared with: ${v.label.toLowerCase()}.`,
                          )
                        }
                      >
                        Share with {v.label.toLowerCase()}
                      </Go>
                    ))}
                    <TwoStep
                      danger
                      label="Remove"
                      sure="Yes, remove"
                      onYes={() =>
                        void act.run(
                          `${B}/resources/${idOf(r)}`,
                          "DELETE",
                          undefined,
                          "Resource removed.",
                        )
                      }
                    />
                  </>
                ) : (
                  <Go
                    quiet
                    onClick={() =>
                      void act.run(
                        `${B}/resources/${idOf(r)}/copy`,
                        "POST",
                        undefined,
                        "Copied to your own shelf.",
                      )
                    }
                  >
                    Copy to my shelf
                  </Go>
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel title="Add a resource">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" value={title} onChange={setTitle} max={120} required />
          <Pick label="What is it?" value={rkind} onChange={setRkind} options={KINDS} />
        </div>
        <Field
          label="Link (optional if you add content)"
          value={url}
          onChange={setUrl}
          type="url"
          max={500}
          placeholder="https://"
        />
        <Field
          label="Content (optional if you add a link)"
          value={text}
          onChange={setText}
          area
          rows={6}
          max={20000}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick
            label="Made for a course (optional)"
            value={forCourse}
            onChange={setForCourse}
            options={courses}
            none="Not for one course"
          />
          <Field label="Tags" value={tags} onChange={setTags} hint="Separate with commas." />
        </div>
        <Options labelText="Who can see it" value={vis} onChange={setVis} options={VIS} />
        {problem && (title || url || text) && <p className="text-xs text-ink/60">{problem}</p>}
        <Go
          busy={add.busy}
          disabled={!!problem}
          onClick={() =>
            void add.run(
              `${B}/resources`,
              "POST",
              {
                title: title.trim(),
                kind: rkind,
                url: url.trim() || null,
                body: text.trim() || null,
                visibility: vis,
                courseId: forCourse || null,
                tags: tags
                  .split(",")
                  .map((t) => t.trim().toLowerCase())
                  .filter(Boolean)
                  .slice(0, 8),
              },
              "Resource added.",
            )
          }
        >
          Add to shelf
        </Go>
        <Notice msg={add.msg} err={add.err} />
      </Panel>
    </div>
  );
}

/* ---------- workload and calendar ---------- */
function LoadTab() {
  const load = useGet<unknown>(`${B}/workload`);
  const [days, setDays] = useState("30");
  const cal = useGet<unknown>(`${B}/calendar?days=${days}`, [days]);
  const [dlErr, setDlErr] = useState("");
  const l = rec(load.data);
  const numbers = Object.entries(l).filter(([, v]) => typeof v === "number") as [string, number][];
  const perCourse = asArr<Rec>(l, "courses", "perCourse");
  const items = asArr<Rec>(cal.data, "items", "rows", "events");
  const byDay = useMemo(() => {
    const m = new Map<string, Rec[]>();
    for (const it of items) {
      const k = dayOf(it.at ?? it.dueAt ?? it.startsAt ?? it.date);
      m.set(k, [...(m.get(k) ?? []), it]);
    }
    return Array.from(m.entries());
  }, [items]);
  return (
    <div className="space-y-4">
      <Panel title="Your workload" note="Counts of the work waiting on you right now.">
        <Loaded q={load}>
          {() => (
            <>
              {l.flag !== undefined && str(l.flag) !== "" && (
                <Banner tone="warn">{str(l.flag)}</Banner>
              )}
              <Tally
                items={numbers
                  .slice(0, 8)
                  .map(([k, v]) => ({
                    k: label(k),
                    v,
                    tone: /overdue|late/i.test(k) && v > 0 ? "danger" : undefined,
                  }))}
              />
              {perCourse.length > 0 && (
                <DataTable
                  caption="Workload by course"
                  rows={perCourse}
                  rowKey={(r, i) => idOf(r) || String(i)}
                  columns={[
                    {
                      key: "c",
                      head: "Course",
                      sort: (r) => pick(r, "title", "course"),
                      cell: (r) => pick(r, "title", "course"),
                    },
                    {
                      key: "l",
                      head: "Learners",
                      align: "right",
                      sort: (r) => num(r.learners, num(r.students)),
                      cell: (r) => num(r.learners, num(r.students)),
                    },
                    {
                      key: "u",
                      head: "To grade",
                      align: "right",
                      sort: (r) => num(r.toGrade, num(r.ungraded)),
                      cell: (r) => num(r.toGrade, num(r.ungraded)),
                    },
                    {
                      key: "h",
                      head: "Hours a week",
                      align: "right",
                      cell: (r) => (r.hours === undefined ? "—" : num(r.hours)),
                    },
                  ]}
                />
              )}
            </>
          )}
        </Loaded>
      </Panel>
      <Panel title="What is coming up">
        <div className="flex flex-wrap items-end gap-3">
          <Segmented
            name="Look ahead"
            value={days}
            onChange={setDays}
            options={[
              { id: "7", label: "A week" },
              { id: "30", label: "A month" },
              { id: "90", label: "A term" },
            ]}
          />
          <Go
            quiet
            onClick={() => {
              setDlErr("");
              downloadFrom(`${B}/calendar.ics`, "my-teaching-calendar.ics").catch((e: Error) =>
                setDlErr(e.message),
              );
            }}
          >
            Download for my phone calendar
          </Go>
        </div>
        {dlErr && (
          <p role="alert" className="text-sm text-red-700">
            {dlErr}
          </p>
        )}
        <Loaded q={cal}>
          {() =>
            byDay.length === 0 ? (
              <p className="text-sm text-ink/60">Nothing is due or scheduled in this period.</p>
            ) : (
              <div className="space-y-3">
                {byDay.map(([day, xs]) => (
                  <section key={day} aria-label={day}>
                    <h4 className="text-sm font-semibold">{day}</h4>
                    <ul className="mt-1 space-y-1">
                      {xs.map((x, i) => (
                        <li
                          key={idOf(x) || i}
                          className="flex flex-wrap items-center gap-2 border border-line bg-white p-2 text-sm"
                        >
                          <ToneBadge text={str(x.kind, str(x.type, "event"))} />
                          <span className="min-w-0 flex-1">
                            {pick(x, "title", "label", "name")}
                          </span>
                          <span className="text-xs text-ink/60">
                            {pick(x, "courseTitle", "course")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )
          }
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- support referrals ---------- */
function ReferTab({ courses }: { courses: { id: string; label: string }[] }) {
  const mine = useGet<unknown>(`${B}/referrals/mine`);
  const [courseId, setCourseId] = useState("");
  const roster = useGet<unknown>(courseId ? `/trainer-self/roster/${courseId}` : null, [courseId]);
  const learners = asArr<Rec>(roster.data, "rows", "students", "roster")
    .map((r) => ({
      id: pick(r, "studentId", "userId", "id"),
      label: `${whoIs(r, "fullName") || "Learner"}${pick(r, "studentNumber") ? ` (${pick(r, "studentNumber")})` : ""}`,
    }))
    .filter((x) => x.id);
  const [student, setStudent] = useState("");
  const [cat, setCat] = useState("");
  const [why, setWhy] = useState("");
  const [urgent, setUrgent] = useState(false);
  const send = useAction(() => {
    mine.reload();
    setStudent("");
    setWhy("");
    setUrgent(false);
  });
  const rows = asArr<Rec>(mine.data, "rows", "referrals");
  const open = rows.filter((r) => str(r.status) !== "closed");
  const problem = !student
    ? "Choose a learner."
    : !cat
      ? "Choose what the learner needs help with."
      : why.trim().length < 20
        ? "Say what you have noticed (at least 20 characters)."
        : "";
  return (
    <div className="space-y-4">
      <Explain title="What a referral does">
        A referral asks the learner support team to reach out. Only the support team and you can see
        it. Mark it urgent only when the learner may be at risk; urgent referrals are looked at the
        same day.
      </Explain>
      <FigureRow>
        <Figure label="Open referrals" value={open.length} tone={open.length ? "warn" : "ok"} />
        <Figure label="Closed" value={rows.length - open.length} />
        <Figure
          label="Urgent and open"
          value={open.filter((r) => str(r.urgency) === "urgent").length}
          tone={open.some((r) => str(r.urgency) === "urgent") ? "danger" : "ok"}
        />
      </FigureRow>
      <Panel title="Refer a learner">
        <Pick
          label="Course the learner is in"
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setStudent("");
          }}
          options={courses}
          none="Choose a course…"
        />
        {courseId && (
          <Pick
            label="Learner"
            value={student}
            onChange={setStudent}
            options={learners}
            none={
              roster.busy
                ? "Loading learners…"
                : learners.length
                  ? "Choose a learner…"
                  : "No learners in this course"
            }
          />
        )}
        {student && (
          <>
            <Pick
              label="What do they need help with?"
              value={cat}
              onChange={setCat}
              options={CATEGORIES}
              none="Choose…"
              required
            />
            <Field
              label="What have you noticed?"
              value={why}
              onChange={setWhy}
              area
              rows={5}
              max={2000}
              hint="Describe what you saw and when. Stick to facts."
              required
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={urgent}
                onChange={(e) => setUrgent(e.target.checked)}
              />{" "}
              This is urgent
            </label>
            {problem && why && <p className="text-xs text-ink/60">{problem}</p>}
            <Go
              busy={send.busy}
              disabled={!!problem}
              onClick={() =>
                void send.run(
                  `${B}/referrals`,
                  "POST",
                  {
                    studentId: student,
                    courseId,
                    category: cat,
                    reason: why.trim(),
                    urgency: urgent ? "urgent" : "normal",
                  },
                  "Referral sent to the learner support team.",
                )
              }
            >
              Send referral
            </Go>
            <Notice msg={send.msg} err={send.err} />
          </>
        )}
      </Panel>
      <Panel title="My referrals">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={rows}
              empty="You have not made any referrals."
              tone={(r) =>
                str(r.urgency) === "urgent" && str(r.status) !== "closed" ? "danger" : undefined
              }
              title={(r) =>
                `${whoIs(r, "studentName") || "Learner"} — ${CATEGORIES.find((c) => c.id === str(r.category))?.label ?? label(str(r.category))}`
              }
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Sent", v: stampOf(r.createdAt) },
                { k: "Urgency", v: str(r.urgency) === "urgent" ? "Urgent" : "" },
              ]}
              body={(r) => (
                <>
                  <p className="text-ink/80">{pick(r, "reason")}</p>
                  {pick(r, "outcome") && (
                    <p className="mt-1 rounded bg-cream/60 p-2 text-xs">
                      What happened: {pick(r, "outcome")}
                    </p>
                  )}
                </>
              )}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- my permissions ---------- */
function AccessTab({ courses }: { courses: { id: string; label: string }[] }) {
  const perms = useGet<unknown>(`${B}/permissions/mine`);
  const grants = useGet<unknown>(`${B}/sensitive-records/grants`);
  const [courseId, setCourseId] = useState("");
  const [type, setType] = useState("FINAL_EXAM");
  const can = useCall<Rec>();
  const pr = asArr<Rec>(perms.data, "rows", "permissions");
  const gr = asArr<Rec>(grants.data, "rows", "grants");
  return (
    <div className="space-y-4">
      <Explain title="Why you may need these">
        Some actions, like creating an exam, are not open to every trainer. The examinations office
        can give you the permission for a course. Access to sensitive learner records is only ever
        given for a short time, and every look at one is logged.
      </Explain>
      <Panel title="Permissions I hold">
        <Loaded q={perms}>
          {() => (
            <ItemList
              rows={pr}
              empty="You hold no extra permissions. Ordinary trainer actions need none."
              title={(r) => PERM_WORDS[str(r.permission)] ?? label(str(r.permission))}
              status={() => "active"}
              meta={(r) => [
                {
                  k: "For",
                  v:
                    courses.find((c) => c.id === str(r.courseId))?.label ??
                    (str(r.courseId) ? "one course" : "all my courses"),
                },
                { k: "Given", v: dayOf(r.createdAt) },
                { k: "Reason", v: pick(r, "reason") },
              ]}
            />
          )}
        </Loaded>
      </Panel>
      <Panel
        title="Sensitive records I can open"
        note="Each access is time-limited and shown to the learner’s support team."
      >
        <Loaded q={grants}>
          {() => (
            <ItemList
              rows={gr}
              empty="You have no access to sensitive records."
              tone={(r) => ((daysUntil(r.expiresAt) ?? 99) <= 3 ? "warn" : undefined)}
              title={(r) => RECORD_WORDS[str(r.recordType)] ?? label(str(r.recordType))}
              status={() => "active"}
              meta={(r) => [
                {
                  k: "Learner",
                  v:
                    whoIs(r, "studentName") ||
                    (str(r.studentId) ? "one learner" : "all in my courses"),
                },
                { k: "Ends", v: stampOf(r.expiresAt) },
                {
                  k: "Left",
                  v:
                    daysUntil(r.expiresAt) === null
                      ? ""
                      : `${Math.max(0, daysUntil(r.expiresAt) ?? 0)} days`,
                },
                { k: "Reason", v: pick(r, "reason") },
              ]}
            />
          )}
        </Loaded>
      </Panel>
      <Panel title="Can I create an exam?" note="Checks the rules for a course before you start.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick
            label="Course"
            value={courseId}
            onChange={setCourseId}
            options={courses}
            none="Choose a course…"
          />
          <Pick
            label="Kind of assessment"
            value={type}
            onChange={setType}
            options={[
              { id: "FINAL_EXAM", label: "Final exam" },
              { id: "MIDTERM", label: "Mid-term" },
              { id: "QUIZ", label: "Quiz" },
              { id: "CAT", label: "Continuous assessment test" },
            ]}
          />
        </div>
        <Go
          busy={can.busy}
          disabled={!courseId}
          onClick={() =>
            void can.call(
              `${B}/permissions/can-create?courseId=${encodeURIComponent(courseId)}&type=${encodeURIComponent(type)}`,
            )
          }
        >
          Check
        </Go>
        {can.err && (
          <p role="alert" className="text-sm text-red-700">
            {can.err}
          </p>
        )}
        {can.data &&
          (bool(can.data.allowed) ? (
            <Banner tone="ok">You may create this.</Banner>
          ) : (
            <Banner tone="warn">
              {str(
                can.data.message,
                "You may not create this yet. Ask the examinations office for permission.",
              )}
            </Banner>
          ))}
      </Panel>
    </div>
  );
}

/* ---------- page ---------- */
export default function TrainerPracticeDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.practice.tab", "journal");
  const { options } = useTeachingCourses();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Practice desk"
        intro="Your reflection journal, a shelf of teaching resources, your workload and calendar, learner support referrals and the permissions you hold."
      />
      <div className="mt-4">
        <PortalSection title="Practice">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Practice desk sections" />
          <TabPanel id={tab}>
            {tab === "journal" && <JournalTab courses={options} />}
            {tab === "shelf" && <ShelfTab courses={options} />}
            {tab === "load" && <LoadTab />}
            {tab === "refer" && <ReferTab courses={options} />}
            {tab === "access" && <AccessTab courses={options} />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
