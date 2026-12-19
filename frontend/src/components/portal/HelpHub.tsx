// A59 ONB — the help centre for staff: first-login welcome, the role's onboarding checklist, guides and tutorials with saved progress, policy pages that must be read,
// search across everything, frequently asked questions, troubleshooting with "did this help", short videos with transcripts, downloads, and a way to reach a person.
// Used by the trainer and the administrator help pages. Real routes under /registry-onb39 (open to every signed-in role; the server picks what each role sees):
// GET /first-login, POST /first-login/dismiss, GET /{trainer|administrator}-onboarding, POST /…-onboarding/start|tick, GET /home, GET /articles/open, POST /tutorials/:x/step,
// POST /guides/:x/step, POST /guidance/:x/acknowledge, GET /search, GET /faq, POST /faq/ask, GET /troubleshooting, POST /troubleshooting/feedback, GET /videos, GET /videos/watch,
// POST /videos/watched, GET /downloads, GET /downloads/get, GET /escalation, POST /escalation/record, POST /escalation/ticket.
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "./ui51";
import { Field, Figure, FigureRow, SearchBox, useCall } from "./ui56";
import {
  Banner,
  Fold,
  PageHeader,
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
} from "./ui57";
import { Explain } from "./ui58";
import { Go, ItemList, Panel, Tally, idOf, pick, toLines } from "./ui59";
import { Pick } from "./ui52";

const B = "/registry-onb39";
const TABS = [
  { id: "start", label: "Start here" },
  { id: "learn", label: "Guides and tutorials" },
  { id: "answers", label: "Questions and fixes" },
  { id: "media", label: "Videos and downloads" },
  { id: "help", label: "Reach a person" },
];
const STEP_PATH: Record<string, string> = {
  "tutorial-course-navigation": "tutorials/course-navigation",
  "tutorial-assignment-submission": "tutorials/assignment-submission",
  "tutorial-quiz-taking": "tutorials/quiz-taking",
  "tutorial-live-class-joining": "tutorials/live-class",
  "tutorial-library-usage": "tutorials/library-usage",
  "guide-ai-assistant-usage": "tutorials/ai-assistant",
  "guide-course-design": "guides/course-design",
  "guide-assessment-design": "guides/assessment-design",
  "guide-administrator-operations": "guides/administrator-operations",
};
const POLICY_PATH: Record<string, string> = {
  "guidance-accessibility": "guidance/accessibility",
  "guidance-academic-integrity": "guidance/academic-integrity",
};
const KIND_WORDS: Record<string, string> = {
  tutorial: "Tutorial",
  guide: "Guide",
  policy_page: "Policy",
  faq: "Question",
  troubleshooting: "Fix",
  video: "Video",
  download: "Download",
  article: "Article",
};

type Item = {
  key: string;
  title: string;
  detail: string;
  done: boolean;
  required: boolean;
  helpSlug: string;
};
const toItem = (r: Rec): Item => ({
  key: str(r.key),
  title: str(r.title),
  detail: str(r.detail),
  done: bool(r.done),
  required: bool(r.required),
  helpSlug: str(r.helpSlug),
});

