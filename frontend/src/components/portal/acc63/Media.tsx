// A63 ACC — making lessons usable without sight or hearing: captions, transcripts, audio description, other languages, picture descriptions and gaps.
// Real routes (under /registry-acc42): GET /lessons/:id/alternatives, PUT /lessons/:id/captions, POST /lessons/:id/captions/check, PUT /lessons/:id/transcript,
// PUT /lessons/:id/audio-description, PUT /lessons/:id/language, GET /lessons/:id/language-coverage, GET /lessons/:id/playback,
// POST /alternatives/:id/publish, POST /alternatives/:id/unpublish, DELETE /alternatives/:id, GET /media-gaps, GET /alt-text/missing, PUT /alt-text/:id/:blockId.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, FactList, TextFile, useCourseList } from "../ui61";
import { LessonScope, ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { A } from "./accRoutes";

const LANGS = [
  { id: "en", label: "English" },
  { id: "sw", label: "Kiswahili" },
  { id: "ksl", label: "Kenyan Sign Language (video link)" },
  { id: "fr", label: "French" },
  { id: "ar", label: "Arabic" },
];
const KINDS = [
  { id: "translation", label: "Translated text" },
  { id: "sign", label: "Sign-language video" },
  { id: "easy-read", label: "Easy-read version" },
  { id: "audio", label: "Spoken version" },
];
const STATE_NOTE: Record<string, string> = {
  published: "Learners can see it.",
  draft: "Only staff can see it.",
};

function AlternativesList({
  lessonId,
  n,
  bump,
}: {
  lessonId: string;
  n: number;
  bump: () => void;
}) {
  const q = useGet<unknown>(A.alternatives(lessonId), [n]);
  const act = useAction(bump);
  const rows = asArr<Rec>(rec(q.data).alternatives ?? q.data);
  return (
    <Section
      title="What this lesson has now"
      note="Drafts are only seen by staff until you publish them."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Nothing yet. Add captions, a transcript or another version below."
            title={(r) => `${words(str(r.kind))}${r.language ? ` (${str(r.language)})` : ""}`}
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "Meaning", v: STATE_NOTE[str(r.status)] ?? "" },
              { k: "Length", v: r.body ? `${str(r.body).length} letters` : "" },
              { k: "Link", v: str(r.url) },
              { k: "Updated", v: str(r.updatedAt) ? when(str(r.updatedAt)) : "" },
            ]}
            body={(r) =>
              r.body ? (
                <p className="line-clamp-3 whitespace-pre-line text-ink/80">{str(r.body)}</p>
              ) : null
            }
            actions={(r) => (
              <>
                {str(r.status) === "published" ? (
                  <Go
                    quiet
                    onClick={() =>
                      void act.run(
                        A.unpublish(str(r.id)),
                        "POST",
                        undefined,
                        "Hidden from learners.",
                      )
                    }
                  >
                    Hide from learners
                  </Go>
                ) : (
                  <Go
                    onClick={() =>
                      void act.run(A.publish(str(r.id)), "POST", undefined, "Published.")
                    }
                  >
                    Publish
                  </Go>
                )}
                <TwoStep
                  danger
                  label="Delete"
                  sure="Yes, delete it"
                  onYes={() =>
                    void act.run(A.removeAlt(str(r.id)), "DELETE", undefined, "Deleted.")
                  }
                />
              </>
            )}
          />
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

