// A63 AIT — what a person controls about the AI helpers: what they agreed to, what is kept, what to do when it is wrong, and how it speaks to them.
// Real routes (under /registry-aitrust45): GET /ai-consent/mine, POST /ai-consent/respond, GET|PUT /ai-history/settings, GET /ai-history/conversations, GET /ai-history/conversations/:id,
// POST /ai-history/delete, GET /ai-history/deletions, POST /ai-reports, GET /ai-reports/mine, GET|PUT /ai-accessibility, POST /ai-accessibility/preview.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Timeline } from "../ui58";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { NumBox, ResultView, Section, useResult, whole } from "../ui62";
import { T } from "./aiRoutes";

const FEATURE_TEXT: Record<string, { title: string; what: string }> = {
  tutor: { title: "The study tutor", what: "Answers questions about your course material." },
  support_assistant: {
    title: "The support assistant",
    what: "Helps with questions about fees, timetables and using the system.",
  },
  search_answers: {
    title: "Answers in search",
    what: "Writes a short answer above the search results.",
  },
  marking_assistant: {
    title: "Feedback on my work",
    what: "Gives draft feedback on your work before a trainer reads it.",
  },
  study_planner: { title: "The study planner", what: "Suggests what to study and when." },
  career_assistant: { title: "The careers helper", what: "Suggests courses, jobs and next steps." },
};

/* ---------- what I agreed to ---------- */

