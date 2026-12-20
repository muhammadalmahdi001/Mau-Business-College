// Course glossary: key terms from the shared notes of every finished class, merged into one list, searchable,
// with the classes each term came from, a download, and a one-tap way to put them all into the flashcards.
import { h, mount, download, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { pageHead, card } from '../../ui/misc.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { button } from '../../ui/button.js';
import { textField } from '../../ui/field.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { safeStorage } from '../../learn/common.js';
import { rank, highlight, groupByLetter } from '../../learn/lib/search.js';
import { mergeTerms, hasConflict, toText, forDeck, readCache, writeCache } from '../../learn/lib/glossary.js';
import { mergeDeck } from '../../learn/lib/leitner.js';
import { DECK_KEY } from './study.js';

const CACHE_KEY = 'lc_glossary_cache_v1';
const marks = parts => parts.map(p => (p.hit ? h('mark', {}, p.text) : p.text));

async function collect(progress) {
  const dash = await api.get('/api/v1/dashboard/student');
  const ended = dash.past.filter(s => s.status === 'ended').slice(-20);
  const entries = [];
  let done = 0;
  for (let i = 0; i < ended.length; i += 4) {
    const batch = ended.slice(i, i + 4);
    const results = await Promise.allSettled(
      batch.map(s => api.get(`/api/v1/learner/sessions/${s.id}/study`)),
    );
    results.forEach((r, k) => {
      done += 1;
      if (r.status === 'fulfilled')
        for (const g of r.value.glossary)
          entries.push({
            ...g,
            sessionId: batch[k].id,
            classTitle: batch[k].title,
            at: batch[k].plannedStart,
          });
    });
    progress(done, ended.length);
  }
  return { entries, classes: ended.length };
}

export default async function glossaryView({ root }) {
  const body = h('div', { class: 'stack' }, loading(lt('Collecting terms from your classes')));
  root.append(
    pageHead({
      title: lt('Glossary'),
      lede: lt('Every key term your trainers defined in shared notes, in one place.'),
    }),
    body,
  );
  const store = safeStorage();
  let entries = readCache(store?.getItem(CACHE_KEY));
  let classes = null;
  try {
    if (!entries) {
      const r = await collect((d, t) => mount(body, loading(lt('Reading class {d} of {t}', { d, t }))));
      entries = r.entries;
      classes = r.classes;
      try {
        store?.setItem(CACHE_KEY, writeCache(entries));
      } catch {
        /* cache is optional */
      }
    }
  } catch (e) {
    return mount(
      body,
      errorBox(e, () => location.reload()),
    );
  }
  const merged = mergeTerms(entries);
  if (!merged.length)
    return mount(
      body,
      empty({
        icon: 'book',
        title: lt('No terms yet'),
        text: lt('Terms appear when a trainer writes definitions in the shared notes after a class.'),
      }),
    );

  const q = textField(lt('Search the glossary'), { type: 'search' });
  const out = h('div', { class: 'stack' });
  const count = h('p', { class: 'small muted', 'aria-live': 'polite' });
  const paint = () => {
    const query = q.input.value;
    const items = query.trim()
      ? rank(merged, query, ['term', m => m.definitions.join(' ')]).map(r => r.item)
      : merged;
    count.textContent = lt('{n} terms', { n: items.length });
    mount(
      out,
      items.length
        ? groupByLetter(items).map(g =>
            h(
              'section',
              { class: 'gl-group' },
              h('h3', { class: 'gl-letter' }, g.letter),
              h(
                'dl',
                { class: 'gl-list' },
                g.items.map(m => [
                  h('dt', {}, marks(highlight(m.term, query))),
                  ...m.definitions.map((d, i) =>
                    h(
                      'dd',
                      { class: i ? 'gl-alt' : '' },
                      i ? h('span', { class: 'small muted' }, lt('Another class says: ')) : null,
                      marks(highlight(d, query)),
                    ),
                  ),
                  h(
                    'dd',
                    { class: 'small muted' },
                    hasConflict(m)
                      ? h(
                          'span',
                          { class: 'chip chip-waiting' },
                          icon('info', { size: 14 }),
                          lt('Worded differently in different classes'),
                        )
                      : null,
                    ' ',
                    m.sources.map((s, i) => [
                      i ? ', ' : '',
                      h('a', { href: `#/study/${s.sessionId}` }, s.classTitle),
                    ]),
                  ),
                ]),
              ),
            ),
          )
        : empty({ icon: 'search', title: lt('No match'), text: lt('Try a different word.') }),
    );
  };
  q.input.addEventListener('input', debounce(paint, 150));
  mount(
    body,
    classes === 0
      ? banner('info', lt('No finished classes yet'), lt('The glossary fills in after your first class.'))
      : null,
    h(
      'div',
      { class: 'toolbar' },
      q.el,
      h(
        'div',
        { class: 'row wrap' },
        button(lt('Download'), {
          icon: 'download',
          kind: 'secondary',
          onclick: () => download('glossary.txt', toText(merged), 'text/plain'),
        }),
        button(lt('Add all to flashcards'), {
          icon: 'layers',
          onclick: () => {
            if (!store)
              return toast(
                lt('Flashcards need storage on this device, which is switched off in this browser.'),
                { tone: 'error' },
              );
            let deck = [];
            try {
              deck = JSON.parse(store.getItem(DECK_KEY) || '[]');
            } catch {
              deck = [];
            }
            for (const bySession of Object.values(
              forDeck(merged).reduce((acc, c) => ((acc[c.sessionId] ||= []).push(c), acc), {}),
            ))
              deck = mergeDeck(deck, bySession, bySession[0].sessionId);
            store.setItem(DECK_KEY, JSON.stringify(deck));
            toast(lt('{n} terms are in your flashcards.', { n: merged.length }), {
              tone: 'success',
              action: { label: lt('Practise now'), run: () => (location.hash = '#/flashcards') },
            });
          },
        }),
      ),
    ),
    count,
    out,
  );
  paint();
}
