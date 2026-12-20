// A "before, during and after" card on the class page for learners. It reads a few facts about the class (notes,
// connection tests, recordings, quiz marks) and turns them into the next useful steps, so a learner sees what to do
// without hunting through tabs.
import { h, mount, download } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { card } from '../ui/misc.js';
import { button } from '../ui/button.js';
import { toast } from '../ui/toast.js';
import { lt } from './i18n.js';
import { phaseOf, PHASE_TITLE, checklist, progress, icsForClass } from './lib/class-phase.js';

async function gatherFacts(s, outcomes, materials, phase) {
  const f = { outcomes: outcomes.length, materials: materials.length };
  const calls = [
    api
      .get(`/api/v1/learner/notes/${s.id}`)
      .then(n => {
        f.hasNote = n.version > 0 && n.text.trim().length > 0;
      })
      .catch(() => {
        f.hasNote = false;
      }),
  ];
  if (phase === 'later' || phase === 'soon' || phase === 'starting') {
    calls.push(
      api
        .get('/api/v1/learner/net/history')
        .then(r => {
          f.netTested = r.results.length > 0;
        })
        .catch(() => {
          f.netTested = false;
        }),
    );
    f.deviceChecked = false;
  }
  if (phase === 'after') {
    calls.push(
      api
        .get(`/api/v1/learner/sessions/${s.id}/study`)
        .then(r => {
          f.glossary = r.glossary.length;
          f.quizzes = r.quizzes;
          f.attendance = r.attendance?.status ?? null;
          f.recordings = r.recordings.filter(x => x.playable !== false);
        })
        .catch(() => {
          f.glossary = 0;
          f.quizzes = [];
          f.recordings = [];
        }),
    );
    calls.push(
      api
        .get(`/api/v1/sessions/${s.id}/feedback/form`)
        .then(r => {
          f.feedbackDone = !!r.submitted;
        })
        .catch(() => {
          f.feedbackDone = false;
        }),
    );
  }
  await Promise.all(calls);
  f.recordingList = f.recordings || [];
  f.recordings = f.recordingList.length;
  return f;
}

function target(step, s, f) {
  switch (step.id) {
    case 'join':
      return `#/class/${s.id}`;
    case 'notes':
    case 'note':
      return `#/notes/${s.id}`;
    case 'sheet':
      return `#/study/${s.id}`;
    case 'replay':
      return f.recordingList[0] ? `#/watch/${s.id}/${f.recordingList[0].id}` : `#/study/${s.id}`;
    case 'feedback':
      return `#/classes/${s.id}/feedback`;
    case 'outcomes':
    case 'materials':
      return null;
    default:
      return step.href;
  }
}

export function classCompanion({ session: s, outcomes = [], materials = [] }) {
  const el = h('div', {});
  const phase = phaseOf(s);
  gatherFacts(s, outcomes, materials, phase)
    .then(f => {
      const items = checklist(phase, f);
      const prog = progress(items);
      mount(
        el,
        card(
          lt(PHASE_TITLE[phase]),
          h(
            'div',
            { class: 'stack' },
            phase === 'later' || phase === 'soon' || phase === 'starting'
              ? h('p', { class: 'small muted' }, lt('{d} of {t} done', { d: prog.done, t: prog.total }))
              : null,
            h(
              'ul',
              { class: 'ob-list' },
              items.map(step => {
                const href = target(step, s, f);
                const act =
                  step.id === 'reminder'
                    ? button(lt(step.cta), {
                        kind: 'secondary',
                        small: true,
                        icon: 'download',
                        onclick: () => {
                          download(
                            `${s.title.replace(/[^\w-]+/g, '-')}.ics`,
                            icsForClass(s, { origin: location.origin }),
                            'text/calendar',
                          );
                          toast(lt('Calendar file downloaded. Open it to add this class.'), {
                            tone: 'success',
                          });
                        },
                      })
                    : href
                      ? h('a', { class: 'btn btn-secondary btn-small', href }, lt(step.cta))
                      : null;
                return h(
                  'li',
                  { class: ['ob-step', step.done && 'is-done'] },
                  h(
                    'span',
                    { class: 'ob-mark', 'aria-hidden': 'true' },
                    step.done ? icon('check', { size: 16 }) : null,
                  ),
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, lt(step.title, step.vars)),
                    h('div', { class: 'sub' }, lt(step.text, step.vars)),
                  ),
                  act,
                );
              }),
            ),
          ),
          { className: phase === 'after' ? '' : 'card-accent' },
        ),
      );
    })
    .catch(() => {});
  return el;
}
