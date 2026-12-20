// Getting started: the full checklist for a new learner.
import { h, mount } from '../../core/dom.js';
import { pageHead, card } from '../../ui/misc.js';
import { banner } from '../../ui/banner.js';
import { button } from '../../ui/button.js';
import { loading } from '../../ui/empty.js';
import { lt } from '../../learn/i18n.js';
import {
  loadState,
  saveState,
  loadSignals,
  stepRow,
  evaluate,
  restore,
} from '../../learn/onboarding-card.js';

export default async function startView({ root }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('Getting started'),
      lede: lt('Six small steps so your first live class goes smoothly.'),
    }),
    body,
  );
  const signals = await loadSignals();
  const draw = () => {
    const state = loadState();
    const r = evaluate(state, signals);
    mount(
      body,
      r.complete
        ? banner(
            'covered',
            lt('You are all set'),
            lt('Everything on the list is done. You can come back here any time.'),
          )
        : null,
      state.dismissed
        ? banner(
            'info',
            lt('The checklist is hidden on your home page'),
            lt('You can show it there again.'),
            button(lt('Show it again'), {
              small: true,
              onclick: () => {
                saveState(restore(state));
                draw();
              },
            }),
          )
        : null,
      card(
        lt('{d} of {t} done', { d: r.doneCount, t: r.total }),
        h(
          'div',
          { class: 'stack' },
          h(
            'div',
            {
              class: 'ob-bar',
              role: 'progressbar',
              'aria-valuemin': 0,
              'aria-valuemax': 100,
              'aria-valuenow': r.pct,
              'aria-label': lt('Setup progress'),
            },
            h('span', { style: { width: r.pct + '%' } }),
          ),
          h(
            'ul',
            { class: 'ob-list' },
            r.steps.map(s => stepRow(s, state, draw)),
          ),
        ),
      ),
    );
  };
  draw();
}
