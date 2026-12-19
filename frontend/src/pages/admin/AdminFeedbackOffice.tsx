// A59 FDB — the feedback and review office for quality, registry and heads of department: moderate learner comments, deal with lessons and library resources that learners flagged,
// keep lessons reviewed on time, send courses for periodic review with the evidence in one pack, and read the audit trail of everything done to feedback.
// Real routes under /registry-fdb: GET /moderation/queue, POST /moderation, GET /resources/flags, POST /resources/:id/flags/resolve, GET /content-reviews/due,
// PUT /lessons/:id/review-date, POST /lessons/:id/reviewed, POST /content-alerts/sweep, GET /lessons/:id/alerts, GET /courses-due-for-review, GET /courses/:id/review-pack,
// POST /courses/:id/review, GET /audit-trail, GET /audit-trail/export, GET /audit-trail/entity/:id, GET /courses/:id/comment-access. The server decides who may act.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import { Field, Figure, FigureRow, plural, useCall } from "../../components/portal/ui56";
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
import { Explain, PersonPicker, Timeline, useDirectory } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  NoteBox,
  Panel,
  Tally,
  daysUntil,
  dayOf,
  idOf,
  num0,
  pick,
  stampOf,
  whoIs,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-fdb";
const TABS = [
  { id: "mod", label: "Comments to moderate" },
  { id: "flags", label: "Flagged resources" },
  { id: "content", label: "Lessons due for review" },
  { id: "course", label: "Course reviews" },
  { id: "trail", label: "Audit trail" },
];
const SOURCE_WORDS: Record<string, string> = {
  course_feedback: "Course feedback",
  survey_answer: "Survey answer",
};
const REASON_WORDS: Record<string, string> = {
  outdated: "The content is out of date",
  incorrect: "It contains an error",
  broken: "It does not work or open",
  inappropriate: "It is inappropriate",
  other: "Something else",
};

