// Flashcards from the glossary, scheduled with the Leitner system: a card moves up a box when remembered,
// back to box one when forgotten, and comes round again after a longer wait the higher it climbs.
const DAY = 86400000;
export const INTERVAL_DAYS = [0, 1, 2, 4, 8, 16];
export const MAX_BOX = INTERVAL_DAYS.length - 1;

export const cardId = (sessionId, term) => `${sessionId}:${String(term).toLowerCase()}`;

export function newCard({ sessionId, term, definition }, now = Date.now()) {
  return { id: cardId(sessionId, term), sessionId, term, definition, box: 1, due: now, seen: 0, right: 0 };
}

export function review(card, remembered, now = Date.now()) {
  const box = remembered ? Math.min(MAX_BOX, card.box + 1) : 1;
  return {
    ...card,
    box,
    due: now + INTERVAL_DAYS[box] * DAY,
    seen: card.seen + 1,
    right: card.right + (remembered ? 1 : 0),
  };
}

export const isDue = (card, now = Date.now()) => card.due <= now;

// Due cards, lowest box first (the ones that are hardest to remember), oldest due first within a box.
export function dueCards(cards, now = Date.now(), limit = 20) {
  return cards
    .filter(c => isDue(c, now))
    .sort((a, b) => a.box - b.box || a.due - b.due)
    .slice(0, limit);
}

// Add cards for terms not seen before; keep the progress of cards already in the deck; update changed definitions.
export function mergeDeck(deck, terms, sessionId, now = Date.now()) {
  const byId = new Map(deck.map(c => [c.id, c]));
  for (const t of terms) {
    const id = cardId(sessionId, t.term);
    const have = byId.get(id);
    byId.set(id, have ? { ...have, definition: t.definition } : newCard({ sessionId, ...t }, now));
  }
  return [...byId.values()];
}

export function deckStats(cards, now = Date.now()) {
  const byBox = Array.from({ length: MAX_BOX + 1 }, () => 0);
  for (const c of cards) byBox[c.box] += 1;
  const mastered = cards.filter(c => c.box === MAX_BOX).length;
  return {
    total: cards.length,
    due: cards.filter(c => isDue(c, now)).length,
    mastered,
    byBox: byBox.slice(1),
  };
}
