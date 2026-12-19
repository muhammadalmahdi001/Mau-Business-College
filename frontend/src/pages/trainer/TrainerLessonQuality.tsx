// A55 — the trainer's lesson quality desk: how accessible each lesson is, whether it states learning objectives that cover the unit's outcomes, its further-reading links (with a link checker), and the course glossary.
// Real routes: GET /content/course/:id/outline; under /registry-cnt43: /courses/:id/{accessibility-check,objective-gaps,glossary}, /lessons/:id/{accessibility-check?,objectives,objective-coverage,further-reading,further-reading/check-links}, /glossary/:id.
// Replaces generated forms for CNT046 accessibility checks, CNT059 learning-objective display, CNT058 further reading and CNT056 glossaries.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection, StatCard } from "../../components/portal/Primitives";
import { CoursePicker } from "../../components/portal/TrainerPickers";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import {
  Loaded,
  Notice,
  Row,
  TabPanel,
  Tabs,
  useAction,
  useGet,
} from "../../components/portal/ui51";
import { Pick } from "../../components/portal/ui52";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { confirmAction } from "../../lib/confirmAction";
import { trainerLinks as links } from "./trainerLinks";

const B = "/registry-cnt43";
type Outline = {
  course: { id: string; title: string; unit: { learningOutcomes: string[] } };
  modules: { id: string; title: string; lessons: { id: string; title: string }[] }[];
};
type Finding = { rule: string; severity: "high" | "medium" | "low"; detail: string };
const sevTone = (s: string) =>
  (s === "high" ? "danger" : s === "medium" ? "warn" : "neutral") as "danger" | "warn" | "neutral";
const TABS = [
  { id: "a11y", label: "Accessibility" },
  { id: "objectives", label: "Learning objectives" },
  { id: "reading", label: "Further reading" },
];