/* ---------- moderation ---------- */
function ModTab() {
  const q = useGet<unknown>(`${B}/moderation/queue`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const [mode, setMode] = useState<"hidden" | "flagged" | "restored">("hidden");
  const rows = asArr<Rec>(q.data, "rows", "queue", "items");
  const hidden = rows.filter((r) => str(r.moderation ?? r.status) === "hidden");
  return (
    <div className="space-y-4">
      <Explain title="What moderators do">
        Learners write comments about courses and surveys. Comments that name a person, are abusive
        or are plainly off-topic can be hidden from the people who would otherwise read them. Hidden
        comments are kept, and every decision is logged with its reason.
      </Explain>
      <FigureRow>
        <Figure label="In the queue" value={rows.length} tone={rows.length ? "warn" : "ok"} />
        <Figure label="Already hidden" value={hidden.length} />
        <Figure
          label="Course and survey comments"
          value={`${rows.filter((r) => str(r.sourceType) === "course_feedback").length} / ${rows.filter((r) => str(r.sourceType) === "survey_answer").length}`}
        />
      </FigureRow>
      <Panel title="Comments awaiting a decision">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No comments need moderating."
              title={(r) =>
                `${SOURCE_WORDS[str(r.sourceType)] ?? label(str(r.sourceType))}${pick(r, "courseTitle", "course") ? ` — ${pick(r, "courseTitle", "course")}` : ""}`
              }
              status={(r) => str(r.moderation ?? r.status, "new")}
              meta={(r) => [
                { k: "Written", v: stampOf(r.createdAt) },
                { k: "Flagged by", v: r.flags === undefined ? "" : plural(num(r.flags), "reader") },
                { k: "Rating", v: str(r.rating) },
              ]}
              body={(r) => (
                <blockquote className="border-l-4 border-line bg-cream/40 p-2 text-ink/85">
                  {pick(r, "comment", "text", "answer", "body")}
                </blockquote>
              )}
              actions={(r) => {
                const id = str(r.sourceId) || idOf(r);
                return open === id ? (
                  <div className="w-full space-y-2 border-t border-line pt-2">
                    <Segmented
                      name="Decision"
                      value={mode}
                      onChange={setMode}
                      options={[
                        { id: "hidden", label: "Hide" },
                        { id: "flagged", label: "Flag for later" },
                        { id: "restored", label: "Show again" },
                      ]}
                    />
                    <NoteBox
                      labelText="Reason"
                      submit="Save decision"
                      min={5}
                      busy={act.busy}
                      onSubmit={async (t) => {
                        await act.run(
                          `${B}/moderation`,
                          "POST",
                          { sourceType: str(r.sourceType), sourceId: id, status: mode, reason: t },
                          "Decision saved and logged.",
                        );
                        setOpen("");
                      }}
                    />
                  </div>
                ) : (
                  <Go
                    quiet
                    onClick={() => {
                      setOpen(id);
                      setMode("hidden");
                    }}
                  >
                    Decide
                  </Go>
                );
              }}
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
    </div>
  );
}

/* ---------- flagged resources ---------- */
function FlagTab() {
  const q = useGet<unknown>(`${B}/resources/flags`);
  const act = useAction(q.reload);
  const rows = asArr<Rec>(q.data, "rows", "flags", "items");
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Resources flagged" value={rows.length} tone={rows.length ? "warn" : "ok"} />
        <Figure
          label="Most flags on one"
          value={Math.max(0, ...rows.map((r) => num(r.flags, num(r.count))))}
        />
      </FigureRow>
      <Panel
        title="Lessons and library items learners flagged"
        note="Look at the item, fix or replace it with its owner, then mark the flags resolved so learners know it was dealt with."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing has been flagged."
              tone={(r) => (num(r.flags, num(r.count)) >= 3 ? "danger" : "warn")}
              title={(r) =>
                `${pick(r, "title", "name")} — ${str(r.type) === "library_resource" ? "library item" : "lesson"}`
              }
              status={() => "flagged"}
              meta={(r) => [
                { k: "Flags", v: String(num(r.flags, num(r.count))) },
                {
                  k: "Reasons",
                  v: asArr<unknown>(r.reasons)
                    .map((x) => REASON_WORDS[str(x)] ?? label(str(x)))
                    .join("; "),
                },
                { k: "Course", v: pick(r, "courseTitle", "course") },
                { k: "First flagged", v: stampOf(r.firstFlaggedAt ?? r.createdAt) },
              ]}
              body={(r) =>
                asArr<unknown>(r.details).length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-ink/75">
                    {asArr<unknown>(r.details)
                      .slice(0, 4)
                      .map((d, i) => (
                        <li key={i}>{str(d)}</li>
                      ))}
                  </ul>
                )
              }
              actions={(r) => (
                <Go
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      `${B}/resources/${str(r.resourceId) || idOf(r)}/flags/resolve`,
                      "POST",
                      {
                        type:
                          str(r.type, "lesson") === "library_resource"
                            ? "library_resource"
                            : "lesson",
                      },
                      "Flags resolved.",
                    )
                  }
                >
                  Mark resolved
                </Go>
              )}
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
    </div>
  );
}

