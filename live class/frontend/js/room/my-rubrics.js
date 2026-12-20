// "My marks" tab for learners: the rubric results a trainer has chosen to share, one card per rubric, showing for each
// thing the trainer looked for which level you reached and what it was worth. Nothing appears until the trainer shares it.
import { h, clear } from '../core/dom.js';
import { card } from '../ui/misc.js';
import { chip } from '../ui/chip.js';
import { lt } from '../learn/i18n.js';

export default function myRubrics(c) {
  if (c.isStaff) return null;
  const S = `/api/v1/sessions/${c.sid}/l7/rubrics/mine`;
  const box = h('div', { class: 'stack', 'aria-live': 'polite' });

  const draw = list => {
    clear(box);
    if (!list.length) {
      box.append(h('p', { class: 'muted' }, lt('Your trainer has not shared any marks for this class yet.')));
      return;
    }
    for (const r of list) {
      const rows = r.criteria.map(cr => {
        const got = r.scores?.[cr.id];
        const level = got == null ? null : cr.levels.find(l => l.points === got);
        const top = Math.max(...cr.levels.map(l => l.points));
        return h(
          'li',
          {},
          h(
            'div',
            { class: 'grow' },
            h('div', { class: 'title' }, cr.name),
            h('div', { class: 'sub' }, level ? level.label : lt('Not marked')),
          ),
          h('span', { class: 'num' }, got == null ? '—' : `${got} / ${top}`),
        );
      });
      box.append(
        card(
          r.title,
          h(
            'div',
            { class: 'stack' },
            r.total == null
              ? h('p', { class: 'muted' }, lt('You have not been marked on this yet.'))
              : h(
                  'p',
                  {},
                  chip(
                    lt('{a} out of {b}', { a: r.total, b: r.max }),
                    r.total / (r.max || 1) >= 0.5 ? 'covered' : 'waiting',
                    'flag',
                  ),
                ),
            h('ul', { class: 'rows' }, rows),
            r.comment ? h('blockquote', { class: 'desk-note' }, r.comment) : null,
          ),
          { headingLevel: 'h3' },
        ),
      );
    }
  };

  const load = async () => {
    try {
      draw((await c.api.get(S)).rubrics);
    } catch (e) {
      clear(box).append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };
  c.on('l7.rubric', load);
  return { id: 'mymarks', title: lt('My marks'), el: box, start: load };
}
