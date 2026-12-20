// "Speak and it is written": turns what a speech recogniser heard into board actions.
// Plain words become text lines; spoken punctuation, layout words and commands ("new line", "heading photosynthesis",
// "formula x squared plus one", "draw a circle", "next page") become actions. English and Kiswahili.
import { spokenToFormula } from './speechmath.js';

const PUNCT = {
  en: [
    ['full stop', '.'],
    ['period', '.'],
    ['comma', ','],
    ['question mark', '?'],
    ['exclamation mark', '!'],
    ['exclamation point', '!'],
    ['colon', ':'],
    ['semicolon', ';'],
    ['semi colon', ';'],
    ['hyphen', '-'],
    ['dash', ' —'],
    ['open bracket', '('],
    ['close bracket', ')'],
    ['open quote', '"'],
    ['close quote', '"'],
    ['apostrophe', "'"],
  ],
  sw: [
    ['nukta', '.'],
    ['koma', ','],
    ['alama ya kuuliza', '?'],
    ['alama ya mshangao', '!'],
    ['nukta mbili', ':'],
    ['mstari', '-'],
  ],
};
const COLOURS = {
  red: '#b3261e',
  blue: '#1d5fa8',
  green: '#1e7b4a',
  black: '#14201c',
  brown: '#8a5300',
  orange: '#c4620a',
  purple: '#6a3fa0',
  yellow: '#b58900',
  nyekundu: '#b3261e',
  buluu: '#1d5fa8',
  kijani: '#1e7b4a',
  nyeusi: '#14201c',
  kahawia: '#8a5300',
  zambarau: '#6a3fa0',
};
const SHAPES = {
  circle: 'circle',
  square: 'square',
  rectangle: 'rect',
  triangle: 'triangle',
  line: 'line',
  arrow: 'arrow',
  oval: 'ellipse',
  ellipse: 'ellipse',
  'right angle': 'angle',
  duara: 'circle',
  mraba: 'square',
  mstatili: 'rect',
  pembetatu: 'triangle',
  mstari: 'line',
  mshale: 'arrow',
  cube: 'cube',
  cuboid: 'cuboid',
  cylinder: 'cylinder',
  cone: 'cone',
  sphere: 'sphere',
  pyramid: 'pyramid',
  graph: 'graph',
  table: 'table',
};

// Command phrases: [phrases, handler(restOfSentence) -> action | null]. Matched at the START of an utterance only,
// so a sentence that merely contains "new line" in the middle is still written out as words.
const COMMANDS = {
  en: [
    [['new line', 'next line', 'line break'], () => ({ do: 'newline' })],
    [['new paragraph', 'next paragraph'], () => ({ do: 'paragraph' })],
    [['bullet point', 'bullet', 'next bullet'], rest => ({ do: 'bullet', text: rest })],
    [['heading', 'title'], rest => ({ do: 'heading', text: rest })],
    [['subheading', 'sub heading'], rest => ({ do: 'subheading', text: rest })],
    [['underline that', 'underline the last line'], () => ({ do: 'style', style: 'under' })],
    [['bold that', 'make that bold'], () => ({ do: 'style', style: 'bold' })],
    [
      ['formula', 'equation', 'maths', 'math'],
      rest => (rest ? { do: 'formula', src: spokenToFormula(rest) } : null),
    ],
    [['next page', 'new page'], () => ({ do: 'page', dir: 'next' })],
    [['previous page', 'go back a page', 'last page'], () => ({ do: 'page', dir: 'prev' })],
    [['undo that', 'undo', 'scratch that', 'delete that'], () => ({ do: 'undo' })],
    [['clear the board', 'clear board', 'clear the page'], () => ({ do: 'clear-request' })],
    [['stop writing', 'stop dictation', 'stop listening'], () => ({ do: 'stop' })],
    [['pen', 'use the pen'], () => ({ do: 'tool', tool: 'pen' })],
    [['eraser', 'use the eraser'], () => ({ do: 'tool', tool: 'eraser' })],
    [['highlighter', 'use the highlighter'], () => ({ do: 'tool', tool: 'highlighter' })],
    [['start a timer for', 'set a timer for', 'timer for'], rest => timerFrom(rest)],
    [['draw a', 'draw an', 'draw the', 'draw', 'insert a', 'insert'], rest => shapeFrom(rest)],
    [
      ['colour', 'color', 'change colour to', 'change color to', 'make it', 'use'],
      rest => (COLOURS[rest.trim()] ? { do: 'colour', value: COLOURS[rest.trim()] } : null),
    ],
  ],
  sw: [
    [['mstari mpya', 'laini mpya'], () => ({ do: 'newline' })],
    [['aya mpya'], () => ({ do: 'paragraph' })],
    [['kichwa', 'kichwa cha habari'], rest => ({ do: 'heading', text: rest })],
    [
      ['fomula', 'mlinganyo', 'hesabu'],
      rest => (rest ? { do: 'formula', src: spokenToFormula(rest) } : null),
    ],
    [['ukurasa unaofuata', 'ukurasa mpya'], () => ({ do: 'page', dir: 'next' })],
    [['ukurasa uliopita'], () => ({ do: 'page', dir: 'prev' })],
    [['futa hilo', 'rudisha'], () => ({ do: 'undo' })],
    [['safisha ubao', 'futa ubao'], () => ({ do: 'clear-request' })],
    [['acha kuandika', 'komesha'], () => ({ do: 'stop' })],
    [['chora', 'weka'], rest => shapeFrom(rest)],
    [
      ['rangi', 'tumia rangi'],
      rest => (COLOURS[rest.trim()] ? { do: 'colour', value: COLOURS[rest.trim()] } : null),
    ],
  ],
};
function shapeFrom(rest) {
  const r = rest.trim().replace(/^(a|an|the)\s+/, '');
  for (const k of Object.keys(SHAPES).sort((a, b) => b.length - a.length))
    if (r === k || r.startsWith(k + ' ')) return { do: 'draw', shape: SHAPES[k] };
  return null;
}
function timerFrom(rest) {
  const m =
    /(\d+|one|two|three|four|five|ten|fifteen|twenty|thirty)\s*(second|seconds|minute|minutes|min|mins|sec|secs)?/.exec(
      rest,
    );
  if (!m) return null;
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
  const n = Number(m[1]) || words[m[1]];
  const unit = (m[2] || 'minutes').startsWith('s') ? 1 : 60;
  return n ? { do: 'timer', seconds: n * unit } : null;
}

