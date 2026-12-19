// Spaced review using the SM-2 algorithm (Wozniak, 1990), so a learner is reminded to revisit
// features just before they are likely to forget how to use them.
import { VErr } from "../util.mjs";
import { addDays, clamp, dayKey } from "./util.mjs";

export const newCard = (featureId, day) => ({
  featureId,
  ease: 2.5,
  interval: 0,
  reps: 0,
  due: day,
  lapses: 0,
  last: null,
  history: [],
});

/**
 * SM-2 update. `quality` is the learner's self-rating, 0..5:
 * 0-2 = could not do it (reset), 3 = barely, 4 = good, 5 = easy.
 */
export function sm2(card, quality, today) {
  if (!Number.isInteger(quality) || quality < 0 || quality > 5)
    throw new VErr("quality must be a whole number from 0 to 5");
  let { ease, interval, reps, lapses } = card;
  if (quality < 3) {
    reps = 0;
    interval = 1;
    lapses += 1;
  } else {
    reps += 1;
    interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(interval * ease);
  }
  ease = Math.max(1.3, ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
  return {
    ...card,
    ease: Math.round(ease * 100) / 100,
    interval,
    reps,
    lapses,
    due: addDays(today, interval),
    last: today,
    history: [...card.history, { day: today, quality, interval }].slice(-30),
  };
}

export function dueCards(cards, today) {
  return cards
    .filter((c) => c.due <= today)
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.ease - b.ease));
}

export function readStore(S) {
  return S.get("reviews") || { cards: [], log: [] };
}

/** Add a card the first time a learner successfully runs a feature (idempotent). */
export function ensureCard(S, featureId, now, tzOffsetMin = 0) {
  const st = readStore(S);
  if (st.cards.some((c) => c.featureId === featureId)) return false;
  const today = dayKey(now.toISOString(), tzOffsetMin);
  st.cards.push(newCard(featureId, addDays(today, 1)));
  S.put("reviews", st);
  return true;
}

export function rate(S, featureId, quality, now, tzOffsetMin = 0) {
  const st = readStore(S);
  const today = dayKey(now.toISOString(), tzOffsetMin);
  const i = st.cards.findIndex((c) => c.featureId === featureId);
  if (i < 0)
    throw new VErr("That feature is not in your review queue. Run it once first.", undefined, 404);
  st.cards[i] = sm2(st.cards[i], quality, today);
  st.log = [...st.log, { at: now.toISOString(), featureId, quality }].slice(-500);
  S.put("reviews", st);
  return st.cards[i];
}

export const retention = (cards) => {
  const rated = cards.filter((c) => c.history.length);
  if (!rated.length) return null;
  const recent = rated.flatMap((c) => c.history.slice(-3));
  return Math.round((recent.filter((h) => h.quality >= 3).length / recent.length) * 100);
};

export const clampQuality = (q) => clamp(Math.round(Number(q)), 0, 5);