/* ---------- lessons due for review ---------- */
function ContentTab() {
  const [state, setState] = useState("overdue");
  const q = useGet<unknown>(`${B}/content-reviews/due?state=${state}`, [state]);
  const act = useAction(q.reload);
  const sweep = useCall<Rec>();
  const [open, setOpen] = useState("");
  const [date, setDate] = useState("");
  const [months, setMonths] = useState("12");
  const rows = asArr<Rec>(q.data, "rows", "lessons", "items");
  return (
    <div className="space-y-4">
      <Segmented
        name="Show lessons"
        value={state}
        onChange={setState}
        options={[
          { id: "overdue", label: "Overdue" },
          { id: "soon", label: "Due soon" },
          { id: "unreviewed", label: "Never reviewed" },
        ]}
      />
      <FigureRow>
        <Figure
          label="Shown"
          value={rows.length}
          tone={state === "overdue" && rows.length ? "danger" : undefined}
        />
        <Figure
          label="Oldest review date"
          value={
            rows.length
              ? dayOf(
                  [...rows].sort((a, b) =>
                    str(a.reviewDueDate).localeCompare(str(b.reviewDueDate)),
                  )[0].reviewDueDate,
                )
              : "—"
          }
        />
      </FigureRow>
      <Panel
        title="Lessons"
        note="A lesson is reviewed when someone has read it again and confirmed it is still right. Marking it reviewed sets the next date."
        action={
          <Go
            quiet
            busy={sweep.busy}
            onClick={() => void sweep.call(`${B}/content-alerts/sweep`, "POST")}
          >
            Alert owners of overdue lessons
          </Go>
        }
      >
        {sweep.data && (
          <Banner tone="ok">
            {plural(num(sweep.data.alerted, num(sweep.data.sent)), "owner")} alerted.
          </Banner>
        )}
        {sweep.err && (
          <p role="alert" className="text-sm text-red-700">
            {sweep.err}
          </p>
        )}
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No lessons in this list."
              tone={(r) => ((daysUntil(r.reviewDueDate) ?? 1) < 0 ? "danger" : undefined)}
              title={(r) =>
                `${pick(r, "title", "lessonTitle")} — ${pick(r, "courseTitle", "course")}`
              }
              status={(r) =>
                (daysUntil(r.reviewDueDate) ?? 1) < 0
                  ? "overdue"
                  : r.reviewDueDate
                    ? "due soon"
                    : "never reviewed"
              }
              meta={(r) => [
                { k: "Review due", v: r.reviewDueDate ? dayOf(r.reviewDueDate) : "" },
                { k: "Last reviewed", v: r.lastReviewedAt ? dayOf(r.lastReviewedAt) : "" },
                { k: "Trainer", v: whoIs(r, "trainerName") },
              ]}
              actions={(r) =>
                open === idOf(r) ? (
                  <div className="w-full space-y-2 border-t border-line pt-2">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field
                        label="Next review in (months)"
                        type="number"
                        value={months}
                        onChange={setMonths}
                      />
                      <Field label="Or set a date" type="date" value={date} onChange={setDate} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Go
                        busy={act.busy}
                        disabled={num0(months, 0) < 1}
                        onClick={async () => {
                          await act.run(
                            `${B}/lessons/${idOf(r)}/reviewed`,
                            "POST",
                            { nextInMonths: num0(months, 12) },
                            "Marked reviewed.",
                          );
                          setOpen("");
                        }}
                      >
                        I have reviewed it
                      </Go>
                      <Go
                        quiet
                        busy={act.busy}
                        disabled={!date}
                        onClick={async () => {
                          await act.run(
                            `${B}/lessons/${idOf(r)}/review-date`,
                            "PUT",
                            { reviewDueDate: new Date(`${date}T09:00:00`).toISOString() },
                            "Review date changed.",
                          );
                          setOpen("");
                        }}
                      >
                        Only change the date
                      </Go>
                      <Go quiet onClick={() => setOpen("")}>
                        Close
                      </Go>
                    </div>
                  </div>
                ) : (
                  <Go quiet onClick={() => setOpen(idOf(r))}>
                    Review or reschedule
                  </Go>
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

/* ---------- course reviews ---------- */
function CourseTab() {
  const [months, setMonths] = useState("12");
  const due = useGet<unknown>(`${B}/courses-due-for-review?months=${months}`, [months]);
  const dir = useDirectory();
  const [courseId, setCourseId] = useState("");
  const pack = useGet<unknown>(courseId ? `${B}/courses/${courseId}/review-pack` : null, [
    courseId,
  ]);
  const access = useGet<unknown>(courseId ? `${B}/courses/${courseId}/comment-access` : null, [
    courseId,
  ]);
  const [reviewer, setReviewer] = useState("");
  const [by, setBy] = useState("");
  const assign = useAction(() => {
    due.reload();
    setReviewer("");
  });
  const rows = asArr<Rec>(due.data, "rows", "courses");
  const p = rec(pack.data);
  const pNums = Object.entries(p).filter(([, v]) => typeof v === "number") as [string, number][];
  const acc = rec(access.data);
  return (
    <div className="space-y-4">
      <Segmented
        name="Not reviewed for"
        value={months}
        onChange={setMonths}
        options={[
          { id: "6", label: "6 months" },
          { id: "12", label: "A year" },
          { id: "24", label: "Two years" },
        ]}
      />
      <Panel
        title="Courses due for a periodic review"
        note="Each course should be looked at in full on a regular cycle, using the evidence pack below."
      >
        <Loaded q={due}>
          {() => (
            <ItemList
              rows={rows}
              empty="Every course has been reviewed within this period."
              title={(r) => pick(r, "title", "courseTitle")}
              status={() => "due"}
              meta={(r) => [
                { k: "Last reviewed", v: r.lastReviewedAt ? dayOf(r.lastReviewedAt) : "never" },
                { k: "Programme", v: pick(r, "programme") },
              ]}
              actions={(r) => (
                <Go
                  quiet
                  onClick={() =>
                    setCourseId(
                      courseId === (str(r.courseId) || idOf(r)) ? "" : str(r.courseId) || idOf(r),
                    )
                  }
                >
                  {courseId === (str(r.courseId) || idOf(r))
                    ? "Close pack"
                    : "Open the evidence pack"}
                </Go>
              )}
            />
          )}
        </Loaded>
      </Panel>
      {courseId && (
        <>
          <Panel title="Evidence pack">
            <Loaded q={pack}>
              {() => (
                <>
                  <Tally
                    items={pNums
                      .slice(0, 8)
                      .map(([k, v]) => ({
                        k: label(k),
                        v,
                        tone: /overdue|past|open/i.test(k) && v > 0 ? "warn" : undefined,
                      }))}
                  />
                  {asArr<Rec>(p, "findings", "concerns", "flags").length > 0 && (
                    <ItemList
                      rows={asArr<Rec>(p, "findings", "concerns", "flags")}
                      title={(r) => pick(r, "title", "finding", "message")}
                      status={(r) => str(r.severity)}
                    />
                  )}
                </>
              )}
            </Loaded>
          </Panel>
          <Panel title="Who may read learners’ comments on this course">
            <Loaded q={access}>
              {() => (
                <Tally
                  items={[
                    { k: "Comments shown once", v: str(acc.minimum, str(acc.minResponses, "—")) },
                    { k: "Trainer sees names", v: bool(acc.trainerSeesNames) ? "Yes" : "No" },
                    { k: "Anonymous", v: bool(acc.anonymous) ? "Yes" : "No" },
                  ]}
                />
              )}
            </Loaded>
          </Panel>
          <Panel title="Send for review">
            <PersonPicker
              labelText="Reviewer"
              value={reviewer}
              onChange={setReviewer}
              people={dir.people.filter((x) => x.role !== "STUDENT")}
              ok={dir.ok}
            />
            <Field label="Finish by" type="date" value={by} onChange={setBy} />
            <Go
              busy={assign.busy}
              disabled={!reviewer}
              onClick={() =>
                void assign.run(
                  `${B}/courses/${courseId}/review`,
                  "POST",
                  {
                    reviewerId: reviewer,
                    dueAt: by ? new Date(`${by}T17:00:00`).toISOString() : undefined,
                  },
                  "Review assigned. The reviewer has been told.",
                )
              }
            >
              Assign this review
            </Go>
            <Notice msg={assign.msg} err={assign.err} />
          </Panel>
        </>
      )}
    </div>
  );
}

/* ---------- audit trail ---------- */
function TrailTab() {
  const [prefix, setPrefix] = useState("");
  const [entity, setEntity] = useState("");
  const q = useGet<unknown>(
    `${B}/audit-trail?${prefix ? `prefix=${encodeURIComponent(prefix)}&` : ""}${entity ? `entityType=${encodeURIComponent(entity)}` : ""}`,
    [prefix, entity],
  );
  const [err, setErr] = useState("");
  const rows = asArr<Rec>(q.data, "rows", "items", "entries");
  return (
    <div className="space-y-4">
      <Explain title="What is logged">
        Every moderation decision, survey change, action created from a finding, and review assigned
        is recorded with who did it and when. Used to show an inspector that feedback was handled
        fairly.
      </Explain>
      <Panel
        title="Audit trail"
        action={
          <Go
            quiet
            onClick={() => {
              setErr("");
              downloadFrom(
                `${B}/audit-trail/export${prefix ? `?prefix=${encodeURIComponent(prefix)}` : ""}`,
                "feedback-audit-trail.csv",
              ).catch((e: Error) => setErr(e.message));
            }}
          >
            Download as CSV
          </Go>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Action starts with"
            value={prefix}
            onChange={setPrefix}
            hint="For example: moderation, survey, review"
          />
          <Pick
            label="About"
            value={entity}
            onChange={setEntity}
            options={[
              { id: "Survey", label: "A survey" },
              { id: "Lesson", label: "A lesson" },
              { id: "Course", label: "A course" },
              { id: "QaReview", label: "A review" },
            ]}
            none="Anything"
          />
        </div>
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
        <Loaded q={q}>
          {() => (
            <DataTable
              caption="Feedback audit trail"
              rows={rows}
              rowKey={(r, i) => idOf(r) || String(i)}
              pageSize={15}
              empty="Nothing matches."
              columns={[
                {
                  key: "t",
                  head: "When",
                  sort: (r) => str(r.at ?? r.createdAt),
                  cell: (r) => stampOf(r.at ?? r.createdAt),
                },
                { key: "a", head: "What was done", cell: (r) => label(pick(r, "action")) },
                {
                  key: "u",
                  head: "By",
                  sort: (r) => whoIs(r, "actorName", "userName"),
                  cell: (r) => whoIs(r, "actorName", "userName") || "—",
                },
                {
                  key: "e",
                  head: "About",
                  cell: (r) => <ToneBadge text={pick(r, "entityType") || "—"} />,
                },
              ]}
            />
          )}
        </Loaded>
      </Panel>
      {rows.length > 0 && (
        <Panel title="Latest">
          <Timeline
            items={rows
              .slice(0, 8)
              .map((r, i) => ({
                id: idOf(r) || String(i),
                at: str(r.at ?? r.createdAt),
                title: `${whoIs(r, "actorName", "userName") || "Someone"} — ${label(pick(r, "action"))}`,
              }))}
          />
        </Panel>
      )}
    </div>
  );
}

/* ---------- page ---------- */
export default function AdminFeedbackOffice() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.feedback-office.tab", "mod");
  const mod = useGet<unknown>(`${B}/moderation/queue`);
  const flags = useGet<unknown>(`${B}/resources/flags`);
  const nm = asArr<Rec>(mod.data, "rows", "queue", "items").length;
  const nf = asArr<Rec>(flags.data, "rows", "flags", "items").length;
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Feedback office"
        intro="Moderate learners’ comments, deal with flagged lessons and library items, keep lessons reviewed, and send courses for periodic review."
      />
      {(nm > 0 || nf > 0) && (
        <div className="mt-3 space-y-2">
          {nm > 0 && <Banner tone="warn">{plural(nm, "comment")} waiting to be moderated.</Banner>}
          {nf > 0 && <Banner tone="warn">{plural(nf, "resource")} flagged by learners.</Banner>}
        </div>
      )}
      <div className="mt-4">
        <PortalSection title="Feedback">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Feedback office sections" />
          <TabPanel id={tab}>
            {tab === "mod" && <ModTab />}
            {tab === "flags" && <FlagTab />}
            {tab === "content" && <ContentTab />}
            {tab === "course" && <CourseTab />}
            {tab === "trail" && <TrailTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