function TextAlternative({
  title,
  note,
  path,
  check,
  needBody,
  onDone,
}: {
  title: string;
  note: string;
  path: string;
  check?: string;
  needBody: boolean;
  onDone: () => void;
}) {
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [lang, setLang] = useState("en");
  const [publish, setPublish] = useState(false);
  const act = useAction(onDone);
  const cr = useResult<unknown>();
  const urlBad = !!url.trim() && !/^https?:\/\//i.test(url.trim());
  const problem = needBody
    ? body.trim().length < 5
      ? "Write or load at least 5 letters."
      : ""
    : !body.trim() && !url.trim()
      ? "Write a description or give a link."
      : urlBad
        ? "The link must start with http:// or https://."
        : "";
  return (
    <FormCard
      title={title}
      note={note}
      submit={publish ? "Save and publish" : "Save as a draft"}
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const payload: Rec = { language: lang, publish };
        if (body.trim()) payload.body = body;
        if (url.trim()) payload.url = url.trim();
        if (
          await act.run(
            path,
            "PUT",
            payload,
            publish ? "Saved and published." : "Saved as a draft.",
          )
        )
          setBody("");
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Select label="Language" value={lang} onChange={setLang} options={LANGS} />
      <Field label="Text" value={body} onChange={setBody} area rows={8} max={200000} />
      <TextFile label="Or load it from a file" accept=".vtt,.srt,.txt" onText={(t) => setBody(t)} />
      {!needBody && (
        <Field
          label="Or a link to it"
          value={url}
          onChange={setUrl}
          max={500}
          hint={urlBad ? "Start with https://" : "For example a recorded audio-described version."}
        />
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} />{" "}
        Publish straight away
      </label>
      {check && (
        <div className="space-y-2 border-t border-line pt-2">
          <Go
            quiet
            busy={cr.busy}
            disabled={body.trim().length < 5}
            onClick={() => void cr.run(check, "POST", { body })}
          >
            Check the timing and format first
          </Go>
          {cr.err && (
            <p role="alert" className="text-sm text-red-700">
              {cr.err}
            </p>
          )}
          {cr.data !== null &&
            (asArr<unknown>(rec(cr.data).problems).length === 0 && rec(cr.data).ok !== false ? (
              <Banner tone="ok">The captions look right.</Banner>
            ) : (
              <Banner tone="warn" title="Fix these first">
                {asArr<unknown>(rec(cr.data).problems).map((p) => (
                  <p key={String(typeof p === "string" ? p : JSON.stringify(p))}>
                    {typeof p === "string" ? p : JSON.stringify(p)}
                  </p>
                ))}
              </Banner>
            ))}
          {cr.data !== null && <ResultView data={cr.data} skip={["problems"]} />}
        </div>
      )}
    </FormCard>
  );
}

function OtherLanguage({ lessonId, onDone }: { lessonId: string; onDone: () => void }) {
  const [kind, setKind] = useState("translation");
  const [lang, setLang] = useState("sw");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const act = useAction(onDone);
  const bad = !!url.trim() && !/^https?:\/\//i.test(url.trim());
  const none = !body.trim() && !url.trim();
  return (
    <FormCard
      title="Another language or format"
      note="A translation, a sign-language video, an easy-read version or a spoken version of the lesson."
      submit="Save as a draft"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={none || bad}
      onSubmit={async () => {
        const payload: Rec = { kind, language: lang };
        if (body.trim()) payload.body = body;
        if (url.trim()) payload.url = url.trim();
        if (await act.run(A.language(lessonId), "PUT", payload, "Saved as a draft.")) setBody("");
      }}
    >
      {(none || bad) && (
        <p className="text-xs text-ink/60">
          Save is off because:{" "}
          {none ? "write the text or give a link." : "the link must start with https://."}
        </p>
      )}
      <Select label="Kind" value={kind} onChange={setKind} options={KINDS} />
      <Select label="Language" value={lang} onChange={setLang} options={LANGS} />
      <Field label="Text" value={body} onChange={setBody} area rows={6} max={200000} />
      <Field label="Or a link" value={url} onChange={setUrl} max={500} />
    </FormCard>
  );
}

function Coverage({ lessonId, n }: { lessonId: string; n: number }) {
  const q = useGet<unknown>(A.coverage(lessonId), [n]);
  return (
    <Section
      title="Which languages and formats are covered"
      note="Shows what has a published version."
    >
      <Loaded q={q}>
        {(d) => {
          const rows = asArr<Rec>(rec(d).coverage ?? rec(d).languages ?? d);
          return rows.length ? (
            <AutoTable rows={rows} caption="Language coverage" max={12} />
          ) : (
            <ResultView data={d} />
          );
        }}
      </Loaded>
    </Section>
  );
}

function Playback({ lessonId }: { lessonId: string }) {
  const [lang, setLang] = useState("");
  const r = useResult<unknown>();
  return (
    <Section
      title="See what a learner gets"
      note="Shows the lesson the way a learner who needs captions or another language would receive it."
    >
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Language"
          value={lang}
          onChange={setLang}
          none="Their own language"
          options={LANGS}
        />
        <Go
          busy={r.busy}
          onClick={() => void r.run(`${A.playback(lessonId)}${lang ? `?language=${lang}` : ""}`)}
        >
          Preview
        </Go>
      </div>
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && <ResultView data={r.data} />}
    </Section>
  );
}

export function LessonMediaPanel() {
  const [scope, setScope] = useState({ courseId: "", lessonId: "" });
  const [n, setN] = useState(0);
  const bump = () => setN((x) => x + 1);
  return (
    <LessonScope value={scope} onChange={setScope}>
      {(p) => (
        <div className="space-y-4">
          <AlternativesList lessonId={p.lessonId} n={n} bump={bump} />
          <div className="grid gap-4 lg:grid-cols-2">
            <TextAlternative
              title="Captions for the video"
              note="Captions are the spoken words, timed to the video. Load a .vtt or .srt file or paste it."
              path={A.captions(p.lessonId)}
              check={A.captionCheck(p.lessonId)}
              needBody
              onDone={bump}
            />
            <TextAlternative
              title="Transcript"
              note="The same words as plain text, so people can read, search or listen with their own tools."
              path={A.transcript(p.lessonId)}
              needBody
              onDone={bump}
            />
            <TextAlternative
              title="Audio description"
              note="For blind learners: what is happening on screen when nothing is said. Write it, or link a recorded version."
              path={A.describeAudio(p.lessonId)}
              needBody={false}
              onDone={bump}
            />
            <OtherLanguage lessonId={p.lessonId} onDone={bump} />
          </div>
          <Coverage lessonId={p.lessonId} n={n} />
          <Playback lessonId={p.lessonId} />
        </div>
      )}
    </LessonScope>
  );
}

