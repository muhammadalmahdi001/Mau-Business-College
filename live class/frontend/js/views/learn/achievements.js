// Achievements: every badge the college awards, how far along each one is, and whether to appear on the
// cohort leaderboard. Appearing is the learner's choice and is off until they switch it on.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { fmtDate } from '../../core/format.js';
import { card, pageHead } from '../../ui/misc.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { checkField } from '../../ui/field.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { ring, metric } from '../../learn/common.js';

const ICONS = {
  first_answer: 'hand',
  perfect_quiz: 'star',
  streak_a: 'flame',
  streak_b: 'zap',
  top_participant: 'trophy',
};

function badgeTile(b) {
  const pct = Math.round((100 * b.value) / b.target);
  return h(
    'li',
    { class: ['badge', b.earned && 'is-earned'] },
    h(
      'div',
      { class: 'badge-art' },
      ring(b.earned ? 100 : pct, {
        size: 76,
        stroke: 7,
        tone: b.earned ? 'covered' : 'green',
        label: b.earned ? lt('Earned') : lt('{p} percent of the way', { p: pct }),
      }),
      h('span', { class: 'badge-icon' }, icon(ICONS[b.id] || 'award', { size: 28 })),
    ),
    h(
      'div',
      { class: 'badge-body' },
      h('h3', {}, lt(b.title)),
      h('p', { class: 'small' }, b.how),
      b.earned
        ? h(
            'p',
            { class: 'small covered-text' },
            icon('check', { size: 14 }),
            ' ',
            lt('Earned {date}', { date: fmtDate(b.earnedAt) }),
            b.times > 1 ? ` · ×${b.times}` : '',
          )
        : h(
            'p',
            { class: 'small muted' },
            b.target > 1 ? lt('{v} of {t}', { v: b.value, t: b.target }) : lt('Not yet'),
          ),
    ),
  );
}

export default async function achievementsView({ root }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('Achievements'),
      lede: lt(
        'Badges are given automatically for steady learning. Nobody can award or remove them by hand.',
      ),
    }),
    body,
  );
  try {
    const [a, cohorts] = await Promise.all([
      api.get('/api/v1/learner/achievements'),
      api.get('/api/v1/learner/progress'),
    ]);
    const cohortId = cohorts.cohorts[0]?.cohortId;
    let board = null;
    if (cohortId)
      board = await api
        .get(`/api/v1/b3/engagement/leaderboard?cohortId=${encodeURIComponent(cohortId)}`)
        .catch(() => null);
    const opt = checkField(lt('Show my name on the cohort leaderboard'), {
      checked: a.leaderboardVisible,
      hint: lt('Off by default. Only people who switch it on appear, and you can switch it off at any time.'),
      onchange: async v => {
        try {
          await api.post('/api/v1/b3/engagement/leaderboard/optin', { in: !!v });
          toast(
            v ? lt('You now appear on the leaderboard.') : lt('You no longer appear on the leaderboard.'),
            { tone: 'success' },
          );
        } catch (e) {
          toast(e.plain || lt('We could not save that. Try again.'), { tone: 'error' });
        }
      },
    });
    mount(
      body,
      h(
        'div',
        { class: 'metrics' },
        metric(lt('Earned'), `${a.earnedCount} / ${a.total}`, { iconName: 'award' }),
        metric(lt('Longest streak'), a.longestStreak, { iconName: 'flame', hint: lt('Classes in a row') }),
      ),
      card(lt('Badges'), h('ul', { class: 'badge-grid' }, a.catalogue.map(badgeTile))),
      card(
        lt('Leaderboard'),
        h(
          'div',
          { class: 'stack' },
          opt.el,
          board?.mine ? h('p', { class: 'small' }, board.mine) : null,
          board?.board?.length
            ? h(
                'ol',
                { class: 'board' },
                board.board
                  .slice(0, 10)
                  .map(r =>
                    h(
                      'li',
                      {},
                      h('span', { class: 'board-rank' }, r.rank),
                      h('span', { class: 'grow' }, r.name),
                      h('span', { class: 'num' }, lt('{p} points', { p: r.points })),
                    ),
                  ),
              )
            : empty({
                icon: 'trophy',
                title: lt('No one is on the board yet'),
                text: lt(
                  'Points come from joining classes, answering polls and quizzes and asking questions.',
                ),
              }),
        ),
      ),
    );
  } catch (e) {
    mount(
      body,
      errorBox(e, () => location.reload()),
    );
  }
}
