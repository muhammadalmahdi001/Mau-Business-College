// Live captions for learners. Lines arrive one at a time from the trainer's recogniser or typist; this keeps the
// last few on screen, joins short phrases into readable lines, drops duplicates, fades old text, and remembers
// a history the learner can scroll back through. No DOM and no timers: the screen asks what is visible "now".

export function wrapCaption(text, width = 42) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (cur && (cur + ' ' + w).length > width) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) lines.push(cur);
  return lines;
}

export function createCaptionBuffer({
  maxLines = 3,
  width = 42,
  ttlMs = 7000,
  joinWithinMs = 1500,
  historyLimit = 500,
} = {}) {
  const seen = new Set();
  const history = [];
  let display = []; // [{ text, at }]
  let lastAt = 0;
  let lastLang = null;

  const api = {
    // line: { id, text, lang? }. Returns false when it was a duplicate or empty.
    push(line, now = Date.now()) {
      const text = String(line?.text || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) return false;
      const id = line.id ?? `${text}@${Math.floor(now / 1000)}`;
      if (seen.has(id)) return false;
      seen.add(id);
      if (seen.size > historyLimit * 2) seen.delete(seen.values().next().value);
      history.push({ id, text, lang: line.lang || null, at: now });
      if (history.length > historyLimit) history.shift();
      const last = display[display.length - 1];
      const sameLang = (line.lang || null) === lastLang;
      if (last && sameLang && now - lastAt <= joinWithinMs && last.text.length + text.length < width * 2) {
        last.text += ' ' + text;
        last.at = now;
      } else display.push({ text, at: now });
      lastAt = now;
      lastLang = line.lang || null;
      const wrapped = display.flatMap(d => wrapCaption(d.text, width).map(t => ({ text: t, at: d.at })));
      display = wrapped.slice(-maxLines);
      return true;
    },
    // A correction from the captioner replaces the text of a line already in the history.
    fix(id, text) {
      const clean = String(text || '')
        .replace(/\s+/g, ' ')
        .trim();
      const row = history.find(x => x.id === id);
      if (!row || !clean) return false;
      row.text = clean;
      return true;
    },
    visible(now = Date.now()) {
      return display.filter(d => now - d.at < ttlMs).map(d => d.text);
    },
    // Lines that were visible and now should fade, so a screen can animate them out.
    expired(now = Date.now()) {
      return display.filter(d => now - d.at >= ttlMs).length;
    },
    history: () => history.map(h => ({ ...h })),
    searchHistory(q) {
      const low = String(q).toLowerCase();
      return low ? history.filter(h => h.text.toLowerCase().includes(low)) : [];
    },
    clear() {
      display = [];
      history.length = 0;
      seen.clear();
    },
    toText: () => history.map(h => h.text).join('\n'),
  };
  return api;
}

// Merge the recent lines the server returns on connect (newest first) into a buffer, oldest first.
export function seedFromRecent(buffer, lines, now = Date.now()) {
  [...lines].reverse().forEach((l, i) => buffer.push(l, now - (lines.length - i) * 4000));
  return buffer;
}

export const CAPTION_SIZES = { small: 1, medium: 1.35, large: 1.75, xlarge: 2.2 };
