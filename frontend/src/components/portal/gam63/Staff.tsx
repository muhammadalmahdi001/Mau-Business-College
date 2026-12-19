// A63 GAM — setting up points, challenges and badges so they help learning instead of gaming it.
// Real routes (under /registry-gam41): GET|POST /config, POST /config/reset, GET /rules/defaults, GET|POST /rules/:courseId, POST /rules/:courseId/reset,
// GET /challenges/metrics, POST /challenges, GET /challenges/:id/results, GET|POST /milestones/revision, GET|POST /milestones/competency,
// GET /abuse/flags, POST /abuse/flags/:id/review, GET /analytics, GET /eligibility/check, GET /eligibility/course/:courseId, GET /comparison/:courseId, GET /leaderboard-privacy/count.
import { useState } from "react";
import { downloadFrom } from "../../../lib/api";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import {
  Banner,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  toLocalInput,
  type Rec,
} from "../ui57";
import { Go, ItemList, NoteBox } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, FactList, iso, useCourseList } from "../ui61";
import { NumBox, Section, Stat, Stats, useResult, whole } from "../ui62";
import { G } from "./gamRoutes";

const TRIGGERS: { id: string; label: string }[] = [
  { id: "lesson_complete", label: "Finishing a lesson" },
  { id: "quiz_pass", label: "Passing a quiz" },
  { id: "assignment_submit", label: "Handing in an assignment" },
  { id: "assignment_on_time", label: "Handing in on time" },
  { id: "forum_post", label: "A good forum post" },
  { id: "attendance_present", label: "Being present" },
  { id: "revision_session", label: "A revision session" },
  { id: "streak_day", label: "Each day of a streak" },
];
const METRICS = [
  { id: "lessons_completed", label: "Lessons finished" },
  { id: "assignments_submitted", label: "Assignments handed in" },
  { id: "forum_posts", label: "Forum posts" },
  { id: "points_earned", label: "Points earned" },
  { id: "revision_sessions", label: "Revision sessions" },
];

/* ---------- switches ---------- */

const FLAGS: { id: string; label: string; note: string }[] = [
  {
    id: "enabled",
    label: "Game features are on",
    note: "The master switch. Turning it off hides everything below.",
  },
  { id: "pointsEnabled", label: "Points", note: "Learners earn points for learning actions." },
  { id: "streaksEnabled", label: "Streaks", note: "Days in a row of learning." },
  { id: "challengesEnabled", label: "Challenges", note: "Time-limited goals for a course." },
  {
    id: "leaderboardsEnabled",
    label: "Leaderboards",
    note: "Opt-in rankings. Learners choose whether to appear.",
  },
  {
    id: "celebrationsEnabled",
    label: "Celebrations",
    note: "A short message when someone reaches a milestone.",
  },
];

