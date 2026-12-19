// The logic behind the caption console, with no DOM and no browser API so it can be tested in Node.
// Text arrives in pieces (typed sentences, or phrases from a speech recogniser). The feed tidies it, cuts it into
// lines short enough to read on a phone (at a sentence end or a space, never in the middle of a word), drops a
// phrase the recogniser repeats, and decides when a half-finished line must be sent anyway because the speaker paused.

export const LINE_MAX = 90;
export const PAUSE_FLUSH_MS = 1600;
export const HARD_MAX = 300;

// Spacing and capital fixes only. Words are never changed.
export function tidy(text) {
  let s = String(text ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,.;:!?])(?=[A-Za-z])/g, '$1 ')
    .trim();
  if (s) s = s[0].toUpperCase() + s.slice(1);
  return s;
}

// Cuts text into lines of at most `max` characters, preferring the end of a sentence, then a comma, then a space.
export function splitLines(text, max = LINE_MAX) {
  const out = [];
  let rest = tidy(text);
  while (rest.length > max) {
    const win = rest.slice(0, max + 1);
    let cut = Math.max(win.lastIndexOf('. '), win.lastIndexOf('? '), win.lastIndexOf('! '));
    if (cut < max * 0.4) cut = Math.max(cut, win.lastIndexOf(', '));
    if (cut < max * 0.4) cut = win.lastIndexOf(' ');
    if (cut < 1) cut = max - 1; // one very long word: cut it rather than send nothing
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

const norm = s =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

export function createFeed({ max = LINE_MAX, flushMs = PAUSE_FLUSH_MS, now = () => Date.now() } = {}) {
  let pending = '';
  let lastInputAt = 0;
  let lastSent = '';
  let seq = 0;

  const take = (force = false) => {
    let send = [];
    if (force) {
      send = splitLines(pending, max);
      pending = '';
    } else {
      // Complete sentences go out now; the unfinished end of the last one waits for the speaker to finish it.
      const m = /^(.*[.!?])(?:\s+(.*))?$/s.exec(pending);
      if (m) {
        send = splitLines(m[1], max);
        pending = m[2] || '';
      }
      if (pending.length > max) {
        const lines = splitLines(pending, max);
        send = send.concat(lines.slice(0, -1));
        pending = lines[lines.length - 1];
      }
    }
    const out = [];
    for (const text of send) {
      if (norm(text) && norm(text) === norm(lastSent)) continue; // the recogniser repeated itself
      out.push({ seq: ++seq, text, at: now() });
      lastSent = text;
    }
    return out;
  };

  return {
    // A finished phrase from the recogniser, or a sentence the typist submitted.
    pushFinal(text) {
      const t = tidy(text);
      if (!t) return [];
      pending = pending ? `${pending} ${t}` : t;
      lastInputAt = now();
      return take(false);
    },
    // A typist pressing Enter always sends exactly what was typed, even without a full stop.
    pushLine(text) {
      const t = tidy(text);
      if (!t) return [];
      const keep = pending;
      pending = t;
      const out = take(true);
      pending = keep;
      return out;
    },
    // Called on a timer: after a pause the unfinished words are sent as they are.
    tick() {
      if (pending && now() - lastInputAt >= flushMs) return take(true);
      return [];
    },
    flush: () => take(true),
    pending: () => pending,
    reset() {
      pending = '';
      lastSent = '';
    },
  };
}

// The browser language tag for the speech recogniser.
export const RECOGNISER_LANG = { en: 'en-KE', sw: 'sw-KE' };

// Explains a recogniser error in words the captioner can act on (keys are English sentences for lt()).
export function recogniserProblem(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'The browser is not allowed to use the microphone. Allow it in the address bar, then press Start again.';
    case 'no-speech':
      return null; // silence is normal; the console just keeps listening
    case 'audio-capture':
      return 'No microphone was found.';
    case 'network':
      return 'The speech service could not be reached. Check the connection; typing still works.';
    case 'language-not-supported':
      return 'This browser cannot recognise that language. Type the captions instead.';
    default:
      return 'Speech recognition stopped. Press Start to try again.';
  }
}

// Bookkeeping for lines that could not be sent yet (the phone lost signal for a moment).
export function createSendQueue() {
  let items = [];
  return {
    add: lines => (items = items.concat(lines)),
    next: n => items.slice(0, n),
    done: sent => (items = items.filter(x => !sent.some(s => s.seq === x.seq))),
    size: () => items.length,
    clear: () => (items = []),
  };
}
