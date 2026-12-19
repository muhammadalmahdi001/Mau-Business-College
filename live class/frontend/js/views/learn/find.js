// Find anything: one search box over classes, notes, key terms, quizzes and the app's own pages. Arrow keys move
// through the results and Enter opens one. The data is read once when the page opens.
import { h, mount, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { pageHead } from '../../ui/misc.js';
import { empty } from '../../ui/empty.js';
import { textField } from '../../ui/field.js';
import { lt } from '../../learn/i18n.js';
import { safeStorage } from '../../learn/common.js';
import { readCache, mergeTerms } from '../../learn/lib/glossary.js';
import { highlight } from '../../learn/lib/search.js';
import { buildIndex, search, flatten, move, exactMatch, KIND_LABEL } from '../../learn/lib/find.js';

const KIND_ICON = { page: 'layout', class: 'calendar', note: 'pencil', term: 'book', quiz: 'quiz' };
const marks = parts => parts.map(p => (p.hit ? h('mark', {}, p.text) : p.text));

export default async function findView({ root, query, scope }) {
  const q = textField(lt('Search your learning'), {
    type: 'search',
    placeholder: lt('A class, a note, a term, or what you want to do'),
  });
  const out = h('div', { class: 'stack', role: 'group', 'aria-label': lt('Results') });
  const status = h('p', { class: 'small muted', 'aria-live': 'polite' });
  root.append(
    pageHead({
      title: lt('Find anything'),
      lede: lt('Search across your classes, notes, key terms, quizzes and the app itself.'),
    }),
    q.el,
    status,
    out,
  );
  q.input.focus();

  let index = buildIndex({});
  let groups = [];
  let active = -1;
  const paint = () => {
    const query = q.input.value;
    groups = search(index, query);
    active = -1;
    const flat = flatten(groups);
    status.textContent = query.trim() ? (flat.length ? lt('{n} results', { n: flat.length }) : '') : '';
    if (!query.trim())
      return mount(
        out,
        h('p', { class: 'muted' }, lt('Start typing. Try "microphone", "ledger" or the name of a class.')),
      );
    if (!flat.length)
      return mount(
        out,
        empty({
          icon: 'search',
          title: lt('Nothing found'),
          text: lt('Try fewer or different words. Terms are searched by their meaning too.'),
        }),
      );
    let n = -1;
    mount(
      out,
      groups.map(g =>
        h(
          'section',
          {},
          h('h3', { class: 'rp-week' }, lt(KIND_LABEL[g.kind])),
          h(
            'ul',
            { class: 'rp-list' },
            g.items.map(i => {
              n += 1;
              return h(
                'li',
                { role: 'option', id: 'res-' + n, class: 'rp-row' },
                h(
                  'a',
                  { class: 'rp-main', href: i.href },
                  h('span', { class: 'icon-bubble' }, icon(KIND_ICON[i.kind])),
                  h(
                    'span',
                    { class: 'grow' },
                    h('span', { class: 'title' }, marks(highlight(i.title, query))),
                    i.text
                      ? h('span', { class: 'sub fx-snippet' }, marks(highlight(i.text.slice(0, 120), query)))
                      : null,
                  ),
                ),
              );
            }),
          ),
        ),
      ),
    );
  };
  const highlightActive = () => {
    out.querySelectorAll('[role=option]').forEach((el, i) => el.classList.toggle('is-active', i === active));
    out.querySelector(`#res-${active}`)?.scrollIntoView({ block: 'nearest' });
    q.input.setAttribute('aria-activedescendant', active >= 0 ? 'res-' + active : '');
  };
  q.input.addEventListener('input', debounce(paint, 120));
  q.input.addEventListener('keydown', e => {
    const flat = flatten(groups);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = move(active, e.key === 'ArrowDown' ? 1 : -1, flat.length);
      highlightActive();
    } else if (e.key === 'Enter') {
      const pick = flat[active] || exactMatch(groups, q.input.value) || flat[0];
      if (pick) location.hash = pick.href;
    }
  });
  if (query?.q) q.input.value = query.q;
  paint();

  // The app's own pages are searchable at once; classes, notes, terms and quizzes join as they arrive.
  const [dash, notes, quizzes] = await Promise.allSettled([
    api.get('/api/v1/dashboard/student'),
    api.get('/api/v1/learner/notes'),
    api.get('/api/v1/learner/quizzes'),
  ]);
  const store = safeStorage();
  index = buildIndex({
    classes: dash.status === 'fulfilled' ? [...dash.value.past, ...dash.value.upcoming] : [],
    notes: notes.status === 'fulfilled' ? notes.value.notes : [],
    terms: mergeTerms(readCache(store?.getItem('lc_glossary_cache_v1')) || []),
    quizzes: quizzes.status === 'fulfilled' ? quizzes.value.history : [],
  });
  if (q.input.value.trim()) paint();
  scope.add(() => void 0);
}
