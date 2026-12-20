// Merge key terms from several classes into one course glossary. Same term in several classes becomes one entry
// that remembers where it came from; when the wording differs, the most recent class's wording is shown first.

const norm = s => String(s).trim().toLowerCase().replace(/\s+/g, ' ');

// entries: [{ term, definition, sessionId, classTitle, at }]
export function mergeTerms(entries) {
  const map = new Map();
  for (const e of [...entries].sort((a, b) => (b.at || 0) - (a.at || 0))) {
    const key = norm(e.term);
    if (!key) continue;
    const cur = map.get(key) || { term: e.term.trim(), definitions: [], sources: [] };
    if (!cur.definitions.some(d => norm(d) === norm(e.definition))) cur.definitions.push(e.definition.trim());
    if (!cur.sources.some(s => s.sessionId === e.sessionId))
      cur.sources.push({ sessionId: e.sessionId, classTitle: e.classTitle, at: e.at });
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => a.term.localeCompare(b.term, undefined, { sensitivity: 'base' }));
}

export const hasConflict = entry => entry.definitions.length > 1;

export function toText(merged) {
  return merged
    .map(
      m =>
        `${m.term}\n${m.definitions.map(d => `  ${d}`).join('\n')}\n  (${m.sources.map(s => s.classTitle).join('; ')})`,
    )
    .join('\n\n');
}

// Flatten for the flashcard deck: one card per term, using the newest definition and its class.
export const forDeck = merged =>
  merged.map(m => ({ term: m.term, definition: m.definitions[0], sessionId: m.sources[0].sessionId }));

// Cache with an expiry so reopening the page does not fetch every class again.
export function readCache(raw, now = Date.now(), ttlMs = 10 * 60000) {
  try {
    const v = JSON.parse(raw);
    return v && now - v.at < ttlMs && Array.isArray(v.entries) ? v.entries : null;
  } catch {
    return null;
  }
}
export const writeCache = (entries, now = Date.now()) => JSON.stringify({ at: now, entries });
