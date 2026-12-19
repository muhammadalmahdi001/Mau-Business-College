// A59 TRN027, TRN032, TRN042, TRN043, TRN045, TRN046 — the trainer's course care desk, one course at a time: the team board (notes and tasks), cover and handover,
// what learners said in the course evaluation and a reply, which learning outcomes the assessments really cover, discussion posts that were flagged,
// and course backups that can be checked and downloaded.
// Real routes (under /registry-trn): GET /courses/:id/team|board|handovers|evaluation|outcome-coverage|forum-flags|moderation-log|backups, POST /courses/:id/board|handovers|backups|evaluation/reply,
// POST /board/:id/complete, PUT /board/:id/pin, POST /handovers/:id/end, GET /handovers/mine, POST /forum-posts/:id/moderate|dismiss-flags, GET /backups/:id/verify|download, DELETE /backups/:id.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Check,
  Field,
  Figure,
  FigureRow,
  TwoStep,
  useCall,
  plural,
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
  bytes,
  downloadFrom,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain, Timeline } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  NoteBox,
  Panel,
  Tally,
  daysUntil,
  idOf,
  num0,
  pick,
  stampOf,
  useStaffNames,
  useTeachingCourses,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const B = "/registry-trn";
const TABS = [
  { id: "board", label: "Team board" },
  { id: "cover", label: "Cover and handover" },
  { id: "eval", label: "What learners said" },
  { id: "cover2", label: "Outcome coverage" },
  { id: "forum", label: "Flagged posts" },
  { id: "backup", label: "Backups" },
];
const ROLE_WORDS: Record<string, string> = {
  LEAD: "Lead trainer",
  CO_TRAINER: "Co-trainer",
  COVER: "Covering trainer",
};
const CAN_WORDS: Record<string, string> = {
  grade: "grade work",
  edit_content: "edit content",
  mark_attendance: "mark attendance",
  post_announcement: "post announcements",
  manage_roster: "manage the roster",
  view: "view the course",
  collaborate: "use the board",
};

type Member = { userId: string; role: string; can: string[] };
const toMember = (r: Rec): Member => ({
  userId: str(r.userId),
  role: str(r.role),
  can: asArr<string>(r.can),
});

