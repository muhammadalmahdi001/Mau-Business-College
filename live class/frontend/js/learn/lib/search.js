// Small search helpers for notes, glossary and the quiz history.
const fold = s =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// Rank items by how well they match every word of the query across the named fields. Earlier fields weigh more.
export function rank(items, query, fields) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return items.map(item => ({ item, score: 0 }));
  const out = [];
  for (const item of items) {
    let score = 0;
    let all = true;
    for (const w of words) {
      let best = 0;
      fields.forEach((f, i) => {
        const text = fold(typeof f === 'function' ? f(item) : item[f]);
        const at = text.indexOf(w);
        if (at < 0) return;
        const weight = (fields.length - i) * 10;
        const bonus = at === 0 ? 5 : /\s/.test(text[at - 1] || '') ? 3 : 0;
        best = Math.max(best, weight + bonus);
      });
      if (!best) all = false;
      score += best;
    }
    if (all) out.push({ item, score });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function highlight(text, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const src = String(text ?? '');
  if (!words.length) return [{ text: src, hit: false }];
  const low = fold(src);
  const marks = new Array(src.length).fill(false);
  for (const w of words) {
    let from = 0;
    for (;;) {
      const i = low.indexOf(w, from);
      if (i < 0) break;
      for (let k = i; k < i + w.length; k++) marks[k] = true;
      from = i + w.length;
    }
  }
  const parts = [];
  let start = 0;
  for (let i = 1; i <= src.length; i++) {
    if (i === src.length || marks[i] !== marks[start]) {
      parts.push({ text: src.slice(start, i), hit: marks[start] });
      start = i;
    }
  }
  return src.length ? parts : [];
}

export function groupByLetter(items, key = 'term') {
  const groups = new Map();
  for (const item of [...items].sort((a, b) => fold(a[key]).localeCompare(fold(b[key])))) {
    const first = fold(item[key]).trim()[0]?.toUpperCase() || '#';
    const letter = /[A-Z]/.test(first) ? first : '#';
    if (!groups.has(letter)) groups.set(letter, []);
    groups.get(letter).push(item);
  }
  return [...groups.entries()].map(([letter, list]) => ({ letter, items: list }));
}
