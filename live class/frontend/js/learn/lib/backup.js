// A backup file of everything a learner has made: notes, goals, preferences, the flashcard deck, the study log and
// the setup checklist. Built and checked here without any DOM or network, so a damaged or foreign file is refused
// before it touches anything. A checksum catches a file that was cut short or edited by accident.

export const SCHEMA = 'measur-live-learner-backup';
export const VERSION = 1;
const MAX_NOTES = 500;
const MAX_TEXT = 50000;

// FNV-1a over the JSON text: not secure, only a check that the file is whole.
export function checksum(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function buildBackup({
  notes = [],
  goals = {},
  prefs = {},
  deck = [],
  studyLog = [],
  onboarding = { done: {}, dismissed: false },
  now = Date.now(),
} = {}) {
  const data = {
    notes: notes.map(n => ({
      sessionId: n.sessionId,
      title: n.title,
      date: n.date ?? null,
      text: n.text,
      tags: n.tags || [],
      pinned: !!n.pinned,
      marks: n.marks || [],
      updatedAt: n.updatedAt ?? null,
    })),
    goals,
    prefs,
    deck,
    studyLog,
    onboarding,
  };
  const body = JSON.stringify(data);
  return { schema: SCHEMA, version: VERSION, createdAt: now, checksum: checksum(body), data };
}

export const toFileText = backup => JSON.stringify(backup, null, 2);

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

// Returns { ok, errors, summary } and never throws on bad input.
export function validateBackup(input) {
  const errors = [];
  let b = input;
  if (typeof input === 'string') {
    try {
      b = JSON.parse(input);
    } catch {
      return { ok: false, errors: ['This file is not a backup: it could not be read.'], summary: null };
    }
  }
  if (!isObj(b) || b.schema !== SCHEMA)
    return { ok: false, errors: ['This is not a MAU Business College learner backup file.'], summary: null };
  if (b.version !== VERSION)
    errors.push(`This backup is version ${b.version}; this app reads version ${VERSION}.`);
  if (!isObj(b.data)) return { ok: false, errors: [...errors, 'The backup has no data.'], summary: null };
  if (checksum(JSON.stringify(b.data)) !== b.checksum)
    errors.push('The file was changed or cut short, so it cannot be trusted.');
  const d = b.data;
  if (!Array.isArray(d.notes) || d.notes.length > MAX_NOTES)
    errors.push('The notes list is missing or too long.');
  else
    for (const [i, n] of d.notes.entries()) {
      if (!isObj(n) || typeof n.sessionId !== 'string' || typeof n.text !== 'string') {
        errors.push(`Note ${i + 1} is damaged.`);
        break;
      }
      if (n.text.length > MAX_TEXT) {
        errors.push(`Note ${i + 1} is longer than the allowed ${MAX_TEXT} characters.`);
        break;
      }
    }
  if (!isObj(d.goals)) errors.push('Goals are damaged.');
  if (!isObj(d.prefs)) errors.push('Preferences are damaged.');
  if (!Array.isArray(d.deck)) errors.push('The flashcard deck is damaged.');
  else if (d.deck.some(c => !isObj(c) || typeof c.id !== 'string' || typeof c.term !== 'string'))
    errors.push('Some flashcards are damaged.');
  if (!Array.isArray(d.studyLog)) errors.push('The study log is damaged.');
  const summary = errors.length
    ? null
    : {
        notes: d.notes.length,
        cards: d.deck.length,
        sessions: d.studyLog.length,
        goals: Object.values(d.goals).filter(v => v !== null && v !== undefined).length,
        createdAt: b.createdAt,
      };
  return { ok: errors.length === 0, errors, summary };
}

// What importing would do, without doing it. `currentNotes` is [{ sessionId, updatedAt, text }].
// A note is only replaced when the backup copy is newer or the learner has nothing there; equal text is skipped.
export function planImport(backup, { currentNotes = [], currentGoals = {}, deck = [], studyLog = [] } = {}) {
  const d = backup.data;
  const mine = new Map(currentNotes.map(n => [n.sessionId, n]));
  const notes = { add: [], replace: [], skip: [] };
  for (const n of d.notes) {
    const cur = mine.get(n.sessionId);
    if (!cur || !String(cur.text).trim()) notes.add.push(n.sessionId);
    else if (cur.text === n.text) notes.skip.push(n.sessionId);
    else if ((n.updatedAt || 0) > (cur.updatedAt || 0)) notes.replace.push(n.sessionId);
    else notes.skip.push(n.sessionId);
  }
  const goals = {};
  for (const [k, v] of Object.entries(d.goals))
    if (v !== null && v !== undefined && (currentGoals[k] === null || currentGoals[k] === undefined))
      goals[k] = v;
  const haveCards = new Map(deck.map(c => [c.id, c]));
  const cards = { add: 0, upgrade: 0 };
  for (const c of d.deck) {
    const cur = haveCards.get(c.id);
    if (!cur) cards.add += 1;
    else if ((c.box || 1) > (cur.box || 1)) cards.upgrade += 1;
  }
  const haveSessions = new Set(studyLog.map(e => e.id));
  return { notes, goals, cards, sessions: { add: d.studyLog.filter(e => !haveSessions.has(e.id)).length } };
}

// The merged deck: new cards are added, and a card keeps whichever copy has climbed further.
export function mergeDecks(current, incoming) {
  const map = new Map(current.map(c => [c.id, c]));
  for (const c of incoming) {
    const cur = map.get(c.id);
    if (!cur || (c.box || 1) > (cur.box || 1)) map.set(c.id, c);
  }
  return [...map.values()];
}

export function mergeLogs(current, incoming, limit = 1000) {
  const map = new Map(current.map(e => [e.id, e]));
  for (const e of incoming) if (!map.has(e.id) && Number.isFinite(e.at) && e.minutes > 0) map.set(e.id, e);
  return [...map.values()].sort((a, b) => a.at - b.at).slice(-limit);
}

export const describePlan = plan => {
  const bits = [];
  if (plan.notes.add.length)
    bits.push(`${plan.notes.add.length} new ${plan.notes.add.length === 1 ? 'note' : 'notes'}`);
  if (plan.notes.replace.length)
    bits.push(
      `${plan.notes.replace.length} ${plan.notes.replace.length === 1 ? 'note' : 'notes'} updated to the newer copy`,
    );
  if (plan.notes.skip.length)
    bits.push(
      `${plan.notes.skip.length} ${plan.notes.skip.length === 1 ? 'note left as it is' : 'notes left as they are'}`,
    );
  if (plan.cards.add) bits.push(`${plan.cards.add} new flashcards`);
  if (plan.cards.upgrade) bits.push(`${plan.cards.upgrade} flashcards with better progress`);
  if (plan.sessions.add) bits.push(`${plan.sessions.add} study sessions`);
  const g = Object.keys(plan.goals).length;
  if (g) bits.push(`${g} ${g === 1 ? 'goal' : 'goals'}`);
  return bits.length ? bits.join(', ') : 'Nothing new: your data already has everything in this file';
};
