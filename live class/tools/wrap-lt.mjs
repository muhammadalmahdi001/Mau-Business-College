// One-off codemod used for batch L3: wraps the visible English text of the older (L1) screens in lt() so the
// Kiswahili dictionary can translate it. It only touches text in known positions (labels, titles, hints, messages,
// text children of h()), never class names, routes or keys. Usage: node tools/wrap-lt.mjs <files...>   (--dry to count)
import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const root = path.resolve('frontend/js');
const dry = process.argv.includes('--dry');
const files = process.argv.slice(2).filter(a => !a.startsWith('--'));
const PROP = new Set([
  'title',
  'lede',
  'label',
  'text',
  'placeholder',
  'hint',
  'sub',
  'help',
  'desc',
  'description',
  'summary',
  'message',
  'aria-label',
  'alt',
  'caption',
  'empty',
  'heading',
  'tip',
  'note',
  'emptyTitle',
  'emptyText',
  'subtitle',
  'body',
  'name2',
]);
const FN = new Set([
  'textArea',
  'numberField',
  'button',
  'linkButton',
  'chip',
  'statusChip',
  'empty',
  'toast',
  'textField',
  'selectField',
  'checkField',
  'segmented',
  'card',
  'pageHead',
  'banner',
  'stat',
  'errorBox',
  'loading',
  'modal',
  'confirmDialog',
  'drawer',
]);
const looksText = s =>
  /[A-Za-z]{2,}/.test(s) &&
  !/^[a-z0-9_.\-/#:?=&{}$@]+$/.test(s) &&
  s.length > 1 &&
  !/^(btn|stack|row|small|muted|grow|sub|title|wrap|card|grid|form)([\s-]|$)/.test(s) &&
  !/^https?:|^\/|^#|^[.#][\w-]+$/.test(s) &&
  !/^(true|false|none|auto|block|flex)$/.test(s);
const letters = 'abcdefghij';
const esc = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n');
const keys = new Set();

function inTarget(node, anc) {
  // climb through ternaries and && / || to the real position
  let child = node;
  for (let i = anc.length - 2; i >= 0; i--) {
    const p = anc[i];
    if (p.type === 'ConditionalExpression' && (p.consequent === child || p.alternate === child)) {
      child = p;
      continue;
    }
    if (p.type === 'LogicalExpression' && p.right === child) {
      child = p;
      continue;
    }
    if (p.type === 'ArrayExpression') {
      const gp = anc[i - 1];
      if (gp && gp.type === 'Property' && ['steps', 'tips'].includes(gp.key.name || gp.key.value))
        return true;
      if (
        gp &&
        gp.type === 'ArrayExpression' &&
        p.elements.length >= 2 &&
        p.elements.indexOf(child) >= 1 &&
        p.elements[0].type === 'Literal' &&
        typeof p.elements[0].value === 'string' &&
        !looksText(p.elements[0].value)
      )
        return true;
      return false;
    }
    if (p.type === 'Property' && p.value === child && !p.computed)
      return PROP.has(p.key.name || p.key.value) && p.parent !== 'skip';
    if (p.type === 'CallExpression') {
      const idx = p.arguments.indexOf(child);
      if (p.callee.type === 'Identifier' && p.callee.name === 'h') return idx >= 2;
      if (p.callee.type === 'Identifier' && FN.has(p.callee.name))
        return p.callee.name === 'banner' ? idx >= 1 && idx <= 2 : idx === 0;
      if (p.callee.type === 'MemberExpression' && ['textContent'].includes(p.callee.property.name))
        return false;
      if (
        p.callee.type === 'MemberExpression' &&
        ['toast', 'success', 'info', 'error'].includes(p.callee.property.name)
      )
        return idx === 0;
      return false;
    }
    if (
      p.type === 'AssignmentExpression' &&
      p.right === child &&
      p.left.type === 'MemberExpression' &&
      ['textContent', 'title', 'placeholder'].includes(p.left.property.name)
    )
      return true;
    return false;
  }
  return false;
}

let total = 0;
for (const f of files) {
  const abs = path.resolve(f);
  let src = fs.readFileSync(abs, 'utf8');
  let ast;
  try {
    ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' });
  } catch (e) {
    console.error('parse fail', f, e.message);
    continue;
  }
  const edits = [];
  walk.ancestor(ast, {
    Literal(n, anc) {
      if (typeof n.value !== 'string' || !looksText(n.value) || !inTarget(n, anc)) return;
      // a Property's own key is not text; walk.ancestor visits values only through Property.value, keys are Literals too
      const p = anc[anc.length - 2];
      if (p.type === 'Property' && p.key === n) return;
      edits.push({ start: n.start, end: n.end, text: `lt('${esc(n.value)}')` });
      keys.add(n.value);
    },
    TemplateLiteral(n, anc) {
      if (n.expressions.length > 10) return;
      const key = n.quasis
        .map((q, i) => q.value.cooked + (i < n.expressions.length ? `{${letters[i]}}` : ''))
        .join('');
      if (!looksText(key.replace(/\{\w\}/g, '')) || !inTarget(n, anc)) return;
      if (/\blt\(/.test(src.slice(n.start - 4, n.start))) return;
      const vars = n.expressions.map((e, i) => `${letters[i]}: ${src.slice(e.start, e.end)}`).join(', ');
      edits.push({
        start: n.start,
        end: n.end,
        text: n.expressions.length ? `lt('${esc(key)}', { ${vars} })` : `lt('${esc(key)}')`,
      });
      keys.add(key);
    },
  });
  if (!edits.length) continue;
  total += edits.length;
  if (dry) {
    console.log(path.relative(root, abs), edits.length);
    continue;
  }
  edits.sort((a, b) => b.start - a.start);
  // a nested edit (a template containing a string) would overlap; keep the outermost
  const kept = [];
  for (const e of edits) if (!kept.some(k => e.start >= k.start && e.end <= k.end)) kept.push(e);
  for (const e of kept) src = src.slice(0, e.start) + e.text + src.slice(e.end);
  const rel = path.relative(path.dirname(abs), path.join(root, 'learn/i18n.js')).replace(/\\/g, '/');
  if (/import \{[^}]*\blt\b/.test(src)) {
    fs.writeFileSync(abs, src);
    continue;
  }
  const imp = `import { lt } from '${rel.startsWith('.') ? rel : './' + rel}';\n`;
  const lastImport = [...src.matchAll(/^import[^;]*;\s*$/gm)].pop();
  src = lastImport
    ? src.slice(0, lastImport.index + lastImport[0].length) +
      '\n' +
      imp.trimEnd() +
      src.slice(lastImport.index + lastImport[0].length)
    : imp + src;
  fs.writeFileSync(abs, src);
}
console.log('edits', total, 'unique sentences', keys.size);
fs.writeFileSync('/tmp/l1-keys.json', JSON.stringify([...keys].sort(), null, 1));