/* ---------- gaps across a course ---------- */

export function GapsPanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [lang, setLang] = useState("");
  const q = useGet<unknown>(
    `${A.mediaGaps}?${courseId ? `courseId=${courseId}&` : ""}${lang ? `language=${lang}` : ""}`,
  );
  const o = rec(q.data);
  const rows = asArr<Rec>(o.gaps ?? o.lessons ?? o.rows ?? q.data);
  return (
    <div className="space-y-4">
      <Banner>
        Lists lessons with video or audio that are missing captions, a transcript or audio
        description. Fix the longest and most used ones first.
      </Banner>
      <div className="flex flex-wrap items-end gap-3 border border-line bg-cream/40 p-3">
        <Choose1
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="All courses"
        />
        <Select label="Language" value={lang} onChange={setLang} none="Any" options={LANGS} />
        <Go quiet onClick={q.reload}>
          Refresh
        </Go>
      </div>
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Stats>
              <Stat
                label="Lessons with gaps"
                value={rows.length}
                tone={rows.length ? "warn" : "ok"}
              />
              <Stat label="Lessons checked" value={num(o.total ?? o.checked ?? o.lessonsChecked)} />
              <Stat
                label="Covered"
                value={o.coveredPct !== undefined ? `${Math.round(num(o.coveredPct))}%` : "—"}
              />
            </Stats>
            {rows.length ? (
              <AutoTable rows={rows} caption="Lessons missing alternatives" max={15} />
            ) : (
              <p className="text-sm text-ink/60">No gaps found.</p>
            )}
            <FactList data={o} skip={["gaps", "lessons", "rows"]} />
          </div>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- picture descriptions ---------- */

function AltRow({ lesson, block, onDone }: { lesson: string; block: Rec; onDone: () => void }) {
  const [text, setText] = useState(str(block.alt));
  const act = useAction(onDone);
  const id = str(block.blockId ?? block.id);
  return (
    <li className="space-y-2 border border-line bg-white p-3 text-sm">
      {str(block.url ?? block.src) && (
        <p className="break-all text-xs text-ink/60">{str(block.url ?? block.src)}</p>
      )}
      <Field
        label="What the picture shows"
        value={text}
        onChange={setText}
        max={300}
        hint="At least 3 letters. Say what matters, not “image of”."
      />
      <div className="flex flex-wrap items-center gap-3">
        <Go
          busy={act.busy}
          disabled={text.trim().length < 3}
          onClick={() =>
            void act.run(A.setAlt(lesson, id), "PUT", { alt: text.trim() }, "Description saved.")
          }
        >
          Save description
        </Go>
        {text.trim().length < 3 && (
          <span className="text-xs text-ink/60">
            Save is off until you write 3 or more letters.
          </span>
        )}
        {act.err && (
          <span role="alert" className="text-red-700">
            {act.err}
          </span>
        )}
        {act.msg && (
          <span role="status" className="text-green-800">
            {act.msg}
          </span>
        )}
      </div>
    </li>
  );
}

export function PicturesPanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${A.altMissing}${courseId ? `?courseId=${courseId}` : ""}`, [n]);
  const lessons = asArr<Rec>(rec(q.data).lessons ?? rec(q.data).missing ?? q.data);
  return (
    <div className="space-y-4">
      <Banner>
        Pictures without a description are invisible to blind learners. Each lesson below has
        pictures that still need one.
      </Banner>
      <div className="flex flex-wrap items-end gap-3 border border-line bg-cream/40 p-3">
        <Choose1
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="All my courses"
        />
        <Go quiet onClick={q.reload}>
          Refresh
        </Go>
      </div>
      <Loaded q={q}>
        {() =>
          lessons.length ? (
            <div className="space-y-4">
              {lessons.map((l, i) => {
                const blocks = asArr<Rec>(l.blocks ?? l.images ?? l.missing);
                const lid = str(l.lessonId ?? l.id);
                return (
                  <Section
                    key={lid || i}
                    title={str(l.title ?? l.lessonTitle) || `Lesson ${i + 1}`}
                    note={`${blocks.length} picture${blocks.length === 1 ? "" : "s"} to describe`}
                  >
                    <ul className="space-y-2">
                      {blocks.map((b, k) => (
                        <AltRow
                          key={str(b.blockId ?? b.id) || k}
                          lesson={lid}
                          block={b}
                          onDone={() => setN((x) => x + 1)}
                        />
                      ))}
                    </ul>
                  </Section>
                );
              })}
            </div>
          ) : (
            <Banner tone="ok">Every picture has a description.</Banner>
          )
        }
      </Loaded>
    </div>
  );
}
