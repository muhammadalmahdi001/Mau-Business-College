// "Class notes" tab: up to three pages that the whole class writes in together, such as minutes or a group summary.
// Saves while you type, never overwrites someone else's change without telling you, and lets the trainer lock a page,
// close it to learners, look back through earlier versions and take one back.
import { h, clear, debounce, copyText } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, actionButton } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { chip } from '../ui/chip.js';
import { card } from '../ui/misc.js';
import { textField, checkField } from '../ui/field.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';

const MAX_CHARS = 30000;
const ago = ts => {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  return s < 60
    ? lt('just now')
    : s < 3600
      ? lt('{a} min ago', { a: Math.round(s / 60) })
      : lt('{a} h ago', { a: Math.round(s / 3600) });
};

export default function classNotes(c) {
  const S = `/api/v1/sessions/${c.sid}/l7/notes`;
  let pages = [];
  let max = 3;
  let current = null;
  let dirty = false;
  let version = 0;
  const head = h('div', { class: 'stack' });
  const editor = h('div', { class: 'stack' });
  const side = h('div', { class: 'stack' });
  const status = h('span', { class: 'save-state', role: 'status', 'aria-live': 'polite' });
  const area = h('textarea', {
    class: 'textarea',
    rows: 14,
    'aria-label': lt('Class notes'),
    maxlength: MAX_CHARS,
  });
  const count = h('span', { class: 'small muted' });
  const warn = h('div', { 'aria-live': 'polite' });

  const setStatus = (word, cls = '') => {
    status.className = 'save-state ' + cls;
    status.textContent = word;
  };
  const paintCount = () => {
    count.textContent = lt('{a} of {b} characters', { a: area.value.length, b: MAX_CHARS });
  };
  const page = () => pages.find(p => p.id === current);

  async function loadPages({ keepText = false } = {}) {
    const r = await c.api.get(S);
    pages = r.pages;
    max = r.max;
    if (!pages.find(p => p.id === current)) current = pages[0]?.id || null;
    paintHead();
    if (!keepText) paintEditor();
    else paintReadonlyState();
  }

  function paintHead() {
    const tabs = pages.map(p =>
      h(
        'button',
        {
          type: 'button',
          class: ['chip-btn', p.id === current && 'on'],
          'aria-pressed': p.id === current ? 'true' : 'false',
          onclick: async () => {
            if (dirty) await save();
            current = p.id;
            paintHead();
            paintEditor();
          },
        },
        p.title,
        p.locked ? [' ', icon('lock', { size: 14 })] : null,
      ),
    );
    clear(head).append(
      pages.length ? h('div', { class: 'row', role: 'group', 'aria-label': lt('Pages') }, tabs) : null,
    );
  }

  function paintReadonlyState() {
    const p = page();
    if (!p) return;
    area.disabled = !p.canEdit;
  }

  function paintEditor() {
    const p = page();
    clear(editor);
    clear(warn);
    if (!p) {
      editor.append(
        h(
          'p',
          { class: 'muted' },
          c.isStaff
            ? lt('No page yet. Add one so learners can write together.')
            : lt('The trainer has not opened a notes page yet.'),
        ),
      );
      paintSide();
      return;
    }
    version = p.version;
    area.value = p.text;
    area.disabled = !p.canEdit;
    dirty = false;
    paintCount();
    setStatus(p.canEdit ? lt('Saved') : p.locked ? lt('Locked by the trainer') : lt('Read only'));
    editor.append(
      p.locked
        ? banner(
            'waiting',
            lt('This page is locked.'),
            lt('Nobody can change it until the trainer unlocks it.'),
          )
        : null,
      !p.open && !c.isStaff ? banner('info', lt('This page is not open for learners to write in.')) : null,
      warn,
      area,
      h(
        'div',
        { class: 'row between' },
        count,
        h(
          'span',
          { class: 'small muted' },
          lt('Last saved {a} by {b}. {n} people have written here.', {
            a: ago(p.updatedAt),
            b: p.updatedBy || '—',
            n: p.editors,
          }),
        ),
        status,
      ),
    );
    paintSide();
  }

  let saving = false;
  async function save() {
    const p = page();
    if (!p || !p.canEdit || saving) return;
    if (!dirty) return;
    saving = true;
    setStatus(lt('Saving…'));
    try {
      const mine = area.value;
      const r = await c.api.put(`${S}/${p.id}`, { text: mine, version });
      version = r.version;
      p.version = r.version;
      p.text = mine;
      p.updatedAt = r.updatedAt;
      if (area.value === mine) dirty = false;
      setStatus(lt('Saved'), 'ok');
      clear(warn);
    } catch (e) {
      if (e.status === 409 && e.data?.version != null) conflict(e.data);
      else if (e.status === 423) {
        setStatus(lt('Locked'), 'bad');
        await loadPages();
      } else setStatus(lt('Not saved: {a}', { a: e.plain || e.message }), 'bad');
    } finally {
      saving = false;
    }
  }
  const autosave = debounce(save, 1200);

  function conflict(theirs) {
    setStatus(lt('Someone else saved first'), 'bad');
    const mine = area.value;
    clear(warn).append(
      banner(
        'problem',
        lt('Someone saved this page while you were typing.'),
        lt('Your words are still here and have not been lost. Choose what to keep.'),
        h(
          'div',
          { class: 'row' },
          button(lt('Use their version'), {
            onclick: () => {
              version = theirs.version;
              area.value = theirs.text;
              dirty = false;
              clear(warn);
              paintCount();
              setStatus(lt('Saved'));
            },
          }),
          button(lt('Keep mine and add theirs below'), {
            kind: 'primary',
            onclick: () => {
              version = theirs.version;
              area.value = `${mine}\n\n— ${lt('Their version')} —\n${theirs.text}`.slice(0, MAX_CHARS);
              dirty = true;
              clear(warn);
              paintCount();
              save();
            },
          }),
        ),
      ),
    );
  }

  area.addEventListener('input', () => {
    dirty = true;
    paintCount();
    setStatus(lt('Not saved yet'));
    autosave();
  });
  area.addEventListener('blur', () => save());

  // ---- trainer controls
  const newTitle = textField(lt('Name of a new page'), {
    placeholder: lt('For example: Minutes'),
    maxlength: 60,
  });

  function staffTools() {
    const p = page();
    const tools = [];
    if (pages.length < max) {
      tools.push(
        card(
          lt('Add a page'),
          h(
            'div',
            { class: 'stack' },
            newTitle.el,
            actionButton(
              lt('Add page'),
              async () => {
                const title = newTitle.value();
                if (!title) return toast(lt('Give the page a name.'), { tone: 'error' });
                const r = await c.api.post(S, { title });
                current = r.page.id;
                await loadPages();
                toast(lt('Page added.'));
              },
              { kind: 'primary' },
            ),
          ),
          { headingLevel: 'h3' },
        ),
      );
    } else
      tools.push(h('p', { class: 'muted small' }, lt('A class can have at most {a} pages.', { a: max })));
    if (p) {
      const open = checkField(lt('Learners can write on this page'), { checked: p.open });
      const lock = checkField(lt('Lock this page (nobody can change it)'), { checked: p.locked });
      const apply = async patch => {
        await c.api.patch(`${S}/${p.id}`, patch);
        await loadPages();
      };
      open.input?.addEventListener('change', () => apply({ open: open.value() }));
      lock.input?.addEventListener('change', () => apply({ locked: lock.value() }));
      tools.push(
        card(
          lt('This page'),
          h(
            'div',
            { class: 'stack' },
            open.el,
            lock.el,
            h(
              'div',
              { class: 'row' },
              actionButton(
                lt('Copy the text'),
                async () => (await copyText(area.value), toast(lt('Copied.'))),
              ),
              actionButton(lt('Download as text file'), async () => {
                const url = URL.createObjectURL(
                  new Blob([`${p.title}\n\n${area.value}`], { type: 'text/plain' }),
                );
                const a = h('a', { href: url, download: `${p.title.replace(/\W+/g, '-')}.txt` });
                document.body.append(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 4000);
              }),
              actionButton(
                lt('Delete page'),
                async () => {
                  const ok = await confirmDialog({
                    title: lt('Delete “{a}”?', { a: p.title }),
                    text: lt('The page and its earlier versions are removed for everyone.'),
                    confirmLabel: lt('Delete'),
                    danger: true,
                  });
                  if (!ok) return;
                  await c.api.del(`${S}/${p.id}`);
                  current = null;
                  await loadPages();
                },
                { kind: 'danger' },
              ),
            ),
          ),
          { headingLevel: 'h3' },
        ),
        historyCard(p),
      );
    }
    return tools;
  }

  function historyCard(p) {
    const body = h('div', { class: 'stack' });
    const show = async () => {
      clear(body).append(h('p', { class: 'muted' }, lt('Loading…')));
      try {
        const [hist, who] = await Promise.all([
          c.api.get(`${S}/${p.id}/history`),
          c.api.get(`${S}/${p.id}/contributors`),
        ]);
        clear(body).append(
          who.contributors.length
            ? h(
                'p',
                {},
                lt('Who wrote: {a}', { a: who.contributors.map(x => `${x.name} (${x.saves})`).join(', ') }),
              )
            : null,
          hist.versions.length
            ? h(
                'ul',
                { class: 'rows' },
                hist.versions.slice(0, 15).map(v =>
                  h(
                    'li',
                    {},
                    h(
                      'div',
                      { class: 'grow' },
                      h('div', { class: 'title' }, lt('Version {a}', { a: v.version })),
                      h(
                        'div',
                        { class: 'sub' },
                        `${v.by || '—'} · ${ago(v.at)} · ${lt('{a} characters', { a: v.chars })}`,
                      ),
                    ),
                    actionButton(
                      lt('Take this version back'),
                      async () => {
                        const ok = await confirmDialog({
                          title: lt('Take version {a} back?', { a: v.version }),
                          text: lt('The page goes back to that text. The current text stays in the history.'),
                          confirmLabel: lt('Take it back'),
                        });
                        if (!ok) return;
                        await c.api.post(`${S}/${p.id}/restore`, { version: v.version });
                        await loadPages();
                        toast(lt('Version restored.'));
                      },
                      { small: true },
                    ),
                  ),
                ),
              )
            : h('p', { class: 'muted' }, lt('No earlier versions yet.')),
        );
      } catch (e) {
        clear(body).append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
      }
    };
    const wrap = h('details', {}, h('summary', {}, lt('Earlier versions and who wrote')), body);
    wrap.addEventListener('toggle', () => wrap.open && show());
    return card(lt('History'), wrap, { headingLevel: 'h3' });
  }

  function paintSide() {
    clear(side);
    if (c.isStaff) side.append(...staffTools());
  }

  // ---- live updates from other people
  c.on('l7.notes', async d => {
    if (d.by === c.me?.id) return;
    const p = page();
    if (dirty) {
      clear(warn).append(
        banner(
          'info',
          lt('Someone else has changed this page.'),
          lt('Your changes will be checked against theirs when they save.'),
        ),
      );
      return;
    }
    const keep = p && d.pageId !== p.id;
    await loadPages({ keepText: keep });
  });

  const el = h('div', { class: 'stack' }, head, editor, side);
  return {
    id: 'classnotes',
    title: lt('Class notes'),
    el,
    start() {
      loadPages().catch(e =>
        clear(el).append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message)),
      );
    },
    stop() {
      if (dirty) save();
    },
  };
}