export function ConfigPanel() {
  const courses = useCourseList();
  const [scope, setScope] = useState("global");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${G.config}?scope=${encodeURIComponent(scope)}`, [scope, n]);
  const act = useAction(() => setN((x) => x + 1));
  const o = rec(rec(q.data).config ?? q.data);
  return (
    <div className="space-y-4">
      <Banner>
        Game features are optional extras. Switch off what does not help your learners. A course can
        differ from the whole institution.
      </Banner>
      <Select
        label="Settings for"
        value={scope}
        onChange={setScope}
        options={[
          { id: "global", label: "The whole institution" },
          ...courses.options.map((c) => ({ id: `course:${c.id}`, label: c.label })),
        ]}
      />
      <Section title="Switches">
        <Loaded q={q}>
          {() => (
            <ul className="space-y-2">
              {FLAGS.map((f) => (
                <li key={f.id} className="border border-line bg-white p-3">
                  <Check
                    label={f.label}
                    checked={o[f.id] !== false}
                    onChange={(v) =>
                      void act.run(G.setConfig, "POST", { scope, [f.id]: v }, "Saved.")
                    }
                  />
                  <p className="pl-7 text-xs text-ink/60">{f.note}</p>
                </li>
              ))}
            </ul>
          )}
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
        {scope !== "global" && (
          <TwoStep
            label="Follow the whole-institution settings again"
            sure="Yes, reset this course"
            onYes={() =>
              void act.run(
                G.resetConfig,
                "POST",
                { scope },
                "This course follows the institution again.",
              )
            }
          />
        )}
      </Section>
    </div>
  );
}

/* ---------- how many points for what ---------- */

export function RulesPanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [n, setN] = useState(0);
  const defaults = useGet<unknown>(G.defaults);
  const mine = useGet<unknown>(courseId ? G.rules(courseId) : null, [courseId, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [trigger, setTrigger] = useState("lesson_complete");
  const [points, setPoints] = useState("");
  const [cap, setCap] = useState("");
  const [on, setOn] = useState(true);
  const d = rec(defaults.data);
  const defPoints = rec(d.points ?? d.defaultPoints);
  const defCap = rec(d.dailyCaps ?? d.dailyCap ?? d.caps);
  const rows = asArr<Rec>(rec(mine.data).rules ?? mine.data);
  const p = whole(points);
  const c = whole(cap);
  const problem = !courseId
    ? "Choose a course."
    : p === null || p < 0 || p > 50
      ? "Points are 0 to 50."
      : c === null || c < 0
        ? "The daily limit must be 0 or more."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        A daily limit stops anyone from farming points by repeating one easy action. Points above 50
        for a single action are not allowed.
      </Banner>
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Choose a course…"
      />
      {courseId && (
        <>
          <Section title="Points in this course">
            <Loaded q={mine}>
              {() => (
                <ItemList
                  rows={rows}
                  empty="This course uses the standard points."
                  title={(r) =>
                    TRIGGERS.find((t) => t.id === str(r.trigger))?.label ?? words(str(r.trigger))
                  }
                  status={(r) => (r.active === false ? "off" : "on")}
                  meta={(r) => [
                    { k: "Points", v: String(num(r.points)) },
                    { k: "At most a day", v: String(num(r.dailyCap)) },
                    {
                      k: "Standard",
                      v:
                        defPoints[str(r.trigger)] !== undefined
                          ? `${num(defPoints[str(r.trigger)])} points`
                          : "",
                    },
                  ]}
                  actions={(r) => (
                    <TwoStep
                      label="Back to standard"
                      sure="Yes, reset"
                      onYes={() =>
                        void act.run(
                          G.resetRule(courseId),
                          "POST",
                          { trigger: str(r.trigger) },
                          "Back to the standard.",
                        )
                      }
                    />
                  )}
                />
              )}
            </Loaded>
          </Section>
          <FormCard
            title="Change what an action is worth"
            submit="Save the rule"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={async () => {
              await act.run(
                G.setRule(courseId),
                "POST",
                { trigger, points: p, dailyCap: c, active: on },
                "Rule saved.",
              );
            }}
          >
            {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
            <Select label="Action" value={trigger} onChange={setTrigger} options={TRIGGERS} />
            <div className="flex flex-wrap gap-3">
              <NumBox
                label="Points each time"
                value={points}
                onChange={setPoints}
                min={0}
                max={50}
                hint={
                  defPoints[trigger] !== undefined
                    ? `Standard: ${num(defPoints[trigger])}`
                    : undefined
                }
              />
              <NumBox
                label="Most points a day for it"
                value={cap}
                onChange={setCap}
                min={0}
                hint={
                  defCap[trigger] !== undefined ? `Standard: ${num(defCap[trigger])}` : undefined
                }
              />
            </div>
            <Check label="This action earns points" checked={on} onChange={setOn} />
          </FormCard>
        </>
      )}
      <Section
        title="Standard points everywhere"
        note="Used by every course that has no rule of its own."
      >
        <Loaded q={defaults}>
          {() => (
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {TRIGGERS.map((t) => (
                <li
                  key={t.id}
                  className="flex justify-between border border-line bg-white px-2 py-1"
                >
                  <span>{t.label}</span>
                  <span className="tabular-nums">
                    {defPoints[t.id] !== undefined ? num(defPoints[t.id]) : "—"} pts
                    {defCap[t.id] !== undefined ? `, up to ${num(defCap[t.id])} a day` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- challenges ---------- */

export function ChallengesPanel() {
  const courses = useCourseList();
  const metrics = useGet<unknown>(G.challengeMetrics);
  const [courseId, setCourseId] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [metric, setMetric] = useState("lessons_completed");
  const [target, setTarget] = useState("");
  const [reward, setReward] = useState("20");
  const [starts, setStarts] = useState(toLocalInput(new Date()));
  const [ends, setEnds] = useState(toLocalInput(new Date(Date.now() + 14 * 86_400_000)));
  const act = useAction();
  const [view, setView] = useState("");
  const results = useGet<unknown>(view ? G.results(view) : null, [view]);
  const t = whole(target);
  const r = whole(reward);
  const problem =
    title.trim().length < 3
      ? "Name the challenge."
      : desc.trim().length < 10
        ? "Describe it in at least 10 letters."
        : t === null || t < 1
          ? "The target is 1 or more."
          : r === null || r < 0 || r > 500
            ? "The reward is 0 to 500 points."
            : !starts || !ends
              ? "Pick both dates."
              : new Date(ends).getTime() <= new Date(starts).getTime()
                ? "The end must be after the start."
                : "";
  const res = rec(results.data);
  const board = asArr<Rec>(res.participants ?? res.results ?? res.rows);
  const known = asArr<unknown>(rec(metrics.data).metrics ?? metrics.data).map((m) =>
    typeof m === "string" ? m : str(rec(m).id),
  );
  return (
    <div className="space-y-4">
      <FormCard
        title="Start a challenge"
        note="A short goal learners can join together, such as finishing 5 lessons in two weeks."
        submit="Start it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Rec = {
            title: title.trim(),
            description: desc.trim(),
            metric,
            target: t,
            rewardPoints: r,
            startsAt: iso(starts),
            endsAt: iso(ends),
          };
          if (courseId) body.courseId = courseId;
          if (await act.run(G.makeChallenge, "POST", body, "Challenge started.")) {
            setTitle("");
            setDesc("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Start is off because: {problem}</p>}
        <Choose1
          label="For which course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="Everyone"
        />
        <Field label="Name" value={title} onChange={setTitle} max={100} required />
        <Field
          label="What to do"
          value={desc}
          onChange={setDesc}
          area
          rows={3}
          max={500}
          required
        />
        <Select
          label="What is counted"
          value={metric}
          onChange={setMetric}
          options={METRICS.filter((m) => !known.length || known.includes(m.id))}
        />
        <div className="flex flex-wrap gap-3">
          <NumBox label="Target" value={target} onChange={setTarget} min={1} />
          <NumBox
            label="Reward"
            value={reward}
            onChange={setReward}
            min={0}
            max={500}
            suffix="points"
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="block text-sm font-medium">
            Starts
            <input
              type="datetime-local"
              className="input mt-1 block"
              value={starts}
              onChange={(e) => setStarts(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Ends
            <input
              type="datetime-local"
              className="input mt-1 block"
              value={ends}
              min={starts}
              onChange={(e) => setEnds(e.target.value)}
            />
          </label>
        </div>
      </FormCard>
      <Section
        title="See how a challenge went"
        note="Participation and completion for one challenge."
      >
        <Field
          label="Challenge number"
          value={view}
          onChange={setView}
          max={40}
          hint="Shown on the challenge when it was created."
        />
        {view.trim() && (
          <Loaded q={results}>
            {() => (
              <div className="space-y-2">
                <Stats>
                  <Stat label="Joined" value={num(res.joined ?? board.length)} />
                  <Stat label="Completed" value={num(res.completed)} />
                  <Stat
                    label="Completion"
                    value={
                      res.completionPct !== undefined
                        ? `${Math.round(num(res.completionPct))}%`
                        : "—"
                    }
                  />
                </Stats>
                {board.length > 0 && (
                  <AutoTable rows={board} caption="Challenge participants" max={15} />
                )}
                <FactList
                  data={res}
                  skip={["participants", "results", "rows", "joined", "completed", "completionPct"]}
                />
              </div>
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

/* ---------- milestones ---------- */

function MilestoneKind({ kind }: { kind: "revision" | "competency" }) {
  const courses = useCourseList();
  const path = kind === "revision" ? G.revision : G.competency;
  const save = kind === "revision" ? G.setRevision : G.setCompetency;
  const [n, setN] = useState(0);
  const q = useGet<unknown>(path, [n]);
  const [courseId, setCourseId] = useState("");
  const [title, setTitle] = useState("");
  const [threshold, setThreshold] = useState("");
  const [reward, setReward] = useState("25");
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).milestones ?? q.data);
  const t = whole(threshold);
  const r = whole(reward);
  const problem =
    title.trim().length < 3
      ? "Name the milestone."
      : t === null || t < 1
        ? "Enter a number to reach, 1 or more."
        : r === null || r < 0 || r > 500
          ? "The reward is 0 to 500 points."
          : "";
  const unit = kind === "revision" ? "revision sessions" : "competencies achieved";
  return (
    <div className="space-y-4">
      <Section
        title={kind === "revision" ? "Revision milestones" : "Competency milestones"}
        note={
          kind === "revision"
            ? "Rewards steady revision, not last-minute cramming."
            : "Rewards real progress towards competence, not speed."
        }
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No milestones set."
              title={(r2) => str(r2.title)}
              meta={(r2) => [
                { k: "Reached at", v: `${num(r2.threshold)} ${unit}` },
                { k: "Reward", v: `${num(r2.rewardPoints)} points` },
                { k: "Course", v: str(r2.courseTitle ?? r2.courseId) || "All courses" },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Add a milestone"
        submit="Add it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Rec = { title: title.trim(), threshold: t, rewardPoints: r };
          if (courseId) body.courseId = courseId;
          if (await act.run(save, "POST", body, "Milestone added.")) setTitle("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Add is off because: {problem}</p>}
        <Choose1
          label="For which course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="All courses"
        />
        <Field label="Name" value={title} onChange={setTitle} max={100} required />
        <div className="flex flex-wrap gap-3">
          <NumBox
            label="Reached after"
            value={threshold}
            onChange={setThreshold}
            min={1}
            suffix={unit}
          />
          <NumBox
            label="Reward"
            value={reward}
            onChange={setReward}
            min={0}
            max={500}
            suffix="points"
          />
        </div>
      </FormCard>
    </div>
  );
}

export function MilestonesPanel() {
  const [kind, setKind] = useState<string>("revision");
  return (
    <div className="space-y-4">
      <Segmented
        name="Kind"
        value={kind}
        onChange={setKind}
        options={[
          { id: "revision", label: "Revision" },
          { id: "competency", label: "Competency" },
        ]}
      />
      <MilestoneKind key={kind} kind={kind === "competency" ? "competency" : "revision"} />
    </div>
  );
}

/* ---------- cheating the game ---------- */

export function FlagsPanel() {
  const [open, setOpen] = useState("true");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${G.flags}?open=${open}`, [open, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).flags ?? q.data);
  return (
    <Section
      title="Points that look wrong"
      note="The system flags odd patterns such as hundreds of points in a minute. A person decides."
    >
      <Segmented
        name="Show"
        value={open}
        onChange={setOpen}
        options={[
          { id: "true", label: "Waiting" },
          { id: "false", label: "Everything" },
        ]}
      />
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Nothing looks wrong."
            title={(r) => str(r.studentName ?? r.userName ?? r.userId) || "A learner"}
            status={(r) => str(r.status)}
            tone={(r) => (str(r.status) === "open" ? "warn" : undefined)}
            meta={(r) => [
              { k: "Why flagged", v: words(str(r.reason ?? r.kind)) },
              { k: "Points involved", v: r.points !== undefined ? String(num(r.points)) : "" },
              { k: "When", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
            ]}
            actions={(r) =>
              str(r.status) === "open" || r.open === true ? (
                <>
                  <Go
                    quiet
                    onClick={() =>
                      void act.run(
                        G.reviewFlag(str(r.id)),
                        "POST",
                        { action: "clear" },
                        "Cleared: the points stay.",
                      )
                    }
                  >
                    It is fine, keep the points
                  </Go>
                  <NoteBox
                    labelText="Take the points back"
                    submit="Take them back"
                    onSubmit={async () => {
                      await act.run(
                        G.reviewFlag(str(r.id)),
                        "POST",
                        { action: "reverse" },
                        "Points taken back.",
                      );
                    }}
                    danger
                  />
                </>
              ) : null
            }
          />
        )}
      </Loaded>
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </Section>
  );
}