export function ConsentPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(T.consentMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).features ?? rec(q.data).consents ?? q.data);
  return (
    <Section
      title="What the AI helpers may do for me"
      note="Each helper asks first. You can change your mind at any time, and a helper you refuse is simply switched off for you."
    >
      <Loaded q={q}>
        {() => (
          <ul className="space-y-2">
            {rows.length === 0 && (
              <li className="text-sm text-ink/60">No AI helper needs your agreement right now.</li>
            )}
            {rows.map((r) => {
              const f = str(r.feature);
              const info = FEATURE_TEXT[f];
              const granted = r.granted === true;
              const pending = r.granted === undefined || r.granted === null;
              return (
                <li key={f} className="space-y-2 border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-medium">{info?.title ?? words(f)}</p>
                    <span className="text-xs uppercase text-ink/60">
                      {pending ? "waiting for you" : granted ? "allowed" : "not allowed"}
                    </span>
                  </div>
                  <p className="text-ink/70">{str(r.summary) || info?.what}</p>
                  {r.required === true && (
                    <p className="text-xs text-ink/60">
                      The institution asks learners to agree to this one to use the feature.
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Go
                      disabled={granted}
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          T.respond,
                          "POST",
                          { feature: f, version: num(r.version, 1), granted: true },
                          "Saved.",
                        )
                      }
                    >
                      Allow
                    </Go>
                    <Go
                      quiet
                      disabled={!pending && !granted}
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          T.respond,
                          "POST",
                          { feature: f, version: num(r.version, 1), granted: false },
                          "Saved.",
                        )
                      }
                    >
                      Do not allow
                    </Go>
                  </div>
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
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </Section>
  );
}

/* ---------- what is kept and how to erase it ---------- */

function Settings() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(T.historySettings, [n]);
  const [on, setOn] = useState(true);
  const [days, setDays] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  useEffect(() => {
    if (q.data) {
      const o = rec(q.data);
      setOn(o.historyEnabled !== false);
      setDays(o.retainDays !== null && o.retainDays !== undefined ? String(num(o.retainDays)) : "");
    }
  }, [q.data]);
  const d = days.trim() ? whole(days) : null;
  const problem =
    days.trim() && (d === null || d < 1 || d > 1095)
      ? "Keep it for 1 to 1095 days, or leave empty to use the school's default."
      : "";
  return (
    <FormCard
      title="Keep my conversations?"
      note="If you turn history off, new conversations are not saved and you will not be able to look back at them."
      submit="Save"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        await act.run(T.setHistorySettings, "PUT", { historyEnabled: on, retainDays: d }, "Saved.");
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Check label="Save my conversations with the AI helpers" checked={on} onChange={setOn} />
      {on && (
        <NumBox
          label="Delete them after"
          value={days}
          onChange={setDays}
          min={1}
          max={1095}
          suffix="days (empty = default)"
        />
      )}
    </FormCard>
  );
}

function ConversationView({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useGet<unknown>(T.conversation(id), [id]);
  const o = rec(q.data);
  const lines = asArr<Rec>(o.messages ?? o.turns);
  return (
    <Section title={str(o.title) || "Conversation"}>
      <Loaded q={q}>
        {() => (
          <Timeline
            items={lines.map((l, i) => ({
              id: str(l.id) || String(i),
              at: str(l.createdAt ?? l.at),
              title: str(l.role) === "user" ? "Me" : "The helper",
              note: str(l.content ?? l.text),
              tone: str(l.role) === "user" ? "neutral" : "ok",
            }))}
            empty="This conversation is empty."
          />
        )}
      </Loaded>
      <Go quiet onClick={onBack}>
        Back to my conversations
      </Go>
    </Section>
  );
}

export function HistoryPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${T.conversations}?limit=50`, [n]);
  const log = useGet<unknown>(T.deletions, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [mode, setMode] = useState("older_than");
  const [days, setDays] = useState("30");
  const [confirm, setConfirm] = useState("");
  const rows = asArr<Rec>(rec(list.data).conversations ?? list.data);
  const past = asArr<Rec>(rec(log.data).deletions ?? log.data);
  const d = whole(days);
  const problem =
    mode === "older_than" && (d === null || d < 1)
      ? "Enter a number of days, 1 or more."
      : mode === "all" && confirm !== "DELETE ALL"
        ? "Type DELETE ALL exactly to confirm."
        : "";
  if (open) return <ConversationView id={open} onBack={() => setOpen("")} />;
  return (
    <div className="space-y-4">
      <Settings />
      <Section title="My conversations">
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No conversations are saved."
              title={(r) => str(r.title) || "Conversation"}
              meta={(r) => [
                {
                  k: "Last message",
                  v: str(r.updatedAt ?? r.lastAt) ? when(str(r.updatedAt ?? r.lastAt)) : "",
                },
                {
                  k: "Messages",
                  v: r.messageCount !== undefined ? String(num(r.messageCount)) : "",
                },
              ]}
              actions={(r) => (
                <>
                  <Go quiet onClick={() => setOpen(str(r.id))}>
                    Read
                  </Go>
                  <TwoStep
                    danger
                    label="Delete"
                    sure="Yes, delete it"
                    onYes={() =>
                      void act.run(
                        T.deleteHistory,
                        "POST",
                        { scope: "one", conversationId: str(r.id) },
                        "Deleted.",
                      )
                    }
                  />
                </>
              )}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Erase many at once"
        note="Deleted conversations cannot be brought back. A conversation that is under review for a reported problem is kept until the review ends."
        submit="Delete them"
        danger
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Rec = { scope: mode };
          if (mode === "older_than") body.olderThanDays = d;
          if (mode === "all") body.confirm = confirm;
          if (await act.run(T.deleteHistory, "POST", body, "Deleted.")) setConfirm("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Delete is off because: {problem}</p>}
        <Segmented
          name="Which ones"
          value={mode}
          onChange={setMode}
          options={[
            { id: "older_than", label: "Older than a number of days" },
            { id: "all", label: "All of them" },
          ]}
        />
        {mode === "older_than" && (
          <NumBox label="Older than" value={days} onChange={setDays} min={1} suffix="days" />
        )}
        {mode === "all" && (
          <Field
            label="Type DELETE ALL to confirm"
            value={confirm}
            onChange={setConfirm}
            max={20}
          />
        )}
      </FormCard>
      <Section title="What I have deleted" note="A record that you deleted, not what was said.">
        <Loaded q={log}>
          {() => (
            <ItemList
              rows={past}
              empty="You have not deleted anything."
              title={(r) =>
                `${num(r.count ?? r.deleted)} conversation${num(r.count ?? r.deleted) === 1 ? "" : "s"}`
              }
              meta={(r) => [
                { k: "When", v: str(r.createdAt ?? r.at) ? when(str(r.createdAt ?? r.at)) : "" },
                { k: "Which", v: words(str(r.scope)) },
              ]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- when it is wrong ---------- */

const CATEGORIES = [
  { id: "invented_fact", label: "It made up a fact" },
  { id: "wrong_calculation", label: "A calculation was wrong" },
  { id: "fake_source", label: "It named a source that does not exist" },
  { id: "outdated", label: "Out of date" },
  { id: "off_topic", label: "Not what I asked" },
  { id: "harmful", label: "Harmful or unsafe" },
  { id: "other", label: "Something else" },
];
const STATUS_TEXT: Record<string, string> = {
  open: "Waiting for a person to look",
  confirmed: "Confirmed: the AI was wrong",
  not_an_error: "Checked: the answer was fine",
  fixed: "Fixed",
};

export function ReportsPanel() {
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(T.myReports, [n]);
  const [cat, setCat] = useState("invented_fact");
  const [claim, setClaim] = useState("");
  const [detail, setDetail] = useState("");
  const [msgId, setMsgId] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(mine.data).reports ?? mine.data);
  const problem = claim.trim().length < 10 ? "Say what was wrong in at least 10 letters." : "";
  return (
    <div className="space-y-4">
      <Banner>
        The AI can be confidently wrong. If it told you something that does not look right, tell us.
        A person will check it and fix the source if needed.
      </Banner>
      <FormCard
        title="Report a wrong answer"
        submit="Send the report"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Rec = { category: cat, claim: claim.trim() };
          if (detail.trim()) body.detail = detail.trim();
          if (msgId.trim()) body.messageId = msgId.trim();
          if (await act.run(T.report, "POST", body, "Thank you. A person will check it.")) {
            setClaim("");
            setDetail("");
            setMsgId("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Send is off because: {problem}</p>}
        <Select label="What was wrong" value={cat} onChange={setCat} options={CATEGORIES} />
        <Field
          label="What did it say that is wrong?"
          value={claim}
          onChange={setClaim}
          area
          rows={3}
          max={1000}
          required
        />
        <Field
          label="What is right? (optional)"
          value={detail}
          onChange={setDetail}
          area
          rows={3}
          max={3000}
        />
        <Field
          label="Message number (optional)"
          value={msgId}
          onChange={setMsgId}
          max={40}
          hint="Shown under the message if you tap its details."
        />
      </FormCard>
      <Section title="My reports">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={rows}
              empty="You have not reported anything."
              title={(r) => str(r.claim)}
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Kind", v: CATEGORIES.find((c) => c.id === str(r.category))?.label ?? "" },
                { k: "Where it stands", v: STATUS_TEXT[str(r.status)] ?? words(str(r.status)) },
                { k: "Answer", v: str(r.resolution) },
                { k: "Sent", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
              ]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- how it speaks to me ---------- */

export function AccessPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(T.access, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const prev = useResult<unknown>();
  const [plain, setPlain] = useState(false);
  const [reader, setReader] = useState(false);
  const [verb, setVerb] = useState("normal");
  const [aloud, setAloud] = useState(false);
  const [large, setLarge] = useState(false);
  const [sample, setSample] = useState(
    "Photosynthesis is the process by which chlorophyll-containing organisms convert electromagnetic radiation into chemical energy stored as glucose.",
  );
  useEffect(() => {
    if (q.data) {
      const o = rec(rec(q.data).prefs ?? q.data);
      setPlain(o.plainLanguage === true);
      setReader(o.screenReader === true);
      setVerb(str(o.verbosity, "normal"));
      setAloud(o.readAloud === true);
      setLarge(o.largeText === true);
    }
  }, [q.data]);
  const prefs = {
    plainLanguage: plain,
    screenReader: reader,
    verbosity: verb,
    readAloud: aloud,
    largeText: large,
  };
  const out = rec(prev.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="How the AI helpers talk to me"
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        onSubmit={async () => {
          await act.run(T.setAccess, "PUT", prefs, "Saved.");
        }}
      >
        <Check label="Use plain, simple language" checked={plain} onChange={setPlain} />
        <Check
          label="I use a screen reader (no tables or pictures in answers)"
          checked={reader}
          onChange={setReader}
        />
        <Check label="Read answers aloud" checked={aloud} onChange={setAloud} />
        <Check label="Show answers in large text" checked={large} onChange={setLarge} />
        <Select
          label="How long answers are"
          value={verb}
          onChange={setVerb}
          options={[
            { id: "brief", label: "Short" },
            { id: "normal", label: "Normal" },
            { id: "detailed", label: "Detailed" },
          ]}
        />
      </FormCard>
      <Section
        title="Try it on some text"
        note="See how an answer would be changed with the settings above, before you save them."
      >
        <Field label="Some text" value={sample} onChange={setSample} area rows={4} max={5000} />
        <Go
          busy={prev.busy}
          disabled={!sample.trim()}
          onClick={() => void prev.run(T.preview, "POST", { text: sample, prefs })}
        >
          Show me
        </Go>
        {prev.err && (
          <p role="alert" className="text-sm text-red-700">
            {prev.err}
          </p>
        )}
        {prev.data !== null && (
          <div className={`border border-line bg-white p-3 ${large ? "text-lg" : "text-sm"}`}>
            {str(out.text ?? out.output) ? (
              <p className="whitespace-pre-line">{str(out.text ?? out.output)}</p>
            ) : (
              <ResultView data={prev.data} />
            )}
          </div>
        )}
      </Section>
    </div>
  );
}