const cap = s => s.replace(/^(\s*)([a-zà-ÿ])/, (_, a, b) => a + b.toUpperCase());
export function applyPunctuation(text, lang = 'en') {
  let t = ' ' + text.toLowerCase() + ' ';
  for (const [w, sym] of (PUNCT[lang] || PUNCT.en).slice().sort((a, b) => b[0].length - a[0].length))
    t = t.split(' ' + w + ' ').join(sym.startsWith(' ') ? sym + ' ' : sym + ' ');
  t = t
    .replace(/\s+([.,?!:;)])/g, '$1')
    .replace(/([(])\s+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  // capital after a sentence end, and for a lone "i"
  t = t.replace(/(^|[.?!]\s+)([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase()).replace(/\bi\b/g, 'I');
  return t;
}
// Splits one recognised utterance into actions.
export function parseUtterance(raw, { lang = 'en' } = {}) {
  const said = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!said) return [];
  const low = said.toLowerCase().replace(/[.,!?]+$/g, '');
  for (const [phrases, fn] of COMMANDS[lang] || COMMANDS.en) {
    for (const p of phrases.slice().sort((a, b) => b.length - a.length)) {
      if (low === p || low.startsWith(p + ' ')) {
        const restRaw = said.slice(p.length).replace(/^[\s,:]+/, '');
        const act = fn(restRaw.toLowerCase().replace(/[.,!?]+$/g, ''), restRaw);
        if (act) {
          if (act.text !== undefined) act.text = cap(applyPunctuation(restRaw, lang));
          return [act];
        }
      }
    }
  }
  return [{ do: 'text', text: applyPunctuation(said, lang) }];
}

// A dictation session keeps track of the layout cursor: where the next line goes and what style it has.
// Pure state machine: feed it utterances, it returns concrete "place this" instructions for the board.
export function createDictation({
  x = 60,
  y = 90,
  width = 840,
  size = 28,
  color = '#14201c',
  lang = 'en',
  lineGap = 1.45,
} = {}) {
  const st = { x, y, width, size, color, lang, bullets: false, last: null };
  const place = (text, o = {}) => {
    const sz = o.size || st.size;
    const act = {
      do: 'put',
      text,
      x: st.x,
      y: st.y,
      size: sz,
      color: o.color || st.color,
      bold: !!o.bold,
      under: !!o.under,
      bullet: !!o.bullet,
      bw: st.width,
    };
    const lines = Math.max(1, Math.ceil((text.length * sz * 0.52) / st.width));
    st.y += sz * lineGap * lines + (o.after || 0);
    st.last = act;
    return act;
  };
  return {
    state: st,
    setCursor(nx, ny) {
      st.x = nx;
      st.y = ny;
    },
    feed(utterance) {
      const out = [];
      for (const a of parseUtterance(utterance, { lang: st.lang })) {
        switch (a.do) {
          case 'text':
            out.push(place(a.text, { bullet: st.bullets }));
            break;
          case 'newline':
            st.y += st.size * lineGap * 0.6;
            break;
          case 'paragraph':
            st.y += st.size * lineGap;
            st.bullets = false;
            break;
          case 'bullet':
            st.bullets = true;
            if (a.text) out.push(place(a.text, { bullet: true }));
            break;
          case 'heading':
            st.bullets = false;
            if (a.text)
              out.push(
                place(a.text, {
                  size: Math.round(st.size * 1.4),
                  bold: true,
                  under: true,
                  after: st.size * 0.3,
                }),
              );
            break;
          case 'subheading':
            st.bullets = false;
            if (a.text) out.push(place(a.text, { size: Math.round(st.size * 1.15), bold: true }));
            break;
          case 'formula': {
            const f = {
              do: 'put-formula',
              src: a.src,
              x: st.x,
              y: st.y,
              size: Math.round(st.size * 1.15),
              color: st.color,
            };
            st.y += st.size * 2;
            out.push(f);
            break;
          }
          case 'colour':
            st.color = a.value;
            out.push(a);
            break;
          default:
            out.push(a);
        }
      }
      return out;
    },
  };
}
export const VOICE_HELP = {
  en: [
    'Just talk: your words are written line by line.',
    'Say “comma”, “full stop”, “question mark” for punctuation.',
    '“New line”, “new paragraph”, “bullet point …”, “heading …”.',
    '“Formula x squared plus two x equals five” writes x² + 2x = 5.',
    '“Draw a circle”, “draw a cube”, “draw a graph”.',
    '“Undo that”, “next page”, “stop writing”.',
  ],
  sw: [
    'Ongea tu: maneno yako yanaandikwa mstari kwa mstari.',
    'Sema “koma”, “nukta”, “alama ya kuuliza”.',
    '“Mstari mpya”, “aya mpya”, “kichwa …”.',
    '“Fomula x mraba jumlisha mbili x sawa na tano”.',
    '“Chora duara”, “chora pembetatu”.',
    '“Futa hilo”, “ukurasa unaofuata”, “acha kuandika”.',
  ],
};
