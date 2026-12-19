// A58 IAM — the observer portal (guardians, sponsors, inspectors): what I have been given access to and until when, a course outline or a learner's attendance and enrolment view (read-only),
// and my own account security, notifications and privacy. An observer account cannot change anything about a course or a learner; every view is recorded.
// Real routes: GET /registry-iam37/observer/my-grants, GET /registry-iam37/observer/course/:id, GET /registry-iam37/observer/student/:id; the shared security, notification and privacy screens use /registry-iam, /registry-com and /registry-prv38.
// Replaces the A37 single-page list.
import { useState } from "react";
import CommsPreferences from "../../components/portal/CommsPreferences";
import PrivacyCentre from "../../components/portal/PrivacyCentre";
import SecurityCentre from "../../components/portal/SecurityCentre";
import { Loaded, TabPanel, Tabs, useGet, when } from "../../components/portal/ui51";
import { Card, Figure, FigureRow, plural } from "../../components/portal/ui56";
import {
  Banner,
  Empty,
  Fold,
  Hint,
  KeyValue,
  StackedBar,
  asArr,
  inDays,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Dot, Explain } from "../../components/portal/ui58";
import { useCurrentUserName } from "../../lib/api";
import { clearToken } from "../../lib/token-store";

const B = "/registry-iam37/observer";
const TABS = [
  { id: "access", label: "What I can see" },
  { id: "security", label: "My account security" },
  { id: "notices", label: "My notifications" },
  { id: "privacy", label: "My privacy" },
];

