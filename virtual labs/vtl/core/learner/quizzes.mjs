// Quiz engine. Each learning track has a short quiz, plus a one-question-per-track placement check.
// Options are shuffled on the server per attempt and the answer key stays on the server until the
// attempt is submitted, so the browser never holds the answers while the learner is answering.
import { createHash } from "node:crypto";
import { VErr } from "../util.mjs";
import { TRACKS, trackById } from "./curriculum.mjs";
import {
  BANK,
  QUESTIONS_PER_ATTEMPT,
  QUIZ_PASS_PCT,
  placementIds,
  questionById,
} from "./quizbank.mjs";
import { push } from "./notifications.mjs";
import { uid } from "./util.mjs";

export const ATTEMPT_MINUTES = 90;
export const PLACEMENT_ID = "placement";

/** Small deterministic PRNG (mulberry32) so a stored attempt always re-shuffles identically. */
export function prng(seedText) {
  let a = createHash("sha256").update(seedText).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function quizDefs() {
  const tracks = TRACKS.map((t) => ({
    id: `track:${t.id}`,
    kind: "track",
    trackId: t.id,
    title: `${t.title} quiz`,
    labs: t.labs,
    questionIds: BANK[t.id].map((q) => q.id),
  }));
  const placement = {
    id: PLACEMENT_ID,
    kind: "placement",
    trackId: null,
    title: "Placement check",
    labs: [],
    questionIds: placementIds(),
  };
  return [placement, ...tracks];
}

export function quizDef(id) {
  const q = quizDefs().find((d) => d.id === id);
  if (!q) throw new VErr("Unknown quiz", undefined, 404);
  return q;
}

const resultsOf = (S) => S.get("quizresults") || [];

export function summary(S) {
  const results = resultsOf(S);
  return quizDefs().map((d) => {
    const mine = results.filter((r) => r.quizId === d.id);
    const best = mine.reduce((m, r) => Math.max(m, r.pct), -1);
    return {
      id: d.id,
      kind: d.kind,
      trackId: d.trackId,
      title: d.title,
      labs: d.labs,
      questions:
        d.kind === "track"
          ? Math.min(d.questionIds.length, QUESTIONS_PER_ATTEMPT)
          : d.questionIds.length,
      attempts: mine.length,
      best: best < 0 ? null : best,
      passed: mine.some((r) => r.pct >= QUIZ_PASS_PCT),
      perfect: mine.some((r) => r.pct === 100),
      lastAt: mine.length ? mine[mine.length - 1].at : null,
      inProgress: !!openAttempt(S, d.id, new Date()),
    };
  });
}

function openAttempt(S, quizId, now) {
  for (const k of S.keys("quizattempt:")) {
    const a = S.get(k);
    if (a && a.quizId === quizId) {
      if (Date.parse(a.expiresAt) > now.getTime()) return a;
      S.del?.(k);
    }
  }
  return null;
}

const publicView = (a) => ({
  attemptId: a.id,
  quizId: a.quizId,
  title: a.title,
  startedAt: a.startedAt,
  expiresAt: a.expiresAt,
  passPct: QUIZ_PASS_PCT,
  questions: a.items.map((it, i) => ({
    n: i + 1,
    id: it.qid,
    text: questionById(it.qid).text,
    options: it.order.map((orig) => questionById(it.qid).options[orig]),
  })),
});

export function start(S, userId, quizId, now = new Date()) {
  const def = quizDef(quizId);
  const existing = openAttempt(S, quizId, now);
  if (existing) return publicView(existing);
  const count = resultsOf(S).filter((r) => r.quizId === quizId).length;
  const rand = prng(`${userId}|${quizId}|${count}|${now.toISOString().slice(0, 10)}`);
  const picked = shuffled(def.questionIds, rand);
  const chosen = def.kind === "track" ? picked.slice(0, QUESTIONS_PER_ATTEMPT) : picked;
  const items = chosen.map((qid) => ({
    qid,
    order: shuffled(
      questionById(qid).options.map((_, i) => i),
      rand,
    ),
  }));
  const a = {
    id: uid("qa_"),
    quizId,
    title: def.title,
    startedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ATTEMPT_MINUTES * 60000).toISOString(),
    items,
  };
  S.put(`quizattempt:${a.id}`, a);
  return publicView(a);
}

