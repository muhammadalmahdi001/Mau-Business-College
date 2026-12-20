// The getting-started checklist as a card (on the hub) and as the data behind the full page. Reads what the app
// can see (connection tests, notes, goals, saved preferences) and combines it with what the learner has marked.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { card } from '../ui/misc.js';
import { button } from '../ui/button.js';
import { lt } from './i18n.js';
import { safeStorage } from './common.js';
import { notificationState } from './reminder-runtime.js';
import { currentPrefs } from './prefs-sync.js';
import {
  ONBOARDING_KEY,
  parseState,
  evaluate,
  mark,
  dismiss,
  restore,
  shouldShowCard,
} from './lib/onboarding.js';

export const loadState = () => parseState(safeStorage()?.getItem(ONBOARDING_KEY));
export const saveState = s => {
  try {
    safeStorage()?.setItem(ONBOARDING_KEY, JSON.stringify(s));
  } catch {
    /* storage blocked: the checklist still shows this visit */
  }
};

let cache = null;
// The checklist reads four endpoints, so the answer is kept for a minute (the hub redraws every 30 seconds).
export async function loadSignals() {
  if (cache && Date.now() - cache.at < 60000) return cache.value;
  const [net, notes, goals, prefs] = await Promise.allSettled([
    api.get('/api/v1/learner/net/history'),
    api.get('/api/v1/learner/notes'),
    api.get('/api/v1/learner/goals'),
    api.get('/api/v1/learner/prefs'),
  ]);
  const p = currentPrefs();
  const value = {
    netTests: net.status === 'fulfilled' ? net.value.results.length : 0,
    notes: notes.status === 'fulfilled' ? notes.value.total : 0,
    goals: goals.status === 'fulfilled' ? goals.value.goals : {},
    prefsSaved: prefs.status === 'fulfilled' && !!prefs.value.updatedAt,
    reminders: p.reminders,
    notificationsGranted: notificationState() === 'granted',
  };
  cache = { at: Date.now(), value };
  return value;
}

export function stepRow(step, state, rerender) {
  return h(
    'li',
    { class: ['ob-step', step.done && 'is-done'] },
    h('span', { class: 'ob-mark', 'aria-hidden': 'true' }, step.done ? icon('check', { size: 16 }) : null),
    h(
      'div',
      { class: 'grow' },
      h('div', { class: 'title' }, lt(step.title)),
      h('div', { class: 'sub' }, lt(step.why)),
    ),
    step.done
      ? step.byApp
        ? h('span', { class: 'small muted' }, lt('Done'))
        : button(lt('Undo'), {
            kind: 'tertiary',
            small: true,
            onclick: () => {
              saveState(mark(state, step.id, false));
              rerender();
            },
          })
      : h(
          'div',
          { class: 'row' },
          h('a', { class: 'btn btn-secondary btn-small', href: step.href }, lt(step.cta)),
          button(lt('Mark done'), {
            kind: 'tertiary',
            small: true,
            onclick: () => {
              saveState(mark(state, step.id));
              rerender();
            },
          }),
        ),
  );
}

// Returns a card element, or null when there is nothing to show. `rerender` redraws the page the card sits on.
export async function onboardingCard(rerender) {
  const state = loadState();
  const result = evaluate(state, await loadSignals());
  if (!shouldShowCard(state, result)) return null;
  return card(
    lt('Getting started'),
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
          'aria-valuenow': result.pct,
          'aria-label': lt('Setup progress'),
        },
        h('span', { style: { width: result.pct + '%' } }),
      ),
      h(
        'p',
        { class: 'small muted' },
        lt('{d} of {t} done. These take a few minutes in total.', { d: result.doneCount, t: result.total }),
      ),
      h(
        'ul',
        { class: 'ob-list' },
        result.steps
          .slice(0, 3)
          .filter(s => !s.done)
          .concat(result.steps.filter(s => s.done).slice(0, 0))
          .map(s => stepRow(s, state, rerender)),
      ),
      h(
        'div',
        { class: 'row wrap' },
        h('a', { class: 'btn btn-tertiary btn-small', href: '#/start' }, lt('See all steps')),
        button(lt('Hide this'), {
          kind: 'tertiary',
          small: true,
          onclick: () => {
            saveState(dismiss(state));
            rerender();
          },
        }),
      ),
    ),
  );
}

export { evaluate, mark, restore, dismiss };
