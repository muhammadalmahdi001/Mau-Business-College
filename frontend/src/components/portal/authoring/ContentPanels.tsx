// A62 CNT — writing and checking lesson content: shared editing, rich text, tables, maths, notes, version comparison, summaries, glossary and change announcements.
// Real routes (under /registry-cnt43): POST|PUT|DELETE /lessons/:id/edit-session, POST /lessons/:id/edit-session/heartbeat, POST /rich-text/preview, PUT /lessons/:id/rich-text,
// POST /tables/build, POST /text/format, POST /math/check, GET /lessons/:id/math, GET /lessons/:id/math-audit, POST|GET /lessons/:id/annotations, PUT|DELETE /annotations/:id,
// GET /lessons/:id/versions, GET /lessons/:id/compare, POST /lessons/:id/summary/draft, PUT|GET /lessons/:id/summary, PUT|GET /courses/:id/glossary, DELETE /glossary/:id,
// GET /lessons/:id/glossary-rendered, PUT|GET /lessons/:id/follow, POST /lessons/:id/announce-change.
import { useEffect, useMemo, useRef, useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import {
  Banner,
  Segmented,
  asArr,
  clip,
  label as words,
  num,
  rec,
  str,
  usePolling,
  type Rec,
} from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult, type LessonPick } from "../ui62";
import SandboxedHtmlPreview from "../SandboxedHtmlPreview";

const B = "/registry-cnt43";

/* ---------- edit together ---------- */