/* ---------- team board ---------- */
function BoardTab({ courseId }: { courseId: string }) {
  const staff = useStaffNames();
  const team = useGet<unknown>(`${B}/courses/${courseId}/team`, [courseId]);
  const board = useGet<unknown>(`${B}/courses/${courseId}/board`, [courseId]);
  const act = useAction(board.reload);
  const [kind, setKind] = useState<"note" | "task">("note");
  const [text, setText] = useState("");
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState("");
  const [pinned, setPinned] = useState(false);
  const add = useAction(() => {
    board.reload();
    setText("");
    setDue("");
    setPinned(false);
  });
  const members = useMemo(() => asArr<Rec>(team.data, "team").map(toMember), [team.data]);
  const notes = asArr<Rec>(board.data, "notes");
  const tasks = asArr<Rec>(board.data, "tasks");
  const open = tasks.filter((t) => !t.doneAt);
  const overdue = open.filter((t) => bool(t.overdue));
  const who = (id: string) => (id ? staff.nameOf(id) : "");
  const sortPinned = <T extends Rec>(xs: T[]) =>
    [...xs].sort((a, b) => Number(bool(b.pinned)) - Number(bool(a.pinned)));
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Team members" value={members.length} />
        <Figure label="Open tasks" value={open.length} tone={open.length ? "warn" : "ok"} />
        <Figure label="Overdue" value={overdue.length} tone={overdue.length ? "danger" : "ok"} />
        <Figure label="Notes" value={notes.length} />
      </FigureRow>
      <Panel
        title="Who works on this course"
        note="What each person may do on the course is set by their role."
      >
        <Loaded q={team}>
          {() => (
            <ItemList
              rows={members as unknown as Rec[]}
              empty="No team is recorded for this course."
              title={(r) => who(str(r.userId)) || ROLE_WORDS[str(r.role)] || label(str(r.role))}
              status={() => ""}
              meta={(r) => [
                { k: "Role", v: ROLE_WORDS[str(r.role)] ?? label(str(r.role)) },
                {
                  k: "May",
                  v: asArr<string>(r.can)
                    .map((c) => CAN_WORDS[c] ?? c)
                    .join(", "),
                },
              ]}
            />
          )}
        </Loaded>
      </Panel>
      <Panel title="Add to the board">
        <Segmented
          name="What to add"
          value={kind}
          onChange={setKind}
          options={[
            { id: "note", label: "A note for the team" },
            { id: "task", label: "A task" },
          ]}
        />
        <Field
          label={kind === "task" ? "What needs doing" : "Note"}
          value={text}
          onChange={setText}
          area
          rows={3}
          max={2000}
          required
        />
        {kind === "task" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Pick
              label="Give it to"
              value={assignee}
              onChange={setAssignee}
              options={members.map((m) => ({
                id: m.userId,
                label: `${who(m.userId) || "Team member"} · ${ROLE_WORDS[m.role] ?? label(m.role)}`,
              }))}
              none="Anyone on the team"
            />
            <Field label="Due" type="date" value={due} onChange={setDue} />
          </div>
        )}
        <Check label="Pin to the top of the board" checked={pinned} onChange={setPinned} />
        <Go
          busy={add.busy}
          disabled={!text.trim()}
          onClick={() =>
            void add.run(
              `${B}/courses/${courseId}/board`,
              "POST",
              {
                kind,
                body: text.trim(),
                assignedToUserId: kind === "task" && assignee ? assignee : null,
                dueAt: kind === "task" && due ? new Date(`${due}T17:00:00`).toISOString() : null,
                pinned,
              },
              kind === "task" ? "Task added." : "Note added.",
            )
          }
        >
          {kind === "task" ? "Add task" : "Add note"}
        </Go>
        <Notice msg={add.msg} err={add.err} />
      </Panel>
      <Loaded q={board}>
        {() => (
          <>
            <Panel title="Tasks">
              <ItemList
                rows={sortPinned(tasks)}
                empty="No tasks yet."
                tone={(r) => (bool(r.overdue) ? "danger" : undefined)}
                title={(r) => `${bool(r.pinned) ? "📌 " : ""}${pick(r, "body")}`}
                status={(r) => (r.doneAt ? "done" : bool(r.overdue) ? "overdue" : "open")}
                meta={(r) => [
                  { k: "For", v: who(str(r.assignedToUserId)) },
                  { k: "Due", v: str(r.dueAt) ? stampOf(r.dueAt) : "" },
                  { k: "From", v: who(str(r.authorUserId)) },
                  { k: "Done", v: r.doneAt ? stampOf(r.doneAt) : "" },
                ]}
                actions={(r) => (
                  <>
                    {!r.doneAt && (
                      <Go
                        quiet
                        onClick={() =>
                          void act.run(
                            `${B}/board/${idOf(r)}/complete`,
                            "POST",
                            undefined,
                            "Task marked done.",
                          )
                        }
                      >
                        Mark done
                      </Go>
                    )}
                    <Go
                      quiet
                      onClick={() =>
                        void act.run(
                          `${B}/board/${idOf(r)}/pin`,
                          "PUT",
                          { pinned: !bool(r.pinned) },
                          bool(r.pinned) ? "Unpinned." : "Pinned.",
                        )
                      }
                    >
                      {bool(r.pinned) ? "Unpin" : "Pin"}
                    </Go>
                  </>
                )}
              />
            </Panel>
            <Panel title="Notes">
              <ItemList
                rows={sortPinned(notes)}
                empty="No notes yet."
                title={(r) => `${bool(r.pinned) ? "📌 " : ""}${pick(r, "body")}`}
                meta={(r) => [
                  { k: "From", v: who(str(r.authorUserId)) },
                  { k: "Written", v: stampOf(r.createdAt) },
                ]}
                actions={(r) => (
                  <Go
                    quiet
                    onClick={() =>
                      void act.run(
                        `${B}/board/${idOf(r)}/pin`,
                        "PUT",
                        { pinned: !bool(r.pinned) },
                        bool(r.pinned) ? "Unpinned." : "Pinned.",
                      )
                    }
                  >
                    {bool(r.pinned) ? "Unpin" : "Pin"}
                  </Go>
                )}
              />
            </Panel>
            <Notice msg={act.msg} err={act.err} />
          </>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- cover and handover ---------- */
function CoverTab({ courseId }: { courseId: string }) {
  const staff = useStaffNames();
  const list = useGet<unknown>(`${B}/courses/${courseId}/handovers`, [courseId]);
  const mine = useGet<unknown>(`${B}/handovers/mine`);
  const end = useAction(() => {
    list.reload();
    mine.reload();
  });
  const [to, setTo] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [note, setNote] = useState("");
  const start = useAction(() => {
    list.reload();
    setTo("");
    setNote("");
  });
  const bad = !to
    ? "Choose who will cover."
    : !from || !until
      ? "Give the first and last day."
      : new Date(until) <= new Date(from)
        ? "The last day must be after the first."
        : note.trim().length < 40
          ? "Write a handover note of at least 40 characters: where the class is up to, what is due, who needs attention."
          : "";
  const rows = asArr<Rec>(list.data, "rows", "handovers");
  const covering = asArr<Rec>(mine.data, "rows", "covers", "handovers");
  return (
    <div className="space-y-4">
      <Explain title="What a handover does">
        While a handover is active, the person covering can grade, edit content, mark attendance and
        post announcements for this course. It ends on the last day or when you end it. Your note is
        what they read first.
      </Explain>
      {covering.length > 0 && (
        <Panel title="Courses I am covering for someone">
          <ItemList
            rows={covering}
            title={(r) => pick(r, "course", "courseTitle", "title") || "A course"}
            status={() => "active"}
            meta={(r) => [
              { k: "From", v: staff.nameOf(str(r.fromUserId), "") },
              { k: "Until", v: stampOf(r.endsAt) },
            ]}
            body={(r) => <p className="text-ink/80">{pick(r, "note")}</p>}
          />
        </Panel>
      )}
      <Panel title="Hand this course over for a time">
        <div className="grid gap-3 sm:grid-cols-3">
          {staff.options.length > 0 ? (
            <Pick
              label="Who will cover"
              value={to}
              onChange={setTo}
              options={staff.options}
              none="Choose a colleague…"
            />
          ) : (
            <p className="text-sm text-ink/60 sm:col-span-1">
              The list of colleagues could not be loaded, so a handover cannot be started from here.
              Ask the head of department to arrange cover.
            </p>
          )}
          <Field label="First day" type="datetime-local" value={from} onChange={setFrom} required />
          <Field
            label="Last day"
            type="datetime-local"
            value={until}
            onChange={setUntil}
            required
          />
        </div>
        <Field
          label="Handover note"
          value={note}
          onChange={setNote}
          area
          rows={4}
          max={4000}
          hint="What is in progress, what is due, who needs extra care."
          required
        />
        {bad && (to || from || note) && <p className="text-xs text-ink/60">{bad}</p>}
        <Go
          busy={start.busy}
          disabled={!!bad}
          onClick={() =>
            void start.run(
              `${B}/courses/${courseId}/handovers`,
              "POST",
              {
                toUserId: to,
                startsAt: new Date(from).toISOString(),
                endsAt: new Date(until).toISOString(),
                note: note.trim(),
              },
              "Handover started. Your colleague has been told.",
            )
          }
        >
          Start handover
        </Go>
        <Notice msg={start.msg} err={start.err} />
      </Panel>
      <Panel title="Handovers for this course">
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No handovers have been made for this course."
              title={(r) => `Cover by ${staff.nameOf(str(r.toUserId), "a colleague")}`}
              status={(r) =>
                str(r.status) === "scheduled"
                  ? new Date(str(r.startsAt)) > new Date()
                    ? "scheduled"
                    : "active"
                  : str(r.status) || "ended"
              }
              meta={(r) => [
                { k: "From", v: stampOf(r.startsAt) },
                { k: "To", v: stampOf(r.endsAt) },
                { k: "Handed over by", v: staff.nameOf(str(r.fromUserId), "") },
              ]}
              body={(r) => <p className="text-ink/80">{pick(r, "note")}</p>}
              actions={(r) =>
                str(r.status) === "scheduled" &&
                new Date(str(r.endsAt)) > new Date() && (
                  <TwoStep
                    label="End this handover now"
                    sure="Yes, end it"
                    danger
                    onYes={() =>
                      void end.run(
                        `${B}/handovers/${idOf(r)}/end`,
                        "POST",
                        undefined,
                        "Handover ended.",
                      )
                    }
                  />
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={end.msg} err={end.err} />
      </Panel>
    </div>
  );
}

/* ---------- what learners said ---------- */
function EvalTab({ courseId }: { courseId: string }) {
  const ev = useGet<unknown>(`${B}/courses/${courseId}/evaluation`, [courseId]);
  const reply = useAction(ev.reload);
  return (
    <Loaded q={ev}>
      {(d) => {
        const r = rec(d);
        const c = rec(r.course);
        const enough = bool(c.enough);
        const trend = asArr<Rec>(r.trend);
        const comments = asArr<Rec>(r.comments);
        const replies = asArr<Rec>(r.replies);
        const numbers = Object.entries(c).filter(([, v]) => typeof v === "number") as [
          string,
          number,
        ][];
        return (
          <div className="space-y-4">
            {str(r.note) && <Banner tone="warn">{str(r.note)}</Banner>}
            {numbers.length > 0 && (
              <Panel
                title="The numbers"
                note={`Results show once ${num(r.minResponses, 5)} learners have responded, so nobody can be identified.`}
              >
                <Tally
                  items={numbers
                    .slice(0, 8)
                    .map(([k, v]) => ({ k: label(k), v: Number.isInteger(v) ? v : v.toFixed(2) }))}
                />
              </Panel>
            )}
            {trend.length > 1 && (
              <Panel title="Month by month">
                <BarList
                  items={trend.map((t) => ({
                    label: pick(t, "month", "period"),
                    value: Math.round(num(t.average, num(t.rating)) * 10) / 10,
                  }))}
                  total={5}
                />
              </Panel>
            )}
            <Panel
              title="Comments from learners"
              note="Names are never shown. Comments a moderator hid are left out."
            >
              <ItemList
                rows={comments}
                empty={
                  enough
                    ? "No written comments yet."
                    : "Comments appear once enough learners have responded."
                }
                title={(r2) => pick(r2, "comment")}
                meta={(r2) => [
                  { k: "About", v: label(str(r2.type)) },
                  { k: "Rating", v: str(r2.rating) },
                  { k: "Month", v: str(r2.month) },
                ]}
              />
            </Panel>
            <Panel
              title="Your reply"
              note="A reply is shown to learners beside the results. It needs enough responses first."
            >
              <NoteBox
                labelText="Reply to learners"
                submit="Post reply"
                min={20}
                rows={4}
                busy={reply.busy}
                onSubmit={(t) =>
                  reply
                    .run(
                      `${B}/courses/${courseId}/evaluation/reply`,
                      "POST",
                      { body: t },
                      "Reply posted.",
                    )
                    .then(() => undefined)
                }
              />
              <Notice msg={reply.msg} err={reply.err} />
              {replies.length > 0 && (
                <Timeline
                  items={replies.map((x, i) => ({
                    id: idOf(x) || String(i),
                    at: str(x.createdAt),
                    title: "You replied",
                    note: pick(x, "body"),
                  }))}
                />
              )}
            </Panel>
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- outcome coverage ---------- */
function CoverageTab({ courseId }: { courseId: string }) {
  const [share, setShare] = useState("5");
  const cov = useGet<unknown>(
    `${B}/courses/${courseId}/outcome-coverage?minShare=${encodeURIComponent(String(num0(share, 5)))}`,
    [courseId, share],
  );
  return (
    <div className="space-y-4">
      <Explain title="What this shows">
        Each learning outcome of the unit should be assessed somewhere. An outcome counts as covered
        when assessments link marks to it. Raise the share to ask for stronger coverage than a token
        mention.
      </Explain>
      <div className="max-w-xs">
        <Field
          label="Minimum share of marks to count as covered (%)"
          type="number"
          value={share}
          onChange={setShare}
        />
      </div>
      <Loaded q={cov}>
        {(d) => {
          const r = rec(d);
          const per = asArr<Rec>(r.assessments);
          const unc = asArr<Rec>(r.uncoveredDetail);
          const outcomes = num(r.outcomes);
          return (
            <>
              <FigureRow>
                <Figure label="Learning outcomes" value={outcomes} />
                <Figure
                  label="Not covered"
                  value={unc.length}
                  tone={unc.length ? "danger" : "ok"}
                />
                <Figure
                  label="Marks not linked to an outcome"
                  value={num(r.unlinkedMarks)}
                  tone={num(r.unlinkedMarks) ? "warn" : "ok"}
                />
                <Figure label="Assessments" value={per.length} />
              </FigureRow>
              {unc.length > 0 ? (
                <Panel title="Outcomes no assessment covers">
                  <ItemList
                    rows={unc}
                    title={(x) =>
                      `${pick(x, "code")} — ${pick(x, "description") || "no description"}`
                    }
                    status={() => "not covered"}
                  />
                  <p className="text-xs text-ink/60">
                    Link these in the assessment’s marking guide, or add an assessment that tests
                    them.
                  </p>
                </Panel>
              ) : (
                <Banner tone="ok">Every outcome is covered by at least one assessment.</Banner>
              )}
              <Panel title="By assessment">
                <DataTable
                  caption="Outcomes assessed by each assessment"
                  rows={per}
                  rowKey={(x, i) => idOf(x) || str(x.assessmentId) || String(i)}
                  columns={[
                    {
                      key: "t",
                      head: "Assessment",
                      sort: (x) => str(x.title),
                      cell: (x) => pick(x, "title"),
                    },
                    { key: "ty", head: "Type", cell: (x) => label(str(x.type)) },
                    {
                      key: "n",
                      head: "Outcomes assessed",
                      align: "right",
                      sort: (x) => num(x.outcomesAssessed),
                      cell: (x) => `${num(x.outcomesAssessed)} of ${outcomes}`,
                    },
                    {
                      key: "u",
                      head: "Marks not linked",
                      align: "right",
                      sort: (x) => num(x.unlinkedMarks),
                      cell: (x) =>
                        num(x.unlinkedMarks) ? (
                          <ToneBadge text={String(num(x.unlinkedMarks))} tone="warn" />
                        ) : (
                          "0"
                        ),
                    },
                  ]}
                />
              </Panel>
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

/* ---------- flagged posts ---------- */
function ForumTab({ courseId }: { courseId: string }) {
  const flags = useGet<unknown>(`${B}/courses/${courseId}/forum-flags`, [courseId]);
  const log = useGet<unknown>(`${B}/courses/${courseId}/moderation-log`, [courseId]);
  const refresh = () => {
    flags.reload();
    log.reload();
  };
  const act = useAction(refresh);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const queue = asArr<Rec>(flags.data, "rows", "posts", "flags");
  const entries = asArr<Rec>(log.data, "rows", "log", "actions");
  const words: Record<string, string> = {
    hide: "hid a post",
    unhide: "restored a post",
    lock: "locked a thread",
    unlock: "unlocked a thread",
  };
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Posts waiting" value={queue.length} tone={queue.length ? "warn" : "ok"} />
        <Figure
          label="Most flags on one post"
          value={Math.max(0, ...queue.map((q) => num(q.flags)))}
        />
        <Figure label="Actions taken" value={entries.length} />
      </FigureRow>
      <Panel
        title="Posts flagged by learners"
        note="Hiding needs a short reason; the author is told. Dismissing keeps the post visible and closes the flags."
      >
        <Loaded q={flags}>
          {() => (
            <ItemList
              rows={queue}
              empty="No flagged posts. Nothing needs your attention."
              tone={(r) => (num(r.flags) >= 3 ? "danger" : "warn")}
              title={(r) =>
                `${plural(num(r.flags, 1), "flag")} — ${pick(r, "body", "excerpt", "preview")}`.slice(
                  0,
                  160,
                )
              }
              status={() => "open"}
              meta={(r) => [
                { k: "First flagged", v: stampOf(r.firstFlaggedAt) },
                {
                  k: "Reasons",
                  v: asArr<unknown>(r.reasons)
                    .map((x) => str(x))
                    .join(", "),
                },
              ]}
              body={(r) => (
                <div className="space-y-2">
                  <p className="rounded bg-cream/60 p-2 text-ink/80">
                    {pick(r, "body", "excerpt", "preview")}
                  </p>
                  <Field
                    label="Reason (needed to hide)"
                    value={reasons[idOf(r) || str(r.postId)] ?? ""}
                    onChange={(v) => setReasons({ ...reasons, [idOf(r) || str(r.postId)]: v })}
                    max={300}
                  />
                </div>
              )}
              actions={(r) => {
                const id = str(r.postId) || idOf(r);
                const why = (reasons[idOf(r) || str(r.postId)] ?? "").trim();
                return (
                  <>
                    <Go
                      danger
                      disabled={why.length < 5}
                      onClick={() =>
                        void act.run(
                          `${B}/forum-posts/${id}/moderate`,
                          "POST",
                          { action: "hide", reason: why },
                          "Post hidden and the author told.",
                        )
                      }
                    >
                      Hide the post
                    </Go>
                    <Go
                      quiet
                      onClick={() =>
                        void act.run(
                          `${B}/forum-posts/${id}/dismiss-flags`,
                          "POST",
                          undefined,
                          "Flags dismissed.",
                        )
                      }
                    >
                      Dismiss flags
                    </Go>
                  </>
                );
              }}
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel title="Moderation log">
        <Loaded q={log}>
          {() => (
            <Timeline
              items={entries.slice(0, 30).map((e, i) => ({
                id: idOf(e) || String(i),
                at: str(e.createdAt),
                title: `A moderator ${words[str(e.action)] ?? str(e.action)}`,
                note: pick(e, "reason"),
                tone: str(e.action) === "hide" || str(e.action) === "lock" ? "warn" : "neutral",
              }))}
              empty="Nothing has been moderated on this course."
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- backups ---------- */
function BackupTab({ courseId }: { courseId: string }) {
  const list = useGet<unknown>(`${B}/courses/${courseId}/backups`, [courseId]);
  const make = useCall<Rec>();
  const check = useCall<Rec>();
  const del = useAction(list.reload);
  const [checked, setChecked] = useState<Record<string, boolean | string>>({});
  const [dlErr, setDlErr] = useState("");
  const rows = asArr<Rec>(list.data, "rows", "backups");
  const newest = rows[0];
  const age = newest ? daysUntil(newest.createdAt) : null;
  async function verify(id: string) {
    const out = await check.call(`${B}/backups/${id}/verify`);
    if (out)
      setChecked({
        ...checked,
        [id]:
          bool(out.ok) || bool(out.valid) || bool(out.intact) || str(out.status) === "ok"
            ? true
            : str(out.message, "The backup does not match its checksum."),
      });
  }
  return (
    <div className="space-y-4">
      <Explain title="What a backup holds">
        A backup is a copy of the course’s structure and content (modules, lessons, assignments,
        quizzes and their settings) that you can download and keep. It does not contain learners’
        work or marks.
      </Explain>
      {rows.length === 0 ? (
        <Banner tone="warn">This course has no backup yet.</Banner>
      ) : (
        age !== null &&
        age < -30 && (
          <Banner tone="warn">
            The newest backup is {Math.abs(age)} days old. Make a new one after big changes.
          </Banner>
        )
      )}
      <Panel title="Make a backup now">
        <Go
          busy={make.busy}
          onClick={async () => {
            const out = await make.call(`${B}/courses/${courseId}/backups`, "POST");
            if (out) list.reload();
          }}
        >
          Back up this course
        </Go>
        {make.err && (
          <p role="alert" className="text-sm text-red-700">
            {make.err}
          </p>
        )}
        {make.data && (
          <Banner tone="ok" title="Backup made">
            {num(make.data.modules) ? `${plural(num(make.data.modules), "module")}, ` : ""}
            {num(make.data.lessons) ? `${plural(num(make.data.lessons), "lesson")}, ` : ""}
            {bytes(num(make.data.sizeBytes))}.
          </Banner>
        )}
      </Panel>
      <Panel title="Saved backups">
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No backups yet."
              title={(r) => `Backup of ${stampOf(r.createdAt)}`}
              status={(r) =>
                checked[idOf(r)] === true
                  ? "valid"
                  : typeof checked[idOf(r)] === "string"
                    ? "failed"
                    : ""
              }
              meta={(r) => [
                { k: "Size", v: bytes(num(r.sizeBytes)) },
                { k: "Fingerprint", v: str(r.checksum).slice(0, 12) },
              ]}
              body={(r) =>
                typeof checked[idOf(r)] === "string" && (
                  <p role="alert" className="text-xs text-red-700">
                    {String(checked[idOf(r)])}
                  </p>
                )
              }
              actions={(r) => (
                <>
                  <Go quiet busy={check.busy} onClick={() => void verify(idOf(r))}>
                    Check it is intact
                  </Go>
                  <Go
                    quiet
                    onClick={() => {
                      setDlErr("");
                      downloadFrom(
                        `${B}/backups/${idOf(r)}/download`,
                        `course-backup-${stampOf(r.createdAt)}.json`,
                      ).catch((e: Error) => setDlErr(e.message));
                    }}
                  >
                    Download
                  </Go>
                  <TwoStep
                    danger
                    label="Delete"
                    sure="Yes, delete"
                    onYes={() =>
                      void del.run(
                        `${B}/backups/${idOf(r)}`,
                        "DELETE",
                        undefined,
                        "Backup deleted.",
                      )
                    }
                  />
                </>
              )}
            />
          )}
        </Loaded>
        {dlErr && (
          <p role="alert" className="text-sm text-red-700">
            {dlErr}
          </p>
        )}
        {check.err && (
          <p role="alert" className="text-sm text-red-700">
            {check.err}
          </p>
        )}
        <Notice msg={del.msg} err={del.err} />
      </Panel>
    </div>
  );
}

/* ---------- page ---------- */
export default function TrainerCourseCare() {
  const userName = useCurrentUserName();
  const { options, busy, err } = useTeachingCourses();
  const [courseId, setCourseId] = usePersisted("a59.care.course", "");
  const [tab, setTab] = usePersisted("a59.care.tab", "board");
  const chosen = options.some((o) => o.id === courseId) ? courseId : "";
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Course care"
        intro="Everything that keeps one course healthy: the team board, cover, learner feedback, outcome coverage, flagged posts and backups."
      />
      {err && <Banner tone="danger">{err}</Banner>}
      <div className="mt-4 max-w-md">
        <Pick
          label="Course"
          value={chosen}
          onChange={setCourseId}
          options={options}
          none={busy ? "Loading…" : "Choose a course…"}
        />
      </div>
      <div className="mt-4">
        {!chosen ? (
          <p className="text-sm text-ink/70">
            {options.length === 0 && !busy
              ? "No courses are assigned to you yet."
              : "Choose a course to begin."}
          </p>
        ) : (
          <PortalSection title={options.find((o) => o.id === chosen)?.label ?? "Course"}>
            <Tabs tabs={TABS} value={tab} onChange={setTab} label="Course care sections" />
            <TabPanel id={tab}>
              {tab === "board" && <BoardTab courseId={chosen} />}
              {tab === "cover" && <CoverTab courseId={chosen} />}
              {tab === "eval" && <EvalTab courseId={chosen} />}
              {tab === "cover2" && <CoverageTab courseId={chosen} />}
              {tab === "forum" && <ForumTab courseId={chosen} />}
              {tab === "backup" && <BackupTab courseId={chosen} />}
            </TabPanel>
          </PortalSection>
        )}
      </div>
    </PortalShell>
  );
}
