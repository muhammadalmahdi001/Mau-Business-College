// A39 ONB001/004–012/014–018/022 — learner help: first-login guidance, the onboarding checklist, tutorials and guidance pages with saved progress, a unified help search, role-aware FAQ, videos with transcripts, downloadable guides, and a one-click route to a person with the ticket already filled in.
import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/student/dashboard", label: "Dashboard" },
  { to: "/student/help", label: "Help centre" },
  { to: "/student/guides", label: "Guides and tutorials" },
  { to: "/student/support", label: "Support" },
];
const base = "/registry-onb39";
type Item = {
  key: string;
  title: string;
  detail: string;
  done: boolean;
  required: boolean;
  helpSlug?: string;
};
type Checklist = { pct: number; complete: boolean; items: Item[] } | null;
type Art = { slug: string; kind: string; title: string; summary: string };
type Open = {
  slug: string;
  kind: string;
  title: string;
  body: string;
  steps: string[];
  mediaUrl: string | null;
  transcript: string | null;
  progress: { stepsDone: number[]; pct: number; completedAt: string | null };
};
type Hit = { type: string; slug: string; title: string; snippet: string };
type Route = { key: string; label: string; when: string; available: boolean };
export default function StudentHelpGuides() {
  const userName = useCurrentUserName();
  const [first, setFirst] = useState<{ show: boolean; welcome?: string } | null>(null);
  const [list, setList] = useState<Checklist>(null);
  const [home, setHome] = useState<{ start: Art[]; continueLearning: Art[]; all: Art[] } | null>(
    null,
  );
  const [open, setOpen] = useState<Open | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [faq, setFaq] = useState<
    Record<string, { id: string; question: string; answer: string }[]>
  >({});
  const [ask, setAsk] = useState("");
  const [routes, setRoutes] = useState<Route[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const fail = (e: unknown) => setErr(e instanceof Error ? e.message : "Something went wrong.");
  const load = () => {
    apiFetch<typeof first>(`${base}/first-login`)
      .then(setFirst)
      .catch(() => undefined);
    apiFetch<Checklist>(`${base}/student-onboarding`)
      .then(setList)
      .catch(() => setList(null));
    apiFetch<typeof home>(`${base}/home`)
      .then(setHome)
      .catch(() => undefined);
    apiFetch<{ categories: typeof faq }>(`${base}/faq`)
      .then((r) => setFaq(r.categories))
      .catch(() => undefined);
  };
  useEffect(load, []);
  const openArt = async (slug: string) => {
    setErr(null);
    setMsg(null);
    try {
      const a = await apiFetch<Open>(`${base}/articles/open?slug=${encodeURIComponent(slug)}`);
      setOpen(a);
      setRoutes(
        (await apiFetch<{ routes: Route[] }>(`${base}/escalation?slug=${encodeURIComponent(slug)}`))
          .routes,
      );
    } catch (e) {
      fail(e);
    }
  };
  const tick = async (i: number, done: boolean) => {
    if (!open) return;
    try {
      await apiFetch(
        `${base}/tutorials/${open.slug === "tutorial-course-navigation" ? "course-navigation" : open.slug === "tutorial-assignment-submission" ? "assignment-submission" : open.slug === "tutorial-quiz-taking" ? "quiz-taking" : open.slug === "tutorial-live-class-joining" ? "live-class" : open.slug === "tutorial-library-usage" ? "library-usage" : "ai-assistant"}/step`,
        { method: "POST", body: JSON.stringify({ index: i, done }) },
      );
      await openArt(open.slug);
    } catch (e) {
      fail(e);
    }
  };
  const acknowledge = async () => {
    if (!open) return;
    try {
      await apiFetch(
        `${base}/guidance/${open.slug === "guidance-accessibility" ? "accessibility" : "academic-integrity"}/acknowledge`,
        { method: "POST" },
      );
      setMsg("Thank you. Your record shows you have read this.");
      await openArt(open.slug);
    } catch (e) {
      fail(e);
    }
  };
  const tickItem = async (key: string, done: boolean) => {
    try {
      setList(
        await apiFetch<Checklist>(`${base}/student-onboarding/tick`, {
          method: "POST",
          body: JSON.stringify({ key, done }),
        }),
      );
    } catch (e) {
      fail(e);
    }
  };
  const search = async () => {
    setErr(null);
    try {
      setHits(
        (await apiFetch<{ results: Hit[] }>(`${base}/search?q=${encodeURIComponent(q)}`)).results,
      );
    } catch (e) {
      fail(e);
    }
  };
  const sendQuestion = async () => {
    try {
      const r = await apiFetch<{ exists: boolean }>(`${base}/faq/ask`, {
        method: "POST",
        body: JSON.stringify({ question: ask }),
      });
      setMsg(r.exists ? "That question is already in the FAQ." : "Thanks. Staff will answer it.");
      setAsk("");
    } catch (e) {
      fail(e);
    }
  };
  const ticket = async () => {
    try {
      const r = await apiFetch<{ ticketId: string | null }>(`${base}/escalation/ticket`, {
        method: "POST",
        body: JSON.stringify({ slug: open?.slug }),
      });
      setMsg(
        `Your ticket was opened${r.ticketId ? ` (reference ${r.ticketId.slice(-6)})` : ""}. A person will reply.`,
      );
    } catch (e) {
      fail(e);
    }
  };
  const isTutorial =
    !!open &&
    open.steps.length > 0 &&
    (open.slug.startsWith("tutorial-") || open.slug === "guide-ai-assistant-usage");
  const isPolicy = !!open && open.kind === "policy_page";
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="text-2xl font-semibold">Guides and tutorials</h1>
      {err && (
        <p role="alert" className="my-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {msg && (
        <p role="status" className="my-2 text-sm text-green-800">
          {msg}
        </p>
      )}
      {first?.show && (
        <div className="my-3 rounded-sm bg-white p-3 text-sm">
          <p className="font-medium">{first.welcome}</p>
          <button
            type="button"
            className="mt-2 rounded-sm border border-navy/30 px-2 py-1"
            onClick={() =>
              apiFetch(`${base}/first-login/dismiss`, { method: "POST" })
                .then(() => setFirst({ show: false }))
                .catch(fail)
            }
          >
            Hide this welcome
          </button>
        </div>
      )}
      <PortalSection title="Search help">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
          className="flex gap-2"
        >
          <label className="sr-only" htmlFor="help-q">
            Search help
          </label>
          <input
            id="help-q"
            className="input w-full"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. submit assignment"
          />
          <button type="submit" className="rounded-sm bg-navy px-3 py-1.5 text-sm text-paper">
            Search
          </button>
        </form>
        {hits &&
          (hits.length ? (
            <ul className="mt-2 text-sm">
              {hits.map((h) => (
                <li key={h.type + h.slug} className="mb-1">
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      h.type === "faq" || h.type === "troubleshooting_flow"
                        ? setMsg(h.snippet)
                        : void openArt(h.slug)
                    }
                  >
                    {h.title}
                  </button>{" "}
                  <span className="text-ink/60">({h.type.replace("_", " ")})</span>
                  <br />
                  <span className="text-ink/70">{h.snippet}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm">Nothing found. Try other words, or ask below.</p>
          ))}
      </PortalSection>
      {list && (
        <PortalSection
          title={`Your onboarding — ${list.pct}% done${list.complete ? " (complete)" : ""}`}
        >
          <ul className="text-sm">
            {list.items.map((i) => (
              <li key={i.key} className="mb-1">
                <label>
                  <input
                    type="checkbox"
                    checked={i.done}
                    onChange={(e) => void tickItem(i.key, e.target.checked)}
                  />{" "}
                  <span className={i.done ? "line-through" : ""}>{i.title}</span>
                  {i.required ? "" : " (optional)"}
                </label>
                {i.helpSlug && (
                  <>
                    {" "}
                    —{" "}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => void openArt(i.helpSlug!)}
                    >
                      open guide
                    </button>
                  </>
                )}
                <br />
                <span className="ml-6 text-ink/70">{i.detail}</span>
              </li>
            ))}
          </ul>
        </PortalSection>
      )}
      {open && (
        <PortalSection title={`${open.title}${isTutorial ? ` — ${open.progress.pct}% done` : ""}`}>
          <p className="whitespace-pre-wrap text-sm">{open.body}</p>
          {open.mediaUrl && (
            <p className="mt-2 text-sm">
              <a className="underline" href={open.mediaUrl} target="_blank" rel="noreferrer">
                Open the video
              </a>
            </p>
          )}
          {open.transcript && (
            <details className="mt-2 text-sm">
              <summary>Transcript</summary>
              <p className="whitespace-pre-wrap">{open.transcript}</p>
            </details>
          )}
          {isTutorial && (
            <ol className="mt-2 space-y-1 text-sm">
              {open.steps.map((s, i) => (
                <li key={i}>
                  <label>
                    <input
                      type="checkbox"
                      checked={open.progress.stepsDone.includes(i)}
                      onChange={(e) => void tick(i, e.target.checked)}
                    />{" "}
                    {s}
                  </label>
                </li>
              ))}
            </ol>
          )}
          {isPolicy && (
            <button
              type="button"
              className="mt-2 rounded-sm bg-navy px-3 py-1.5 text-sm text-paper"
              onClick={() => void acknowledge()}
            >
              {open.progress.completedAt ? "I have read this (done)" : "I have read this"}
            </button>
          )}
          <div className="mt-3 border-t border-navy/10 pt-2 text-sm">
            <p className="font-medium">Still stuck?</p>
            <ul>
              {routes.map((r) => (
                <li key={r.key}>
                  {r.label} — <span className="text-ink/70">{r.when}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="mt-1 rounded-sm border border-navy/30 px-2 py-1"
              onClick={() => void ticket()}
            >
              Open a ticket with this page attached
            </button>
          </div>
        </PortalSection>
      )}
      {home && (
        <PortalSection title="Tutorials and guides for you">
          {home.continueLearning.length > 0 && (
            <p className="text-sm font-medium">
              Continue:{" "}
              {home.continueLearning.map((a) => (
                <button
                  key={a.slug}
                  type="button"
                  className="mr-2 underline"
                  onClick={() => void openArt(a.slug)}
                >
                  {a.title}
                </button>
              ))}
            </p>
          )}
          <ul className="mt-1 text-sm">
            {home.all.map((a) => (
              <li key={a.slug}>
                <button type="button" className="underline" onClick={() => void openArt(a.slug)}>
                  {a.title}
                </button>{" "}
                <span className="text-ink/60">({a.kind.replace("_", " ")})</span> — {a.summary}
              </li>
            ))}
          </ul>
        </PortalSection>
      )}
      <PortalSection title="Frequently asked questions">
        {Object.entries(faq).map(
          ([cat, rows]: [string, { id: string; question: string; answer: string }[]]) => (
            <details key={cat} className="mb-1 text-sm">
              <summary className="capitalize">{cat}</summary>
              {rows.map((r) => (
                <div key={r.id} className="ml-3 mt-1">
                  <p className="font-medium">{r.question}</p>
                  <p>{r.answer}</p>
                </div>
              ))}
            </details>
          ),
        )}
        <div className="mt-2 flex gap-2">
          <label className="sr-only" htmlFor="faq-ask">
            Ask a question
          </label>
          <input
            id="faq-ask"
            className="input w-full"
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
            placeholder="Can't find your answer? Ask here"
          />
          <button
            type="button"
            className="rounded-sm border border-navy/30 px-3 py-1.5 text-sm"
            onClick={() => void sendQuestion()}
          >
            Ask
          </button>
        </div>
      </PortalSection>
    </PortalShell>
  );
}
