// Insights for trainers: who is taking part, talk time, pace, engagement scores, and a fair "pick someone" tool.
import { h, mount } from '../core/dom.js';
import { fmtPct, fmtDuration } from '../core/format.js';
import { button, actionButton } from '../ui/button.js';
import { card, stat } from '../ui/misc.js';
import { dataTable, kvList } from '../ui/table.js';
import { hbars, donut, legend } from '../ui/charts.js';
import { chip } from '../ui/chip.js';
import { poller } from '../core/poll.js';
import { toast } from '../ui/toast.js';
import { banner } from '../ui/banner.js';

import { lt } from '../learn/i18n.js';
export default function insights(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const box = h('div', { class: 'stack' });
  const pickBox = h('div');
  let p = null;

  async function load() {
    const [eng, talk, pace, eq, part, act, clusters] = await Promise.all(
      [
        'engagement',
        'talk-time',
        'pace',
        'participation-equity',
        'participation-summary',
        'activity',
        'questions/clusters',
      ].map(x => c.api.get(`${S}/${x}`).catch(() => null)),
    );
    const staffPct = talk?.staffPct ?? null;
    mount(
      box,
      pace
        ? banner(
            pace.faster + pace.slower + pace.confused + pace.breakVotes ? 'waiting' : 'covered',
            pace.advice,
            lt('Go faster {a} · Go slower {b} · Lost {c} · Break {d} (of {e})', {
              a: pace.faster,
              b: pace.slower,
              c: pace.confused,
              d: pace.breakVotes,
              e: pace.students,
            }),
          )
        : null,
      h(
        'div',
        { class: 'stats' },
        stat(lt('Trainer talk'), staffPct === null ? '—' : fmtPct(staffPct), 'of speaking time'),
        stat(lt('Learners who spoke'), talk?.studentsWhoSpoke ?? '—'),
        stat(lt('Silent learners'), eq?.silent ?? '—', eq?.verdict),
        stat(lt('Questions'), clusters?.clusters?.length ?? '—', 'grouped by topic'),
      ),
      talk
        ? card(
            lt('Talk time'),
            h(
              'div',
              { class: 'stack' },
              donut(
                [
                  { label: lt('Trainers'), value: Math.round(talk.staffSec), color: 'var(--green)' },
                  { label: lt('Learners'), value: Math.round(talk.studentSec), color: 'var(--amber)' },
                ],
                { label: lt('Speaking seconds') },
              ),
              legend([
                { label: lt('Trainers (s)'), value: Math.round(talk.staffSec), color: 'var(--green)' },
                { label: lt('Learners (s)'), value: Math.round(talk.studentSec), color: 'var(--amber)' },
              ]),
              h('p', { class: 'muted small' }, talk.note),
            ),
          )
        : null,
      eng?.scores?.length
        ? card(
            lt('Engagement'),
            h(
              'div',
              { class: 'stack' },
              h('p', { class: 'muted small' }, eng.weightsText),
              hbars(
                eng.scores.map(s => ({ label: s.name, value: s.score })),
                { max: 100 },
              ),
            ),
          )
        : null,
      part
        ? card(
            lt('Participation'),
            h(
              'div',
              { class: 'stack' },
              h('p', { class: 'muted small' }, part.disclaimer),
              dataTable({
                caption: lt('Participation'),
                rows: part.rows,
                columns: [
                  { key: 'name', label: lt('Learner') },
                  { key: 'pollsAnswered', label: lt('Polls (of {a})', { a: part.pollsRun }), num: true },
                  { key: 'chatMessages', label: lt('Chat'), num: true },
                ],
              }).el,
            ),
          )
        : null,
      act
        ? card(
            lt('Activity'),
            dataTable({
              caption: lt('Activity'),
              rows: act.members.filter(m => m.role === 'student'),
              columns: [
                { key: 'name', label: lt('Learner') },
                { key: 'hands', label: lt('Hands'), num: true },
                { key: 'reactions', label: lt('Reactions'), num: true },
                { key: 'signals', label: lt('Signals'), num: true },
                { key: 'speakSec', label: lt('Spoke (s)'), num: true },
              ],
            }).el,
          )
        : null,
      clusters?.clusters?.length
        ? card(
            lt('Questions by topic'),
            h(
              'ul',
              { class: 'rows' },
              clusters.clusters.map(k =>
                h(
                  'li',
                  {},
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, k.representative),
                    h('div', { class: 'sub' }, lt('{a} asked · {b} votes', { a: k.count, b: k.votes })),
                  ),
                  chip(
                    k.status,
                    k.status === 'answered' ? 'covered' : 'waiting',
                    k.status === 'answered' ? 'check' : 'clock',
                  ),
                ),
              ),
            ),
          )
        : null,
      card(
        lt('Pick someone fairly'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt(
              'Learners who have spoken less are a little more likely to be picked. The draw is recorded so you can show it was fair.',
            ),
          ),
          h(
            'div',
            { class: 'row' },
            actionButton('Pick one learner', () => pick(1), { kind: 'primary', icon: 'users' }),
            actionButton('Pick three', () => pick(3), { icon: 'users' }),
          ),
          pickBox,
        ),
      ),
    );
  }
  async function pick(count) {
    const r = await c.api.post(`${S}/cold-call`, { count });
    mount(
      pickBox,
      h(
        'ul',
        { class: 'rows' },
        r.picked.map(x =>
          h(
            'li',
            {},
            h(
              'div',
              { class: 'grow' },
              h('div', { class: 'title' }, x.name),
              h('div', { class: 'sub' }, lt('Chance was {a}%', { a: x.chancePct })),
            ),
          ),
        ),
        h('li', {}, h('span', { class: 'small muted' }, r.seedNote)),
      ),
    );
  }
  return {
    id: 'insights',
    title: lt('Insights'),
    el: box,
    start() {
      p = poller(load, 20000);
    },
    shown: load,
    stop() {
      p?.stop();
    },
  };
}
