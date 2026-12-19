// A62 AI — spoken lessons and what learners are offered: translations, transcripts, captions and resource recommendations.
// Real routes (under /registry-ai46): GET /courses/:id/translations, POST /courses/:id/transcripts, POST /courses/:id/transcripts/import, GET /courses/:id/transcripts, GET /transcripts/:id,
// PUT /transcripts/:id/review, POST|GET /transcripts/:id/captions, POST /captions/:id/publish, POST /courses/:id/resource-recommendations, PUT /resource-recommendations/:id.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, RowGrid, Select } from "../ui60";
import { TextFile } from "../ui61";
import { NumBox, ResultView, Section, real, useResult, whole } from "../ui62";
import type { Scope } from "./parts";

const B = "/registry-ai46";
const LANGS = [
  { id: "sw", label: "Kiswahili" },
  { id: "en", label: "English" },
  { id: "fr", label: "French" },
  { id: "ar", label: "Arabic" },
];

export function TranslationsPanel({ s }: { s: Scope }) {
  const [lang, setLang] = useState("sw");
  const q = useGet<unknown>(`${B}/courses/${s.courseId}/translations?lang=${lang}`, [
    s.courseId,
    lang,
  ]);
  return (
    <Section
      title="Machine translations of this course"
      note="What a learner who picked this language would be offered. Translations are marked as machine-made."
      action={<Select label="Language" value={lang} onChange={setLang} options={LANGS} />}
    >
      <Loaded q={q}>{(d) => <ResultView data={d} caption="Translations" max={5} />}</Loaded>
    </Section>
  );
}

function Review({ id, onDone }: { id: string; onDone: () => void }) {
  const q = useGet<unknown>(`${B}/transcripts/${id}`, [id]);
  const [segs, setSegs] = useState<Record<string, string>[]>([]);
  const act = useAction(() => {
    q.reload();
    onDone();
  });
  const t = rec(q.data);
  useEffect(() => {
    setSegs(
      asArr<Rec>(t.segments).map((x) => ({
        start: String(num(x.start)),
        end: String(num(x.end)),
        text: str(x.text),
      })),
    );
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const parsed = segs.map((x) => ({
    start: real(x.start) ?? NaN,
    end: real(x.end) ?? NaN,
    text: x.text.trim(),
  }));
  const bad = parsed.some(
    (x) => !Number.isFinite(x.start) || !Number.isFinite(x.end) || x.end <= x.start || !x.text,
  )
    ? "Every line needs a start, a later end and some text."
    : parsed.some((x, i) => i > 0 && x.start < parsed[i - 1].start)
      ? "Lines must follow each other in time."
      : "";
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <p className="text-sm">
            {str(t.mediaRef)} · {words(str(t.status))}
            {t.approvedAt ? ` · approved ${when(str(t.approvedAt))}` : ""}
          </p>
          <RowGrid
            label="Transcript lines"
            columns={[
              { key: "start", head: "Start (s)", type: "number" },
              { key: "end", head: "End (s)", type: "number" },
              { key: "text", head: "What is said" },
            ]}
            rows={segs}
            onChange={setSegs}
            blank={{ start: "", end: "", text: "" }}
            max={5000}
            addLabel="Add a line"
          />
          <p className="text-xs text-ink/60">{bad || `${segs.length} lines.`}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Go
              busy={act.busy}
              disabled={!!bad}
              onClick={() =>
                void act.run(
                  `${B}/transcripts/${id}/review`,
                  "PUT",
                  { segments: parsed, approve: false },
                  "Corrections saved.",
                )
              }
            >
              Save my corrections
            </Go>
            <Go
              quiet
              busy={act.busy}
              disabled={!!bad}
              onClick={() =>
                void act.run(
                  `${B}/transcripts/${id}/review`,
                  "PUT",
                  { segments: parsed, approve: true },
                  "Transcript approved.",
                )
              }
            >
              Save and approve
            </Go>
          </div>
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
        </div>
      )}
    </Loaded>
  );
}

