// A62 CNT — translating lessons and adapting them to a place.
// Real routes (under /registry-cnt43): GET /locales, PUT|GET /lessons/:id/translations/:locale, GET /lessons/:id/translations, GET /courses/:id/translations-outdated,
// POST /localise/preview, GET /lessons/:id/localised/:locale, GET /lessons/:id/localisation-placeholders.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Segmented, asArr, rec, str, type Rec } from "../ui57";
import { FormCard, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { ResultView, Section, useResult, type LessonPick } from "../ui62";
import SandboxedHtmlPreview from "../SandboxedHtmlPreview";

const B = "/registry-cnt43";

function useLocales() {
  const q = useGet<unknown>(`${B}/locales`);
  const list = asArr<Rec>(q.data).map((l) => ({
    id: str(l.code ?? l.id ?? l.locale),
    label: `${str(l.name ?? l.label ?? l.code)}${l.code ? ` (${str(l.code)})` : ""}`,
  }));
  const plain = asArr<string>(q.data)
    .filter((x) => typeof x === "string")
    .map((x) => ({ id: str(x), label: str(x) }));
  return { options: list.filter((l) => l.id).length ? list : plain, busy: q.busy };
}

function Translate({ p }: { p: LessonPick }) {
  const loc = useLocales();
  const have = useGet<unknown>(`${B}/lessons/${p.lessonId}/translations`, [p.lessonId]);
  const outdated = useGet<unknown>(`${B}/courses/${p.courseId}/translations-outdated`, [
    p.courseId,
  ]);
  const [locale, setLocale] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [publish, setPublish] = useState(false);
  const existing = useGet<unknown>(
    locale ? `${B}/lessons/${p.lessonId}/translations/${locale}` : null,
    [p.lessonId, locale],
  );
  const act = useAction(() => {
    have.reload();
    outdated.reload();
    existing.reload();
  });
  useEffect(() => {
    const t = rec(existing.data);
    setTitle(str(t.title));
    setBody(str(t.body));
    setPublish(t.published === true || t.publish === true);
  }, [existing.data, locale]);
  const done = asArr<Rec>(have.data);
  const old = asArr<Rec>(outdated.data);
  return (
    <div className="space-y-4">
      <Section title="Translations of this lesson">
        <Loaded q={have}>
          {() =>
            done.length ? (
              <AutoTable
                rows={done}
                caption="Translations"
                only={["locale", "title", "published", "updatedAt"]}
                max={4}
              />
            ) : (
              <p className="text-sm text-ink/60">This lesson has not been translated yet.</p>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Write or edit a translation"
        note="Pick the language, then write the title and text in it. Publish when it is ready for learners who chose that language."
        submit="Save translation"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!locale || !title.trim() || !body.trim()}
        onSubmit={() =>
          act.run(
            `${B}/lessons/${p.lessonId}/translations/${locale}`,
            "PUT",
            { title: title.trim(), body, publish },
            publish ? "Translation saved and published." : "Translation saved as a draft.",
          )
        }
      >
        <Select
          label="Language"
          value={locale}
          onChange={setLocale}
          options={loc.options}
          none={loc.busy ? "Loading languages…" : "Choose a language"}
        />
        {locale && existing.busy && <p className="text-xs text-ink/60">Loading what is saved…</p>}
        <Field label="Title in that language" value={title} onChange={setTitle} max={200} />
        <Field
          label="Lesson text in that language"
          area
          rows={12}
          value={body}
          onChange={setBody}
          max={400000}
        />
        <Check label="Publish it to learners" checked={publish} onChange={setPublish} />
      </FormCard>
      <Section
        title="Translations behind the original"
        note="These were written before the original lesson last changed."
      >
        <Loaded q={outdated}>
          {() =>
            old.length ? (
              <ResultView data={old} caption="Out-of-date translations" max={5} />
            ) : (
              <p className="text-sm text-forest">Every translation is up to date.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

function Localise({ p }: { p: LessonPick }) {
  const loc = useLocales();
  const [locale, setLocale] = useState("");
  const [text, setText] = useState("");
  const prev = useResult<unknown>();
  const view = useGet<unknown>(locale ? `${B}/lessons/${p.lessonId}/localised/${locale}` : null, [
    p.lessonId,
    locale,
  ]);
  const ph = useGet<unknown>(`${B}/lessons/${p.lessonId}/localisation-placeholders`, [p.lessonId]);
  const shown = str(rec(prev.data).text ?? rec(prev.data).preview ?? rec(prev.data).rendered);
  const holders = asArr<Rec>(rec(ph.data).placeholders ?? ph.data);
  return (
    <div className="space-y-4">
      <Select
        label="Show for"
        value={locale}
        onChange={setLocale}
        options={loc.options}
        none="Choose a place"
      />
      <FormCard
        title="Try some text"
        note="Dates, numbers and money in {{placeholders}} are shown the way people in that place write them."
        submit="Preview"
        busy={prev.busy}
        err={prev.err}
        disabled={!locale || !text.trim()}
        onSubmit={() => void prev.run(`${B}/localise/preview`, "POST", { text, locale })}
      >
        <Field
          label="Text with placeholders"
          area
          rows={4}
          value={text}
          onChange={setText}
          max={20000}
        />
        {shown ? (
          <p className="border border-line bg-white p-2 text-sm">{shown}</p>
        ) : (
          prev.data !== null && <ResultView data={prev.data} />
        )}
      </FormCard>
      <Section
        title="Placeholders in this lesson"
        note="Spots in the lesson that change with the place."
      >
        <Loaded q={ph}>
          {() =>
            holders.length ? (
              <ResultView data={holders} caption="Placeholders" max={4} />
            ) : (
              <p className="text-sm text-ink/60">This lesson has no placeholders.</p>
            )
          }
        </Loaded>
      </Section>
      {locale && (
        <Section title="This lesson for that place">
          <Loaded q={view}>
            {(v) =>
              str(rec(v).body ?? rec(v).html) ? (
                <SandboxedHtmlPreview
                  title="Translated lesson preview"
                  className="max-h-96 overflow-auto border border-line bg-white p-3 text-sm"
                  html={str(rec(v).html ?? rec(v).body)}
                />
              ) : (
                <ResultView data={v} />
              )
            }
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function TranslationPanel({ p }: { p: LessonPick }) {
  const [t, setT] = useState<"translate" | "localise">("translate");
  return (
    <div className="space-y-3">
      <Segmented
        name="Language tools"
        value={t}
        onChange={setT}
        options={[
          { id: "translate", label: "Translations" },
          { id: "localise", label: "Local formats" },
        ]}
      />
      {t === "translate" ? <Translate p={p} /> : <Localise p={p} />}
      <Banner tone="neutral">Translations are published by a person, never automatically.</Banner>
    </div>
  );
}
