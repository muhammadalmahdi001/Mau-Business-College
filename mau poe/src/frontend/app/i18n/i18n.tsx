import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { DEFAULT_LABELS, DesignProvider, type Labels } from "../design";
import { en, type Key } from "./en";
import { sw } from "./sw";

export type Lang = "en" | "sw";
export type Params = Record<string, string | number | null | undefined>;
export type T = (key: Key, params?: Params) => string;

const DICT: Record<Lang, Record<string, string>> = {
  en: en as Record<string, string>,
  sw: sw as Record<string, string>,
};
const LOCALE: Record<Lang, string> = { en: "en-GB", sw: "sw-KE" };

/** `{name}` placeholders; a numeric `count` picks `key_one` / `key_other` when those exist, so plurals never depend on string tricks in screens. */
export function translate(lang: Lang, key: Key, params?: Params): string {
  const d = DICT[lang];
  const base = en as Record<string, string>;
  let k: string = key;
  if (params && typeof params.count === "number") {
    const pk = `${key}_${params.count === 1 ? "one" : "other"}`;
    if (pk in base) k = pk;
  }
  let s = d[k] ?? base[k] ?? k;
  if (params) s = s.replace(/\{(\w+)\}/g, (_, n) => (params[n] == null ? "" : String(params[n])));
  return s;
}

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: T;
  locale: string;
}
const Ctx = createContext<I18n>({
  lang: "en",
  setLang: () => {},
  t: (k, p) => translate("en", k, p),
  locale: LOCALE.en,
});
export const useI18n = () => useContext(Ctx);
export const useT = () => useContext(Ctx).t;

function readLang(): Lang {
  try {
    const v = localStorage.getItem("poe.lang");
    if (v === "sw" || v === "en") return v;
  } catch {
    /* private mode */
  }
  return typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("sw")
    ? "sw"
    : "en";
}

/** Labels the design system shows by itself, in the chosen language. Only the ones that differ from English need translating. */
function labelsFor(lang: Lang): Partial<Labels> {
  if (lang === "en") return {};
  return {
    close: "Funga",
    cancel: "Ghairi",
    loading: "Inapakia…",
    search: "Tafuta",
    noResults: "Hakuna matokeo",
    skipToContent: "Ruka hadi maudhui",
    notifications: "Arifa",
    notificationsEmpty: "Hakuna arifa bado.",
    markAllRead: "Weka zote kuwa zimesomwa",
    signOut: "Toka",
    back: "Rudi",
    next: "Endelea",
    retry: "Jaribu tena",
    today: "Leo",
    yesterday: "Jana",
    tomorrow: "Kesho",
    unread: "hazijasomwa",
    statusCovered: "Kimefunikwa",
    statusWaiting: "Kinasubiri",
    statusMissing: "Kinahitaji ushahidi",
    statusReturned: "Kimerudishwa",
    statusAccepted: "Kimekubaliwa",
    statusDraft: "Rasimu",
    language: "Lugha",
    theme: "Mwonekano",
    online: "Mtandaoni",
    offline: "Nje ya mtandao",
  };
}

export function I18nProvider({ children }: { children?: any }) {
  const [lang, setLangState] = useState<Lang>(readLang);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem("poe.lang", l);
    } catch {
      /* ignore */
    }
    document.documentElement.lang = l;
  }, []);
  const value = useMemo<I18n>(
    () => ({ lang, setLang, locale: LOCALE[lang], t: (k, p) => translate(lang, k, p) }),
    [lang, setLang],
  );
  return (
    <Ctx.Provider value={value}>
      <DesignProvider labels={{ ...DEFAULT_LABELS, ...labelsFor(lang) }} locale={LOCALE[lang]}>
        {children}
      </DesignProvider>
    </Ctx.Provider>
  );
}
