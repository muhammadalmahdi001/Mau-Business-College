// A64 FIL — question translation: write a question in another language, move it through review, see what is still untranslated, and preview it as a learner would.
// Real routes (under /registry-fil38): POST|GET /questions/:id/translations, POST /translations/:id/move, GET /translations/queue,
// GET /units/:id/translation-coverage, GET /questions/:id/languages, GET /questions/:id/preview.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, RowGrid, Select, State } from "../ui60";
import { AutoTable, Choose1, useUnitOptions } from "../ui61";
import { Meter } from "../ui56";
import { Section } from "../ui62";
import { F } from "./filRoutes";
import { QuestionPick, rowsOf, useUnitQuestions } from "./filShared";

const FLOW: Record<string, string[]> = {
  draft: ["review"],
  review: ["approved", "draft"],
  approved: ["draft"],
};
const STATE_TEXT: Record<string, string> = {
  draft: "Draft",
  review: "Waiting for review",
  approved: "Approved",
};
const LOCALES = [
  { id: "sw", label: "Kiswahili (sw)" },
  { id: "fr", label: "French (fr)" },
  { id: "ar", label: "Arabic (ar)" },
  { id: "pt", label: "Portuguese (pt)" },
  { id: "es", label: "Spanish (es)" },
  { id: "so", label: "Somali (so)" },
  { id: "am", label: "Amharic (am)" },
];