const ATTENDANCE: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "neutral" }> = {
  PRESENT: { label: "Present", tone: "ok" },
  LATE: { label: "Late", tone: "warn" },
  EXCUSED: { label: "Excused", tone: "neutral" },
  ABSENT: { label: "Absent", tone: "danger" },
};
const ENROLMENT: Record<string, string> = {
  ACTIVE: "Studying now",
  COMPLETED: "Completed",
  DROPPED: "Dropped",
  PENDING: "Waiting to start",
  WITHDRAWN: "Withdrawn",
};
const CONTENT: Record<string, string> = {
  VIDEO: "Video",
  TEXT: "Reading",
  PDF: "Document",
  QUIZ: "Quiz",
  ASSIGNMENT: "Assignment",
  LIVE: "Live class",
  SCORM: "Interactive lesson",
};
const mins = (m: number) =>
  m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${m} min`;

/* ---------- one course ---------- */
function CourseView({ id }: { id: string }) {
  const q = useGet<Rec>(`${B}/course/${encodeURIComponent(id)}`, [id]);
  return (
    <Loaded q={q}>
      {(c) => {
        const modules = asArr<Rec>(c, "modules");
        const lessons = modules.flatMap((m) => asArr<Rec>(m, "lessons"));
        const total = lessons.reduce((s, l) => s + num(l.durationMins), 0);
        const kinds = new Map<string, number>();
        for (const l of lessons)
          kinds.set(str(l.contentType), (kinds.get(str(l.contentType)) ?? 0) + 1);
        return (
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-xl">{str(c.title)}</h3>
              {!!c.description && <p className="mt-1 text-sm text-ink/80">{str(c.description)}</p>}
              <p className="mt-1 text-xs text-ink/60">
                {c.startDate ? `Starts ${when(str(c.startDate))}` : "Start date to be announced"}
                {c.endDate ? ` · ends ${when(str(c.endDate))}` : ""}
              </p>
            </div>
            <FigureRow>
              <Figure label="Modules" value={modules.length} />
              <Figure label="Lessons" value={lessons.length} />
              <Figure label="Study time" value={total ? mins(total) : "—"} />
            </FigureRow>
            {kinds.size > 0 && (
              <StackedBar
                label="Kinds of lesson"
                parts={[...kinds.entries()].map(([k, v], i) => ({
                  label: CONTENT[k] ?? label(k),
                  value: v,
                  tone: (["ok", "warn", "neutral", "danger"] as const)[i % 4],
                }))}
              />
            )}
            {modules.length === 0 ? (
              <Empty>No published lessons yet.</Empty>
            ) : (
              <div className="space-y-2">
                {modules.map((m, i) => {
                  const ls = asArr<Rec>(m, "lessons");
                  return (
                    <Fold
                      key={i}
                      title={`${i + 1}. ${str(m.title)} (${plural(ls.length, "lesson")})`}
                      open={i === 0}
                    >
                      {ls.length === 0 ? (
                        <p className="text-sm text-ink/60">No published lessons in this module.</p>
                      ) : (
                        <ol className="divide-y divide-line text-sm">
                          {ls.map((l, j) => (
                            <li
                              key={j}
                              className="flex flex-wrap items-center justify-between gap-2 py-2"
                            >
                              <span>
                                {j + 1}. {str(l.title)}
                              </span>
                              <span className="text-xs text-ink/60">
                                {CONTENT[str(l.contentType)] ?? label(str(l.contentType))}
                                {num(l.durationMins) ? ` · ${mins(num(l.durationMins))}` : ""}
                              </span>
                            </li>
                          ))}
                        </ol>
                      )}
                    </Fold>
                  );
                })}
              </div>
            )}
            <Hint>
              This is the course outline only. Learners' work, marks and discussions are not shown
              to observers.
            </Hint>
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- one learner ---------- */
function LearnerView({ id }: { id: string }) {
  const q = useGet<Rec>(`${B}/student/${encodeURIComponent(id)}`, [id]);
  return (
    <Loaded q={q}>
      {(s) => {
        const att = rec(s.attendance);
        const enr = rec(s.enrolments);
        const attTotal = Object.values(att).reduce((a: number, v) => a + num(v), 0);
        const good = num(att.PRESENT) + num(att.LATE) + num(att.EXCUSED);
        const pct = attTotal ? Math.round((good / attTotal) * 100) : null;
        const present = attTotal ? Math.round((num(att.PRESENT) / attTotal) * 100) : null;
        return (
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-xl">{str(s.name)}</h3>
              <p className="mt-1 text-sm text-ink/80">
                {str(s.programme)} · intake {str(s.intake)} ·{" "}
                {label(str(s.studyMode)).toLowerCase()} study
              </p>
            </div>
            <FigureRow>
              <Figure label="Sessions recorded" value={attTotal} />
              <Figure
                label="Attended or excused"
                value={pct === null ? "—" : `${pct}%`}
                tone={pct === null ? undefined : pct >= 85 ? "ok" : pct >= 70 ? "warn" : "danger"}
              />
              <Figure label="Present on time" value={present === null ? "—" : `${present}%`} />
              <Figure
                label="Courses"
                value={Object.values(enr).reduce((a: number, v) => a + num(v), 0)}
              />
            </FigureRow>
            {pct !== null && pct < 70 && (
              <Banner tone="warn" title="Attendance is low">
                Attendance below 70% often points to a problem. Please speak to the programme
                coordinator.
              </Banner>
            )}
            {attTotal > 0 ? (
              <StackedBar
                label="Attendance"
                parts={Object.keys(ATTENDANCE)
                  .filter((k) => num(att[k]) > 0)
                  .map((k) => ({
                    label: ATTENDANCE[k].label,
                    value: num(att[k]),
                    tone: ATTENDANCE[k].tone,
                  }))}
              />
            ) : (
              <Empty>No attendance has been recorded yet.</Empty>
            )}
            <Card title="Courses the learner is on">
              {Object.keys(enr).length === 0 ? (
                <Hint>Not enrolled in any course yet.</Hint>
              ) : (
                <KeyValue
                  items={Object.entries(enr).map(([k, v]) => ({
                    k: ENROLMENT[k] ?? label(k),
                    v: plural(num(v), "course"),
                  }))}
                />
              )}
            </Card>
            <Hint>
              Marks, contact details and personal notes are not part of an observer view. Ask the
              registry if you need them; the learner's permission may be needed.
            </Hint>
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- access list ---------- */
function AccessTab() {
  const q = useGet<unknown>(`${B}/my-grants`);
  const [open, setOpen] = useState<string>("");
  const grants = asArr<Rec>(q.data);
  const soon = grants.filter((g) => (inDays(str(g.expiresAt)) ?? 99) <= 14).length;
  return (
    <div className="space-y-4">
      <Explain title="Read-only access">
        You can see only what is listed here, and only until the date shown. This account cannot
        change anything. Every time you open something it is recorded.
      </Explain>
      <Loaded q={q}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Things I can see" value={grants.length} />
              <Figure
                label="Courses"
                value={grants.filter((g) => str(g.scope) === "course").length}
              />
              <Figure
                label="Learners"
                value={grants.filter((g) => str(g.scope) === "student").length}
              />
              <Figure label="Ending within 2 weeks" value={soon} tone={soon ? "warn" : "ok"} />
            </FigureRow>
            {grants.length === 0 ? (
              <Empty>
                You have not been given access to anything yet, or it has ended. Contact the
                registry if you expected to see something.
              </Empty>
            ) : (
              <ul className="space-y-2">
                {grants.map((g) => {
                  const id = str(g.id);
                  const left = inDays(str(g.expiresAt)) ?? 0;
                  const isCourse = str(g.scope) === "course";
                  const target = str(isCourse ? g.courseId : g.studentId);
                  return (
                    <li key={id} className="border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium">
                            {isCourse ? "A course outline" : "A learner's attendance and enrolment"}
                          </p>
                          <p className="text-xs text-ink/60">Until {when(str(g.expiresAt))}</p>
                        </div>
                        <span className="flex items-center gap-3">
                          <Dot
                            tone={left <= 7 ? "danger" : left <= 14 ? "warn" : "ok"}
                            text={left <= 0 ? "Ends today" : `${plural(left, "day")} left`}
                          />
                          <button
                            type="button"
                            className="btn-secondary"
                            aria-expanded={open === id}
                            onClick={() => setOpen(open === id ? "" : id)}
                          >
                            {open === id ? "Close" : "Open"}
                          </button>
                        </span>
                      </div>
                      {open === id && (
                        <div className="mt-3 border-t border-line pt-3">
                          {isCourse ? <CourseView id={target} /> : <LearnerView id={target} />}
                          <div className="mt-3">
                            <button
                              type="button"
                              className="text-sm underline"
                              onClick={() => window.print()}
                            >
                              Print this view
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

export default function ObserverHome() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a58.observer.tab", "access");
  const signOut = () => {
    clearToken();
    window.location.href = "/login";
  };
  return (
    <div className="container-page py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl">Observer access</h1>
          <p className="text-sm text-ink/70">Signed in as {userName || "observer"}.</p>
        </div>
        <button type="button" className="btn-secondary" onClick={signOut}>
          Sign out
        </button>
      </header>
      <div className="mt-4">
        <Tabs tabs={TABS} value={tab} onChange={setTab} label="Observer sections" />
        <TabPanel id={tab}>
          {tab === "access" && <AccessTab />}
          {tab === "security" && <SecurityCentre />}
          {tab === "notices" && <CommsPreferences />}
          {tab === "privacy" && <PrivacyCentre />}
        </TabPanel>
      </div>
      <p className="mt-6 text-xs text-ink/60">
        If something here looks wrong, or you need access to more, contact the college registry.
      </p>
    </div>
  );
}
