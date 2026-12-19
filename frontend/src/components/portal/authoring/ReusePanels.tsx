// A62 CNT — reusing lessons and being clear about rights: copies and links, licences, attribution and citations.
// Real routes (under /registry-cnt43): POST /lessons/:id/reuse, GET /lessons/:id/reuse-stale, POST /lessons/:id/reuse-refresh, GET /lessons/:id/reuse-usage,
// GET /licences, PUT|GET /lessons/:id/licence, POST /lessons/:id/licence/check-use, GET /courses/:id/unlicensed-lessons,
// PUT|GET /lessons/:id/attribution, GET /lessons/:id/attribution-check, POST /lessons/:id/citations, GET /lessons/:id/bibliography,
// POST /lessons/:id/citations/resolve, DELETE /citations/:id.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { useCourseList } from "../ui61";
import {
  NumBox,
  ResultView,
  Section,
  Stat,
  Stats,
  useOutline,
  useResult,
  whole,
  type LessonPick,
} from "../ui62";

const B = "/registry-cnt43";

/* ---------- reuse ---------- */

export function ReusePanel({ p }: { p: LessonPick }) {
  const courses = useCourseList();
  const [target, setTarget] = useState(p.courseId);
  const [mod, setMod] = useState("");
  const [mode, setMode] = useState<"copy" | "link">("copy");
  const { outline } = useOutline(target);
  const usage = useGet<unknown>(`${B}/lessons/${p.lessonId}/reuse-usage`, [p.lessonId]);
  const stale = useGet<unknown>(`${B}/lessons/${p.lessonId}/reuse-stale`, [p.lessonId]);
  const act = useAction(() => {
    usage.reload();
    stale.reload();
  });
  const outOfDate = asArr<Rec>(rec(stale.data).stale ?? rec(stale.data).copies ?? stale.data);
  const uses = asArr<Rec>(rec(usage.data).uses ?? rec(usage.data).usage ?? usage.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Use this lesson somewhere else"
        note="A copy is independent from now on. A link always shows the original, so edits to the original appear in every place that links to it."
        submit={mode === "copy" ? "Copy the lesson" : "Link the lesson"}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!mod}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/lessons/${p.lessonId}/reuse`,
              "POST",
              { targetModuleId: mod, mode },
              mode === "copy" ? "Lesson copied." : "Lesson linked.",
            )
          )
            setMod("");
        }}
      >
        <Segmented
          name="How to reuse"
          value={mode}
          onChange={setMode}
          options={[
            { id: "copy", label: "Make a copy" },
            { id: "link", label: "Link to the original" },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Into course"
            value={target}
            onChange={(v) => {
              setTarget(v);
              setMod("");
            }}
            options={courses.options}
          />
          <Select
            label="Into module"
            value={mod}
            onChange={setMod}
            options={outline.modules.map((m) => ({ id: m.id, label: m.title }))}
            none={outline.modules.length ? "Choose a module" : "This course has no modules"}
          />
        </div>
      </FormCard>
      <Section
        title="Where this lesson is used"
        note="Places that hold a copy of, or a link to, this lesson."
      >
        <Loaded q={usage}>
          {() =>
            uses.length ? (
              <ResultView data={uses} caption="Uses" max={5} />
            ) : (
              <p className="text-sm text-ink/60">This lesson has not been reused anywhere.</p>
            )
          }
        </Loaded>
      </Section>
      <Section
        title="Copies that are out of date"
        note="A copy goes out of date when the original changes after it was made. Refreshing replaces the copies' text with the original's."
      >
        <Loaded q={stale}>
          {() =>
            outOfDate.length ? (
              <>
                <Banner
                  tone="warn"
                  title={`${outOfDate.length} copy${outOfDate.length === 1 ? " is" : " copies are"} behind the original`}
                >
                  Refreshing overwrites any edits made in those copies.
                </Banner>
                <ResultView data={outOfDate} caption="Out-of-date copies" max={5} />
                <TwoStep
                  label="Refresh every out-of-date copy"
                  sure="Yes, overwrite the copies"
                  danger
                  onYes={() =>
                    void act.run(
                      `${B}/lessons/${p.lessonId}/reuse-refresh`,
                      "POST",
                      undefined,
                      "Copies refreshed.",
                    )
                  }
                />
              </>
            ) : (
              <p className="text-sm text-forest">Every copy matches the original.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- licence and attribution ---------- */

function Licence({ p }: { p: LessonPick }) {
  const cat = useGet<unknown>(`${B}/licences`);
  const cur = useGet<unknown>(`${B}/lessons/${p.lessonId}/licence`, [p.lessonId]);
  const un = useGet<unknown>(`${B}/courses/${p.courseId}/unlicensed-lessons`, [p.courseId]);
  const [lic, setLic] = useState("");
  const [url, setUrl] = useState("");
  const [use, setUse] = useState({ reuseInOtherCourse: false, modify: false, commercial: false });
  const act = useAction(() => {
    cur.reload();
    un.reload();
  });
  const check = useResult<unknown>();
  useEffect(() => {
    const c = rec(cur.data);
    setLic(str(c.licence ?? c.id));
    setUrl(str(c.licenceUrl));
  }, [cur.data]);
  const options = asArr<Rec>(cat.data).map((l) => ({
    id: str(l.id ?? l.key ?? l.code ?? l.licence),
    label: `${str(l.name ?? l.label ?? l.title ?? l.id)}${l.summary ? ` — ${str(l.summary)}` : ""}`,
  }));
  const bad = url.trim() !== "" && !/^https?:\/\/\S+$/.test(url.trim());
  const res = rec(check.data);
  const unRows = asArr<Rec>(un.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Licence of this lesson"
        note="Say what others may do with the material. Unlicensed lessons cannot be shared outside the college."
        submit="Save licence"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!lic || bad}
        onSubmit={() =>
          act.run(
            `${B}/lessons/${p.lessonId}/licence`,
            "PUT",
            { licence: lic, licenceUrl: url.trim() || null },
            "Licence saved.",
          )
        }
      >
        <Select
          label="Licence"
          value={lic}
          onChange={setLic}
          options={options}
          none={cat.busy ? "Loading licences…" : "Choose a licence"}
        />
        <Field
          label="Link to the licence text (optional)"
          value={url}
          onChange={setUrl}
          type="url"
          max={400}
        />
        {bad && (
          <p className="text-xs text-red-700">The link must start with http:// or https://.</p>
        )}
      </FormCard>
      <FormCard
        title="What am I allowed to do?"
        note="Tick what you plan to do and ask whether the licence allows it."
        submit="Check my plan"
        busy={check.busy}
        err={check.err}
        onSubmit={() => void check.run(`${B}/lessons/${p.lessonId}/licence/check-use`, "POST", use)}
      >
        <Check
          label="Use it in another course"
          checked={use.reuseInOtherCourse}
          onChange={(v) => setUse({ ...use, reuseInOtherCourse: v })}
        />
        <Check
          label="Change it"
          checked={use.modify}
          onChange={(v) => setUse({ ...use, modify: v })}
        />
        <Check
          label="Use it commercially"
          checked={use.commercial}
          onChange={(v) => setUse({ ...use, commercial: v })}
        />
        {check.data !== null && (
          <Banner
            tone={res.allowed === false || res.ok === false ? "danger" : "ok"}
            title={
              res.allowed === false || res.ok === false
                ? "The licence does not allow that"
                : "The licence allows that"
            }
          >
            {asArr<string>(res.reasons ?? res.problems)
              .map((x) => str(x))
              .join(" ") || str(res.message)}
          </Banner>
        )}
      </FormCard>
      <Section title="Lessons in this course with no licence">
        <Loaded q={un}>
          {() =>
            unRows.length ? (
              <ul className="list-disc pl-5 text-sm">
                {unRows.map((r) => (
                  <li key={str(r.id ?? r.lessonId)}>{str(r.title)}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-forest">Every lesson has a licence.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

function Attribution({ p }: { p: LessonPick }) {
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/attribution`, [p.lessonId]);
  const miss = useGet<unknown>(`${B}/lessons/${p.lessonId}/attribution-check`, [p.lessonId]);
  const [f, setF] = useState({ author: "", sourceUrl: "", text: "" });
  const [changed, setChanged] = useState(false);
  const act = useAction(() => {
    q.reload();
    miss.reload();
  });
  useEffect(() => {
    const a = rec(q.data);
    setF({ author: str(a.author), sourceUrl: str(a.sourceUrl), text: str(a.text) });
    setChanged(a.changed === true);
  }, [q.data]);
  const bad = f.sourceUrl.trim() !== "" && !/^https?:\/\/\S+$/.test(f.sourceUrl.trim());
  const m = rec(miss.data);
  const problems = asArr<string>(m.missing ?? m.problems).map((x) => str(x));
  return (
    <div className="space-y-4">
      <FormCard
        title="Credit the original author"
        note="Needed when the material comes from somewhere else."
        submit="Save credit"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={bad}
        onSubmit={() =>
          act.run(
            `${B}/lessons/${p.lessonId}/attribution`,
            "PUT",
            {
              author: f.author.trim(),
              sourceUrl: f.sourceUrl.trim() || null,
              changed,
              text: f.text.trim(),
            },
            "Credit saved.",
          )
        }
      >
        <Field
          label="Author or organisation"
          value={f.author}
          onChange={(v) => setF({ ...f, author: v })}
          max={200}
        />
        <Field
          label="Where it came from (link)"
          value={f.sourceUrl}
          onChange={(v) => setF({ ...f, sourceUrl: v })}
          type="url"
          max={500}
        />
        {bad && (
          <p className="text-xs text-red-700">The link must start with http:// or https://.</p>
        )}
        <Check label="I changed the original" checked={changed} onChange={setChanged} />
        <Field
          label="Credit line shown to learners (optional)"
          area
          rows={2}
          value={f.text}
          onChange={(v) => setF({ ...f, text: v })}
          max={800}
          hint="Leave empty to have one written from the fields above."
        />
      </FormCard>
      <Section title="Is the credit complete?">
        <Loaded q={miss}>
          {() =>
            problems.length ? (
              <Banner tone="warn" title="Something is missing">
                <ul className="list-disc pl-5">
                  {problems.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              </Banner>
            ) : (
              <Banner tone="ok" title="The credit is complete">
                Nothing is missing for the licence you chose.
              </Banner>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- citations ---------- */

const KINDS = ["book", "article", "web", "report", "standard", "video"] as const;
function Citations({ p }: { p: LessonPick }) {
  const [style, setStyle] = useState<"apa" | "harvard" | "ieee">("apa");
  const [n, setN] = useState(0);
  const bib = useGet<unknown>(`${B}/lessons/${p.lessonId}/bibliography?style=${style}`, [
    p.lessonId,
    style,
    n,
  ]);
  const [f, setF] = useState({ citeKey: "", title: "", year: "", publisher: "", url: "" });
  const [kind, setKind] = useState<(typeof KINDS)[number]>("book");
  const [authors, setAuthors] = useState<string[]>([]);
  const [text, setText] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const resolve = useResult<unknown>();
  const year = f.year.trim() === "" ? null : whole(f.year);
  const problem = !/^[\w-]{1,40}$/.test(f.citeKey)
    ? "The short name uses letters, numbers, dashes and underscores only (up to 40)."
    : !f.title.trim()
      ? "Give the title."
      : f.year.trim() !== "" && (year === null || year < 1000 || year > 2100)
        ? "The year should be four digits."
        : "";
  const entries = asArr<Rec>(rec(bib.data).entries ?? rec(bib.data).citations ?? bib.data);
  const resolved = rec(resolve.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Add a source"
        note="Give each source a short name, then write [@name] in the lesson where it is cited."
        submit="Add the source"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/lessons/${p.lessonId}/citations`,
              "POST",
              {
                citeKey: f.citeKey,
                kind,
                authors: authors.filter(Boolean),
                title: f.title.trim(),
                year,
                publisher: f.publisher.trim() || null,
                url: f.url.trim() || null,
              },
              "Source added.",
            )
          ) {
            setF({ citeKey: "", title: "", year: "", publisher: "", url: "" });
            setAuthors([]);
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Short name"
            value={f.citeKey}
            onChange={(v) => setF({ ...f, citeKey: v })}
            max={40}
            hint="For example smith2024"
          />
          <Select
            label="Kind of source"
            value={kind}
            onChange={(v) => setKind(v as (typeof KINDS)[number])}
            options={KINDS.map((k) => ({ id: k, label: words(k) }))}
          />
        </div>
        <Field label="Title" value={f.title} onChange={(v) => setF({ ...f, title: v })} max={300} />
        <LineList
          label="Authors"
          items={authors}
          onChange={setAuthors}
          max={20}
          addLabel="Add an author"
          placeholder="Surname, Initial"
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <NumBox
            label="Year"
            value={f.year}
            onChange={(v) => setF({ ...f, year: v })}
            min={1000}
            max={2100}
          />
          <Field
            label="Publisher"
            value={f.publisher}
            onChange={(v) => setF({ ...f, publisher: v })}
            max={200}
          />
          <Field label="Link" value={f.url} onChange={(v) => setF({ ...f, url: v })} max={500} />
        </div>
        {problem && <p className="text-xs text-ink/60">{problem}</p>}
      </FormCard>
      <Section
        title="Bibliography"
        action={
          <Segmented
            name="Citation style"
            value={style}
            onChange={setStyle}
            options={[
              { id: "apa", label: "APA" },
              { id: "harvard", label: "Harvard" },
              { id: "ieee", label: "IEEE" },
            ]}
          />
        }
      >
        <Loaded q={bib}>
          {() =>
            entries.length ? (
              <ItemList
                rows={entries}
                title={(r) => str(r.formatted ?? r.text ?? r.title)}
                meta={(r) => [
                  { k: "Short name", v: str(r.citeKey) },
                  { k: "Kind", v: words(str(r.kind)) },
                ]}
                actions={(r) =>
                  str(r.id) ? (
                    <TwoStep
                      label="Remove"
                      danger
                      sure="Yes, remove"
                      onYes={() =>
                        void act.run(
                          `${B}/citations/${str(r.id)}`,
                          "DELETE",
                          undefined,
                          "Source removed.",
                        )
                      }
                    />
                  ) : null
                }
              />
            ) : typeof bib.data === "string" ? (
              <pre className="whitespace-pre-wrap text-sm">{bib.data}</pre>
            ) : (
              <p className="text-sm text-ink/60">No sources yet.</p>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Check a paragraph"
        note="Paste text with [@name] marks to see how the citations will read, and which names are missing."
        submit="Resolve citations"
        busy={resolve.busy}
        err={resolve.err}
        disabled={!text.trim()}
        onSubmit={() =>
          void resolve.run(`${B}/lessons/${p.lessonId}/citations/resolve`, "POST", { text })
        }
      >
        <Field label="Text" area rows={4} value={text} onChange={setText} max={100000} />
        {resolve.data !== null && (
          <>
            {str(resolved.text ?? resolved.resolved) && (
              <p className="border border-line bg-white p-2 text-sm">
                {str(resolved.text ?? resolved.resolved)}
              </p>
            )}
            {asArr<string>(resolved.unknown ?? resolved.missing).length > 0 && (
              <Banner tone="warn" title="Names with no source">
                {asArr<string>(resolved.unknown ?? resolved.missing)
                  .map((x) => str(x))
                  .join(", ")}
              </Banner>
            )}
          </>
        )}
      </FormCard>
    </div>
  );
}

export function RightsPanel({ p }: { p: LessonPick }) {
  const [t, setT] = useState<"licence" | "credit" | "cite">("licence");
  return (
    <div className="space-y-3">
      <Segmented
        name="Rights"
        value={t}
        onChange={setT}
        options={[
          { id: "licence", label: "Licence" },
          { id: "credit", label: "Author credit" },
          { id: "cite", label: "Sources" },
        ]}
      />
      {t === "licence" && <Licence p={p} />}
      {t === "credit" && <Attribution p={p} />}
      {t === "cite" && <Citations p={p} />}
      <Stats>
        <Stat label="Lesson" value={p.lessonTitle} />
      </Stats>
    </div>
  );
}

export { Go };
