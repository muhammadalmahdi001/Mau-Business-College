// A63 ONB — fixing common problems yourself, asking for help when that fails, and choosing who sees each help page.
// Real routes (under /registry-onb39): GET /troubleshooting, POST /troubleshooting/feedback, GET /troubleshooting/weak-spots, POST /articles/audience, POST /escalation/ticket.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard } from "../ui60";
import { AutoTable } from "../ui61";
import { Section } from "../ui62";
import { O } from "./onbRoutes";

const CATEGORIES = [
  { id: "", label: "Everything" },
  { id: "login", label: "Signing in" },
  { id: "video", label: "Video and sound" },
  { id: "upload", label: "Uploading" },
  { id: "quiz", label: "Quizzes" },
  { id: "payments", label: "Fees and payments" },
  { id: "mobile", label: "Phones" },
];

function Feedback({ slug }: { slug: string }) {
  const [comment, setComment] = useState("");
  const [helpful, setHelpful] = useState<boolean | null>(null);
  const act = useAction();
  if (act.msg)
    return (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    );
  return (
    <div className="space-y-2 border-t border-line pt-2">
      <p className="text-sm font-medium">Did this fix it?</p>
      <div className="flex flex-wrap gap-2">
        <Go quiet={helpful !== true} onClick={() => setHelpful(true)}>
          Yes
        </Go>
        <Go quiet={helpful !== false} onClick={() => setHelpful(false)}>
          No
        </Go>
      </div>
      {helpful !== null && (
        <>
          <Field
            label="Anything to add? (optional)"
            value={comment}
            onChange={setComment}
            max={500}
            area
            rows={2}
          />
          <Go
            busy={act.busy}
            onClick={() =>
              void act.run(
                O.feedback,
                "POST",
                { slug, helpful, ...(comment.trim() ? { comment: comment.trim() } : {}) },
                "Thank you for telling us.",
              )
            }
          >
            Send
          </Go>
        </>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
    </div>
  );
}

function TicketForm({ slug, onClose }: { slug?: string; onClose: () => void }) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const act = useAction();
  const problem =
    subject.trim().length < 5
      ? "Give it a title of at least 5 letters."
      : body.trim().length < 10
        ? "Say what happened in at least 10 letters."
        : "";
  return (
    <FormCard
      title="Still stuck? Ask a person"
      note="This opens a support request. Say what you tried so we do not repeat it."
      submit="Send to support"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        if (
          await act.run(
            O.ticket,
            "POST",
            { ...(slug ? { slug } : {}), subject: subject.trim(), body: body.trim() },
            "Sent. Support will reply.",
          )
        ) {
          setSubject("");
          setBody("");
          onClose();
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Send is off because: {problem}</p>}
      <Field label="Title" value={subject} onChange={setSubject} max={150} required />
      <Field
        label="What happened and what you tried"
        value={body}
        onChange={setBody}
        area
        rows={5}
        max={3000}
        required
      />
    </FormCard>
  );
}

export function TroubleshootingPanel() {
  const [cat, setCat] = useState("");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState("");
  const [ask, setAsk] = useState(false);
  const q = useGet<unknown>(`${O.troubleshooting}${cat ? `?category=${cat}` : ""}`, [cat]);
  const all = asArr<Rec>(rec(q.data).guides ?? q.data);
  const rows = useMemo(() => {
    const f = find.trim().toLowerCase();
    return f
      ? all.filter((g) => `${str(g.title)} ${str(g.summary)}`.toLowerCase().includes(f))
      : all;
  }, [all, find]);
  return (
    <div className="space-y-4">
      <Banner>
        Most problems have a quick fix. Find yours below. If it does not help, ask a person at the
        bottom.
      </Banner>
      <div className="space-y-2 border border-line bg-cream/40 p-3">
        <Field
          label="Search"
          value={find}
          onChange={setFind}
          max={80}
          placeholder="Cannot sign in, video will not play…"
        />
        <Segmented name="Topic" value={cat} onChange={setCat} options={CATEGORIES} />
      </div>
      <Loaded q={q}>
        {() =>
          rows.length ? (
            <ul className="space-y-2">
              {rows.map((g) => {
                const slug = str(g.slug);
                const isOpen = open === slug;
                const steps = asArr<string>(g.steps);
                return (
                  <li key={slug} className="border border-line bg-white p-3 text-sm">
                    <button
                      type="button"
                      className="min-h-[44px] w-full text-left"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? "" : slug)}
                    >
                      <span className="block font-medium">{str(g.title)}</span>
                      <span className="block text-ink/70">{str(g.summary)}</span>
                    </button>
                    {isOpen && (
                      <div className="mt-2 space-y-3">
                        {steps.length > 0 && (
                          <ol className="list-decimal space-y-1 pl-5">
                            {steps.map((s, i) => (
                              <li key={i}>{s}</li>
                            ))}
                          </ol>
                        )}
                        {str(g.body) && <p className="whitespace-pre-line">{str(g.body)}</p>}
                        <Feedback slug={slug} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-ink/60">
              Nothing matches. Try other words, or ask a person below.
            </p>
          )
        }
      </Loaded>
      <div>
        <Go quiet onClick={() => setAsk(!ask)}>
          {ask ? "Close" : "Nothing worked: ask support"}
        </Go>
      </div>
      {ask && <TicketForm slug={open || undefined} onClose={() => setAsk(false)} />}
    </div>
  );
}

/* ---------- staff: which pages cause trouble ---------- */

export function WeakSpotsPanel() {
  const q = useGet<unknown>(O.weakSpots);
  const rows = asArr<Rec>(rec(q.data).weakSpots ?? rec(q.data).guides ?? q.data);
  return (
    <Section
      title="Help pages that are not helping"
      note="Pages where many people say “no, that did not fix it”. Rewrite these first."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No page is doing badly."
            title={(r) => str(r.title ?? r.slug)}
            tone={(r) => (num(r.notHelpfulPct) > 50 ? "danger" : "warn")}
            meta={(r) => [
              { k: "Said it helped", v: String(num(r.helpful)) },
              { k: "Said it did not", v: String(num(r.notHelpful ?? r.unhelpful)) },
              {
                k: "Share not helped",
                v: r.notHelpfulPct !== undefined ? `${Math.round(num(r.notHelpfulPct))}%` : "",
              },
            ]}
          />
        )}
      </Loaded>
      {rows.length > 0 && <AutoTable rows={rows} caption="Weak help pages" max={10} />}
    </Section>
  );
}

/* ---------- staff: who sees a help page ---------- */

const AUDIENCES = [
  "STUDENT",
  "TRAINER",
  "HOD",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "LIBRARIAN",
  "QA_OFFICER",
  "ICT_ADMIN",
  "SUPER_ADMIN",
];

export function AudiencePanel() {
  const q = useGet<unknown>(O.troubleshooting);
  const pages = asArr<Rec>(rec(q.data).guides ?? q.data);
  const [slug, setSlug] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const act = useAction();
  const problem = !slug.trim() ? "Say which page." : "";
  const toggle = (a: string) =>
    setPicked((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));
  return (
    <FormCard
      title="Who can see a help page"
      note="Leave every box empty to show the page to everyone."
      submit="Save who sees it"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        await act.run(O.audience, "POST", { slug: slug.trim(), audience: picked }, "Saved.");
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Loaded q={q}>
        {() => (
          <label className="block text-sm font-medium">
            Page
            <select
              className="input mt-1 block w-full"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            >
              <option value="">Choose a page…</option>
              {pages.map((p) => (
                <option key={str(p.slug)} value={str(p.slug)}>
                  {str(p.title)}
                </option>
              ))}
            </select>
          </label>
        )}
      </Loaded>
      <Field label="Or type the page's address name" value={slug} onChange={setSlug} max={80} />
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Who sees it</legend>
        {AUDIENCES.map((a) => (
          <Check key={a} label={words(a)} checked={picked.includes(a)} onChange={() => toggle(a)} />
        ))}
      </fieldset>
    </FormCard>
  );
}