/**
 * answers: { [questionId]: displayedOptionIndex | null }. Unanswered counts as wrong.
 * Returns the graded attempt including the correct option and explanation for every question.
 */
export function submit(store, S, userId, attemptId, answers, now = new Date()) {
  const a = S.get(`quizattempt:${attemptId}`);
  if (!a)
    throw new VErr(
      "That attempt is not open (it may have been submitted already or have expired).",
      undefined,
      404,
    );
  if (Date.parse(a.expiresAt) + 5 * 60000 < now.getTime()) {
    S.del?.(`quizattempt:${attemptId}`);
    throw new VErr("This attempt timed out. Start a new one.", undefined, 410);
  }
  const given = answers && typeof answers === "object" ? answers : {};
  const detail = a.items.map((it, i) => {
    const q = questionById(it.qid);
    const raw = given[it.qid];
    const choice = Number.isInteger(raw) && raw >= 0 && raw < it.order.length ? raw : null;
    const correctShown = it.order.indexOf(q.answer);
    return {
      n: i + 1,
      id: it.qid,
      text: q.text,
      options: it.order.map((o) => q.options[o]),
      chosen: choice,
      correct: correctShown,
      ok: choice === correctShown,
      why: q.why,
    };
  });
  const correct = detail.filter((d) => d.ok).length;
  const pct = Math.round((correct / detail.length) * 100);
  const result = {
    id: uid("qr_"),
    quizId: a.quizId,
    at: now.toISOString(),
    correct,
    total: detail.length,
    pct,
    pass: pct >= QUIZ_PASS_PCT,
    seconds: Math.max(0, Math.round((now.getTime() - Date.parse(a.startedAt)) / 1000)),
    wrong: detail.filter((d) => !d.ok).map((d) => d.id),
  };
  S.put("quizresults", [...resultsOf(S), result].slice(-300));
  S.del?.(`quizattempt:${attemptId}`);
  const first =
    resultsOf(S).filter((r) => r.quizId === a.quizId && r.pass).length === 1 && result.pass;
  if (first)
    push(store, userId, {
      key: `quiz:${a.quizId}`,
      type: "achievement",
      title: `Quiz passed: ${a.title}`,
      body: `${pct}% (${correct}/${detail.length})`,
      link: "#/quizzes",
    });
  const out = { ...result, title: a.title, passPct: QUIZ_PASS_PCT, detail };
  if (a.quizId === PLACEMENT_ID) out.placement = placementAdvice(detail);
  return out;
}

/** Turn placement answers into a short, ordered list of where to start. */
export function placementAdvice(detail) {
  const byId = new Map(detail.map((d) => [d.id, d]));
  const rows = TRACKS.map((t) => {
    const q = BANK[t.id][0];
    const d = byId.get(q.id);
    return { trackId: t.id, title: t.title, ok: !!d?.ok };
  });
  const gaps = rows.filter((r) => !r.ok);
  const strong = rows.filter((r) => r.ok);
  return {
    startWith: gaps.slice(0, 5).map((r) => ({ trackId: r.trackId, title: r.title })),
    alreadyGood: strong.map((r) => ({ trackId: r.trackId, title: r.title })),
    note: "One question per track is a rough guide only. Use it to pick where to begin, not to judge what you know.",
  };
}

export function history(S, quizId) {
  const rs = resultsOf(S)
    .filter((r) => !quizId || r.quizId === quizId)
    .slice()
    .reverse();
  return rs.slice(0, 50);
}

/** Counts used for XP and achievements: distinct quizzes passed and passed with 100%. */
export function counts(S) {
  const rs = resultsOf(S);
  const passed = new Set(
    rs.filter((r) => r.pass && r.quizId !== PLACEMENT_ID).map((r) => r.quizId),
  );
  const perfect = new Set(
    rs.filter((r) => r.pct === 100 && r.quizId !== PLACEMENT_ID).map((r) => r.quizId),
  );
  return { passed: passed.size, perfect: perfect.size, attempts: rs.length };
}

export const quizTrack = (quizId) =>
  quizId.startsWith("track:") ? trackById(quizId.slice(6)) : null;
