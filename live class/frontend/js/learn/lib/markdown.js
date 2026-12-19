// A small, safe markdown for learners' notes. It never produces HTML: it returns a tree of plain objects that the
// screen turns into elements one by one, so nothing a learner types can inject markup or script.
// Supported: # ## ### headings, paragraphs, - * bullets, 1. numbers, - [ ] / - [x] tasks, > quotes, ---,
// **bold**, *italic*, `code`, [text](https://link). Links other than http, https and mailto are shown as text.

const SAFE_LINK = /^(https?:\/\/|mailto:)/i;

export function parseInline(text) {
  const out = [];
  let rest = String(text);
  const push = node => out.push(node);
  const patterns = [
    { re: /^`([^`]+)`/, make: m => ({ type: 'code', text: m[1] }) },
    { re: /^\*\*([^*]+)\*\*/, make: m => ({ type: 'strong', children: parseInline(m[1]) }) },
    { re: /^\*([^*\s][^*]*)\*/, make: m => ({ type: 'em', children: parseInline(m[1]) }) },
    {
      re: /^\[([^\]]+)\]\(([^)\s]+)\)/,
      make: m =>
        SAFE_LINK.test(m[2])
          ? { type: 'link', href: m[2], children: parseInline(m[1]) }
          : { type: 'text', text: `${m[1]} (${m[2]})` },
    },
  ];
  let buffer = '';
  const flush = () => {
    if (buffer) push({ type: 'text', text: buffer });
    buffer = '';
  };
  while (rest.length) {
    let matched = false;
    for (const p of patterns) {
      const m = p.re.exec(rest);
      if (m) {
        flush();
        push(p.make(m));
        rest = rest.slice(m[0].length);
        matched = true;
        break;
      }
    }
    if (!matched) {
      buffer += rest[0];
      rest = rest.slice(1);
    }
  }
  flush();
  return out;
}

export function parseMarkdown(source) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let para = [];
  let list = null;
  const endPara = () => {
    if (para.length) blocks.push({ type: 'p', children: parseInline(para.join(' ')) });
    para = [];
  };
  const endList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      endPara();
      endList();
      continue;
    }
    let m;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) {
      endPara();
      endList();
      blocks.push({ type: 'h' + m[1].length, children: parseInline(m[2]) });
    } else if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      endPara();
      endList();
      blocks.push({ type: 'hr' });
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      endPara();
      endList();
      const last = blocks[blocks.length - 1];
      if (last?.type === 'quote') last.children.push(...parseInline(' ' + m[1]));
      else blocks.push({ type: 'quote', children: parseInline(m[1]) });
    } else if ((m = /^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/.exec(line))) {
      endPara();
      if (list?.type !== 'tasks') {
        endList();
        list = { type: 'tasks', items: [] };
      }
      list.items.push({ done: m[1] !== ' ', children: parseInline(m[2]) });
    } else if ((m = /^\s*[-*]\s+(.*)$/.exec(line))) {
      endPara();
      if (list?.type !== 'ul') {
        endList();
        list = { type: 'ul', items: [] };
      }
      list.items.push({ children: parseInline(m[1]) });
    } else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
      endPara();
      if (list?.type !== 'ol') {
        endList();
        list = { type: 'ol', items: [] };
      }
      list.items.push({ children: parseInline(m[1]) });
    } else {
      endList();
      para.push(line.trim());
    }
  }
  endPara();
  endList();
  return blocks;
}

export function plainText(nodes) {
  return nodes
    .map(n => {
      if (n.text !== undefined) return n.text;
      if (n.items) return n.items.map(i => plainText(i.children)).join(' ');
      return n.children ? plainText(n.children) : '';
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const wordCount = source => (String(source).match(/[\p{L}\p{N}'-]+/gu) || []).length;

export function readingMinutes(source, wpm = 200) {
  return Math.max(1, Math.round(wordCount(source) / wpm));
}

// Flip task number `n` (counting tasks from the top) in the source text, returning the new text.
export function toggleTask(source, n) {
  let seen = -1;
  return String(source)
    .split('\n')
    .map(line => {
      const m = /^(\s*[-*]\s+\[)( |x|X)(\]\s+.*)$/.exec(line);
      if (!m) return line;
      seen += 1;
      return seen === n ? `${m[1]}${m[2] === ' ' ? 'x' : ' '}${m[3]}` : line;
    })
    .join('\n');
}

export function taskProgress(source) {
  const tasks = String(source)
    .split('\n')
    .filter(l => /^\s*[-*]\s+\[( |x|X)\]\s+/.test(l));
  return { total: tasks.length, done: tasks.filter(l => /\[(x|X)\]/.test(l)).length };
}

// Notes may start a line with "@12:30 text" to mark a moment in the replay. Returns [{ t, text }].
export function extractTimeMarks(source) {
  const marks = [];
  for (const line of String(source).split('\n')) {
    const m = /^\s*@(?:(\d+):)?(\d{1,2}):(\d{2})\s+(.+)$/.exec(line);
    if (!m) continue;
    if (+m[2] > 59 || +m[3] > 59) continue;
    marks.push({ t: (m[1] ? +m[1] : 0) * 3600 + +m[2] * 60 + +m[3], text: m[4].trim() });
  }
  return marks;
}