export function TranslateQuestionPanel() {
  const [unitId, setUnitId] = useState("");
  const [questionId, setQuestionId] = useState("");
  const [locale, setLocale] = useState("sw");
  const [prompt, setPrompt] = useState("");
  const [opts, setOpts] = useState<Record<string, string>[]>([]);
  const [n, setN] = useState(0);
  const existing = useGet<unknown>(questionId ? F.getQuestionsTranslations(questionId) : null, [
    questionId,
    n,
  ]);
  const source = useGet<unknown>(
    questionId ? `${F.getQuestionsPreview(questionId)}?locale=` : null,
    [questionId],
  );
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(existing.data, "items", "translations");
  const src = rec(source.data);
  const srcOpts = asArr<unknown>(src.options).map((o) =>
    typeof o === "string" ? o : str(rec(o).text ?? rec(o).label),
  );
  const mine = rows.find((r) => str(r.locale) === locale);

  useEffect(() => {
    if (mine) {
      setPrompt(str(mine.prompt));
      setOpts(asArr<unknown>(mine.options).map((o) => ({ text: String(o) })));
    } else {
      setPrompt("");
      setOpts(srcOpts.map(() => ({ text: "" })));
    }
  }, [mine?.id, locale, questionId, srcOpts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const texts = opts.map((o) => (o.text ?? "").trim());
  const problem = !questionId
    ? "Choose the question."
    : !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(locale)
      ? "Use a language code such as sw or fr."
      : prompt.trim().length < 3
        ? "Translate the question text."
        : prompt.length > 5000
          ? "The question is over 5000 letters."
          : srcOpts.length && texts.length !== srcOpts.length
            ? `Translate all ${srcOpts.length} answer choices.`
            : texts.some((t) => !t) && srcOpts.length
              ? "Every answer choice needs a translation."
              : texts.some((t) => t.length > 1000)
                ? "An answer choice is over 1000 letters."
                : "";

  return (
    <div className="space-y-4">
      <Banner>
        Learners can sit the same question in their own language. Write the translation below; it
        starts as a draft and must be reviewed before learners see it. Every answer choice must be
        translated, in the same order.
      </Banner>
      <QuestionPick
        unitId={unitId}
        setUnitId={setUnitId}
        questionId={questionId}
        setQuestionId={setQuestionId}
      />
      {questionId && (
        <>
          <Loaded q={source}>
            {() => (
              <Panel title="The original question">
                <p className="whitespace-pre-wrap text-sm">{str(src.prompt ?? src.text)}</p>
                {srcOpts.length > 0 && (
                  <ol className="list-[upper-alpha] space-y-1 pl-6 text-sm">
                    {srcOpts.map((o, i) => (
                      <li key={i}>{o}</li>
                    ))}
                  </ol>
                )}
              </Panel>
            )}
          </Loaded>
          <FormCard
            title={mine ? `Edit the ${locale} translation` : "Write a translation"}
            submit="Save the translation"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={() =>
              act.run(
                F.postQuestionsTranslations(questionId),
                "POST",
                { locale, prompt: prompt.trim(), options: texts },
                "Translation saved as a draft.",
              )
            }
          >
            {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
            <Choose1 label="Language" value={locale} onChange={setLocale} options={LOCALES} />
            <Field
              label="Question text in this language"
              value={prompt}
              onChange={setPrompt}
              area
              rows={4}
              max={5000}
            />
            {srcOpts.length > 0 && (
              <RowGrid
                label="Answer choices, in the original order"
                columns={[{ key: "text", head: "Translation" }]}
                rows={opts}
                onChange={setOpts}
                blank={{ text: "" }}
                max={srcOpts.length}
              />
            )}
            {mine && (
              <p className="text-xs text-ink/60">
                Saving moves a translation that was approved back to draft.
              </p>
            )}
          </FormCard>
          <Section title="Translations of this question">
            <Loaded q={existing}>
              {() => (
                <AutoTable
                  caption="Languages"
                  rows={rows.map((r) => ({
                    Language: str(r.locale),
                    State: STATE_TEXT[str(r.status)] ?? str(r.status),
                    Updated: stamp(str(r.updatedAt)),
                  }))}
                  empty="Not translated yet."
                />
              )}
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

export function ReviewQueuePanel() {
  const [status, setStatus] = useState("review");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${F.getTranslationsQueue}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(q.data, "items", "translations");
  return (
    <div className="space-y-4">
      <Banner>
        A second person should read each translation before learners see it. Approve it, or send it
        back to draft with a word to the translator. A translation can only move one step at a time:
        draft, then review, then approved.
      </Banner>
      <Segmented
        name="tr-status"
        value={status}
        onChange={setStatus}
        options={[
          { id: "draft", label: "Drafts" },
          { id: "review", label: "To review" },
          { id: "approved", label: "Approved" },
        ]}
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nothing is in this list.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">Language: {str(r.locale)}</span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p className="mt-1 whitespace-pre-wrap">{str(r.prompt).slice(0, 300)}</p>
                  <ol className="list-[upper-alpha] pl-6 text-xs text-ink/80">
                    {asArr<unknown>(r.options).map((o, i) => (
                      <li key={i}>{String(o)}</li>
                    ))}
                  </ol>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(FLOW[str(r.status)] ?? []).map((to) => (
                      <Go
                        key={to}
                        quiet={to === "draft"}
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            F.postTranslationsMove(str(r.id)),
                            "POST",
                            { to },
                            `Moved to ${STATE_TEXT[to] ?? to}.`,
                          )
                        }
                      >
                        {to === "review"
                          ? "Send for review"
                          : to === "approved"
                            ? "Approve"
                            : "Send back to draft"}
                      </Go>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {act.err && <State tone="danger">{act.err}</State>}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </div>
  );
}

export function CoveragePanel() {
  const units = useUnitOptions();
  const [unitId, setUnitId] = useState("");
  const [locale, setLocale] = useState("sw");
  const q = useGet<unknown>(
    unitId ? `${F.getUnitsTranslationCoverage(unitId)}?locale=${locale}` : null,
    [unitId, locale],
  );
  const c = rec(q.data);
  const total = num(c.total ?? c.questions);
  const approved = num(c.approved ?? c.translated);
  const missing = rowsOf(c.missing ?? c.untranslated, "items");
  return (
    <div className="space-y-4">
      <Banner>
        How much of a unit’s question bank is translated and approved in one language, and which
        questions are still missing.
      </Banner>
      <div className="grid gap-3 sm:grid-cols-2">
        <Choose1
          label="Unit"
          value={unitId}
          onChange={setUnitId}
          options={units.options}
          none={units.busy ? "Loading units…" : "Choose a unit…"}
          wide
        />
        <Choose1 label="Language" value={locale} onChange={setLocale} options={LOCALES} />
      </div>
      {unitId && (
        <Loaded q={q}>
          {() => (
            <div className="space-y-3">
              <Tally
                items={[
                  { k: "Questions", v: total },
                  { k: "Approved", v: approved, tone: "ok" },
                  {
                    k: "Still to do",
                    v: Math.max(0, total - approved),
                    tone: total - approved > 0 ? "warn" : "ok",
                  },
                ]}
              />
              <Meter
                value={approved}
                max={Math.max(1, total)}
                label={`${total ? Math.round((approved / total) * 100) : 0}% translated and approved`}
              />
              {missing.length > 0 && (
                <AutoTable
                  caption="Not yet translated"
                  rows={missing.map((m) => ({
                    Question: str(m.prompt ?? m.text ?? m.id).slice(0, 100),
                    State: str(m.status, "missing"),
                  }))}
                />
              )}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function LanguagePreviewPanel() {
  const [unitId, setUnitId] = useState("");
  const [questionId, setQuestionId] = useState("");
  const [locale, setLocale] = useState("");
  const langs = useGet<unknown>(questionId ? F.getQuestionsLanguages(questionId) : null, [
    questionId,
  ]);
  const prev = useGet<unknown>(
    questionId ? `${F.getQuestionsPreview(questionId)}?locale=${locale}` : null,
    [questionId, locale],
  );
  const available = asArr<unknown>(
    rec(langs.data).locales ?? rec(langs.data).languages ?? langs.data,
  ).map((l) => (typeof l === "string" ? l : str(rec(l).locale)));
  const p = rec(prev.data);
  const options = asArr<unknown>(p.options).map((o) =>
    typeof o === "string" ? o : str(rec(o).text ?? rec(o).label),
  );
  const { options: qopts } = useUnitQuestions(unitId);
  return (
    <div className="space-y-4">
      <Banner>
        See a question the way a learner who chose a language would see it. Languages that are not
        approved yet do not appear for learners.
      </Banner>
      <QuestionPick
        unitId={unitId}
        setUnitId={setUnitId}
        questionId={questionId}
        setQuestionId={(v) => {
          setQuestionId(v);
          setLocale("");
        }}
      />
      {questionId && (
        <>
          <Loaded q={langs}>
            {() => (
              <Select
                label="Language"
                value={locale}
                onChange={setLocale}
                none="Original"
                options={available
                  .filter(Boolean)
                  .map((l) => ({ id: l, label: LOCALES.find((x) => x.id === l)?.label ?? l }))}
              />
            )}
          </Loaded>
          <Loaded q={prev}>
            {() => (
              <Panel title={locale ? `In ${locale}` : "Original"}>
                {str(p.fallback) === "true" && (
                  <State tone="warn">
                    This language is not approved yet, so learners would see the original.
                  </State>
                )}
                <p className="whitespace-pre-wrap text-sm">{str(p.prompt ?? p.text)}</p>
                <ol className="list-[upper-alpha] space-y-1 pl-6 text-sm">
                  {options.map((o, i) => (
                    <li key={i}>{o}</li>
                  ))}
                </ol>
              </Panel>
            )}
          </Loaded>
        </>
      )}
      <Tally items={[{ k: "Questions in this unit", v: qopts.length }]} />
    </div>
  );
}
