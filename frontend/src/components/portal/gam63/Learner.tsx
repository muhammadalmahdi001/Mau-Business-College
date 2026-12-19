// A63 GAM — a learner's side of the game: who is ahead if I choose to be seen, my goals, my badges, and how much of it I want.
// Real routes (under /registry-gam41): GET /leaderboard/:courseId, GET|POST /leaderboard-privacy, GET /personal/:courseId, GET /goals/metrics, GET|POST /goals, POST /goals/:id/drop,
// GET /eligibility/mine, GET /celebrations/history, GET /notifications, GET|POST /accessibility.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter, TwoStep } from "../ui56";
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
import { ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, FactList, iso, useCourseList } from "../ui61";
import { NumBox, Section, Stat, Stats, whole } from "../ui62";
import { G } from "./gamRoutes";

/* ---------- seeing others, only if I choose ---------- */

export function PrivacyBlock() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(G.privacy, [n]);
  const [opt, setOpt] = useState(false);
  const [alias, setAlias] = useState("");
  const [pts, setPts] = useState(false);
  const act = useAction(() => setN((x) => x + 1));
  useEffect(() => {
    if (q.data) {
      const o = rec(q.data);
      setOpt(o.optedIn === true);
      setAlias(str(o.alias));
      setPts(o.showPoints === true);
    }
  }, [q.data]);
  const problem =
    alias.trim() && !/^[A-Za-z0-9 _-]{3,20}$/.test(alias.trim())
      ? "A nickname is 3 to 20 letters, numbers, spaces, dashes or underscores."
      : "";
  return (
    <FormCard
      title="Do I want to appear on a leaderboard?"
      note="Leaderboards are off for you until you say yes. Others only ever see your nickname, never your real name."
      submit="Save my choice"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        await act.run(
          G.setPrivacy,
          "POST",
          { optedIn: opt, alias: alias.trim(), showPoints: pts },
          "Saved.",
        );
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Check label="Yes, show me on leaderboards" checked={opt} onChange={setOpt} />
      {opt && (
        <>
          <Field
            label="My nickname"
            value={alias}
            onChange={setAlias}
            max={20}
            hint="Something that does not give away who you are."
          />
          <Check label="Also show my points" checked={pts} onChange={setPts} />
        </>
      )}
    </FormCard>
  );
}

export function BoardPanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [period, setPeriod] = useState("week");
  const q = useGet<unknown>(courseId ? `${G.board(courseId)}?period=${period}` : null, [
    courseId,
    period,
  ]);
  const o = rec(q.data);
  const rows = asArr<Rec>(o.entries ?? o.rows ?? o.board);
  return (
    <div className="space-y-4">
      <Banner>
        Only learners who chose to appear are listed, and only when at least five have. Your place
        is never shown to anyone else.
      </Banner>
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Choose a course…"
      />
      <Segmented
        name="Period"
        value={period}
        onChange={setPeriod}
        options={[
          { id: "week", label: "This week" },
          { id: "month", label: "This month" },
          { id: "all", label: "All time" },
        ]}
      />
      {courseId && (
        <Section title="The board">
          <Loaded q={q}>
            {() =>
              o.hidden === true || o.available === false ? (
                <Banner>
                  The board is hidden. Not enough learners have chosen to appear, or you have turned
                  boards off.
                </Banner>
              ) : (
                <div className="space-y-2">
                  {o.myRank !== undefined && o.myRank !== null && (
                    <Stats>
                      <Stat label="My place" value={`#${num(o.myRank)}`} />
                      <Stat label="Learners shown" value={num(o.total ?? rows.length)} />
                    </Stats>
                  )}
                  {rows.length ? (
                    <AutoTable rows={rows} caption="Leaderboard" max={20} />
                  ) : (
                    <p className="text-sm text-ink/60">Nobody is on the board yet.</p>
                  )}
                </div>
              )
            }
          </Loaded>
        </Section>
      )}
      <PrivacyBlock />
    </div>
  );
}

/* ---------- a gentler view ---------- */

