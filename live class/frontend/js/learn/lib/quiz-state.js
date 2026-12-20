// State of one quiz attempt: answers, flags, which question is showing, what changed since the last save,
// and the time left against the server's deadline. No DOM, so it is tested directly.
import { clamp } from './time.js';

const asList = v => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]).map(String);

export function createQuizState(questions, saved = {}) {
  const answers = {};
  for (const q of questions) {
    const have = asList(saved[q.id]);
    if (have.length) answers[q.id] = q.type === 'multiple' ? have : have[0];
  }
  const flags = new Set();
  let index = 0;
  let lastSaved = JSON.stringify(answers);
  const idOf = i => questions[i]?.id;

  const api = {
    questions,
    get index() {
      return index;
    },
    get current() {
      return questions[index];
    },
    goto(i) {
      index = clamp(i, 0, questions.length - 1);
      return index;
    },
    next: () => api.goto(index + 1),
    prev: () => api.goto(index - 1),
    gotoId(id) {
      const i = questions.findIndex(q => q.id === id);
      return i < 0 ? index : api.goto(i);
    },
    // Single and true/false questions replace the answer; multiple-answer questions toggle an option.
    choose(qid, optionId) {
      const q = questions.find(x => x.id === qid);
      if (!q) return;
      optionId = String(optionId);
      if (q.type === 'multiple') {
        const cur = new Set(asList(answers[qid]));
        cur.has(optionId) ? cur.delete(optionId) : cur.add(optionId);
        const next = q.options.map(o => String(o.id)).filter(id => cur.has(id));
        if (next.length) answers[qid] = next;
        else delete answers[qid];
      } else answers[qid] = optionId;
    },
    clear(qid) {
      delete answers[qid];
    },
    isChosen: (qid, optionId) => asList(answers[qid]).includes(String(optionId)),
    toggleFlag(qid) {
      flags.has(qid) ? flags.delete(qid) : flags.add(qid);
      return flags.has(qid);
    },
    isFlagged: qid => flags.has(qid),
    isAnswered: qid => asList(answers[qid]).length > 0,
    statusOf(qid) {
      if (flags.has(qid)) return 'flagged';
      return api.isAnswered(qid) ? 'answered' : 'unanswered';
    },
    answeredCount: () => questions.filter(q => api.isAnswered(q.id)).length,
    unanswered: () => questions.filter(q => !api.isAnswered(q.id)).map(q => q.id),
    flagged: () => questions.filter(q => flags.has(q.id)).map(q => q.id),
    // First question after the current one that still needs attention (unanswered or flagged), wrapping round.
    nextOpen() {
      for (let step = 1; step <= questions.length; step++) {
        const i = (index + step) % questions.length;
        const id = idOf(i);
        if (!api.isAnswered(id) || flags.has(id)) return i;
      }
      return -1;
    },
    serialize: () => JSON.parse(JSON.stringify(answers)),
    isDirty: () => JSON.stringify(answers) !== lastSaved,
    markSaved() {
      lastSaved = JSON.stringify(answers);
    },
    totalPoints: () => questions.reduce((s, q) => s + (Number(q.points) || 0), 0),
    summary() {
      const total = questions.length;
      const answered = api.answeredCount();
      return {
        total,
        answered,
        unanswered: total - answered,
        flagged: flags.size,
        complete: answered === total,
      };
    },
  };
  return api;
}

// Time left in ms, measured against the server's clock. `serverNow` was the server time when the page loaded.
export function timeLeftMs({ deadline, serverNow, loadedAt, now = Date.now() }) {
  if (!deadline) return null;
  const serverClock = serverNow + (now - loadedAt);
  return Math.max(0, deadline - serverClock);
}

export function urgency(ms, totalMs = null) {
  if (ms === null) return 'none';
  if (ms <= 60000) return 'urgent';
  if (ms <= 5 * 60000 || (totalMs && ms / totalMs <= 0.1)) return 'soon';
  return 'ok';
}

export function fmtTimeLeft(ms) {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = n => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
}

// What a screen reader should hear as the clock runs: only at useful moments, not every second.
export function spokenTimeLeft(ms) {
  const s = Math.ceil(ms / 1000);
  const marks = [1800, 900, 600, 300, 120, 60, 30, 10];
  if (!marks.includes(s)) return null;
  return s >= 60 ? `${s / 60} minutes left` : `${s} seconds left`;
}
