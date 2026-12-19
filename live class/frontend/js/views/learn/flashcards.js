// Flashcards from the terms in the learner's classes, scheduled with the Leitner system. The deck lives on the
// device (nothing about it is sent anywhere). "Refresh from my classes" pulls terms from the last few finished classes.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { card, pageHead } from '../../ui/misc.js';
import { empty, loading } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { button, actionButton } from '../../ui/button.js';
import { toast } from '../../ui/toast.js';
import { confirmDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';
import { safeStorage, metric } from '../../learn/common.js';
import { dueCards, review, mergeDeck, deckStats } from '../../learn/lib/leitner.js';
import { DECK_KEY } from './study.js';

const load = store => {
  try {
    return JSON.parse(store?.getItem(DECK_KEY) || '[]');
  } catch {
    return [];
  }
};

export default async function flashcards({ root, scope }) {
  const store = safeStorage();
  const body = h('div', { class: 'stack' });
  root.append(
    pageHead({
      title: lt('Flashcards'),
      lede: lt(
        'Short practice rounds on the key terms from your classes. Cards you know come back less often.',
      ),
    }),
    body,
  );
  if (!store)
    return mount(
      body,
      banner(
        'waiting',
        lt('Storage is switched off'),
        lt(
          'Flashcards keep your progress on this device, so they need browser storage. Turn it on for this site and reload.',
        ),
      ),
    );
  let deck = load(store);
  const save = () => store.setItem(DECK_KEY, JSON.stringify(deck));

  let keyHandler = null;
  scope.add(() => keyHandler && document.removeEventListener('keydown', keyHandler));

  async function refresh() {
    const dash = await api.get('/api/v1/dashboard/student');
    const ended = dash.past.filter(s => s.status === 'ended').slice(-8);
    let added = 0;
    for (const s of ended) {
      try {
        const r = await api.get(`/api/v1/learner/sessions/${s.id}/study`);
        const before = deck.length;
        deck = mergeDeck(deck, r.glossary, s.id);
        added += deck.length - before;
      } catch {
        /* a class the learner cannot open is skipped */
      }
    }
    save();
    toast(added ? lt('{n} new cards added.', { n: added }) : lt('Your deck is up to date.'), {
      tone: 'success',
    });
    home();
  }

  function home() {
    const st = deckStats(deck);
    mount(
      body,
      h(
        'div',
        { class: 'metrics' },
        metric(lt('Cards'), st.total, { iconName: 'layers' }),
        metric(lt('Due now'), st.due, { iconName: 'clock', tone: st.due ? 'waiting' : '' }),
        metric(lt('Mastered'), st.mastered, { iconName: 'check-circle' }),
      ),
      st.total
        ? card(
            lt('Practise'),
            h(
              'div',
              { class: 'stack-sm' },
              h(
                'p',
                {},
                st.due
                  ? lt('{n} cards are ready. A round takes about {m} minutes.', {
                      n: Math.min(st.due, 20),
                      m: Math.max(1, Math.round(Math.min(st.due, 20) / 3)),
                    })
                  : lt('Nothing is due. Come back later, or refresh to find new terms.'),
              ),
              h(
                'div',
                { class: 'row wrap' },
                button(lt('Start a round'), {
                  kind: 'primary',
                  icon: 'play',
                  disabled: !st.due,
                  onclick: () => round(),
                }),
                actionButton(lt('Refresh from my classes'), refresh, { icon: 'refresh' }),
              ),
              h(
                'div',
                { class: 'boxes', 'aria-label': lt('Cards in each box') },
                st.byBox.map((n, i) =>
                  h(
                    'div',
                    { class: 'box' },
                    h('span', { class: 'box-n' }, n),
                    h('span', { class: 'small muted' }, lt('Box {n}', { n: i + 1 })),
                  ),
                ),
              ),
            ),
          )
        : empty({
            icon: 'layers',
            title: lt('No cards yet'),
            text: lt(
              'Open a study sheet and choose Add to my flashcards, or pull terms from your recent classes.',
            ),
            action: actionButton(lt('Find terms in my classes'), refresh, {
              kind: 'primary',
              icon: 'search',
            }),
          }),
      st.total
        ? h(
            'p',
            { class: 'small muted' },
            h(
              'button',
              {
                type: 'button',
                class: 'link-button',
                onclick: async () => {
                  if (
                    await confirmDialog({
                      title: lt('Clear your deck?'),
                      text: lt('Every card and your progress on it is removed from this device.'),
                      confirmLabel: lt('Clear my deck'),
                      danger: true,
                    })
                  ) {
                    deck = [];
                    save();
                    home();
                  }
                },
              },
              lt('Clear my deck'),
            ),
          )
        : null,
    );
  }

  function round() {
    const queue = dueCards(deck);
    let i = 0;
    let right = 0;
    let shown = false;
    const stage = h('div', { class: 'stack' });
    const paint = () => {
      if (i >= queue.length) {
        save();
        return mount(
          body,
          card(
            lt('Round complete'),
            h(
              'div',
              { class: 'stack-sm fc-done' },
              h('span', { class: 'icon-bubble big covered' }, icon('check-circle', { size: 32 })),
              h('p', { class: 'qz-score' }, lt('You remembered {r} of {t}.', { r: right, t: queue.length })),
              h(
                'div',
                { class: 'row wrap' },
                button(lt('Back to my deck'), { kind: 'primary', onclick: home }),
                deckStats(deck).due ? button(lt('Another round'), { onclick: round }) : null,
              ),
            ),
          ),
        );
      }
      const c = queue[i];
      const answer = remembered => {
        deck = deck.map(x => (x.id === c.id ? review(x, remembered) : x));
        right += remembered ? 1 : 0;
        i += 1;
        shown = false;
        paint();
      };
      mount(
        stage,
        h(
          'div',
          { class: 'small muted', 'aria-live': 'polite' },
          lt('Card {n} of {t}', { n: i + 1, t: queue.length }),
        ),
        h(
          'div',
          { class: ['fc-card', shown && 'is-flipped'] },
          h('div', { class: 'fc-term' }, c.term),
          shown
            ? h('div', { class: 'fc-def' }, c.definition)
            : h('div', { class: 'fc-hint' }, lt('Say the meaning to yourself, then check.')),
        ),
        shown
          ? h(
              'div',
              { class: 'row wrap fc-actions' },
              button(lt('Not yet (1)'), { icon: 'x', onclick: () => answer(false) }),
              button(lt('I knew it (2)'), { kind: 'primary', icon: 'check', onclick: () => answer(true) }),
            )
          : button(lt('Show the meaning (space)'), {
              kind: 'primary',
              block: true,
              onclick: () => {
                shown = true;
                paint();
              },
            }),
      );
      stage.dataset.shown = shown;
      stage._answer = answer;
    };
    const onKey = e => {
      if (e.key === ' ' && !shown && i < queue.length) {
        e.preventDefault();
        shown = true;
        paint();
      } else if (shown && e.key === '1') stage._answer(false);
      else if (shown && e.key === '2') stage._answer(true);
    };
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = onKey;
    document.addEventListener('keydown', onKey);
    mount(body, stage);
    paint();
  }

  mount(body, loading());
  home();
}