export function PersonalPanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const q = useGet<unknown>(courseId ? G.personal(courseId) : null, [courseId]);
  const o = rec(q.data);
  return (
    <div className="space-y-4">
      <Banner>
        This view compares you only with yourself: how far you have come and what is next. No one
        else appears.
      </Banner>
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Choose a course…"
      />
      {courseId && (
        <Section title="My progress">
          <Loaded q={q}>
            {() => (
              <div className="space-y-3">
                <Stats>
                  <Stat label="This week" value={num(o.thisWeek ?? o.points)} />
                  <Stat label="Last week" value={num(o.lastWeek)} />
                  <Stat label="Best week" value={num(o.bestWeek)} />
                </Stats>
                {o.progressPct !== undefined && (
                  <Meter
                    value={Math.round(num(o.progressPct))}
                    label={`Course progress ${Math.round(num(o.progressPct))}%`}
                  />
                )}
                <FactList
                  data={o}
                  skip={["thisWeek", "points", "lastWeek", "bestWeek", "progressPct"]}
                />
              </div>
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

/* ---------- goals I set for myself ---------- */

const GOAL_METRICS = [
  { id: "points", label: "Points" },
  { id: "lessons", label: "Lessons finished" },
  { id: "streak_days", label: "Days in a row" },
  { id: "assignments", label: "Assignments handed in" },
];

export function GoalsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(G.goals, [n]);
  const metrics = useGet<unknown>(G.goalMetrics);
  const act = useAction(() => setN((x) => x + 1));
  const [title, setTitle] = useState("");
  const [metric, setMetric] = useState("lessons");
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState("");
  const rows = asArr<Rec>(rec(q.data).goals ?? q.data);
  const t = whole(target);
  const problem =
    title.trim().length < 3
      ? "Name your goal."
      : t === null || t < 1
        ? "The target is 1 or more."
        : deadline && new Date(deadline).getTime() < Date.now()
          ? "The date must be in the future."
          : "";
  const known = asArr<unknown>(rec(metrics.data).metrics ?? metrics.data).map((m) =>
    typeof m === "string" ? m : str(rec(m).id),
  );
  return (
    <div className="space-y-4">
      <Section title="My goals">
        <Loaded q={q}>
          {() => (
            <ul className="space-y-2">
              {rows.length === 0 && (
                <li className="text-sm text-ink/60">You have no goals yet. Set one below.</li>
              )}
              {rows.map((g) => {
                const pct = num(g.target)
                  ? Math.min(100, Math.round((num(g.progress) / num(g.target)) * 100))
                  : 0;
                return (
                  <li key={str(g.id)} className="space-y-1 border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-medium">{str(g.title)}</p>
                      <span className="text-xs uppercase text-ink/60">{words(str(g.status))}</span>
                    </div>
                    <Meter
                      value={pct}
                      label={`${str(g.title)}: ${num(g.progress)} of ${num(g.target)}`}
                      tone={pct >= 100 ? "ok" : "warn"}
                    />
                    <p className="text-xs text-ink/60">
                      {words(str(g.metric))}
                      {g.deadline ? `, by ${when(str(g.deadline))}` : ""}
                    </p>
                    {str(g.status) === "active" && (
                      <TwoStep
                        label="Drop this goal"
                        sure="Yes, drop it"
                        onYes={() =>
                          void act.run(G.dropGoal(str(g.id)), "POST", undefined, "Goal dropped.")
                        }
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
      <FormCard
        title="Set a goal"
        note="A goal that is yours and that you can reach is worth more than any rank."
        submit="Set the goal"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Rec = { title: title.trim(), metric, target: t };
          if (deadline) body.deadline = iso(deadline);
          if (await act.run(G.makeGoal, "POST", body, "Goal set.")) {
            setTitle("");
            setTarget("");
            setDeadline("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Field
          label="My goal"
          value={title}
          onChange={setTitle}
          max={100}
          required
          placeholder="Finish unit 3 before the exam"
        />
        <Select
          label="Measured by"
          value={metric}
          onChange={setMetric}
          options={GOAL_METRICS.filter((m) => !known.length || known.includes(m.id))}
        />
        <NumBox label="Target" value={target} onChange={setTarget} min={1} />
        <label className="block text-sm font-medium">
          By when (optional)
          <input
            type="datetime-local"
            className="input mt-1 block"
            min={toLocalInput(new Date())}
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </label>
      </FormCard>
    </div>
  );
}

/* ---------- badges and good news ---------- */

export function BadgesPanel() {
  const elig = useGet<unknown>(G.eligibilityMine);
  const hist = useGet<unknown>(G.celebrationsHistory);
  const notes = useGet<unknown>(G.notifications);
  const e = rec(elig.data);
  const close = asArr<Rec>(e.close ?? e.almost ?? e.badges);
  const past = asArr<Rec>(rec(hist.data).celebrations ?? hist.data);
  const recent = asArr<Rec>(rec(notes.data).notifications ?? notes.data);
  return (
    <div className="space-y-4">
      <Section title="Badges I could earn" note="What each badge needs, and how close you are.">
        <Loaded q={elig}>
          {() =>
            close.length ? (
              <ul className="space-y-2">
                {close.map((b, i) => {
                  const pct = num(b.progressPct ?? b.pct);
                  return (
                    <li
                      key={str(b.id ?? b.badgeId) || i}
                      className="space-y-1 border border-line bg-white p-3 text-sm"
                    >
                      <p className="font-medium">{str(b.title ?? b.name)}</p>
                      <p className="text-ink/70">{str(b.requirement ?? b.description)}</p>
                      {pct > 0 && (
                        <Meter value={pct} label={`${str(b.title ?? b.name)}: ${pct}%`} />
                      )}
                      {!!b.missing && (
                        <p className="text-xs text-ink/60">
                          Still needed: {asArr<string>(b.missing).join(", ") || str(b.missing)}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <FactList data={e} />
            )
          }
        </Loaded>
      </Section>
      <Section title="Things I have celebrated">
        <Loaded q={hist}>
          {() => (
            <ItemList
              rows={past}
              empty="No celebrations yet."
              title={(r) => str(r.title ?? r.message)}
              meta={(r) => [
                { k: "When", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
                { k: "Points", v: r.points ? String(num(r.points)) : "" },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <Section title="Recent messages about my progress">
        <Loaded q={notes}>
          {() => (
            <ItemList
              rows={recent}
              empty="No messages."
              title={(r) => str(r.title ?? r.message)}
              meta={(r) => [{ k: "When", v: str(r.createdAt) ? when(str(r.createdAt)) : "" }]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- how much of it I want ---------- */

const PREFS: { id: string; label: string; note: string }[] = [
  {
    id: "hideAll",
    label: "Hide all game features",
    note: "No points, streaks, boards or celebrations anywhere.",
  },
  { id: "reduceMotion", label: "No animations", note: "Celebrations appear as plain text." },
  {
    id: "muteCelebrations",
    label: "No celebration messages",
    note: "You still earn points; you are just not told.",
  },
  { id: "hideLeaderboards", label: "Hide leaderboards", note: "You will not see rankings." },
  {
    id: "cooperativeOnly",
    label: "Only show my own progress",
    note: "No comparison with other learners at all.",
  },
];

export function AccessPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(G.access, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const o = rec(rec(q.data).preferences ?? rec(q.data).prefs ?? q.data);
  return (
    <Section
      title="How much of the game do I want?"
      note="Learning should never feel like a competition if you do not want it to. Change this whenever you like."
    >
      <Loaded q={q}>
        {() => (
          <ul className="space-y-2">
            {PREFS.map((p) => (
              <li key={p.id} className="border border-line bg-white p-3">
                <Check
                  label={p.label}
                  checked={o[p.id] === true}
                  onChange={(v) => void act.run(G.setAccess, "POST", { [p.id]: v }, "Saved.")}
                />
                <p className="pl-7 text-xs text-ink/60">{p.note}</p>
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
    </Section>
  );
}