function Captions({ id, s }: { id: string; s: Scope }) {
  const q = useGet<unknown>(`${B}/transcripts/${id}/captions`, [id]);
  const [fmt, setFmt] = useState<"vtt" | "srt">("vtt");
  const [draft, setDraft] = useState(false);
  const [lesson, setLesson] = useState("");
  const act = useAction(q.reload);
  const rows = asArr<Rec>(rec(q.data).captions ?? q.data);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Segmented
          name="Caption file type"
          value={fmt}
          onChange={setFmt}
          options={[
            { id: "vtt", label: "WebVTT" },
            { id: "srt", label: "SRT" },
          ]}
        />
        <Check
          label="Allow captions from a transcript nobody has approved"
          checked={draft}
          onChange={setDraft}
        />
        <Go
          busy={act.busy}
          onClick={() =>
            void act.run(
              `${B}/transcripts/${id}/captions`,
              "POST",
              { format: fmt, allowDraft: draft },
              "Captions built.",
            )
          }
        >
          Build captions
        </Go>
      </div>
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No captions built yet."
            title={(r) => `${str(r.format).toUpperCase()} · ${when(str(r.createdAt))}`}
            status={(r) => (r.publishedAt ? "published" : "not published")}
            meta={(r) => [
              { k: "Lines", v: String(num(r.cues ?? r.lines)) },
              { k: "Published on", v: str(r.lessonTitle) },
            ]}
            actions={(r) =>
              r.publishedAt ? null : (
                <span className="flex flex-wrap items-end gap-2">
                  <Select
                    label="Attach to lesson"
                    value={lesson}
                    onChange={setLesson}
                    options={s.outline.lessons.map((l) => ({ id: l.id, label: l.title }))}
                    none="Choose a lesson"
                  />
                  <Go
                    busy={act.busy}
                    disabled={!lesson}
                    onClick={() =>
                      void act.run(
                        `${B}/captions/${str(r.id)}/publish`,
                        "POST",
                        { lessonId: lesson },
                        "Captions published on the lesson.",
                      )
                    }
                  >
                    Publish
                  </Go>
                </span>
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
    </div>
  );
}

export function TranscriptsPanel({ s }: { s: Scope }) {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${B}/courses/${s.courseId}/transcripts`, [s.courseId, n]);
  const [ref, setRef] = useState("");
  const [url, setUrl] = useState("");
  const [lang, setLang] = useState("en");
  const [body, setBody] = useState("");
  const [open, setOpen] = useState("");
  const a = useResult<unknown>();
  const b = useResult<unknown>();
  const rows = asArr<Rec>(list.data);
  const urlBad = url.trim() !== "" && !/^https?:\/\/\S+$/.test(url.trim());
  return (
    <div className="space-y-4">
      <FormCard
        title="Write a transcript from a recording"
        note="The recording is turned into text by machine. Always read and correct it before use: names and technical words are often wrong."
        submit="Start the transcript"
        busy={a.busy}
        err={a.err}
        disabled={!ref.trim() || !url.trim() || urlBad}
        onSubmit={async () => {
          await a.run(`${B}/courses/${s.courseId}/transcripts`, "POST", {
            mediaRef: ref.trim(),
            audioUrl: url.trim(),
            lang,
          });
          setN((x) => x + 1);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name of the recording" value={ref} onChange={setRef} max={200} />
          <Select label="Spoken language" value={lang} onChange={setLang} options={LANGS} />
        </div>
        <Field label="Link to the audio or video file" value={url} onChange={setUrl} max={500} />
        {urlBad && (
          <p className="text-xs text-red-700">The link must start with http:// or https://.</p>
        )}
        {a.data !== null && (
          <Banner tone="ok" title="Transcript started">
            It appears in the list below when ready.
          </Banner>
        )}
      </FormCard>
      <FormCard
        title="Or bring a transcript you already have"
        note="Paste text, or choose a file, if someone has already written it."
        submit="Add the transcript"
        busy={b.busy}
        err={b.err}
        disabled={!ref.trim() || body.trim().length < 20}
        onSubmit={async () => {
          await b.run(`${B}/courses/${s.courseId}/transcripts/import`, "POST", {
            mediaRef: ref.trim(),
            body,
            lang,
          });
          setN((x) => x + 1);
        }}
      >
        <TextFile label="Transcript file" accept=".txt,.vtt,.srt" onText={(t) => setBody(t)} />
        <Field
          label="Or paste the text"
          area
          rows={6}
          value={body}
          onChange={setBody}
          max={400000}
        />
        {b.data !== null && (
          <Banner tone="ok" title="Transcript added">
            Review and approve it below.
          </Banner>
        )}
      </FormCard>
      <Section title="Transcripts in this course">
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No transcripts yet."
              title={(r) => str(r.mediaRef)}
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Language", v: str(r.lang) },
                { k: "Made", v: when(str(r.createdAt)) },
              ]}
              body={(r) =>
                open === str(r.id) ? (
                  <div className="mt-2 space-y-4 border-t border-line pt-2">
                    <Review id={str(r.id)} onDone={() => setN((x) => x + 1)} />
                    <Captions id={str(r.id)} s={s} />
                  </div>
                ) : null
              }
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  aria-expanded={open === str(r.id)}
                  onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                >
                  {open === str(r.id) ? "Close" : "Review and captions"}
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function RecommendationsPanel({ s }: { s: Scope }) {
  const [topics, setTopics] = useState<string[]>([]);
  const [lang, setLang] = useState("en");
  const [max, setMax] = useState("5");
  const r = useResult<unknown>();
  const act = useAction();
  const m = whole(max);
  const rows = asArr<Rec>(rec(r.data).recommendations ?? r.data);
  return (
    <FormCard
      title="Suggest extra reading"
      note="Resources that fit the topics a learner is working on. The learner accepts or dismisses each one."
      submit="Find resources"
      busy={r.busy}
      err={r.err}
      disabled={m === null || m < 1 || m > 20}
      onSubmit={() =>
        void r.run(`${B}/courses/${s.courseId}/resource-recommendations`, "POST", {
          ...(topics.filter(Boolean).length ? { topics: topics.filter(Boolean) } : {}),
          lang,
          max: m,
        })
      }
    >
      <LineList
        label="Topics (optional)"
        items={topics}
        onChange={setTopics}
        max={20}
        addLabel="Add a topic"
      />
      <div className="flex flex-wrap gap-3">
        <Select label="Language" value={lang} onChange={setLang} options={LANGS} />
        <NumBox label="Most to suggest" value={max} onChange={setMax} min={1} max={20} />
      </div>
      {r.data !== null && (
        <ItemList
          rows={rows}
          empty="Nothing suitable was found."
          title={(x) => str(x.title)}
          meta={(x) => [
            { k: "Why", v: str(x.reason) },
            { k: "Kind", v: words(str(x.kind)) },
          ]}
          actions={(x) => (
            <span className="flex gap-3">
              <Go
                quiet
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    `${B}/resource-recommendations/${str(x.id)}`,
                    "PUT",
                    { action: "accepted" },
                    "Accepted.",
                  )
                }
              >
                Accept
              </Go>
              <Go
                quiet
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    `${B}/resource-recommendations/${str(x.id)}`,
                    "PUT",
                    { action: "dismissed" },
                    "Dismissed.",
                  )
                }
              >
                Dismiss
              </Go>
            </span>
          )}
        />
      )}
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
    </FormCard>
  );
}
