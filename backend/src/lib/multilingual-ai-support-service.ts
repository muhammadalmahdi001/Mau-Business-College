// A46 AI098 — AI-powered multilingual support: a person saves a preferred language (English, Kiswahili, French, Spanish, Portuguese, German); AI help answers in that language, or the one they wrote in if clearly detected. Machine-translated answers carry a notice, and for fees, appeals, results and other official matters the notice says the English text is official. Course terms stay in their original form.
import * as K from "./a46-ai-kit.js";
import {
  chooseReplyLanguage,
  multilingualNotice,
  multilingualProblem,
  HIGH_STAKES,
} from "./a46-ai2-rules.js";
import {
  detectLanguage,
  translatePrompt,
  checkTranslation,
  LANG_NAMES,
  LANGS,
} from "./a46-ai-rules.js";

export const supported = () => LANGS.map((l) => ({ code: l, name: LANG_NAMES[l] }));
export async function setPreference(actor: K.Actor, lang: string, secondary?: string | null) {
  const p = multilingualProblem(lang) ?? (secondary ? multilingualProblem(secondary) : null);
  if (p) return K.fail(400, p);
  return K.prisma.a46LanguagePref.upsert({
    where: { userId: actor.id },
    create: { userId: actor.id, lang, secondary: secondary ?? null },
    update: { lang, secondary: secondary ?? null, updatedAt: new Date() },
  });
}
export async function preference(actor: K.Actor) {
  return (
    (await K.prisma.a46LanguagePref.findUnique({ where: { userId: actor.id } })) ?? {
      userId: actor.id,
      lang: "en",
      secondary: null,
    }
  );
}
/** Puts an English answer into the person's language, checked, with the notice they need. If AI is unavailable the English text is returned with a note. */
export async function localise(
  actor: K.Actor,
  text: string,
  opts: { lang?: string; question?: string; protect?: string[] } = {},
  ask?: K.Ask,
) {
  const pref = await K.prisma.a46LanguagePref.findUnique({ where: { userId: actor.id } });
  const pick = chooseReplyLanguage({
    pref: opts.lang ?? pref?.lang,
    detected: opts.question ? detectLanguage(opts.question) : null,
  });
  const high = HIGH_STAKES.test(`${text} ${opts.question ?? ""}`);
  if (pick.lang === "en")
    return { lang: "en", text, translated: false, notice: null, why: pick.why };
  try {
    const p = translatePrompt(text, pick.lang, opts.protect ?? []);
    const out = await K.callModel({
      actor,
      code: "AI098",
      feature: "practice-generator",
      system: p.system,
      prompt: p.prompt,
      maxTokens: 1500,
      contentType: "translated_answer",
      ask,
      cacheSafe: true,
    });
    const r = checkTranslation(text, out.text, pick.lang, opts.protect ?? []);
    if (!r.ok)
      return {
        lang: "en",
        text,
        translated: false,
        notice: `A ${LANG_NAMES[pick.lang]} version could not be checked, so the English text is shown.`,
        why: r.problems[0],
      };
    return {
      lang: pick.lang,
      text: r.value.text,
      translated: true,
      notice: multilingualNotice(pick.lang, true, high),
      why: pick.why,
      warnings: r.warnings,
      disclosure: out.disclosure,
    };
  } catch (e) {
    return {
      lang: "en",
      text,
      translated: false,
      notice: `${LANG_NAMES[pick.lang]} is not available right now (${(e as Error).message}); the English text is shown.`,
      why: pick.why,
    };
  }
}
export async function usage(actor: K.Actor) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL"].includes(actor.role))
    return K.fail(403, "Not for your role.");
  const g = await K.prisma.a46LanguagePref.groupBy({ by: ["lang"], _count: { _all: true } });
  return g.map((x) => ({
    lang: x.lang,
    name: LANG_NAMES[x.lang] ?? x.lang,
    people: x._count._all,
  }));
}