/* ---------- is the game helping? ---------- */

export function AnalyticsPanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [cmp, setCmp] = useState("");
  const [err, setErr] = useState("");
  const opted = useGet<unknown>(G.optIns);
  const compare = useGet<unknown>(cmp ? G.compare(cmp) : null, [cmp]);
  const [studentId, setStudentId] = useState("");
  const [badgeId, setBadgeId] = useState("");
  const check = useResult<unknown>();
  const rows = asArr<Rec>(rec(compare.data).groups ?? rec(compare.data).rows ?? compare.data);
  const c = rec(compare.data);
  return (
    <div className="space-y-4">
      <Banner>
        The aim is learning. These numbers show whether people who use the game features learn more,
        or just play more.
      </Banner>
      <Section
        title="Download the numbers"
        action={
          <Go
            quiet
            onClick={() =>
              void downloadFrom(
                `${G.analytics}?format=csv${courseId ? `&courseId=${courseId}` : ""}`,
                "gamification-analytics.csv",
              ).catch((e) => setErr((e as Error).message))
            }
          >
            Download
          </Go>
        }
      >
        <Choose1
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="All courses"
        />
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
      </Section>
      <Section title="How many chose to appear on leaderboards">
        <Loaded q={opted}>
          {(d) => (
            <Stats>
              <Stat label="Opted in" value={num(rec(d).optedIn ?? rec(d).count ?? d)} />
              <Stat label="Smallest group shown" value={num(rec(d).minCohort) || "5"} />
            </Stats>
          )}
        </Loaded>
      </Section>
      <Section
        title="Do game users learn more?"
        note="Compares learners who engage with game features against those who do not, in one course."
      >
        <Choose1
          label="Course"
          value={cmp}
          onChange={setCmp}
          options={courses.options}
          none="Choose a course…"
        />
        {cmp && (
          <Loaded q={compare}>
            {() => (
              <div className="space-y-2">
                {rows.length ? (
                  <AutoTable rows={rows} caption="Comparison" max={8} />
                ) : (
                  <FactList data={c} />
                )}
                {str(c.note) && <p className="text-sm">{str(c.note)}</p>}
              </div>
            )}
          </Loaded>
        )}
      </Section>
      <Section
        title="Is a badge deserved?"
        note="Check whether a learner meets the rules for a badge before awarding it by hand."
      >
        <div className="flex flex-wrap gap-3">
          <Field label="Learner number" value={studentId} onChange={setStudentId} max={40} />
          <Field label="Badge number" value={badgeId} onChange={setBadgeId} max={40} />
        </div>
        <Go
          busy={check.busy}
          disabled={!studentId.trim() || !badgeId.trim()}
          onClick={() =>
            void check.run(
              `${G.eligibilityCheck}?studentId=${encodeURIComponent(studentId.trim())}&badgeId=${encodeURIComponent(badgeId.trim())}`,
            )
          }
        >
          Check
        </Go>
        {check.err && (
          <p role="alert" className="text-sm text-red-700">
            {check.err}
          </p>
        )}
        {check.data !== null && (
          <Banner
            tone={
              rec(check.data).eligible === false || rec(check.data).ok === false ? "warn" : "ok"
            }
          >
            {rec(check.data).eligible === false || rec(check.data).ok === false
              ? "Not yet: " + str(rec(check.data).reason ?? rec(check.data).message)
              : "The learner qualifies."}
          </Banner>
        )}
      </Section>
    </div>
  );
}

export function EligibleNow() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const q = useGet<unknown>(courseId ? G.eligibleNow(courseId) : null, [courseId]);
  const rows = asArr<Rec>(rec(q.data).eligible ?? rec(q.data).students ?? q.data);
  return (
    <Section
      title="Who qualifies for a badge right now"
      note="Learners in a course who meet the rules for a badge they do not have yet."
    >
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Choose a course…"
      />
      {courseId && (
        <Loaded q={q}>
          {() =>
            rows.length ? (
              <AutoTable rows={rows} caption="Eligible now" max={20} />
            ) : (
              <p className="text-sm text-ink/60">Nobody qualifies for a new badge right now.</p>
            )
          }
        </Loaded>
      )}
    </Section>
  );
}
