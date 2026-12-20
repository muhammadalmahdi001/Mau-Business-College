// Study sheet for one class: outcomes covered, agenda, the trainer's shared notes, key terms, the learner's own
// attendance and quiz marks, recordings and a link to their own note. Printable (see print.css).
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { card, pageHead } from '../../ui/misc.js';
import { statusChip, chip } from '../../ui/chip.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { button } from '../../ui/button.js';
import { textField } from '../../ui/field.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { backLink, safeStorage } from '../../learn/common.js';
import { renderMarkdown } from '../../learn/md-render.js';
import { rank, highlight, groupByLetter } from '../../learn/lib/search.js';
import { mergeDeck } from '../../learn/lib/leitner.js';
import { fmtStamp } from '../../learn/lib/time.js';

export const DECK_KEY = 'lc_deck_v1';

function outcomesCard(outcomes) {
  if (!outcomes.length) return null;
  const covered = outcomes.filter(o => o.covered).length;
  return card(
    lt('Learning outcomes'),
    h(
      'div',
      { class: 'stack-sm' },
      h('p', { class: 'small muted' }, lt('{c} of {t} covered in class', { c: covered, t: outcomes.length })),
      h(
        'ul',
        { class: 'check-list' },
        outcomes.map(o =>
          h(
            'li',
            { class: o.covered ? 'is-done' : '' },
            icon(o.covered ? 'check-circle' : 'clock', { size: 18 }),
            h('span', {}, o.text),
            h('span', { class: 'sr-only' }, o.covered ? lt('Covered') : lt('Not covered')),
          ),
        ),
      ),
    ),
  );
}

function glossaryCard(glossary, sessionId) {
  if (!glossary.length)
    return card(
      lt('Key terms'),
      empty({
        icon: 'book',
        title: lt('No terms yet'),
        text: lt(
          'Terms appear here when the trainer writes definitions in the shared notes, such as "Asset: something the business owns."',
        ),
      }),
    );
  const q = textField(lt('Search terms'), { type: 'search' });
  const out = h('div', { class: 'stack' });
  const paint = () => {
    const query = q.input.value;
    const items = query.trim() ? rank(glossary, query, ['term', 'definition']).map(r => r.item) : glossary;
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
                g.items.map(i => [
                  h(
                    'dt',
                    {},
                    highlight(i.term, query).map(p => (p.hit ? h('mark', {}, p.text) : p.text)),
                  ),
                  h(
                    'dd',
                    {},
                    highlight(i.definition, query).map(p => (p.hit ? h('mark', {}, p.text) : p.text)),
                  ),
                ]),
              ),
            ),
          )
        : h('p', { class: 'muted' }, lt('No terms match.')),
    );
  };
  q.input.addEventListener('input', paint);
  paint();
  const addAll = button(lt('Add to my flashcards'), {
    icon: 'layers',
    small: true,
    onclick: () => {
      const store = safeStorage();
      if (!store)
        return toast(lt('Flashcards need storage on this device, which is switched off in this browser.'), {
          tone: 'error',
        });
      let deck = [];
      try {
        deck = JSON.parse(store.getItem(DECK_KEY) || '[]');
      } catch {
        deck = [];
      }
      const next = mergeDeck(deck, glossary, sessionId);
      store.setItem(DECK_KEY, JSON.stringify(next));
      toast(lt('{n} terms are in your flashcards.', { n: glossary.length }), {
        tone: 'success',
        action: { label: lt('Practise now'), run: () => (location.hash = '#/flashcards') },
      });
    },
  });
  return card(lt('Key terms'), h('div', { class: 'stack' }, q.el, out), { actions: addAll });
}

function marksCard(s) {
  return card(
    lt('How you did'),
    h(
      'div',
      { class: 'stack-sm' },
      s.attendance
        ? h(
            'p',
            {},
            lt('Attendance:'),
            ' ',
            statusChip(s.attendance.status),
            ' ',
            lt('{m} minutes in class', { m: s.attendance.attendedMin }),
          )
        : h('p', { class: 'muted' }, lt('There is no attendance record for you in this class.')),
      s.quizzes.length
        ? h(
            'ul',
            { class: 'rows' },
            s.quizzes.map(q =>
              h(
                'li',
                {},
                h('span', { class: 'icon-bubble' }, icon('quiz')),
                h(
                  'div',
                  { class: 'grow' },
                  h('div', { class: 'title' }, q.title),
                  h(
                    'div',
                    { class: 'sub' },
                    q.attempted ? lt('Sent') : q.status === 'open' ? lt('Open now') : lt('Not taken'),
                  ),
                ),
                q.attempted && q.max
                  ? chip(`${q.score} / ${q.max}`, q.score / q.max >= 0.5 ? 'covered' : 'waiting', 'check')
                  : null,
                q.attempted && q.status === 'closed'
                  ? h(
                      'a',
                      { class: 'btn btn-tertiary btn-small', href: `#/quizzes/${q.id}/review` },
                      lt('Review'),
                    )
                  : null,
              ),
            ),
          )
        : null,
    ),
  );
}

export default async function studySheet({ root, params }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(body);
  try {
    const s = await api.get(`/api/v1/learner/sessions/${params.sid}/study`);
    const watch = s.recordings.filter(r => r.playable !== false);
    mount(
      body,
      backLink('#/classes/' + s.session.id, lt('Class page')),
      pageHead({
        title: s.session.title,
        lede: `${lt('Study sheet')} · ${fmtDateTime(s.session.plannedStart)}`,
        actions: h(
          'div',
          { class: 'row no-print' },
          button(lt('Print or save as PDF'), { icon: 'printer', onclick: () => window.print() }),
          h(
            'a',
            { class: 'btn btn-secondary', href: `#/notes/${s.session.id}` },
            icon('pencil'),
            h('span', {}, lt('My note')),
          ),
        ),
      }),
      !s.session.ended
        ? banner(
            'info',
            lt('This class is not finished'),
            lt('The sheet fills in as your trainer covers each outcome and shares notes.'),
          )
        : null,
      outcomesCard(s.outcomes),
      s.agenda.length
        ? card(
            lt('Agenda'),
            h(
              'ol',
              { class: 'agenda-list' },
              s.agenda.map(i =>
                h(
                  'li',
                  { class: i.done ? 'is-done' : '' },
                  i.title,
                  i.minutes
                    ? h('span', { class: 'small muted' }, ` · ${lt('{m} min', { m: i.minutes })}`)
                    : null,
                ),
              ),
            ),
          )
        : null,
      card(
        lt('Notes shared by your trainer'),
        s.sharedNotes.text.trim()
          ? renderMarkdown(s.sharedNotes.text)
          : h('p', { class: 'muted' }, lt('Your trainer has not shared notes for this class.')),
      ),
      glossaryCard(s.glossary, s.session.id),
      marksCard(s),
      watch.length
        ? card(
            lt('Watch again'),
            h(
              'ul',
              { class: 'rows' },
              watch.map((r, i) =>
                h(
                  'li',
                  {},
                  h('span', { class: 'icon-bubble' }, icon('play')),
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, lt('Recording {n}', { n: i + 1 })),
                    h('div', { class: 'sub' }, r.durationSec ? fmtStamp(r.durationSec) : ''),
                  ),
                  h(
                    'a',
                    { class: 'btn btn-primary btn-small', href: `#/watch/${s.session.id}/${r.id}` },
                    lt('Open study player'),
                  ),
                ),
              ),
            ),
          )
        : null,
    );
  } catch (e) {
    mount(
      body,
      backLink('#/schedule', lt('Schedule')),
      errorBox(e, () => location.reload()),
    );
  }
}
