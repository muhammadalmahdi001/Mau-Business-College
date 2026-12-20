// Note editor for one class. Autosaves, survives going offline (the latest draft waits in the outbox), warns when
// another device saved first, previews safe markdown, ticks tasks, and keeps tags and replay time marks.
import { h, mount, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { loading, errorBox } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { button, actionButton } from '../../ui/button.js';
import { segmented } from '../../ui/field.js';
import { confirmDialog, formDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { backLink, outbox, flushOutbox } from '../../learn/common.js';
import { renderMarkdown } from '../../learn/md-render.js';
import {
  wordCount,
  readingMinutes,
  taskProgress,
  toggleTask,
  extractTimeMarks,
} from '../../learn/lib/markdown.js';
import { fmtStamp, parseStamp } from '../../learn/lib/time.js';

const TEMPLATE = '## Key points\n\n- \n\n## Questions to ask\n\n- [ ] \n\n## To do\n\n- [ ] ';

export default async function noteEditor({ root, params, scope }) {
  const sid = params.sid;
  const status = h('span', { class: 'save-state', role: 'status', 'aria-live': 'polite' });
  const area = h('textarea', {
    class: 'textarea note-area',
    id: 'note-text',
    rows: 18,
    'aria-label': lt('Note text'),
    placeholder: lt('Write here. Use # for headings, - for bullets, - [ ] for tasks.'),
  });
  const preview = h('div', { class: 'note-preview', hidden: true });
  const counts = h('span', { class: 'small muted' });
  const tagInput = h('input', {
    class: 'input',
    id: 'note-tags',
    'aria-label': lt('Tags, separated by commas'),
    placeholder: lt('Tags, separated by commas'),
  });
  const marks = h('ul', { class: 'mark-list' });
  const conflict = h('div', {});
  const head = h('div', {}, loading());
  root.append(
    h(
      'div',
      { class: 'stack' },
      head,
      conflict,
      h('div', { class: 'note-tools' }, h('div', { class: 'row wrap' }), status),
      area,
      preview,
      h('div', { class: 'row wrap between' }, counts, tagInput),
      marks,
    ),
  );

  let note;
  try {
    note = await api.get(`/api/v1/learner/notes/${sid}`);
  } catch (e) {
    return mount(
      root,
      errorBox(e, () => location.reload()),
    );
  }
  let version = note.version;
  let pinned = note.pinned;
  let savedText = note.text;
  area.value = note.text;
  tagInput.value = note.tags.join(', ');
  const tagList = () =>
    tagInput.value
      .split(',')
      .map(t => t.trim())
      .filter(Boolean);

  const paintHead = () =>
    mount(
      head,
      backLink('#/notes', lt('All notes')),
      h('h1', {}, note.title),
      h('p', { class: 'lede' }, note.date ? fmtDateTime(note.date) : ''),
    );
  const paintCounts = () => {
    const t = area.value;
    const tp = taskProgress(t);
    counts.textContent = `${lt('{n} words', { n: wordCount(t) })} · ${lt('about {m} min to read', { m: readingMinutes(t) })}${tp.total ? ' · ' + lt('{d} of {t} tasks done', { d: tp.done, t: tp.total }) : ''}`;
  };
  const paintMarks = () => {
    const ms = extractTimeMarks(area.value);
    mount(
      marks,
      ms.length
        ? [
            h(
              'li',
              { class: 'mark-head' },
              icon('bookmark', { size: 16 }),
              ' ',
              lt('Replay marks in this note'),
            ),
            ...ms.map(m =>
              h('li', {}, h('span', { class: 'chip chip-neutral' }, fmtStamp(m.t)), ' ', m.text),
            ),
          ]
        : null,
    );
  };

  const body = () => ({
    text: area.value,
    version,
    tags: tagList(),
    pinned,
    marks: extractTimeMarks(area.value).map(m => ({ ...m, recId: null })),
  });
  const saveKey = `note:${sid}`;
  const setStatus = (word, tone = '') => {
    status.className = 'save-state ' + tone;
    status.textContent = word;
  };

  async function save() {
    const payload = body();
    if (
      payload.text === savedText &&
      JSON.stringify(payload.tags) === JSON.stringify(note.tags) &&
      payload.pinned === note.pinned
    )
      return;
    setStatus(lt('Saving…'));
    try {
      const r = await api.put(`/api/v1/learner/notes/${sid}`, payload);
      version = r.version;
      savedText = r.text;
      note = { ...note, ...r };
      outbox.discard(saveKey);
      setStatus(lt('Saved'), 'is-ok');
    } catch (e) {
      if (e.status === 409) return showConflict(e.data || {});
      if (!e.status) {
        outbox.enqueue({
          key: saveKey,
          method: 'PUT',
          path: `/api/v1/learner/notes/${sid}`,
          body: payload,
          label: note.title,
        });
        return setStatus(lt('Saved on this device. It will send when you are back online.'), 'is-wait');
      }
      setStatus(e.plain || lt('Could not save'), 'is-bad');
    }
  }

  function showConflict(info) {
    mount(
      conflict,
      banner(
        'waiting',
        lt('This note was changed on another device'),
        lt('Your version has not been saved yet. Choose which one to keep.'),
        h(
          'div',
          { class: 'row' },
          button(lt('Keep mine'), {
            small: true,
            kind: 'primary',
            onclick: async () => {
              version = info.current ?? version;
              mount(conflict);
              await save();
            },
          }),
          button(lt('Use the other version'), {
            small: true,
            onclick: () => {
              area.value = info.text ?? '';
              version = info.current ?? version;
              savedText = area.value;
              mount(conflict);
              paintCounts();
              setStatus(lt('Loaded the other version'), 'is-ok');
            },
          }),
        ),
      ),
    );
    setStatus(lt('Not saved: choose a version'), 'is-bad');
  }

  const later = debounce(save, 1200);
  area.addEventListener('input', () => {
    setStatus(lt('Unsaved changes'));
    paintCounts();
    paintMarks();
    later();
  });
  tagInput.addEventListener('change', save);
  paintHead();
  paintCounts();
  paintMarks();

  const toolRow = root.querySelector('.note-tools .row');
  const renderPreview = () => {
    mount(
      preview,
      area.value.trim()
        ? renderMarkdown(area.value, {
            onToggleTask: n => {
              area.value = toggleTask(area.value, n);
              paintCounts();
              later();
              renderPreview();
            },
          })
        : h('p', { class: 'muted' }, lt('Nothing to preview yet.')),
    );
  };
  const modes = segmented(
    [
      { value: 'write', label: lt('Write') },
      { value: 'preview', label: lt('Preview') },
    ],
    {
      value: 'write',
      label: lt('Note mode'),
      onchange: v => {
        preview.hidden = v !== 'preview';
        area.hidden = v === 'preview';
        if (v === 'preview') renderPreview();
      },
    },
  );
  toolRow.append(
    modes.el,
    button(pinned ? lt('Unpin') : lt('Pin to top'), {
      small: true,
      icon: 'pin',
      onclick: (e, el) => {
        pinned = !pinned;
        el.querySelector('span').textContent = pinned ? lt('Unpin') : lt('Pin to top');
        save();
      },
    }),
    button(lt('Add a template'), {
      small: true,
      icon: 'list',
      onclick: () => {
        if (area.value.trim()) return toast(lt('Templates only go into an empty note.'));
        area.value = TEMPLATE;
        area.focus();
        paintCounts();
        later();
      },
    }),
    button(lt('Add time mark'), {
      small: true,
      icon: 'bookmark',
      onclick: async () => {
        const v = await formDialog({
          title: lt('Add a replay mark'),
          text: lt('A mark links a line of your note to a moment in the recording.'),
          fields: [
            { name: 'time', label: lt('Time in the recording, like 12:30'), required: true, value: '0:00' },
            { name: 'text', label: lt('What happens then'), required: true },
          ],
          submitLabel: lt('Add mark'),
        });
        if (!v) return;
        const sec = parseStamp(v.time);
        if (sec === null) return toast(lt('Write the time like 12:30 or 1:02:30.'), { tone: 'error' });
        area.value += `${area.value && !area.value.endsWith('\n') ? '\n' : ''}@${fmtStamp(sec)} ${v.text}\n`;
        paintCounts();
        paintMarks();
        later();
      },
    }),
    h(
      'a',
      { class: 'btn btn-tertiary btn-small', href: `#/study/${sid}` },
      icon('book'),
      h('span', {}, lt('Study sheet')),
    ),
    actionButton(
      lt('Delete note'),
      async () => {
        if (
          !(await confirmDialog({
            title: lt('Delete this note?'),
            text: lt('The note and its marks are removed for good.'),
            confirmLabel: lt('Delete note'),
            danger: true,
          }))
        )
          return;
        await api.del(`/api/v1/learner/notes/${sid}`);
        location.hash = '#/notes';
      },
      { kind: 'danger-outline', small: true, icon: 'trash' },
    ),
  );

  const online = () => flushOutbox().then(r => r.sent.includes(saveKey) && setStatus(lt('Saved'), 'is-ok'));
  window.addEventListener('online', online);
  const leave = () => {
    if (area.value !== savedText)
      outbox.enqueue({
        key: saveKey,
        method: 'PUT',
        path: `/api/v1/learner/notes/${sid}`,
        body: body(),
        label: note.title,
      });
  };
  window.addEventListener('beforeunload', leave);
  scope.add(() => {
    window.removeEventListener('online', online);
    window.removeEventListener('beforeunload', leave);
    later.cancel();
    if (area.value !== savedText) save();
  });
}
