// "Peer review" tab for students: write a short answer, then rate two or three classmates' answers (shown without names),
// then read the anonymous ratings and comments about your own answer once the trainer releases them.
import { h, clear } from '../core/dom.js';
import { card } from '../ui/misc.js';
import { actionButton } from '../ui/button.js';
import { textArea, selectField } from '../ui/field.js';
import { chip } from '../ui/chip.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';

const LEVEL = [lt('1: Weak'), lt('2: Partly'), lt('3: Good'), lt('4: Strong')];

export default function peerReview(c) {
  if (c.isStaff) return null;
  const S = `/api/v1/sessions/${c.sid}/l7/peer`;
  const box = h('div', { class: 'stack', 'aria-live': 'polite' });

  const writeCard = (a, own) => {
    const text = textArea(lt('Your answer'), {
      rows: 6,
      value: own || '',
      maxlength: 2000,
      hint: a.mineSubmitted
        ? lt('You can change it until the trainer starts the review.')
        : lt('Write it in your own words.'),
    });
    return card(
      a.title,
      h(
        'div',
        { class: 'stack' },
        h('p', {}, a.prompt),
        text.el,
        actionButton(
          a.mineSubmitted ? lt('Save my change') : lt('Hand in my answer'),
          async () => {
            if (text.value().length < 5) return toast(lt('Write a little more first.'), { tone: 'error' });
            try {
              await c.api.post(`${S}/${a.id}/submit`, { text: text.value() });
              toast(lt('Saved.'));
              load();
            } catch (e) {
              toast(e.message === 'writing_is_closed' ? lt('Writing has closed.') : e.plain || e.message, {
                tone: 'error',
              });
            }
          },
          { kind: 'primary' },
        ),
      ),
      { headingLevel: 'h3' },
    );
  };

  const reviewCard = (a, item) => {
    const selects = a.criteria.map(cr => ({
      cr,
      f: selectField(
        cr.name,
        [{ value: '', label: lt('Choose…') }, ...LEVEL.map((l, i) => ({ value: String(i + 1), label: l }))],
        { value: item.scores ? String(item.scores[cr.id]) : '' },
      ),
    }));
    const comment = textArea(lt('A comment that would help the writer (optional)'), {
      rows: 2,
      value: item.comment,
      maxlength: 500,
    });
    return card(
      `${item.label}${item.done ? ' ✓' : ''}`,
      h(
        'div',
        { class: 'stack' },
        h('blockquote', { class: 'desk-note', style: { whiteSpace: 'pre-wrap' } }, item.text),
        ...selects.map(s => s.f.el),
        comment.el,
        actionButton(
          item.done ? lt('Change my review') : lt('Send my review'),
          async () => {
            const scores = Object.fromEntries(selects.map(s => [s.cr.id, Number(s.f.value())]));
            if (Object.values(scores).some(n => !n))
              return toast(lt('Rate every item first.'), { tone: 'error' });
            try {
              await c.api.post(`${S}/${a.id}/review/${item.id}`, { scores, comment: comment.value() });
              toast(lt('Review sent.'));
              load();
            } catch (e) {
              toast(e.plain || e.message, { tone: 'error' });
            }
          },
          { kind: 'primary' },
        ),
      ),
      { headingLevel: 'h4' },
    );
  };

  const feedbackCard = (a, f) =>
    card(
      lt('What your classmates said about “{a}”', { a: a.title }),
      h(
        'div',
        { class: 'stack' },
        f.reviews.length
          ? h(
              'p',
              {},
              chip(
                lt('Average {a} out of 4', { a: f.average }),
                f.average >= 3 ? 'covered' : 'waiting',
                'flag',
              ),
            )
          : h('p', { class: 'muted' }, lt('Nobody finished a review of your answer.')),
        ...f.reviews.map(rv =>
          h(
            'div',
            { class: 'stack' },
            h('h4', {}, rv.label),
            h(
              'ul',
              { class: 'rows' },
              f.criteria.map(cr =>
                h(
                  'li',
                  {},
                  h('div', { class: 'grow' }, cr.name),
                  h('span', { class: 'num' }, `${rv.scores[cr.id]} / 4`),
                ),
              ),
            ),
            rv.comment ? h('blockquote', { class: 'desk-note' }, rv.comment) : null,
          ),
        ),
        h(
          'p',
          { class: 'muted small' },
          lt('You reviewed {a} answer(s). Names are never shown.', { a: f.given }),
        ),
      ),
      { headingLevel: 'h3' },
    );

  async function load() {
    try {
      const { activities } = await c.api.get(S);
      clear(box);
      if (!activities.length)
        return void box.append(h('p', { class: 'muted' }, lt('There is no peer review in this class yet.')));
      for (const a of activities) {
        const m = await c.api.get(`${S}/${a.id}/mine`);
        if (a.status === 'writing') box.append(writeCard(a, m.own));
        else if (a.status === 'reviewing') {
          box.append(
            card(
              a.title,
              h(
                'p',
                {},
                lt('Read each answer and rate it. {a} left to do.', {
                  a: m.toReview.filter(x => !x.done).length,
                }),
              ),
              { headingLevel: 'h3' },
            ),
            ...m.toReview.map(it => reviewCard(a, it)),
          );
        } else box.append(feedbackCard(a, await c.api.get(`${S}/${a.id}/feedback`)));
      }
    } catch (e) {
      clear(box).append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  }
  c.on('l7.peer', load);
  return { id: 'peer', title: lt('Peer review'), el: box, start: load };
}
