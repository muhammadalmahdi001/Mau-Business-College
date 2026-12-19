// A37 SUP016/023/024/025/026/031 — learner help centre: chat with the support assistant (hands over to a person when needed), FAQ search, guided troubleshooting,
// appointment requests, and a one-tap rating after any answer. Everything here calls /api/registry-sup37.
import { FormEvent, useEffect, useRef, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { studentLinks } from "./studentLinks";

type Msg = { who: "you" | "bot"; text: string };
type Step = {
  id: string;
  type: "question" | "answer" | "escalate";
  text: string;
  options?: { index: number; label: string }[];
};
type Faq = { id: string; question: string; answer: string; category: string };
type Appt = {
  id: string;
  topic: string;
  status: string;
  startsAt?: string | null;
  location?: string | null;
};
const TOPICS = [
  "academic_advice",
  "counselling",
  "fees",
  "records",
  "exams",
  "technical",
  "career",
];
const B = "/registry-sup37";

function Rate({ channel, refId }: { channel: string; refId?: string }) {
  const [sent, setSent] = useState(false);
  const [low, setLow] = useState<number | null>(null);
  const [why, setWhy] = useState("");
  async function send(score: number, comment?: string) {
    try {
      await apiFetch(`${B}/feedback`, {
        method: "POST",
        body: JSON.stringify({ channel, refId, score, comment }),
      });
      setSent(true);
    } catch {
      setSent(true);
    }
  }
  if (sent)
    return (
      <p className="text-xs text-ink/60" role="status">
        Thank you for your feedback.
      </p>
    );
  if (low)
    return (
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(low, why);
        }}
      >
        <input
          aria-label="What went wrong?"
          className="input text-xs"
          placeholder="What went wrong?"
          value={why}
          onChange={(e) => setWhy(e.target.value)}
        />
        <button className="btn-secondary text-xs">Send</button>
      </form>
    );
  return (
    <p className="text-xs">
      Was this helpful?{" "}
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n} out of 5`}
          className="mx-0.5 underline"
          onClick={() => (n <= 2 ? setLow(n) : void send(n))}
        >
          {n}
        </button>
      ))}
    </p>
  );
}

export default function StudentHelpCentre() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState<"chat" | "faq" | "guides" | "appointments">("chat");
  const [err, setErr] = useState<string | null>(null);
  // chat
  const [sid, setSid] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [ticket, setTicket] = useState<string | null>(null);
  const [lastRated, setLastRated] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  // faq
  const [q, setQ] = useState("");
  const [faqs, setFaqs] = useState<Faq[]>([]);
  // guides
  const [guides, setGuides] = useState<{ slug: string; title: string }[]>([]);
  const [run, setRun] = useState<string | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  // appointments
  const [appts, setAppts] = useState<Appt[]>([]);
  const [topic, setTopic] = useState(TOPICS[0]);
  const [reason, setReason] = useState("");
  const [when, setWhen] = useState("");

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs]);
  useEffect(() => {
    apiFetch<{ sessionId: string; greeting: string }>(`${B}/chat`, { method: "POST" })
      .then((r) => {
        setSid(r.sessionId);
        setMsgs([{ who: "bot", text: r.greeting }]);
      })
      .catch(() => setErr("The assistant is not available right now."));
  }, []);
  useEffect(() => {
    if (tab === "guides" && !guides.length)
      apiFetch<typeof guides>(`${B}/guides`)
        .then(setGuides)
        .catch(() => setErr("Could not load the guides."));
    if (tab === "appointments") loadAppts();
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(() => {
      if (tab === "faq")
        apiFetch<Faq[]>(`${B}/faq${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`)
          .then((r) =>
            setFaqs(Array.isArray(r) ? r : Object.values(r as Record<string, Faq[]>).flat()),
          )
          .catch(() => setErr("Could not load the FAQ."));
    }, 250);
    return () => clearTimeout(t);
  }, [q, tab]);
  const loadAppts = () =>
    apiFetch<Appt[]>(`${B}/appointments/mine`)
      .then(setAppts)
      .catch(() => setErr("Could not load your appointments."));

  async function say(e: FormEvent) {
    e.preventDefault();
    if (!sid || !text.trim()) return;
    const t = text.trim();
    setText("");
    setErr(null);
    setMsgs((m) => [...m, { who: "you", text: t }]);
    setLastRated(false);
    try {
      const r = await apiFetch<{
        reply: string;
        ticketId?: string;
        escalated?: boolean;
        askFeedback?: boolean;
      }>(`${B}/chat/${sid}/say`, { method: "POST", body: JSON.stringify({ text: t }) });
      setMsgs((m) => [...m, { who: "bot", text: r.reply }]);
      if (r.ticketId) setTicket(r.ticketId);
    } catch (er) {
      setErr(er instanceof Error ? er.message : "Could not send.");
    }
  }
  async function human() {
    if (!sid) return;
    try {
      const r = await apiFetch<{ reply: string; ticketId: string }>(`${B}/chat/${sid}/human`, {
        method: "POST",
      });
      setMsgs((m) => [...m, { who: "bot", text: r.reply }]);
      setTicket(r.ticketId);
    } catch (er) {
      setErr(er instanceof Error ? er.message : "Could not reach the team.");
    }
  }
  async function startGuide(slug: string) {
    setOutcome(null);
    try {
      const r = await apiFetch<{ runId: string; step: Step }>(`${B}/guides/${slug}/start`, {
        method: "POST",
      });
      setRun(r.runId);
      setStep(r.step);
    } catch (er) {
      setErr(er instanceof Error ? er.message : "Could not start.");
    }
  }
  async function choose(i: number) {
    if (!run) return;
    try {
      const r = await apiFetch<{ step: Step; outcome?: string; ticketId?: string }>(
        `${B}/guides/runs/${run}/answer`,
        { method: "POST", body: JSON.stringify({ choice: i }) },
      );
      setStep(r.step);
      if (r.outcome)
        setOutcome(
          r.outcome === "escalated"
            ? `Opened support ticket ${r.ticketId ?? ""} with everything you tried.`
            : "resolved",
        );
    } catch (er) {
      setErr(er instanceof Error ? er.message : "Could not continue.");
    }
  }
  async function book(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch(`${B}/appointments`, {
        method: "POST",
        body: JSON.stringify({ topic, reason, options: [new Date(when).toISOString()] }),
      });
      setReason("");
      setWhen("");
      loadAppts();
    } catch (er) {
      setErr(er instanceof Error ? er.message : "Could not send the request.");
    }
  }

  const tabBtn = (k: typeof tab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === k}
      onClick={() => setTab(k)}
      className={`px-3 py-2 text-sm ${tab === k ? "border-b-2 border-ink font-medium" : "text-ink/60"}`}
    >
      {label}
    </button>
  );
  return (
    <PortalShell role="Student portal" links={studentLinks} userName={userName}>
      <h1 className="font-display text-2xl">Help centre</h1>
      <div role="tablist" className="mt-4 flex gap-1 border-b border-line">
        {tabBtn("chat", "Ask the assistant")}
        {tabBtn("faq", "FAQ")}
        {tabBtn("guides", "Fix it yourself")}
        {tabBtn("appointments", "Book a meeting")}
      </div>
      {err && (
        <p role="alert" className="mt-3 text-sm text-navy-dark">
          {err}
        </p>
      )}
      {tab === "chat" && (
        <PortalSection title="Ask a question">
          <div className="h-72 overflow-y-auto border border-line p-3 text-sm" aria-live="polite">
            {msgs.map((m, i) => (
              <p
                key={i}
                className={`mb-2 whitespace-pre-wrap ${m.who === "you" ? "text-right" : ""}`}
              >
                <span
                  className={`inline-block max-w-[85%] px-3 py-2 ${m.who === "you" ? "bg-ink/10" : "border border-line"}`}
                >
                  {m.text}
                </span>
              </p>
            ))}
            <div ref={endRef} />
          </div>
          {ticket ? (
            <p className="mt-2 text-sm">
              Handed to the support team — ticket{" "}
              <a className="underline" href="/student/support">
                {ticket}
              </a>
              .
            </p>
          ) : (
            <form onSubmit={say} className="mt-2 flex gap-2">
              <input
                className="input flex-1"
                value={text}
                maxLength={600}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type your question"
                aria-label="Your question"
              />
              <button className="btn-primary">Send</button>
              <button type="button" className="btn-secondary" onClick={human}>
                Talk to a person
              </button>
            </form>
          )}
          {msgs.length > 2 && !lastRated && !ticket && (
            <div className="mt-2">
              <Rate channel="chatbot" refId={sid ?? undefined} />
            </div>
          )}
        </PortalSection>
      )}
      {tab === "faq" && (
        <PortalSection title="Frequently asked questions">
          <input
            className="input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search the FAQ"
            aria-label="Search the FAQ"
          />
          <ul className="mt-3 space-y-3">
            {faqs.map((f) => (
              <li key={f.id} className="border border-line p-3">
                <details>
                  <summary className="cursor-pointer text-sm font-medium">{f.question}</summary>
                  <p className="mt-2 whitespace-pre-wrap text-sm">{f.answer}</p>
                  <div className="mt-2 text-xs">
                    Helpful?{" "}
                    <button
                      type="button"
                      className="underline"
                      onClick={() =>
                        void apiFetch(`${B}/faq/${f.id}/rate`, {
                          method: "POST",
                          body: JSON.stringify({ helpful: true }),
                        })
                      }
                    >
                      Yes
                    </button>{" "}
                    ·{" "}
                    <button
                      type="button"
                      className="underline"
                      onClick={() =>
                        void apiFetch(`${B}/faq/${f.id}/rate`, {
                          method: "POST",
                          body: JSON.stringify({ helpful: false }),
                        })
                      }
                    >
                      No
                    </button>
                  </div>
                </details>
              </li>
            ))}
            {!faqs.length && (
              <li className="text-sm text-ink/60">
                No matching questions. Try the assistant instead.
              </li>
            )}
          </ul>
        </PortalSection>
      )}
      {tab === "guides" && (
        <PortalSection title="Step-by-step guides">
          {!step ? (
            <ul className="space-y-2">
              {guides.map((g) => (
                <li key={g.slug}>
                  <button
                    type="button"
                    className="underline text-sm"
                    onClick={() => startGuide(g.slug)}
                  >
                    {g.title}
                  </button>
                </li>
              ))}
              {!guides.length && <li className="text-sm text-ink/60">No guides yet.</li>}
            </ul>
          ) : (
            <div className="text-sm">
              <p className="font-medium">{step.text}</p>
              {step.type === "question" && (
                <ul className="mt-3 space-y-2">
                  {step.options?.map((o) => (
                    <li key={o.index}>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => choose(o.index)}
                      >
                        {o.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {outcome && (
                <div className="mt-3">
                  <p role="status">{outcome === "resolved" ? "Glad that helped." : outcome}</p>
                  {outcome === "resolved" && (
                    <Rate channel="troubleshooting" refId={run ?? undefined} />
                  )}
                  <button
                    type="button"
                    className="mt-2 underline"
                    onClick={() => {
                      setStep(null);
                      setRun(null);
                      setOutcome(null);
                    }}
                  >
                    Back to guides
                  </button>
                </div>
              )}
            </div>
          )}
        </PortalSection>
      )}
      {tab === "appointments" && (
        <PortalSection title="Book a meeting with staff">
          <form onSubmit={book} className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">
              Topic
              <select
                className="input mt-1"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              >
                {TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {t.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Preferred time (weekday, 08:00–17:00)
              <input
                required
                type="datetime-local"
                className="input mt-1"
                value={when}
                onChange={(e) => setWhen(e.target.value)}
              />
            </label>
            <label className="text-sm sm:col-span-2">
              What would you like to discuss?
              <textarea
                required
                minLength={10}
                className="input mt-1"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <button className="btn-primary sm:col-span-2">Request appointment</button>
          </form>
          <ul className="mt-4 space-y-2 text-sm">
            {appts.map((a) => (
              <li key={a.id} className="border border-line p-2">
                {a.topic.replace(/_/g, " ")} — <strong>{a.status}</strong>
                {a.startsAt
                  ? ` · ${new Date(a.startsAt).toLocaleString()} · ${a.location ?? ""}`
                  : ""}
                {["requested", "offered", "confirmed"].includes(a.status) && (
                  <>
                    {a.status === "offered" && (
                      <button
                        type="button"
                        className="ml-2 underline"
                        onClick={() =>
                          void apiFetch(`${B}/appointments/${a.id}/respond`, {
                            method: "POST",
                            body: JSON.stringify({ accept: true }),
                          }).then(loadAppts)
                        }
                      >
                        Accept
                      </button>
                    )}
                    <button
                      type="button"
                      className="ml-2 underline"
                      onClick={() =>
                        void apiFetch(`${B}/appointments/${a.id}/cancel`, { method: "POST" }).then(
                          loadAppts,
                        )
                      }
                    >
                      Cancel
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </PortalSection>
      )}
    </PortalShell>
  );
}
