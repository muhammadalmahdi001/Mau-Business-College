// Notes library: every class note the learner has written, searchable and filterable by tag, with export.
// Opening one goes to the editor at #/notes/:sid.
import { h, mount, download, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { fmtDate, relative } from '../../core/format.js';
import { pageHead, card } from '../../ui/misc.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { textField } from '../../ui/field.js';
import { actionButton } from '../../ui/button.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { highlight } from '../../learn/lib/search.js';
import { wordCount } from '../../learn/lib/markdown.js';

const withMarks = parts => parts.map(p => (p.hit ? h('mark', {}, p.text) : p.text));

function noteRow(n, q) {
  return h(
    'li',
    { class: ['note-row', n.pinned && 'is-pinned'] },
    h(
      'a',
      { class: 'note-link', href: `#/notes/${n.sessionId}` },
      h(
        'div',
        { class: 'note-head' },
        n.pinned ? h('span', { class: 'note-pin', title: lt('Pinned') }, icon('pin', { size: 16 })) : null,
        h('strong', {}, withMarks(highlight(n.title, q))),
        h('span', { class: 'small muted' }, n.date ? fmtDate(n.date) : ''),
      ),
      h('p', { class: 'note-snippet' }, withMarks(highlight(n.snippet, q))),
      h(
        'div',
        { class: 'note-meta' },
        h('span', {}, lt('{n} words', { n: n.words })),
        n.marks
          ? h('span', {}, icon('bookmark', { size: 14 }), ' ', lt('{n} replay marks', { n: n.marks }))
          : null,
        n.tags.map(t => h('span', { class: 'chip chip-neutral' }, '#' + t)),
        h('span', { class: 'faint' }, lt('Edited {when}', { when: relative(n.updatedAt) })),
      ),
    ),
  );
}

export default async function notesLibrary({ root, scope }) {
  const list = h('div', { class: 'stack' }, loading());
  const tagBar = h('div', { class: 'pill-list', role: 'group', 'aria-label': lt('Filter by tag') });
  let tag = '';
  const search = textField(lt('Search my notes'), {
    type: 'search',
    placeholder: lt('A word from a note or a class name'),
  });
  const exportBtn = actionButton(
    lt('Download all notes'),
    async () => {
      const r = await api.get('/api/v1/learner/notes-export');
      if (!r.notes.length) return toast(lt('You have no notes to download yet.'));
      const text = r.notes
        .map(
          n =>
            `# ${n.title} (${n.date ? new Date(n.date).toISOString().slice(0, 10) : ''})\n\n${n.text}\n${n.tags.length ? '\nTags: ' + n.tags.map(t => '#' + t).join(' ') + '\n' : ''}`,
        )
        .join('\n\n---\n\n');
      download('my-class-notes.md', text, 'text/markdown');
    },
    { kind: 'secondary', icon: 'download' },
  );
  root.append(
    pageHead({
      title: lt('My notes'),
      lede: lt('Private to you. Write during or after a class, tag it, and find it again later.'),
      actions: exportBtn,
    }),
    h('div', { class: 'toolbar' }, search.el),
    tagBar,
    list,
  );

  const load = async () => {
    const q = search.input.value.trim();
    try {
      const r = await api.get(
        `/api/v1/learner/notes?q=${encodeURIComponent(q)}&tag=${encodeURIComponent(tag)}`,
      );
      mount(
        tagBar,
        Object.entries(r.tags)
          .sort((a, b) => b[1] - a[1])
          .map(([t, n]) =>
            h(
              'button',
              {
                type: 'button',
                class: ['chip', t === tag ? 'chip-info' : 'chip-neutral', 'chip-button'],
                'aria-pressed': String(t === tag),
                onclick: () => {
                  tag = t === tag ? '' : t;
                  load();
                },
              },
              `#${t} · ${n}`,
            ),
          ),
      );
      mount(
        list,
        r.notes.length
          ? h(
              'ul',
              { class: 'note-list' },
              r.notes.map(n => noteRow(n, q)),
            )
          : empty({
              icon: 'pencil',
              title: q || tag ? lt('No notes match') : lt('No notes yet'),
              text:
                q || tag
                  ? lt('Try a different word or clear the tag.')
                  : lt(
                      'Open a class from your schedule and choose Write a note. Notes you start in a live class appear here too.',
                    ),
              action: h('a', { class: 'btn btn-secondary', href: '#/schedule' }, lt('Open my schedule')),
            }),
      );
    } catch (e) {
      mount(list, errorBox(e, load));
    }
  };
  const later = debounce(load, 250);
  search.input.addEventListener('input', later);
  scope.add(() => later.cancel());
  await load();
  void wordCount;
}