function EditTogether({ p }: { p: LessonPick }) {
  const open = useResult<unknown>();
  const [body, setBody] = useState("");
  const [base, setBase] = useState("");
  const [others, setOthers] = useState<Rec[]>([]);
  const [live, setLive] = useState(false);
  const act = useAction();
  const saved = useResult<unknown>();
  const dirty = live && body !== base;
  const closed = useRef(false);

  usePolling(
    async () => {
      if (!live) return;
      const h = await heart.run(`${B}/lessons/${p.lessonId}/edit-session/heartbeat`, "POST");
      if (h) setOthers(asArr<Rec>(rec(h).others));
    },
    30000,
    live,
  );
  const heart = useResult<unknown>();

  useEffect(() => {
    closed.current = false;
    setLive(false);
    setBody("");
    setBase("");
    setOthers([]);
    open.clear();
    saved.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.lessonId]);

  const start = async () => {
    const d = rec(await open.run(`${B}/lessons/${p.lessonId}/edit-session`, "POST"));
    if (open.err && !d.body && d.body !== "") return;
    if (typeof d.body === "string") {
      setBody(d.body);
      setBase(d.body);
      setOthers(asArr<Rec>(d.others));
      setLive(true);
    }
  };
  const stop = async () => {
    await act.run(
      `${B}/lessons/${p.lessonId}/edit-session`,
      "DELETE",
      undefined,
      "Editing closed.",
    );
    setLive(false);
    setOthers([]);
  };
  const save = async () => {
    const r = await saved.run(`${B}/lessons/${p.lessonId}/edit-session`, "PUT", { body });
    if (r) setBase(body);
  };
  const res = rec(saved.data);
  return (
    <div className="space-y-3">
      {!live ? (
        <Section
          title="Open the lesson for editing"
          note="Opening takes an edit lock so nobody overwrites you by accident. If another trainer is already in, you will see who and your changes are merged on save."
        >
          <div className="flex flex-wrap items-center gap-3">
            <Go busy={open.busy} onClick={() => void start()}>
              Open “{clip(p.lessonTitle, 40)}” for editing
            </Go>
            {open.err && (
              <span role="alert" className="text-sm text-red-700">
                {open.err}
              </span>
            )}
            {act.msg && (
              <span role="status" className="text-sm text-forest">
                {act.msg}
              </span>
            )}
          </div>
        </Section>
      ) : (
        <>
          {others.length > 0 && (
            <Banner
              tone="warn"
              title={`${others.length} other ${others.length === 1 ? "person is" : "people are"} editing this lesson`}
            >
              {others.map((o) => str(o.name ?? o.email ?? o.userId)).join(", ")}. Save often;
              changes are merged when possible.
            </Banner>
          )}
          <Field
            label="Lesson text"
            area
            rows={18}
            value={body}
            onChange={setBody}
            max={400000}
            hint="HTML or Markdown, exactly as stored."
          />
          <p className="text-xs text-ink/60">
            {body.length.toLocaleString()} characters · {dirty ? "unsaved changes" : "saved"}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Go busy={saved.busy} disabled={!dirty} onClick={() => void save()}>
              Save my changes
            </Go>
            <TwoStep
              label="Close without saving"
              sure="Close, lose changes"
              danger
              onYes={() => void stop()}
              disabled={!dirty}
            />
            {!dirty && (
              <Go quiet onClick={() => void stop()}>
                Finish editing
              </Go>
            )}
            {saved.err && (
              <span role="alert" className="text-sm text-red-700">
                {saved.err}
              </span>
            )}
          </div>
          {saved.data !== null && (
            <Banner
              tone={res.conflict === true || res.conflicts ? "warn" : "ok"}
              title={
                res.conflict === true || res.conflicts
                  ? "Saved, but some changes overlapped"
                  : "Saved"
              }
            >
              {res.merged === true
                ? "Your changes were merged with another editor's."
                : "Your changes are in the lesson."}
              {Array.isArray(res.conflicts) && res.conflicts.length
                ? ` ${res.conflicts.length} overlapping part(s) need a look.`
                : ""}
            </Banner>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- rich text with preview ---------- */

function RichText({ p }: { p: LessonPick }) {
  const [format, setFormat] = useState<"markdown" | "html">("markdown");
  const [content, setContent] = useState("");
  const [note, setNote] = useState("");
  const prev = useResult<unknown>();
  const act = useAction();
  const html = str(rec(prev.data).html ?? rec(prev.data).preview ?? rec(prev.data).rendered);
  const warns = asArr<string>(rec(prev.data).warnings ?? rec(prev.data).problems).map((x) =>
    str(x),
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FormCard
        title="Write"
        note="Preview shows exactly what learners will get, after unsafe parts are removed."
        submit="Save to the lesson"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!content.trim()}
        onSubmit={() =>
          act.run(
            `${B}/lessons/${p.lessonId}/rich-text`,
            "PUT",
            { format, content, ...(note.trim() ? { note: note.trim() } : {}) },
            "Lesson text saved.",
          )
        }
      >
        <Segmented
          name="Format"
          value={format}
          onChange={setFormat}
          options={[
            { id: "markdown", label: "Markdown" },
            { id: "html", label: "HTML" },
          ]}
        />
        <Field label="Content" area rows={14} value={content} onChange={setContent} max={400000} />
        <Field label="What changed (optional)" value={note} onChange={setNote} max={200} />
        <Go
          quiet
          busy={prev.busy}
          disabled={!content.trim()}
          onClick={() => void prev.run(`${B}/rich-text/preview`, "POST", { format, content })}
        >
          Preview
        </Go>
      </FormCard>
      <Section title="Preview">
        {prev.err && (
          <p role="alert" className="text-sm text-red-700">
            {prev.err}
          </p>
        )}
        {warns.length > 0 && (
          <Banner tone="warn" title="Things the preview changed or flagged">
            <ul className="list-disc pl-5">
              {warns.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </Banner>
        )}
        {html ? (
          <SandboxedHtmlPreview
            title="Lesson content preview"
            className="prose max-w-none border border-line bg-white p-3 text-sm"
            html={html}
          />
        ) : (
          <p className="text-sm text-ink/60">Press Preview to see the result.</p>
        )}
      </Section>
    </div>
  );
}

export function EditorPanel({ p }: { p: LessonPick }) {
  const [t, setT] = useState<"together" | "rich">("together");
  return (
    <div className="space-y-3">
      <Segmented
        name="Editor"
        value={t}
        onChange={setT}
        options={[
          { id: "together", label: "Edit together" },
          { id: "rich", label: "Rich text with preview" },
        ]}
      />
      {t === "together" ? <EditTogether p={p} /> : <RichText p={p} />}
    </div>
  );
}

/* ---------- tables and maths ---------- */

function TableBuilder() {
  const [source, setSource] = useState<"markdown" | "csv">("csv");
  const [content, setContent] = useState("Name,Mark\nAda,82\nJomo,74");
  const [caption, setCaption] = useState("");
  const [align, setAlign] = useState("");
  const r = useResult<unknown>();
  const fmt = useResult<unknown>();
  const [md, setMd] = useState("");
  const html = str(rec(r.data).html ?? rec(r.data).table);
  const cols = align
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  const badAlign = cols.some((c) => !["left", "right", "center"].includes(c));
  return (
    <div className="space-y-4">
      <FormCard
        title="Build an accessible table"
        note="Paste a Markdown table or CSV. The result has a caption and header cells that screen readers announce."
        submit="Build the table"
        busy={r.busy}
        err={r.err}
        disabled={!content.trim() || badAlign}
        onSubmit={() =>
          void r.run(`${B}/tables/build`, "POST", {
            source,
            content,
            ...(caption.trim() ? { caption: caption.trim() } : {}),
            ...(cols.length ? { align: cols } : {}),
          })
        }
      >
        <Segmented
          name="Table source"
          value={source}
          onChange={setSource}
          options={[
            { id: "csv", label: "CSV" },
            { id: "markdown", label: "Markdown" },
          ]}
        />
        <Field label="Table" area rows={6} value={content} onChange={setContent} max={200000} />
        <Field label="Caption (optional)" value={caption} onChange={setCaption} max={200} />
        <Field
          label="Column alignment (optional)"
          value={align}
          onChange={setAlign}
          hint="For example: left, right, center"
        />
        {badAlign && (
          <p className="text-xs text-red-700">
            Use only left, right or center, separated by commas.
          </p>
        )}
        {html && (
          <SandboxedHtmlPreview
            title="Formatted text preview"
            className="overflow-x-auto border border-line bg-white p-2 text-sm"
            html={html}
          />
        )}
        {r.data !== null && !html && <ResultView data={r.data} />}
      </FormCard>
      <FormCard
        title="Tidy Markdown"
        note="Fixes spacing, heading levels and list markers without changing the meaning."
        submit="Tidy it"
        busy={fmt.busy}
        err={fmt.err}
        disabled={!md.trim()}
        onSubmit={() => void fmt.run(`${B}/text/format`, "POST", { markdown: md })}
      >
        <Field label="Markdown" area rows={6} value={md} onChange={setMd} max={200000} />
        {fmt.data !== null && (
          <pre className="whitespace-pre-wrap border border-line bg-white p-2 text-xs">
            {str(rec(fmt.data).markdown ?? rec(fmt.data).text ?? rec(fmt.data).formatted) ||
              JSON.stringify(fmt.data, null, 2)}
          </pre>
        )}
      </FormCard>
    </div>
  );
}

function MathChecks({ p }: { p: LessonPick }) {
  const [latex, setLatex] = useState("\\frac{a}{b} + \\sqrt{x^2}");
  const [display, setDisplay] = useState(false);
  const r = useResult<unknown>();
  const audit = useGet<unknown>(`${B}/lessons/${p.lessonId}/math-audit`, [p.lessonId]);
  const lesson = useGet<unknown>(`${B}/lessons/${p.lessonId}/math`, [p.lessonId]);
  const d = rec(r.data);
  const ok = d.ok === true || d.valid === true;
  return (
    <div className="space-y-4">
      <FormCard
        title="Check a formula"
        note="Type LaTeX and see whether it will display."
        submit="Check"
        busy={r.busy}
        err={r.err}
        disabled={!latex.trim()}
        onSubmit={() => void r.run(`${B}/math/check`, "POST", { latex, display })}
      >
        <Field label="Formula (LaTeX)" value={latex} onChange={setLatex} max={2000} />
        <Check label="Show on its own line" checked={display} onChange={setDisplay} />
        {r.data !== null && (
          <Banner
            tone={ok ? "ok" : "danger"}
            title={ok ? "This formula is fine" : "This formula has a problem"}
          >
            {str(d.error ?? d.message) ||
              (ok ? "It will display as written." : "Check the brackets and commands.")}
          </Banner>
        )}
        {str(d.html ?? d.rendered) && (
          <SandboxedHtmlPreview
            title="Lesson summary preview"
            className="border border-line bg-white p-2"
            html={str(d.html ?? d.rendered)}
          />
        )}
      </FormCard>
      <Section
        title={`Maths in “${p.lessonTitle}”`}
        note="Every formula in this lesson, and whether each one displays."
      >
        <Loaded q={audit}>{(a) => <ResultView data={a} caption="Formula audit" />}</Loaded>
        <details>
          <summary className="min-h-[44px] cursor-pointer py-2 text-sm">
            Show how learners see the formulas
          </summary>
          <Loaded q={lesson}>
            {(l) => <ResultView data={l} caption="Rendered formulas" max={5} />}
          </Loaded>
        </details>
      </Section>
    </div>
  );
}

export function TextToolsPanel({ p }: { p: LessonPick }) {
  const [t, setT] = useState<"tables" | "math">("tables");
  return (
    <div className="space-y-3">
      <Segmented
        name="Tool"
        value={t}
        onChange={setT}
        options={[
          { id: "tables", label: "Tables and tidying" },
          { id: "math", label: "Formulas" },
        ]}
      />
      {t === "tables" ? <TableBuilder /> : <MathChecks p={p} />}
    </div>
  );
}

/* ---------- notes on a lesson ---------- */

export function AnnotationsPanel({ p }: { p: LessonPick }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/annotations`, [p.lessonId, n]);
  const [body, setBody] = useState("");
  const [ref, setRef] = useState("");
  const [aud, setAud] = useState<"staff" | "learners">("staff");
  const [show, setShow] = useState<"open" | "resolved" | "all">("open");
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(q.data);
  const shown = rows.filter((r) =>
    show === "all" ? true : show === "resolved" ? r.resolved === true : r.resolved !== true,
  );
  return (
    <div className="space-y-4">
      <FormCard
        title="Leave a note on this lesson"
        note="Staff notes are for trainers and quality reviewers. Learner notes appear beside the lesson."
        submit="Add the note"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!body.trim()}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/lessons/${p.lessonId}/annotations`,
              "POST",
              { body: body.trim(), audience: aud, ...(ref.trim() ? { blockRef: ref.trim() } : {}) },
              "Note added.",
            )
          ) {
            setBody("");
            setRef("");
          }
        }}
      >
        <Field label="Note" area rows={3} value={body} onChange={setBody} max={2000} />
        <Field
          label="Which part? (optional)"
          value={ref}
          onChange={setRef}
          max={80}
          hint="For example a heading or “paragraph 3”."
        />
        <Segmented
          name="Who sees it"
          value={aud}
          onChange={setAud}
          options={[
            { id: "staff", label: "Staff only" },
            { id: "learners", label: "Learners too" },
          ]}
        />
      </FormCard>
      <Section
        title="Notes"
        action={
          <Segmented
            name="Show notes"
            value={show}
            onChange={setShow}
            options={[
              { id: "open", label: "Open", count: rows.filter((r) => r.resolved !== true).length },
              { id: "resolved", label: "Resolved" },
              { id: "all", label: "All" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={shown}
              empty={show === "open" ? "No open notes." : "Nothing to show."}
              title={(r) => clip(str(r.body), 120)}
              status={(r) => (r.resolved === true ? "resolved" : "open")}
              tone={(r) => (r.resolved === true ? undefined : "warn")}
              meta={(r) => [
                { k: "By", v: str(r.authorName ?? r.author ?? rec(r.author).email) },
                { k: "For", v: words(str(r.audience)) },
                { k: "About", v: str(r.blockRef) },
                { k: "When", v: when(str(r.createdAt)) },
              ]}
              actions={(r) => (
                <span className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className="min-h-[44px] text-sm text-navy underline"
                    onClick={() =>
                      void act.run(
                        `${B}/annotations/${str(r.id)}`,
                        "PUT",
                        { resolved: r.resolved !== true },
                        r.resolved === true ? "Reopened." : "Marked resolved.",
                      )
                    }
                  >
                    {r.resolved === true ? "Reopen" : "Mark resolved"}
                  </button>
                  <TwoStep
                    label="Delete"
                    danger
                    sure="Yes, delete"
                    onYes={() =>
                      void act.run(
                        `${B}/annotations/${str(r.id)}`,
                        "DELETE",
                        undefined,
                        "Note deleted.",
                      )
                    }
                  />
                </span>
              )}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- versions ---------- */

function DiffView({ d }: { d: unknown }) {
  const o = rec(d);
  const parts = asArr<Rec>(o.diff ?? o.changes ?? o.parts ?? o.segments);
  if (!parts.length) return <ResultView data={d} caption="Differences" />;
  return (
    <div className="space-y-2">
      <Stats>
        <Stat
          label="Added"
          value={parts.filter((x) => /add|ins/.test(str(x.type ?? x.op))).length}
          tone="ok"
        />
        <Stat
          label="Removed"
          value={parts.filter((x) => /rem|del/.test(str(x.type ?? x.op))).length}
          tone="danger"
        />
        <Stat
          label="Unchanged"
          value={parts.filter((x) => /same|keep|equal/.test(str(x.type ?? x.op))).length}
        />
      </Stats>
      <div className="max-h-96 overflow-auto border border-line bg-white p-2 font-mono text-xs leading-5">
        {parts.map((x, i) => {
          const t = str(x.type ?? x.op);
          const cls = /add|ins/.test(t)
            ? "bg-green-100 text-green-900"
            : /rem|del/.test(t)
              ? "bg-red-100 text-red-900 line-through"
              : "";
          return (
            <div key={i} className={`whitespace-pre-wrap px-1 ${cls}`}>
              <span aria-hidden>{/add|ins/.test(t) ? "+ " : /rem|del/.test(t) ? "− " : "  "}</span>
              <span className="sr-only">
                {/add|ins/.test(t) ? "Added: " : /rem|del/.test(t) ? "Removed: " : ""}
              </span>
              {str(x.text ?? x.line ?? x.value)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function VersionsPanel({ p }: { p: LessonPick }) {
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/versions`, [p.lessonId]);
  const rows = asArr<Rec>(q.data);
  const options = useMemo(
    () => [
      { id: "current", label: "The lesson as it is now" },
      ...rows.map((v, i) => ({
        id: str(v.id ?? v.version ?? i),
        label: `${v.label ? `${str(v.label)} · ` : ""}${when(str(v.createdAt ?? v.savedAt))}${v.note ? ` · ${clip(str(v.note), 40)}` : ""}`,
      })),
    ],
    [rows],
  );
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("current");
  const [raw, setRaw] = useState(false);
  const [go, setGo] = useState("");
  const diff = useGet<unknown>(go || null, [go]);
  useEffect(() => {
    if (!from && rows.length) setFrom(str(rows[0].id ?? rows[0].version ?? 0));
  }, [rows, from]);
  return (
    <div className="space-y-4">
      <Section
        title="Saved versions"
        note="Every save keeps the previous text. Choose two to see what changed."
      >
        <Loaded q={q}>
          {() =>
            rows.length ? (
              <AutoTable
                rows={rows}
                caption="Versions"
                only={["label", "createdAt", "authorName", "note", "chars"]}
                max={5}
              />
            ) : (
              <p className="text-sm text-ink/60">This lesson has no earlier versions yet.</p>
            )
          }
        </Loaded>
      </Section>
      <Section title="Compare two versions">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="From (older)"
            value={from}
            onChange={setFrom}
            options={options}
            none="Choose a version"
          />
          <Select
            label="To (newer)"
            value={to}
            onChange={setTo}
            options={options}
            none="Choose a version"
          />
        </div>
        <Check label="Show raw markup instead of readable text" checked={raw} onChange={setRaw} />
        <Go
          disabled={!from || !to || from === to}
          onClick={() =>
            setGo(
              `${B}/lessons/${p.lessonId}/compare?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${raw ? "&raw=1" : ""}`,
            )
          }
        >
          Compare
        </Go>
        {from && from === to && (
          <p className="text-xs text-ink/60">Choose two different versions.</p>
        )}
        {go && <Loaded q={diff}>{(d) => <DiffView d={d} />}</Loaded>}
      </Section>
    </div>
  );
}

/* ---------- summary, glossary, follow and announce ---------- */

function SummaryEditor({ p }: { p: LessonPick }) {
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/summary`, [p.lessonId]);
  const [text, setText] = useState("");
  const [sentences, setSentences] = useState("3");
  const [auto, setAuto] = useState(false);
  const draft = useResult<unknown>();
  const act = useAction(q.reload);
  useEffect(() => {
    const s = rec(q.data);
    setText(str(s.summary));
    setAuto(s.auto === true);
  }, [q.data]);
  const drafted = str(rec(draft.data).summary ?? rec(draft.data).draft ?? rec(draft.data).text);
  return (
    <FormCard
      title="Lesson summary"
      note="A short recap shown at the top of the lesson. Draft one from the lesson text, then edit it before saving."
      submit="Save summary"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={text.trim().length < 20}
      onSubmit={() =>
        act.run(
          `${B}/lessons/${p.lessonId}/summary`,
          "PUT",
          { summary: text.trim(), auto },
          "Summary saved.",
        )
      }
    >
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Draft length"
          value={sentences}
          onChange={setSentences}
          options={[1, 2, 3, 4, 5, 6].map((n) => ({
            id: String(n),
            label: `${n} sentence${n === 1 ? "" : "s"}`,
          }))}
        />
        <Go
          quiet
          busy={draft.busy}
          onClick={async () => {
            const d = rec(
              await draft.run(`${B}/lessons/${p.lessonId}/summary/draft`, "POST", {
                sentences: Number(sentences),
              }),
            );
            const s = str(d.summary ?? d.draft ?? d.text);
            if (s) {
              setText(s);
              setAuto(true);
            }
          }}
        >
          Draft from the lesson
        </Go>
      </div>
      {draft.err && (
        <p role="alert" className="text-sm text-red-700">
          {draft.err}
        </p>
      )}
      {drafted && (
        <p className="text-xs text-ink/60">
          A draft was written for you. Read it and fix anything that is not right before saving.
        </p>
      )}
      <Field
        label="Summary"
        area
        rows={5}
        value={text}
        onChange={(v) => {
          setText(v);
          setAuto(false);
        }}
        max={1200}
        hint={`${text.trim().length}/1200 characters. At least 20.`}
      />
      {auto && <p className="text-xs text-ink/60">Marked as machine-drafted until you edit it.</p>}
    </FormCard>
  );
}

function GlossaryEditor({ p }: { p: LessonPick }) {
  const [search, setSearch] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(
    `${B}/courses/${p.courseId}/glossary?q=${encodeURIComponent(search.trim())}`,
    [p.courseId, search, n],
  );
  const rendered = useGet<unknown>(`${B}/lessons/${p.lessonId}/glossary-rendered`, [p.lessonId, n]);
  const [term, setTerm] = useState("");
  const [def, setDef] = useState("");
  const [aliases, setAliases] = useState<string[]>([]);
  const [lessons, setLessons] = useState<string[]>([p.lessonId]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(q.data);
  const clear = () => {
    setTerm("");
    setDef("");
    setAliases([]);
    setLessons([p.lessonId]);
  };
  return (
    <div className="space-y-4">
      <FormCard
        title={
          term && rows.some((r) => str(r.term).toLowerCase() === term.trim().toLowerCase())
            ? "Update a term"
            : "Add a term"
        }
        note="Terms are underlined in lessons where they are used. Saving a term that already exists updates it."
        submit="Save term"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={term.trim().length < 2 || def.trim().length < 5}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/courses/${p.courseId}/glossary`,
              "PUT",
              {
                term: term.trim(),
                definition: def.trim(),
                ...(aliases.filter(Boolean).length ? { aliases: aliases.filter(Boolean) } : {}),
                lessonIds: lessons,
              },
              "Term saved.",
            )
          )
            clear();
        }}
      >
        <Field label="Term" value={term} onChange={setTerm} max={100} />
        <Field
          label="Definition"
          area
          rows={3}
          value={def}
          onChange={setDef}
          max={800}
          hint="At least 5 characters."
        />
        <LineList
          label="Other ways it is written"
          items={aliases}
          onChange={setAliases}
          max={10}
          addLabel="Add another spelling"
          placeholder="For example an abbreviation"
        />
        <Select
          label="Underline it in"
          value={lessons.length === p.outline.lessons.length ? "all" : "this"}
          onChange={(v) =>
            setLessons(v === "all" ? p.outline.lessons.map((l) => l.id).slice(0, 50) : [p.lessonId])
          }
          options={[
            { id: "this", label: "This lesson only" },
            { id: "all", label: "Every lesson in the course (up to 50)" },
          ]}
        />
      </FormCard>
      <Section
        title="Course glossary"
        action={<Field label="Search" value={search} onChange={setSearch} />}
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No terms yet."
              title={(r) => str(r.term)}
              body={(r) => <p>{str(r.definition)}</p>}
              meta={(r) => [
                {
                  k: "Also written",
                  v: asArr<string>(r.aliases)
                    .map((x) => str(x))
                    .join(", "),
                },
              ]}
              actions={(r) => (
                <span className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="min-h-[44px] text-sm text-navy underline"
                    onClick={() => {
                      setTerm(str(r.term));
                      setDef(str(r.definition));
                      setAliases(asArr<string>(r.aliases).map((x) => str(x)));
                    }}
                  >
                    Edit
                  </button>
                  <TwoStep
                    label="Delete"
                    danger
                    sure="Yes, delete"
                    onYes={() =>
                      void act.run(
                        `${B}/glossary/${str(r.id)}`,
                        "DELETE",
                        undefined,
                        "Term deleted.",
                      )
                    }
                  />
                </span>
              )}
            />
          )}
        </Loaded>
      </Section>
      <Section title={`Terms found in “${p.lessonTitle}”`}>
        <Loaded q={rendered}>
          {(r) => (
            <ResultView
              data={r}
              caption="Glossary in this lesson"
              max={4}
              skip={["html", "body"]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

function ChangeNotice({ p }: { p: LessonPick }) {
  const f = useGet<unknown>(`${B}/lessons/${p.lessonId}/follow`, [p.lessonId]);
  const act = useAction(f.reload);
  const [prev, setPrev] = useState("");
  const [note, setNote] = useState("");
  const [force, setForce] = useState(false);
  const send = useResult<unknown>();
  const on = rec(f.data).following === true || rec(f.data).on === true;
  const res = rec(send.data);
  return (
    <div className="space-y-4">
      <Section
        title="Follow this lesson"
        note="Followers are told when the lesson changes in a way that matters."
      >
        <Loaded q={f}>
          {() => (
            <Check
              label="Tell me when this lesson changes"
              checked={on}
              onChange={(v) =>
                void act.run(
                  `${B}/lessons/${p.lessonId}/follow`,
                  "PUT",
                  { on: v },
                  v ? "You are following this lesson." : "You stopped following.",
                )
              }
            />
          )}
        </Loaded>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
      <FormCard
        title="Tell followers what changed"
        note="Paste the lesson text from before your edit. The system compares it with the lesson now and only sends a notice if the change is significant (unless you insist)."
        submit="Check and notify"
        busy={send.busy}
        err={send.err}
        disabled={!prev.trim()}
        onSubmit={() =>
          void send.run(`${B}/lessons/${p.lessonId}/announce-change`, "POST", {
            previousBody: prev,
            ...(force ? { force: true } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          })
        }
      >
        <Field
          label="Lesson text before the change"
          area
          rows={6}
          value={prev}
          onChange={setPrev}
          max={400000}
        />
        <Field label="A line for followers (optional)" value={note} onChange={setNote} max={300} />
        <Check
          label="Send a notice even if the change is small"
          checked={force}
          onChange={setForce}
        />
        {send.data !== null && (
          <Banner
            tone={res.sent === false || res.notified === 0 ? "neutral" : "ok"}
            title={res.sent === false ? "No notice sent" : "Followers notified"}
          >
            {str(res.reason ?? res.message) ||
              (res.notified !== undefined ? `${num(res.notified)} follower(s) told.` : "Done.")}
          </Banner>
        )}
      </FormCard>
    </div>
  );
}

export function SummaryGlossaryPanel({ p }: { p: LessonPick }) {
  const [t, setT] = useState<"summary" | "glossary" | "notice">("summary");
  return (
    <div className="space-y-3">
      <Segmented
        name="Section"
        value={t}
        onChange={setT}
        options={[
          { id: "summary", label: "Summary" },
          { id: "glossary", label: "Glossary" },
          { id: "notice", label: "Follow and announce" },
        ]}
      />
      {t === "summary" && <SummaryEditor p={p} />}
      {t === "glossary" && <GlossaryEditor p={p} />}
      {t === "notice" && <ChangeNotice p={p} />}
    </div>
  );
}
