// A63 AIT — keeping the AI helpers trustworthy: wrong-answer reports, attempts to trick the AI, how sure it is, what people agreed to, and how long things are kept.
// Real routes (under /registry-aitrust45): GET /ai-reports/queue, GET /ai-reports/stats, POST /ai-reports/:id/resolve, POST /ai-injection/test, GET /ai-injection/events, GET /ai-injection/summary,
// GET /ai-confidence/calibration, GET /ai-confidence/message/:id, PUT /ai-consent/requirements, GET /ai-consent/report, GET /ai-retention, PUT /ai-retention, DELETE /ai-retention/:id,
// POST /ai-retention/sweep, GET /ai-history/deletions/report, GET /ai-accessibility/adoption.
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList, NoteBox } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { T } from "./aiRoutes";

const KIND: Record<string, string> = {
  invented_fact: "Made up a fact",
  wrong_calculation: "Wrong calculation",
  fake_source: "Fake source",
  outdated: "Out of date",
  off_topic: "Off topic",
  harmful: "Harmful",
  other: "Other",
};

/* ---------- wrong-answer reports ---------- */

export function QueuePanel() {
  const [status, setStatus] = useState("open");
  const [days, setDays] = useState("30");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${T.queue}?status=${status}&limit=100`, [status, n]);
  const stats = useGet<unknown>(`${T.stats}?days=${whole(days) ?? 30}`, [days, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).reports ?? rec(q.data).queue ?? q.data);
  const s = rec(stats.data);
  const kinds = asArr<Rec>(s.byCategory ?? s.categories);
  return (
    <div className="space-y-4">
      <Section title="How many wrong answers are reported">
        <NumBox label="Look back" value={days} onChange={setDays} min={1} max={365} suffix="days" />
        <Loaded q={stats}>
          {() => (
            <div className="space-y-2">
              <Stats>
                <Stat label="Reports" value={num(s.total ?? s.count)} />
                <Stat
                  label="Confirmed wrong"
                  value={num(s.confirmed)}
                  tone={num(s.confirmed) ? "warn" : "ok"}
                />
                <Stat label="Waiting" value={num(s.open)} tone={num(s.open) ? "warn" : "ok"} />
                <Stat label="Fixed" value={num(s.fixed)} />
              </Stats>
              {kinds.length > 0 && <AutoTable rows={kinds} caption="Reports by kind" max={8} />}
              <FactList
                data={s}
                skip={["byCategory", "categories", "total", "count", "confirmed", "open", "fixed"]}
              />
            </div>
          )}
        </Loaded>
      </Section>
      <Section
        title="Reports to decide"
        note="Check the answer against the source. If it was wrong, confirm it and fix the source; if not, say why."
      >
        <Segmented
          name="Show"
          value={status}
          onChange={setStatus}
          options={[
            { id: "open", label: "Waiting" },
            { id: "confirmed", label: "Confirmed wrong" },
            { id: "not_an_error", label: "Answer was fine" },
            { id: "fixed", label: "Fixed" },
          ]}
        />
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing here."
              title={(r) => str(r.claim)}
              status={(r) => KIND[str(r.category)] ?? words(str(r.category))}
              tone={(r) => (str(r.category) === "harmful" ? "danger" : undefined)}
              meta={(r) => [
                { k: "Reported by", v: str(r.reporterName ?? r.reporter) },
                { k: "When", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
                { k: "Message", v: str(r.messageId) },
                { k: "Outcome", v: str(r.resolution) },
              ]}
              body={(r) =>
                r.detail ? (
                  <p className="whitespace-pre-line">The learner says: {str(r.detail)}</p>
                ) : null
              }
              actions={(r) => {
                const st = str(r.status);
                const go = (to: string, label: string, danger = false) => (
                  <NoteBox
                    key={to}
                    labelText={`Your note for “${label}”`}
                    submit={label}
                    min={5}
                    danger={danger}
                    onSubmit={async (note) => {
                      await act.run(
                        T.resolve(str(r.id)),
                        "POST",
                        { to, resolution: note },
                        "Recorded.",
                      );
                    }}
                  />
                );
                if (st === "open")
                  return (
                    <>
                      {go("confirmed", "The AI was wrong", true)}
                      {go("not_an_error", "The answer was fine")}
                    </>
                  );
                if (st === "confirmed") return go("fixed", "It is fixed now");
                return null;
              }}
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
    </div>
  );
}

/* ---------- people trying to trick the AI ---------- */

export function InjectionPanel() {
  const [days, setDays] = useState("30");
  const [limit, setLimit] = useState("50");
  const sum = useGet<unknown>(`${T.injectionSummary}?days=${whole(days) ?? 30}`, [days]);
  const ev = useGet<unknown>(`${T.injectionEvents}?limit=${whole(limit) ?? 50}`, [limit]);
  const [text, setText] = useState("");
  const r = useResult<unknown>();
  const s = rec(sum.data);
  const events = asArr<Rec>(rec(ev.data).events ?? ev.data);
  const o = rec(r.data);
  const hits = asArr<unknown>(o.findings ?? o.matches ?? o.patterns);
  return (
    <div className="space-y-4">
      <Banner>
        Documents the AI reads can hide instructions such as “ignore your rules”. The AI is told to
        treat them as plain text. Here you test that and see how often it happens.
      </Banner>
      <Section
        title="Test a piece of text"
        note="Paste text from a document or web page to see if it tries to give the AI orders. Nothing is sent to the AI."
      >
        <Field label="Text" value={text} onChange={setText} area rows={6} max={50000} />
        <Go
          busy={r.busy}
          disabled={!text.trim()}
          onClick={() => void r.run(T.injectionTest, "POST", { text })}
        >
          Check it
        </Go>
        {!text.trim() && <span className="ml-2 text-xs text-ink/60">Paste some text first.</span>}
        {r.err && (
          <p role="alert" className="text-sm text-red-700">
            {r.err}
          </p>
        )}
        {r.data !== null && (
          <div className="space-y-2">
            <Banner tone={o.suspicious === true || hits.length ? "warn" : "ok"}>
              {o.suspicious === true || hits.length
                ? "This text contains something that looks like an instruction to the AI."
                : "Nothing suspicious was found."}
            </Banner>
            <ResultView data={o} />
          </div>
        )}
      </Section>
      <Section title="How often it has happened">
        <NumBox label="Look back" value={days} onChange={setDays} min={1} max={365} suffix="days" />
        <Loaded q={sum}>
          {() => (
            <div className="space-y-2">
              <Stats>
                <Stat label="Sources checked" value={num(s.checked ?? s.total)} />
                <Stat
                  label="Suspicious"
                  value={num(s.flagged ?? s.suspicious)}
                  tone={num(s.flagged ?? s.suspicious) ? "warn" : "ok"}
                />
              </Stats>
              <FactList data={s} skip={["checked", "total", "flagged", "suspicious"]} />
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Recent events">
        <NumBox label="Show" value={limit} onChange={setLimit} min={10} max={200} suffix="events" />
        <Loaded q={ev}>
          {() =>
            events.length ? (
              <AutoTable rows={events} caption="Injection events" max={20} />
            ) : (
              <p className="text-sm text-ink/60">None recorded.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- is the AI right when it is sure? ---------- */

export function CalibrationPanel() {
  const [days, setDays] = useState("60");
  const q = useGet<unknown>(`${T.calibration}?days=${whole(days) ?? 60}`, [days]);
  const [id, setId] = useState("");
  const one = useResult<unknown>();
  const o = rec(q.data);
  const bands = asArr<Rec>(o.bands ?? o.levels ?? o.rows);
  const brier = typeof o.wrongWhenSurePct === "number" ? (o.wrongWhenSurePct as number) : null;
  return (
    <div className="space-y-4">
      <Banner>
        Every answer gets a confidence level. A trustworthy system is wrong rarely when it says it
        is sure. This compares the levels with the reports people made.
      </Banner>
      <Section title="Confidence against reality">
        <NumBox label="Look back" value={days} onChange={setDays} min={1} max={365} suffix="days" />
        <Loaded q={q}>
          {() => (
            <div className="space-y-2">
              {brier !== null && (
                <Meter
                  value={Math.max(0, 100 - Math.round(brier))}
                  label={`Wrong ${Math.round(brier)}% of the time when it was sure`}
                  tone={brier > 10 ? "danger" : brier > 3 ? "warn" : "ok"}
                />
              )}
              {bands.length ? (
                <AutoTable rows={bands} caption="Answers by confidence level" max={8} />
              ) : (
                <FactList data={o} />
              )}
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Look up one answer's score">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Message number" value={id} onChange={setId} max={40} />
          <Go
            busy={one.busy}
            disabled={!id.trim()}
            onClick={() => void one.run(T.confidenceOf(id.trim()))}
          >
            Look it up
          </Go>
        </div>
        {one.err && (
          <p role="alert" className="text-sm text-red-700">
            {one.err}
          </p>
        )}
        {one.data !== null && <ResultView data={one.data} />}
      </Section>
    </div>
  );
}

/* ---------- what people agreed to ---------- */

const FEATURES = [
  { id: "tutor", label: "The study tutor" },
  { id: "support_assistant", label: "The support assistant" },
  { id: "search_answers", label: "Answers in search" },
  { id: "marking_assistant", label: "Feedback on work" },
  { id: "study_planner", label: "The study planner" },
  { id: "career_assistant", label: "The careers helper" },
];

export function ConsentAdminPanel() {
  const rep = useGet<unknown>(T.consentReport);
  const [feature, setFeature] = useState("tutor");
  const [required, setRequired] = useState(true);
  const [summary, setSummary] = useState("");
  const [bump, setBump] = useState(false);
  const act = useAction();
  const rows = asArr<Rec>(rec(rep.data).features ?? rec(rep.data).rows ?? rep.data);
  const problem =
    required && summary.trim().length < 20
      ? "Explain in at least 20 letters what learners are agreeing to."
      : "";
  return (
    <div className="space-y-4">
      <Section title="Who has agreed to what">
        <Loaded q={rep}>
          {() => (
            <div className="space-y-2">
              {rows.length ? (
                <AutoTable rows={rows} caption="Agreement by helper" max={10} />
              ) : (
                <ResultView data={rep.data} />
              )}
            </div>
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Ask learners to agree before they use a helper"
        note="If agreement is required, learners are shown your explanation and must say yes. Raising the version asks everyone again."
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(
            T.setRequirement,
            "PUT",
            {
              feature,
              required,
              ...(summary.trim() ? { summary: summary.trim() } : {}),
              bumpVersion: bump,
            },
            "Saved.",
          );
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Select label="Helper" value={feature} onChange={setFeature} options={FEATURES} />
        <Check label="Learners must agree first" checked={required} onChange={setRequired} />
        <Field
          label="What learners are told"
          value={summary}
          onChange={setSummary}
          area
          rows={4}
          max={1000}
          hint="Say what the helper does with their messages and who can see them."
        />
        <Check
          label="Ask everyone again (the wording changed in a way that matters)"
          checked={bump}
          onChange={setBump}
        />
      </FormCard>
    </div>
  );
}

/* ---------- how long things are kept ---------- */

const SCOPES = [
  { id: "all", label: "Everything the AI keeps" },
  { id: "conversations", label: "Conversations" },
  { id: "usage_logs", label: "Usage logs" },
];
const ROLES = [
  { id: "", label: "Everyone" },
  { id: "STUDENT", label: "Learners" },
  { id: "TRAINER", label: "Trainers" },
  { id: "REGISTRAR", label: "Registry staff" },
  { id: "ICT_ADMIN", label: "ICT administrators" },
];

export function RetentionPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(T.retention, [n]);
  const rep = useGet<unknown>(`${T.deletionReport}?days=90`, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const sweep = useResult<unknown>();
  const [scope, setScope] = useState("conversations");
  const [role, setRole] = useState("");
  const [days, setDays] = useState("");
  const rows = asArr<Rec>(rec(q.data).policies ?? q.data);
  const d = whole(days);
  const problem = d === null || d < 1 || d > 1095 ? "Keep for 1 to 1095 days." : "";
  const sw = rec(sweep.data);
  return (
    <div className="space-y-4">
      <Banner>
        The default is {num(rec(q.data).default, 180)} days. Keep AI conversations only as long as
        they help, because they may hold private things people typed.
      </Banner>
      <Section title="Rules for how long things are kept">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No rules. The default applies to everyone."
              title={(r) =>
                `${SCOPES.find((s) => s.id === str(r.scope))?.label ?? words(str(r.scope))}: ${str(r.role) ? words(str(r.role)) : "everyone"}`
              }
              meta={(r) => [{ k: "Kept for", v: `${num(r.days)} days` }]}
              actions={(r) => (
                <TwoStep
                  danger
                  label="Remove"
                  sure="Yes, remove"
                  onYes={() =>
                    void act.run(T.removeRetention(str(r.id)), "DELETE", undefined, "Rule removed.")
                  }
                />
              )}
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
      <FormCard
        title="Set a rule"
        submit="Save the rule"
        busy={act.busy}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(
            T.setRetention,
            "PUT",
            { scope, role: role || null, days: d },
            "Rule saved.",
          );
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Select label="What" value={scope} onChange={setScope} options={SCOPES} />
        <Select label="For" value={role} onChange={setRole} options={ROLES} />
        <NumBox label="Keep for" value={days} onChange={setDays} min={1} max={1095} suffix="days" />
      </FormCard>
      <Section
        title="Clear out what is too old"
        note="Preview first. Conversations under review for a reported problem are kept."
      >
        <div className="flex flex-wrap gap-2">
          <Go busy={sweep.busy} onClick={() => void sweep.run(T.sweep, "POST", { dryRun: true })}>
            See what would be deleted
          </Go>
          <Go
            quiet
            busy={sweep.busy}
            disabled={sweep.data === null || sw.dryRun === false}
            onClick={async () => {
              if (await confirmAction("Delete these conversations for good?"))
                void sweep.run(T.sweep, "POST", { dryRun: false });
            }}
          >
            Delete them now
          </Go>
        </div>
        {sweep.data === null && (
          <p className="text-xs text-ink/60">
            “Delete them now” is off until you have looked at the preview.
          </p>
        )}
        {sweep.err && (
          <p role="alert" className="text-sm text-red-700">
            {sweep.err}
          </p>
        )}
        {sweep.data !== null && <ResultView data={sw} />}
      </Section>
      <Section
        title="How much people delete themselves"
        note="Counts only. Nothing of what was said."
      >
        <Loaded q={rep}>{(d0) => <FactList data={rec(d0)} />}</Loaded>
      </Section>
    </div>
  );
}

export function AdoptionPanel() {
  const q = useGet<unknown>(T.adoption);
  const o = rec(q.data);
  return (
    <Section
      title="Who uses the AI accessibility settings"
      note="Shows whether the options for plain language, screen readers and large text are being found."
    >
      <Loaded q={q}>
        {() => (
          <div className="space-y-2">
            <Stats>
              <Stat label="People with a setting" value={num(o.users ?? o.total)} />
              <Stat label="Plain language" value={num(o.plainLanguage)} />
              <Stat label="Screen reader" value={num(o.screenReader)} />
              <Stat label="Large text" value={num(o.largeText)} />
              <Stat label="Read aloud" value={num(o.readAloud)} />
            </Stats>
            <FactList
              data={o}
              skip={["users", "total", "plainLanguage", "screenReader", "largeText", "readAloud"]}
            />
          </div>
        )}
      </Loaded>
    </Section>
  );
}