/* ---------- the article reader ---------- */
function Reader({
  slug,
  onClose,
  onChanged,
}: {
  slug: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const art = useGet<unknown>(`${B}/articles/open?slug=${encodeURIComponent(slug)}`, [slug]);
  const act = useAction(() => {
    art.reload();
    onChanged();
  });
  const d = rec(art.data);
  const steps = asArr<string>(d.steps);
  const progress = rec(d.progress);
  const done = asArr<number>(progress.stepsDone);
  const stepPath = STEP_PATH[slug];
  const policyPath = POLICY_PATH[slug];
  const paragraphs = str(d.body)
    .split(/\n{2,}/)
    .filter(Boolean);
  return (
    <section
      aria-label={str(d.title, "Article")}
      className="space-y-3 border border-navy/30 bg-white p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-wide text-ink/55">
            {KIND_WORDS[str(d.kind)] ?? label(str(d.kind))}
          </p>
          <h3 className="text-lg font-semibold">{str(d.title, "Loading…")}</h3>
        </div>
        <Go quiet onClick={onClose}>
          Close
        </Go>
      </div>
      <Loaded q={art}>
        {() => (
          <>
            {paragraphs.map((p, i) => (
              <p key={i} className="whitespace-pre-wrap text-sm leading-relaxed text-ink/90">
                {p}
              </p>
            ))}
            {steps.length > 0 && (
              <div>
                <p className="text-sm font-medium">
                  Your steps {stepPath && `— ${num(progress.pct)}% done`}
                </p>
                <ol className="mt-1 space-y-1">
                  {steps.map((s, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      {stepPath ? (
                        <label className="flex cursor-pointer items-start gap-2">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={done.includes(i)}
                            disabled={act.busy}
                            onChange={(e) =>
                              void act.run(`${B}/${stepPath}/step`, "POST", {
                                index: i,
                                done: e.target.checked,
                              })
                            }
                          />
                          <span className={done.includes(i) ? "text-ink/55 line-through" : ""}>
                            {s}
                          </span>
                        </label>
                      ) : (
                        <span>
                          <span className="mr-1 text-ink/55">{i + 1}.</span>
                          {s}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {str(d.mediaUrl) && (
              <p className="text-sm">
                <a
                  className="text-navy underline"
                  href={str(d.mediaUrl)}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Open the attached media
                </a>
              </p>
            )}
            {str(d.transcript) && (
              <Fold title="Read the transcript">
                <p className="whitespace-pre-wrap text-sm text-ink/80">{str(d.transcript)}</p>
              </Fold>
            )}
            {policyPath && (
              <div className="border-t border-line pt-3">
                {str(progress.completedAt) ? (
                  <Banner tone="ok">You confirmed you have read this.</Banner>
                ) : (
                  <Go
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${B}/${policyPath}/acknowledge`,
                        "POST",
                        undefined,
                        "Thank you. Your confirmation is recorded.",
                      )
                    }
                  >
                    I have read and understood this
                  </Go>
                )}
              </div>
            )}
            <Notice msg={act.msg} err={act.err} />
          </>
        )}
      </Loaded>
    </section>
  );
}

/* ---------- start here ---------- */
function StartTab({
  audience,
  onOpen,
}: {
  audience: "trainer" | "administrator";
  onOpen: (slug: string) => void;
}) {
  const base = `${B}/${audience}-onboarding`;
  const first = useGet<unknown>(`${B}/first-login`);
  const list = useGet<unknown>(base);
  const home = useGet<unknown>(`${B}/home`);
  const dismiss = useAction(first.reload);
  const begin = useAction(list.reload);
  const tick = useAction(list.reload);
  const fl = rec(first.data);
  const l = rec(list.data);
  const items = asArr<Rec>(l, "items").map(toItem);
  const required = items.filter((i) => i.required);
  const left = required.filter((i) => !i.done);
  const h = rec(home.data);
  return (
    <div className="space-y-4">
      {bool(fl.show) && (
        <Banner tone="neutral" title="Welcome">
          <span>{str(fl.welcome, "Welcome. These are the first things worth doing.")}</span>
          <span className="mt-2 block">
            <Go
              quiet
              busy={dismiss.busy}
              onClick={() =>
                void dismiss.run(
                  `${B}/first-login/dismiss`,
                  "POST",
                  undefined,
                  "Welcome message hidden.",
                )
              }
            >
              Got it, hide this
            </Go>
          </span>
        </Banner>
      )}
      <Panel
        title="Your getting-started checklist"
        note="The steps marked required should be done in your first weeks."
      >
        <Loaded q={list}>
          {() =>
            items.length === 0 ? (
              <div className="space-y-2">
                <p className="text-sm text-ink/70">Your checklist has not been started.</p>
                <Go
                  busy={begin.busy}
                  onClick={() =>
                    void begin.run(`${base}/start`, "POST", undefined, "Checklist started.")
                  }
                >
                  Start my checklist
                </Go>
                <Notice msg={begin.msg} err={begin.err} />
              </div>
            ) : (
              <>
                <Tally
                  items={[
                    { k: "Done", v: `${num(l.pct)}%`, tone: bool(l.complete) ? "ok" : undefined },
                    { k: "Required steps left", v: left.length, tone: left.length ? "warn" : "ok" },
                    { k: "All steps", v: items.length },
                  ]}
                />
                {bool(l.complete) && <Banner tone="ok">Your checklist is complete.</Banner>}
                <ul className="space-y-2">
                  {items.map((i) => (
                    <li
                      key={i.key}
                      className="flex items-start gap-3 border border-line bg-white p-3 text-sm"
                    >
                      <input
                        type="checkbox"
                        aria-label={`Mark “${i.title}” ${i.done ? "not done" : "done"}`}
                        className="mt-1"
                        checked={i.done}
                        disabled={tick.busy}
                        onChange={(e) =>
                          void tick.run(`${base}/tick`, "POST", {
                            key: i.key,
                            done: e.target.checked,
                          })
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <p className={i.done ? "text-ink/55 line-through" : "font-medium"}>
                          {i.title}{" "}
                          {i.required && !i.done && <ToneBadge text="required" tone="warn" />}
                        </p>
                        {i.detail && <p className="text-xs text-ink/65">{i.detail}</p>}
                        {i.helpSlug && (
                          <button
                            type="button"
                            className="mt-1 text-xs text-navy underline"
                            onClick={() => onOpen(i.helpSlug)}
                          >
                            Open the guide for this
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                <Notice msg={tick.msg} err={tick.err} />
              </>
            )
          }
        </Loaded>
      </Panel>
      <Loaded q={home}>
        {() => (
          <>
            {asArr<Rec>(h, "continueLearning").length > 0 && (
              <Panel title="Pick up where you left off">
                <ItemList
                  rows={asArr<Rec>(h, "continueLearning")}
                  title={(r) => pick(r, "title")}
                  status={(r) => str(r.kind)}
                  meta={(r) => [{ k: "", v: pick(r, "summary") }]}
                  actions={(r) => (
                    <Go quiet onClick={() => onOpen(str(r.slug))}>
                      Continue
                    </Go>
                  )}
                />
              </Panel>
            )}
            {asArr<Rec>(h, "start").length > 0 && (
              <Panel title="Recommended for your role">
                <ItemList
                  rows={asArr<Rec>(h, "start")}
                  title={(r) => pick(r, "title")}
                  status={(r) => str(r.kind)}
                  meta={(r) => [{ k: "", v: pick(r, "summary") }]}
                  actions={(r) => (
                    <Go quiet onClick={() => onOpen(str(r.slug))}>
                      Open
                    </Go>
                  )}
                />
              </Panel>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- guides and tutorials ---------- */
function LearnTab({ onOpen }: { onOpen: (slug: string) => void }) {
  const home = useGet<unknown>(`${B}/home`);
  const [text, setText] = useState("");
  const [kind, setKind] = useState("");
  const [hits, setHits] = useState<Rec[] | null>(null);
  const find = useCall<unknown>();
  const all = asArr<Rec>(home.data, "all");
  const kinds = useMemo(
    () => Array.from(new Set(all.map((a) => str(a.kind)).filter(Boolean))),
    [all],
  );
  const shown = all.filter(
    (a) =>
      (!kind || str(a.kind) === kind) &&
      (!text.trim() ||
        `${pick(a, "title")} ${pick(a, "summary")}`
          .toLowerCase()
          .includes(text.trim().toLowerCase())),
  );
  async function search(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return setHits(null);
    const out = await find.call(`${B}/search?q=${encodeURIComponent(text.trim())}&limit=20`);
    if (out !== null) setHits(asArr<Rec>(out, "results"));
  }
  return (
    <div className="space-y-4">
      <Panel
        title="Search all help"
        note="Looks through guides, questions, fixes, videos and downloads."
      >
        <form onSubmit={(e) => void search(e)} className="space-y-2">
          <SearchBox
            value={text}
            onChange={(v) => {
              setText(v);
              if (!v) setHits(null);
            }}
            label="What do you need help with?"
            placeholder="For example: moderation, backup, marks"
          />
          <div className="flex flex-wrap gap-2">
            <Go type="submit" busy={find.busy} disabled={!text.trim()}>
              Search
            </Go>
            <Pick
              label=""
              value={kind}
              onChange={setKind}
              options={kinds.map((k) => ({ id: k, label: KIND_WORDS[k] ?? label(k) }))}
              none="All kinds"
            />
          </div>
        </form>
        {find.err && (
          <p role="alert" className="text-sm text-red-700">
            {find.err}
          </p>
        )}
        {hits && (
          <ItemList
            rows={hits}
            empty="Nothing found. Try other words, or ask a question on the next tab and the help team will answer it."
            title={(r) => pick(r, "title")}
            status={(r) => str(r.type)}
            body={(r) => <p className="text-ink/75">{pick(r, "snippet")}</p>}
            actions={(r) =>
              str(r.type) === "article" || !str(r.type) ? (
                <Go quiet onClick={() => onOpen(str(r.slug))}>
                  Open
                </Go>
              ) : (
                <span className="text-xs text-ink/60">
                  See “Questions and fixes” or “Videos and downloads”.
                </span>
              )
            }
          />
        )}
      </Panel>
      <Panel title="All guides and tutorials">
        <Loaded q={home}>
          {() => (
            <ItemList
              rows={shown}
              empty="No guides match."
              title={(r) => pick(r, "title")}
              status={(r) => KIND_WORDS[str(r.kind)] ?? str(r.kind)}
              meta={(r) => [{ k: "", v: pick(r, "summary") }]}
              actions={(r) => (
                <Go quiet onClick={() => onOpen(str(r.slug))}>
                  Open
                </Go>
              )}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- questions and fixes ---------- */
function AnswersTab() {
  const faq = useGet<unknown>(`${B}/faq`);
  const [cat, setCat] = useState("");
  const fix = useGet<unknown>(
    `${B}/troubleshooting${cat ? `?category=${encodeURIComponent(cat)}` : ""}`,
    [cat],
  );
  const [question, setQuestion] = useState("");
  const ask = useCall<Rec>();
  const feedback = useAction();
  const [said, setSaid] = useState<Record<string, boolean>>({});
  const [comment, setComment] = useState<Record<string, string>>({});
  const groups =
    faq.data && !Array.isArray(faq.data)
      ? Object.entries(rec(faq.data)).filter(([, v]) => Array.isArray(v))
      : [];
  const guides = asArr<Rec>(fix.data, "guides", "items", "rows");
  const cats = useMemo(
    () => Array.from(new Set(guides.map((g) => str(g.category)).filter(Boolean))),
    [guides],
  );
  return (
    <div className="space-y-4">
      <Panel title="Frequently asked questions" note="Answers written for your role.">
        <Loaded q={faq}>
          {() =>
            groups.length === 0 ? (
              <p className="text-sm text-ink/60">
                No questions have been answered for your role yet.
              </p>
            ) : (
              <div className="space-y-2">
                {groups.map(([group, qs]) => (
                  <section key={group}>
                    <h4 className="mb-1 text-sm font-semibold">{label(group)}</h4>
                    <div className="space-y-1">
                      {(qs as Rec[]).map((x) => (
                        <Fold key={str(x.id) || str(x.question)} title={str(x.question)}>
                          <p className="whitespace-pre-wrap text-sm text-ink/85">{str(x.answer)}</p>
                        </Fold>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )
          }
        </Loaded>
      </Panel>
      <Panel
        title="Ask a new question"
        note="If it is already answered you will be shown the answer; otherwise the help team sees it and answers."
      >
        <Field
          label="Your question"
          value={question}
          onChange={setQuestion}
          area
          rows={3}
          max={500}
        />
        <Go
          busy={ask.busy}
          disabled={question.trim().length < 10}
          onClick={async () => {
            const out = await ask.call(`${B}/faq/ask`, "POST", { question: question.trim() });
            if (out) {
              setQuestion("");
              faq.reload();
            }
          }}
        >
          Send question
        </Go>
        {ask.err && (
          <p role="alert" className="text-sm text-red-700">
            {ask.err}
          </p>
        )}
        {ask.data && (
          <Banner tone={bool(ask.data.exists) ? "neutral" : "ok"}>
            {bool(ask.data.exists)
              ? "That question is already answered above. Look under the matching heading."
              : "Thank you. The help team will answer and it will appear here."}
          </Banner>
        )}
      </Panel>
      <Panel
        title="Fixing problems"
        note="Step-by-step fixes. Tell us whether each one worked so the weak ones get rewritten."
      >
        {cats.length > 0 && (
          <Pick
            label="Problem area"
            value={cat}
            onChange={setCat}
            options={cats.map((c) => ({ id: c, label: label(c) }))}
            none="All areas"
          />
        )}
        <Loaded q={fix}>
          {() =>
            guides.length === 0 ? (
              <p className="text-sm text-ink/60">No fixes are listed yet.</p>
            ) : (
              <div className="space-y-2">
                {guides.map((g) => {
                  const slug = str(g.slug);
                  const steps = asArr<string>(g.steps).length
                    ? asArr<string>(g.steps)
                    : toLines(str(g.body));
                  return (
                    <Fold key={slug || idOf(g)} title={pick(g, "title")}>
                      {pick(g, "summary") && (
                        <p className="text-sm text-ink/70">{pick(g, "summary")}</p>
                      )}
                      <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
                        {steps.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ol>
                      {said[slug] === undefined ? (
                        <div className="mt-3 space-y-2 border-t border-line pt-2">
                          <p className="text-sm font-medium">Did this fix it?</p>
                          <Field
                            label="Anything we should add (optional)"
                            value={comment[slug] ?? ""}
                            onChange={(v) => setComment({ ...comment, [slug]: v })}
                            max={300}
                          />
                          <div className="flex gap-2">
                            {[true, false].map((helpful) => (
                              <Go
                                key={String(helpful)}
                                quiet
                                busy={feedback.busy}
                                onClick={async () => {
                                  await feedback.run(`${B}/troubleshooting/feedback`, "POST", {
                                    slug,
                                    helpful,
                                    comment: (comment[slug] ?? "").trim() || undefined,
                                  });
                                  setSaid({ ...said, [slug]: helpful });
                                }}
                              >
                                {helpful ? "Yes, it worked" : "No, still stuck"}
                              </Go>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="mt-2 text-sm text-ink/70">
                          {said[slug]
                            ? "Glad it helped."
                            : "Sorry. Use “Reach a person” and we will help directly."}
                        </p>
                      )}
                    </Fold>
                  );
                })}
              </div>
            )
          }
        </Loaded>
        <Notice msg={feedback.msg} err={feedback.err} />
      </Panel>
    </div>
  );
}

/* ---------- videos and downloads ---------- */
function MediaTab() {
  const vids = useGet<unknown>(`${B}/videos`);
  const dls = useGet<unknown>(`${B}/downloads`);
  const [slug, setSlug] = useState("");
  const watch = useGet<unknown>(
    slug ? `${B}/videos/watch?slug=${encodeURIComponent(slug)}` : null,
    [slug],
  );
  const seen = useAction(() => {
    vids.reload();
    watch.reload();
  });
  const [dlErr, setDlErr] = useState("");
  const vs = asArr<Rec>(vids.data, "videos", "items", "rows");
  const ds = asArr<Rec>(dls.data, "downloads", "items", "rows");
  const w = rec(watch.data);
  const mins = (s: number) => (s >= 60 ? `${Math.round(s / 60)} min` : `${s} sec`);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Videos" value={vs.length} />
        <Figure label="Watched" value={vs.filter((v) => bool(v.watched)).length} tone="ok" />
        <Figure label="Downloads" value={ds.length} />
      </FigureRow>
      <Panel title="Short videos" note="Every video has a written transcript you can read instead.">
        <Loaded q={vids}>
          {() => (
            <ItemList
              rows={vs}
              empty="No videos are published for your role yet."
              title={(r) => pick(r, "title")}
              status={(r) => (bool(r.watched) ? "watched" : "")}
              meta={(r) => [
                { k: "Length", v: num(r.durationSec) ? mins(num(r.durationSec)) : "" },
                { k: "About", v: pick(r, "summary") },
              ]}
              actions={(r) => (
                <Go quiet onClick={() => setSlug(slug === str(r.slug) ? "" : str(r.slug))}>
                  {slug === str(r.slug) ? "Close" : "Watch or read"}
                </Go>
              )}
            />
          )}
        </Loaded>
        {slug && (
          <Loaded q={watch}>
            {() => (
              <div className="space-y-2 border border-navy/30 bg-white p-3">
                <h4 className="font-medium">{pick(w, "title")}</h4>
                {pick(w, "mediaUrl") ? (
                  <video
                    controls
                    className="w-full max-w-xl"
                    src={pick(w, "mediaUrl")}
                    onEnded={() => void seen.run(`${B}/videos/watched`, "POST", { slug })}
                  />
                ) : (
                  <p className="text-sm text-ink/60">
                    This video file is not attached yet. Read the transcript below.
                  </p>
                )}
                <Fold title="Transcript" open>
                  <p className="whitespace-pre-wrap text-sm text-ink/85">
                    {pick(w, "transcript") || "No transcript yet."}
                  </p>
                </Fold>
                {!bool(w.watched) && (
                  <Go
                    quiet
                    busy={seen.busy}
                    onClick={() =>
                      void seen.run(`${B}/videos/watched`, "POST", { slug }, "Marked as watched.")
                    }
                  >
                    Mark as watched
                  </Go>
                )}
                <Notice msg={seen.msg} err={seen.err} />
              </div>
            )}
          </Loaded>
        )}
      </Panel>
      <Panel title="Downloads" note="Forms, checklists and templates you can keep.">
        <Loaded q={dls}>
          {() => (
            <ItemList
              rows={ds}
              empty="No downloads are published for your role yet."
              title={(r) => pick(r, "title")}
              status={(r) => str(r.format)}
              meta={(r) => [
                { k: "About", v: pick(r, "summary") },
                { k: "Size", v: num(r.sizeBytes) ? bytes(num(r.sizeBytes)) : "" },
              ]}
              actions={(r) => (
                <Go
                  quiet
                  onClick={() => {
                    setDlErr("");
                    downloadFrom(
                      `${B}/downloads/get?slug=${encodeURIComponent(str(r.slug))}`,
                      `${str(r.slug, "download")}.${str(r.format, "pdf").toLowerCase()}`,
                    ).catch((e: Error) => setDlErr(e.message));
                  }}
                >
                  Download
                </Go>
              )}
            />
          )}
        </Loaded>
        {dlErr && (
          <p role="alert" className="text-sm text-red-700">
            {dlErr}
          </p>
        )}
      </Panel>
    </div>
  );
}

/* ---------- reach a person ---------- */
function HelpTab() {
  const routes = useGet<unknown>(`${B}/escalation`);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const ticket = useCall<Rec>();
  const record = useAction();
  const rs = asArr<Rec>(routes.data, "routes");
  return (
    <div className="space-y-4">
      <Explain title="When to use this">
        Try the guides and fixes first; they are quicker. If you are still stuck, choose the route
        below that fits, or open a ticket and describe what you tried.
      </Explain>
      <Panel title="Ways to get help">
        <Loaded q={routes}>
          {() => (
            <ItemList
              rows={rs}
              empty="No help routes are set up yet."
              title={(r) => pick(r, "label")}
              status={(r) => (bool(r.available) ? "available now" : "closed now")}
              meta={(r) => [{ k: "Best for", v: pick(r, "when") }]}
              actions={(r) => (
                <Go
                  quiet
                  onClick={() =>
                    void record.run(
                      `${B}/escalation/record`,
                      "POST",
                      { route: str(r.key) },
                      "Noted. Use this route to reach the team.",
                    )
                  }
                >
                  I will use this
                </Go>
              )}
            />
          )}
        </Loaded>
        <Notice msg={record.msg} err={record.err} />
      </Panel>
      <Panel title="Open a ticket">
        <Field
          label="What is the problem?"
          value={subject}
          onChange={setSubject}
          max={120}
          required
        />
        <Field
          label="What did you try, and what happened?"
          value={body}
          onChange={setBody}
          area
          rows={5}
          max={4000}
          required
        />
        <Go
          busy={ticket.busy}
          disabled={subject.trim().length < 5 || body.trim().length < 20}
          onClick={async () => {
            const out = await ticket.call(`${B}/escalation/ticket`, "POST", {
              subject: subject.trim(),
              body: body.trim(),
            });
            if (out) {
              setSubject("");
              setBody("");
            }
          }}
        >
          Open ticket
        </Go>
        {ticket.err && (
          <p role="alert" className="text-sm text-red-700">
            {ticket.err}
          </p>
        )}
        {ticket.data && (
          <Banner tone="ok">
            Your ticket was opened
            {str(ticket.data.ticketId)
              ? ` (reference ${str(ticket.data.ticketId).slice(0, 8)})`
              : ""}
            . The team will reply in your notifications.
          </Banner>
        )}
      </Panel>
    </div>
  );
}

/* ---------- the hub ---------- */
export default function HelpHub({
  audience,
  title,
  intro,
}: {
  audience: "trainer" | "administrator";
  title: string;
  intro: string;
}) {
  const [tab, setTab] = usePersisted(`a59.help.${audience}.tab`, "start");
  const [slug, setSlug] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (slug) document.getElementById("help-reader")?.scrollIntoView({ block: "start" });
  }, [slug]);
  const checklist = useGet<unknown>(`${B}/${audience}-onboarding`, [tick]);
  const pct = num(rec(checklist.data).pct);
  const open = (s: string) => setSlug(s);
  return (
    <>
      <PageHeader title={title} intro={intro} />
      {pct > 0 && pct < 100 && (
        <div className="mt-3">
          <Banner tone="neutral">Your getting-started checklist is {pct}% done.</Banner>
        </div>
      )}
      <div id="help-reader" className="mt-4">
        {slug && (
          <Reader slug={slug} onClose={() => setSlug("")} onChanged={() => setTick(tick + 1)} />
        )}
      </div>
      <div className="mt-4">
        <Tabs tabs={TABS} value={tab} onChange={setTab} label="Help centre sections" />
        <TabPanel id={tab}>
          {tab === "start" && <StartTab key={tick} audience={audience} onOpen={open} />}
          {tab === "learn" && <LearnTab onOpen={open} />}
          {tab === "answers" && <AnswersTab />}
          {tab === "media" && <MediaTab />}
          {tab === "help" && <HelpTab />}
        </TabPanel>
      </div>
    </>
  );
}