/* ---------- course overview ---------- */
function CourseOverview({
  courseId,
  onPick,
}: {
  courseId: string;
  onPick: (lessonId: string) => void;
}) {
  const a = useGet<{
    lessons: number;
    averageScore: number;
    failing: { lessonId: string; title: string; score: number; high: number; total: number }[];
  }>(`${B}/courses/${courseId}/accessibility-check`, [courseId]);
  const g = useGet<{ lessonId: string; title: string }[]>(
    `${B}/courses/${courseId}/objective-gaps`,
    [courseId],
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Lessons checked" value={a.data?.lessons ?? "…"} />
        <StatCard
          label="Average accessibility score"
          value={a.data ? `${a.data.averageScore}/100` : "…"}
        />
        <StatCard label="Lessons with no objectives" value={g.data?.length ?? "…"} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <PortalSection title="Lessons that need accessibility work">
          <Loaded q={a}>
            {(d) =>
              d.failing.length ? (
                <ul className="space-y-1 text-sm">
                  {d.failing.map((l) => (
                    <li
                      key={l.lessonId}
                      className="flex justify-between gap-2 border-b border-line py-1"
                    >
                      <button
                        type="button"
                        className="text-left text-navy underline"
                        onClick={() => onPick(l.lessonId)}
                      >
                        {l.title}
                      </button>
                      <span className="text-ink/70">
                        {l.score}/100 · {l.high} serious
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink/70">
                  No lesson has a serious accessibility problem.
                </p>
              )
            }
          </Loaded>
        </PortalSection>
        <PortalSection title="Lessons without learning objectives">
          <Loaded q={g}>
            {(d) =>
              d.length ? (
                <ul className="space-y-1 text-sm">
                  {d.slice(0, 30).map((l) => (
                    <li key={l.lessonId} className="border-b border-line py-1">
                      <button
                        type="button"
                        className="text-left text-navy underline"
                        onClick={() => onPick(l.lessonId)}
                      >
                        {l.title}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink/70">
                  Every lesson states what learners will be able to do.
                </p>
              )
            }
          </Loaded>
        </PortalSection>
      </div>
    </div>
  );
}

/* ---------- per lesson ---------- */
function Accessibility({ lessonId }: { lessonId: string }) {
  const q = useGet<{ title: string; score: number; passes: boolean; findings: Finding[] }>(
    `${B}/lessons/${lessonId}/accessibility-check`,
    [lessonId],
  );
  return (
    <Loaded q={q}>
      {(r) => (
        <div className="space-y-3">
          <p className="flex items-center gap-3 text-sm">
            <span className="font-display text-2xl">{r.score}/100</span>
            <Badge tone={r.passes ? "ok" : "warn"}>{r.passes ? "Passes" : "Needs work"}</Badge>
            <button type="button" className="text-navy underline" onClick={q.reload}>
              Check again
            </button>
          </p>
          {r.findings.length ? (
            <ul className="space-y-2">
              {r.findings.map((f, i) => (
                <li key={i} className="border border-line p-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{f.rule.replace(/-/g, " ")}</span>
                    <Badge tone={sevTone(f.severity)}>{f.severity}</Badge>
                  </div>
                  <p className="mt-1 text-ink/80">{f.detail}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">Nothing to fix here.</p>
          )}
          <p className="text-xs text-ink/60">
            After fixing a lesson in the Lesson Builder, press Check again.
          </p>
        </div>
      )}
    </Loaded>
  );
}

function Objectives({ lessonId, outcomes }: { lessonId: string; outcomes: string[] }) {
  const q = useGet<{ objectives: string[]; outcomesCovered: string[] }>(
    `${B}/lessons/${lessonId}/objectives`,
    [lessonId],
  );
  const cov = useGet<{
    unitOutcomes: number;
    matched: string[];
    unmatched: string[];
    notMeasurable: string[];
  }>(`${B}/lessons/${lessonId}/objective-coverage`, [lessonId]);
  const [list, setList] = useState<string[] | null>(null);
  const [covers, setCovers] = useState<string[] | null>(null);
  const act = useAction(() => {
    q.reload();
    cov.reload();
  });
  const objs = list ?? q.data?.objectives ?? [];
  const cv = covers ?? q.data?.outcomesCovered ?? [];
  const bad = objs.some((o) => o.trim().length > 0 && o.trim().length < 3);
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-4">
          <form
            className="max-w-2xl space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              await act.run(
                `${B}/lessons/${lessonId}/objectives`,
                "PUT",
                { objectives: objs.map((o) => o.trim()).filter(Boolean), covers: cv },
                "Objectives saved.",
              );
              setList(null);
              setCovers(null);
            }}
          >
            <p className="text-sm font-medium">By the end of this lesson you will be able to…</p>
            {objs.map((o, i) => (
              <div key={i} className="flex gap-2">
                <input
                  aria-label={`Objective ${i + 1}`}
                  className="input flex-1"
                  maxLength={300}
                  placeholder="Start with a verb: explain, calculate, compare…"
                  value={o}
                  onChange={(e) => setList(objs.map((x, j) => (j === i ? e.target.value : x)))}
                />
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => setList(objs.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </div>
            ))}
            {objs.length < 10 && (
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() => setList([...objs, ""])}
              >
                Add an objective
              </button>
            )}
            {outcomes.length > 0 && (
              <fieldset className="mt-2">
                <legend className="text-sm font-medium">Unit outcomes this lesson covers</legend>
                <div className="mt-1 space-y-1">
                  {outcomes.map((o) => (
                    <label key={o} className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={cv.includes(o)}
                        onChange={(e) =>
                          setCovers(e.target.checked ? [...cv, o] : cv.filter((x) => x !== o))
                        }
                      />
                      {o}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <Notice msg={act.msg} err={act.err} />
            <button className="btn-primary disabled:opacity-50" disabled={act.busy || bad}>
              Save objectives
            </button>
          </form>
          <Loaded q={cov}>
            {(c) => (
              <div className="space-y-2 border border-line p-3 text-sm">
                <p className="font-medium">
                  Coverage of the unit's outcomes: {c.matched.length} of {c.unitOutcomes}
                </p>
                {c.unmatched.length > 0 && (
                  <div>
                    <p className="text-ink/70">Not covered by this lesson</p>
                    <ul className="list-disc pl-5">
                      {c.unmatched.map((u) => (
                        <li key={u}>{u}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {c.notMeasurable.length > 0 && (
                  <div>
                    <p className="text-ink/70">Hard to measure — try starting with a verb</p>
                    <ul className="list-disc pl-5">
                      {c.notMeasurable.map((u) => (
                        <li key={u}>{u}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </Loaded>
        </div>
      )}
    </Loaded>
  );
}

type Reading = { title: string; url?: string | null; kind?: string; note?: string };
function FurtherReading({ lessonId }: { lessonId: string }) {
  const q = useGet<{ items: Reading[] }>(`${B}/lessons/${lessonId}/further-reading`, [lessonId]);
  const [items, setItems] = useState<Reading[] | null>(null);
  const act = useAction(() => {
    q.reload();
    setItems(null);
  });
  const [links, setLinks] = useState<
    { title: string; url: string; ok: boolean; status: number }[] | null
  >(null);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState("");
  const list = items ?? q.data?.items ?? [];
  const set = (i: number, p: Partial<Reading>) =>
    setItems(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const check = async () => {
    setChecking(true);
    setErr("");
    try {
      setLinks(
        await apiFetch(`${B}/lessons/${lessonId}/further-reading/check-links`, { method: "POST" }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not check the links.");
    } finally {
      setChecking(false);
    }
  };
  const bad = list.some((i) => !i.title.trim() || (i.url && !/^https?:\/\//i.test(i.url)));
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              await act.run(
                `${B}/lessons/${lessonId}/further-reading`,
                "PUT",
                {
                  items: list.map((i) => ({
                    title: i.title.trim(),
                    url: i.url?.trim() || null,
                    kind: i.kind || "article",
                    ...(i.note?.trim() ? { note: i.note.trim() } : {}),
                  })),
                },
                "Reading list saved.",
              );
            }}
          >
            {list.map((it, i) => (
              <div
                key={i}
                className="grid gap-2 border border-line p-2 sm:grid-cols-[1fr_1fr_8rem_auto] sm:items-end"
              >
                <Row label="Title">
                  {(id) => (
                    <input
                      id={id}
                      className="input w-full"
                      maxLength={250}
                      value={it.title}
                      onChange={(e) => set(i, { title: e.target.value })}
                    />
                  )}
                </Row>
                <Row label="Link">
                  {(id) => (
                    <input
                      id={id}
                      type="url"
                      className="input w-full"
                      placeholder="https://"
                      value={it.url ?? ""}
                      onChange={(e) => set(i, { url: e.target.value })}
                    />
                  )}
                </Row>
                <Row label="Type">
                  {(id) => (
                    <select
                      id={id}
                      className="input w-full"
                      value={it.kind ?? "article"}
                      onChange={(e) => set(i, { kind: e.target.value })}
                    >
                      {["article", "book", "video", "paper", "website"].map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  )}
                </Row>
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => setItems(list.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </div>
            ))}
            {!list.length && (
              <EmptyState
                title="No further reading yet"
                hint="Add books, articles or videos that go beyond the lesson."
              />
            )}
            <div className="flex flex-wrap gap-3">
              {list.length < 30 && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setItems([...list, { title: "", url: "", kind: "article" }])}
                >
                  Add an item
                </button>
              )}
              <button className="btn-primary disabled:opacity-50" disabled={act.busy || bad}>
                Save list
              </button>
              <button
                type="button"
                className="btn-secondary disabled:opacity-50"
                disabled={checking}
                onClick={check}
              >
                {checking ? "Checking…" : "Check the links"}
              </button>
            </div>
            <Notice msg={act.msg} err={act.err || err} />
          </form>
          {links &&
            (links.length ? (
              <ul className="space-y-1 text-sm">
                {links.map((l, i) => (
                  <li key={i} className="flex justify-between gap-2 border-b border-line py-1">
                    <span>{l.title}</span>
                    <Badge tone={l.ok ? "ok" : "danger"}>
                      {l.ok ? "works" : l.status ? `error ${l.status}` : "unreachable"}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/70">There are no links to check.</p>
            ))}
        </div>
      )}
    </Loaded>
  );
}

/* ---------- glossary (course level) ---------- */
function Glossary({ courseId }: { courseId: string }) {
  const [text, setText] = useState("");
  const q = useGet<{ id: string; term: string; definition: string; aliases: string[] }[]>(
    `${B}/courses/${courseId}/glossary${text ? `?q=${encodeURIComponent(text)}` : ""}`,
    [courseId, text],
  );
  const act = useAction(() => q.reload());
  const [t, setT] = useState("");
  const [d, setD] = useState("");
  const [a, setA] = useState("");
  return (
    <div className="space-y-3">
      <form
        className="grid max-w-2xl gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act.run(
              `${B}/courses/${courseId}/glossary`,
              "PUT",
              {
                term: t.trim(),
                definition: d.trim(),
                ...(a.trim()
                  ? {
                      aliases: a
                        .split(",")
                        .map((x) => x.trim())
                        .filter(Boolean),
                    }
                  : {}),
              },
              "Term saved. It is now explained inside your lessons.",
            )
          ) {
            setT("");
            setD("");
            setA("");
          }
        }}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <Row label="Term">
            {(id) => (
              <input
                id={id}
                className="input w-full"
                maxLength={100}
                value={t}
                onChange={(e) => setT(e.target.value)}
              />
            )}
          </Row>
          <Row label="Other spellings" hint="Optional, comma-separated">
            {(id) => (
              <input
                id={id}
                className="input w-full"
                value={a}
                onChange={(e) => setA(e.target.value)}
              />
            )}
          </Row>
        </div>
        <Row label="Definition">
          {(id) => (
            <textarea
              id={id}
              rows={2}
              className="input w-full"
              maxLength={800}
              value={d}
              onChange={(e) => setD(e.target.value)}
            />
          )}
        </Row>
        <Notice msg={act.msg} err={act.err} />
        <button
          className="btn-primary w-fit disabled:opacity-50"
          disabled={act.busy || t.trim().length < 2 || d.trim().length < 5}
        >
          Save term
        </button>
      </form>
      <input
        aria-label="Search the glossary"
        placeholder="Search the glossary"
        className="input w-64"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Loaded q={q}>
        {(rows) =>
          rows.length ? (
            <dl className="space-y-2">
              {rows.map((r) => (
                <div key={r.id} className="border border-line p-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="font-medium">
                      {r.term}
                      {r.aliases.length ? (
                        <span className="ml-2 text-xs font-normal text-ink/60">
                          also: {r.aliases.join(", ")}
                        </span>
                      ) : null}
                    </dt>
                    <button
                      type="button"
                      className="text-red-800 underline"
                      onClick={async () => {
                        if (await confirmAction(`Delete the term "${r.term}"?`))
                          await act.run(
                            `${B}/glossary/${r.id}`,
                            "DELETE",
                            undefined,
                            "Term deleted.",
                          );
                      }}
                    >
                      Delete
                    </button>
                  </div>
                  <dd className="mt-1 text-ink/80">{r.definition}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <EmptyState
              title="No glossary terms"
              hint="Terms you add are explained to learners wherever they appear in your lessons."
            />
          )
        }
      </Loaded>
    </div>
  );
}

export default function TrainerLessonQuality() {
  const userName = useCurrentUserName();
  const [courseId, setCourseId] = useState("");
  const [lessonId, setLessonId] = useState("");
  const [tab, setTab] = useState("a11y");
  const [area, setArea] = useState<"lesson" | "glossary">("lesson");
  const outline = useGet<Outline>(courseId ? `/content/course/${courseId}/outline` : null, [
    courseId,
  ]);
  const lessons = (outline.data?.modules ?? []).flatMap((m) =>
    m.lessons.map((l) => ({ id: l.id, label: `${m.title} — ${l.title}` })),
  );
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Lesson quality</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Check that your lessons work for every learner: accessible, clear about what they teach,
        with working further reading and a glossary. To edit a lesson itself, use the Lesson
        Builder.
      </p>
      <div className="mt-4 max-w-md">
        <CoursePicker
          value={courseId}
          onChange={(id) => {
            setCourseId(id);
            setLessonId("");
          }}
        />
      </div>
      {!courseId ? (
        <div className="mt-4">
          <EmptyState
            title="Choose a course"
            hint="Pick one of your courses to review its lessons."
          />
        </div>
      ) : (
        <>
          <div className="mt-4">
            <PortalSection title="Course overview">
              <CourseOverview
                courseId={courseId}
                onPick={(id) => {
                  setLessonId(id);
                  setArea("lesson");
                }}
              />
            </PortalSection>
          </div>
          <div className="mt-4 flex gap-2 text-sm">
            {(["lesson", "glossary"] as const).map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={area === x}
                onClick={() => setArea(x)}
                className={`border px-3 py-1 ${area === x ? "border-navy bg-navy text-white" : "border-line"}`}
              >
                {x === "lesson" ? "One lesson" : "Course glossary"}
              </button>
            ))}
          </div>
          {area === "glossary" ? (
            <div className="mt-3">
              <PortalSection title="Glossary">
                <Glossary courseId={courseId} />
              </PortalSection>
            </div>
          ) : (
            <div className="mt-3">
              <PortalSection title="One lesson">
                <div className="max-w-xl">
                  <Pick
                    label="Lesson"
                    value={lessonId}
                    onChange={setLessonId}
                    options={lessons}
                    none={outline.busy ? "Loading…" : "Choose a lesson…"}
                  />
                </div>
                {lessonId ? (
                  <div className="mt-4 space-y-4">
                    <Tabs tabs={TABS} value={tab} onChange={setTab} label="Lesson checks" />
                    <TabPanel id={tab}>
                      {tab === "a11y" && <Accessibility key={lessonId} lessonId={lessonId} />}
                      {tab === "objectives" && (
                        <Objectives
                          key={lessonId}
                          lessonId={lessonId}
                          outcomes={outline.data?.course.unit.learningOutcomes ?? []}
                        />
                      )}
                      {tab === "reading" && <FurtherReading key={lessonId} lessonId={lessonId} />}
                    </TabPanel>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-ink/70">
                    Choose a lesson above, or click one in the course overview.
                  </p>
                )}
              </PortalSection>
            </div>
          )}
        </>
      )}
      <RelatedTools area="trainerLessonQuality" />
    </PortalShell>
  );
}
