// A55 — study aids for a course: flashcards you flip and sort into "got it" and "again", revision summaries, and worked examples you reveal one step at a time.
// Only material a trainer has approved is shown. Real routes (under /registry-ai46): GET /courses/:id/flashcards?shuffle=1, /courses/:id/revision-summaries, /courses/:id/worked-examples.
// Replaces generated forms for AI008 flashcards, AI009 revision summaries and AI013 worked examples. The card sorting is kept in this page only (nothing is sent to the server).
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, TabPanel, Tabs, useGet } from "../../components/portal/ui51";
import { Pick, asRows, type Rec } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-ai46";
type Card = { front: string; back: string; topic?: string; setId: string };
type Summary = { title: string; bullets: string[]; keyTerms: string[]; readMinutes?: number };
type Example = {
  problem: string;
  steps: { n?: number; action: string; why: string }[];
  answer: string;
  check: string;
};
const TABS = [
  { id: "cards", label: "Flashcards" },
  { id: "summaries", label: "Revision summaries" },
  { id: "examples", label: "Worked examples" },
];
const NOTE =
  "Written with AI and checked by your trainer before you see it. If something looks wrong, tell your trainer.";

function Flashcards({ courseId }: { courseId: string }) {
  const [seed, setSeed] = useState(1);
  const [topic, setTopic] = useState("");
  const q = useGet<{ cards: Card[]; sets: number; notice: string }>(
    `${B}/courses/${courseId}/flashcards?shuffle=1&seed=${seed}${topic ? `&topic=${encodeURIComponent(topic)}` : ""}`,
    [courseId, seed, topic],
  );
  const [known, setKnown] = useState<Record<string, boolean>>({});
  const [flip, setFlip] = useState(false);
  const [i, setI] = useState(0);
  const [onlyAgain, setOnlyAgain] = useState(false);
  const key = (c: Card) => `${c.setId}:${c.front}`;
  const topics = useMemo(
    () => [...new Set((q.data?.cards ?? []).map((c) => c.topic).filter((x): x is string => !!x))],
    [q.data],
  );
  return (
    <Loaded q={q}>
      {(d) => {
        if (!d.cards.length)
          return (
            <EmptyState
              title="No flashcards yet"
              hint="When your trainer approves a flashcard set for this course, it appears here."
            />
          );
        const deck = onlyAgain ? d.cards.filter((c) => known[key(c)] === false) : d.cards;
        const n = deck.length;
        const idx = n ? Math.min(i, n - 1) : 0;
        const c = deck[idx];
        const gotIt = d.cards.filter((x) => known[key(x)] === true).length;
        const again = d.cards.filter((x) => known[key(x)] === false).length;
        const rate = (v: boolean) => {
          if (!c) return;
          setKnown({ ...known, [key(c)]: v });
          setFlip(false);
          setI(idx + 1 >= n ? 0 : idx + 1);
        };
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span>
                {gotIt} got it · {again} to repeat · {d.cards.length - gotIt - again} not tried
              </span>
              <button
                type="button"
                className="text-navy underline"
                onClick={() => {
                  setSeed(seed + 1);
                  setI(0);
                  setFlip(false);
                }}
              >
                Shuffle
              </button>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={onlyAgain}
                  onChange={(e) => {
                    setOnlyAgain(e.target.checked);
                    setI(0);
                    setFlip(false);
                  }}
                />
                Only the ones to repeat
              </label>
              {topics.length > 1 && (
                <label className="flex items-center gap-1">
                  Topic{" "}
                  <select
                    className="input"
                    value={topic}
                    onChange={(e) => {
                      setTopic(e.target.value);
                      setI(0);
                    }}
                  >
                    <option value="">All</option>
                    {topics.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {!c ? (
              <p className="text-sm text-ink/70">Nothing left to repeat — well done.</p>
            ) : (
              <div className="max-w-xl space-y-3">
                <button
                  type="button"
                  aria-label={
                    flip ? "Answer shown. Show the question" : "Question shown. Show the answer"
                  }
                  onClick={() => setFlip(!flip)}
                  className={`flex min-h-[10rem] w-full flex-col items-center justify-center border-2 p-6 text-center ${flip ? "border-forest bg-forest/5" : "border-navy"}`}
                >
                  <span className="text-xs uppercase tracking-wide text-ink/60">
                    {flip ? "Answer" : "Question"}
                    {c.topic ? ` · ${c.topic}` : ""}
                  </span>
                  <span className="mt-2 text-lg">{flip ? c.back : c.front}</span>
                </button>
                <p className="text-center text-xs text-ink/60" aria-live="polite">
                  Card {idx + 1} of {n}. Tap the card to turn it over.
                </p>
                {flip && (
                  <div className="flex justify-center gap-3">
                    <button type="button" className="btn-secondary" onClick={() => rate(false)}>
                      Again
                    </button>
                    <button type="button" className="btn-primary" onClick={() => rate(true)}>
                      Got it
                    </button>
                  </div>
                )}
                <div className="flex justify-between text-sm">
                  <button
                    type="button"
                    className="text-navy underline"
                    onClick={() => {
                      setI(idx === 0 ? n - 1 : idx - 1);
                      setFlip(false);
                    }}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="text-navy underline"
                    onClick={() => {
                      setI(idx + 1 >= n ? 0 : idx + 1);
                      setFlip(false);
                    }}
                  >
                    Skip
                  </button>
                </div>
              </div>
            )}
            <p className="text-xs text-ink/60">{d.notice || NOTE}</p>
          </div>
        );
      }}
    </Loaded>
  );
}

function Summaries({ courseId }: { courseId: string }) {
  const q = useGet<Rec[]>(`${B}/courses/${courseId}/revision-summaries`, [courseId]);
  return (
    <Loaded q={q}>
      {(d) => {
        const rows = asRows(d);
        return rows.length ? (
          <ul className="space-y-3">
            {rows.map((r) => {
              const p = r.payload as Summary;
              return (
                <li key={String(r.id)} className="border border-line p-4 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="font-medium">{p.title || String(r.title)}</h3>
                    {p.readMinutes ? (
                      <span className="text-xs text-ink/60">{p.readMinutes} min read</span>
                    ) : null}
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {p.bullets?.map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                  {p.keyTerms?.length > 0 && (
                    <p className="mt-3 flex flex-wrap items-center gap-1 text-xs">
                      <span className="text-ink/60">Key terms:</span>
                      {p.keyTerms.map((k) => (
                        <Badge key={k} tone="neutral">
                          {k}
                        </Badge>
                      ))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            title="No revision summaries yet"
            hint="Summaries your trainer approves for this course appear here."
          />
        );
      }}
    </Loaded>
  );
}

function ExampleCard({ title, ex }: { title: string; ex: Example }) {
  const [shown, setShown] = useState(0);
  const [ans, setAns] = useState(false);
  const all = shown >= ex.steps.length;
  return (
    <li className="border border-line p-4 text-sm">
      <h3 className="font-medium">{title}</h3>
      <p className="mt-2 whitespace-pre-wrap">{ex.problem}</p>
      <p className="mt-2 text-xs text-ink/60">
        Try it yourself first, then reveal one step at a time.
      </p>
      <ol className="mt-2 space-y-2">
        {ex.steps.slice(0, shown).map((s, i) => (
          <li key={i} className="border-l-2 border-navy pl-3">
            <p>
              <span className="font-medium">Step {s.n ?? i + 1}:</span> {s.action}
            </p>
            <p className="text-ink/70">Why: {s.why}</p>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex flex-wrap gap-3">
        {!all && (
          <button type="button" className="btn-secondary" onClick={() => setShown(shown + 1)}>
            Show step {shown + 1} of {ex.steps.length}
          </button>
        )}
        {all && !ans && (
          <button type="button" className="btn-primary" onClick={() => setAns(true)}>
            Show the answer
          </button>
        )}
        {shown > 0 && (
          <button
            type="button"
            className="text-navy underline"
            onClick={() => {
              setShown(0);
              setAns(false);
            }}
          >
            Start again
          </button>
        )}
      </div>
      {ans && (
        <div className="mt-3 border border-forest bg-forest/5 p-3">
          <p>
            <span className="font-medium">Answer:</span> {ex.answer}
          </p>
          {ex.check && <p className="mt-1 text-ink/70">How to check: {ex.check}</p>}
        </div>
      )}
    </li>
  );
}
function Examples({ courseId }: { courseId: string }) {
  const q = useGet<Rec[]>(`${B}/courses/${courseId}/worked-examples`, [courseId]);
  return (
    <Loaded q={q}>
      {(d) => {
        const rows = asRows(d);
        return rows.length ? (
          <ul className="space-y-3">
            {rows.map((r) => (
              <ExampleCard key={String(r.id)} title={String(r.title)} ex={r.payload as Example} />
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No worked examples yet"
            hint="Examples your trainer approves for this course appear here."
          />
        );
      }}
    </Loaded>
  );
}

export default function StudentStudyAids() {
  const userName = useCurrentUserName();
  const [sp, setSp] = useSearchParams();
  const [tab, setTab] = useState("cards");
  const courses = useGet<{ courseId: string; title: string }[]>("/me/courses");
  const courseId = sp.get("course") ?? courses.data?.[0]?.courseId ?? "";
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Study aids</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Revise with flashcards, short summaries and worked examples. {NOTE}
      </p>
      <div className="mt-4">
        <Loaded q={courses}>
          {(cs) =>
            !cs.length ? (
              <EmptyState
                title="No courses yet"
                hint="Once you are on a class list, study aids for your courses appear here."
              />
            ) : (
              <div className="max-w-sm">
                <Pick
                  label="Course"
                  value={courseId}
                  onChange={(v) => setSp({ course: v })}
                  options={cs.map((c) => ({ id: c.courseId, label: c.title }))}
                  none="Choose…"
                />
              </div>
            )
          }
        </Loaded>
      </div>
      {courseId && (
        <div className="mt-4">
          <PortalSection title="Revise">
            <Tabs tabs={TABS} value={tab} onChange={setTab} label="Study aids" />
            <div className="mt-4">
              <TabPanel id={tab}>
                {tab === "cards" && <Flashcards key={courseId} courseId={courseId} />}
                {tab === "summaries" && <Summaries key={courseId} courseId={courseId} />}
                {tab === "examples" && <Examples key={courseId} courseId={courseId} />}
              </TabPanel>
            </div>
          </PortalSection>
        </div>
      )}
      <RelatedTools area="studentStudyAids" />
    </PortalShell>
  );
}
