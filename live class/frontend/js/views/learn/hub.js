// The learner's home: the next class with a live countdown, what needs doing now, standing in each cohort,
// streak and badges, and the way into every learning tool. One call to /api/v1/learner/hub feeds it.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { greeting, fmtRange, fmtWeekday, isToday } from '../../core/format.js';
import { poller } from '../../core/poll.js';
import { card } from '../../ui/misc.js';
import { statusChip } from '../../ui/chip.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { lt } from '../../learn/i18n.js';
import { metric, ring, toneChip, pctText } from '../../learn/common.js';
import { countdownText } from '../../learn/lib/time.js';
import { explain } from '../../learn/lib/eligibility.js';
import { flushOutbox, outbox } from '../../learn/common.js';
import { onboardingCard } from '../../learn/onboarding-card.js';
import { nextUp, countdownParts } from '../../learn/lib/key-dates.js';
import { ZONE } from '../../learn/common.js';

const TOOLS = [
  { href: '#/plan', icon: 'calendar', title: 'Planner', text: 'Week, month and reminders' },
  { href: '#/notes', icon: 'pencil', title: 'My notes', text: 'Write and search class notes' },
  { href: '#/quizzes', icon: 'quiz', title: 'Quizzes', text: 'Take and review quizzes' },
  { href: '#/flashcards', icon: 'layers', title: 'Flashcards', text: 'Practise key terms' },
  { href: '#/progress', icon: 'chart', title: 'My progress', text: 'Attendance and what is needed' },
  { href: '#/achievements', icon: 'award', title: 'Achievements', text: 'Badges and streaks' },
  { href: '#/replays', icon: 'play', title: 'Replays', text: 'Watch a class again' },
  { href: '#/week', icon: 'trending', title: 'My week', text: 'A short look back and your goals' },
  { href: '#/dates', icon: 'flag', title: 'Key dates', text: 'Exams, CATs and deadlines' },
  { href: '#/study-timer', icon: 'clock', title: 'Study timer', text: 'Focus rounds and a study log' },
  { href: '#/glossary', icon: 'book', title: 'Glossary', text: 'Key terms from every class' },
  { href: '#/fix', icon: 'bulb', title: 'Fix a problem', text: 'Sound, camera, quiz, joining' },
  { href: '#/connection', icon: 'signal', title: 'Connection test', text: 'Check before class' },
  { href: '#/find', icon: 'search', title: 'Find anything', text: 'Search all your learning' },
  { href: '#/my-data', icon: 'save', title: 'My data', text: 'Back up and restore' },
  { href: '#/preferences', icon: 'sliders', title: 'Preferences', text: 'Captions, data, reminders' },
];

function nextClassCard(next) {
  if (!next) {
    return card(
      lt('Next class'),
      empty({
        icon: 'calendar',
        title: lt('Nothing booked yet'),
        text: lt('When a trainer schedules a class for your cohort it appears here.'),
      }),
      { className: 'hero-card' },
    );
  }
  const live = next.status === 'live';
  const count = h('div', { class: 'hero-count', role: 'timer' });
  const paint = () => {
    const ms = next.plannedStart - Date.now();
    count.textContent = live ? lt('Live now') : countdownText(ms);
  };
  paint();
  const joinable = live || next.canJoinNow;
  const el = card(
    lt('Next class'),
    h(
      'div',
      { class: 'stack' },
      h(
        'div',
        { class: 'hero-top' },
        h(
          'div',
          {},
          h('div', { class: 'hero-title' }, next.title),
          h(
            'div',
            { class: 'sub' },
            `${isToday(next.plannedStart) ? lt('Today') : fmtWeekday(next.plannedStart)} ${fmtRange(next.plannedStart, next.durationMin)} · ${next.cohortId}`,
          ),
        ),
        statusChip(next.status),
      ),
      count,
      h(
        'div',
        { class: 'row wrap' },
        h(
          'a',
          {
            class: ['btn', joinable ? 'btn-primary' : 'btn-secondary'],
            href: joinable ? `#/class/${next.id}` : `#/classes/${next.id}`,
          },
          icon(joinable ? 'video' : 'info'),
          h('span', {}, joinable ? lt('Join the class') : lt('See class details')),
        ),
        h(
          'a',
          { class: 'btn btn-tertiary', href: '#/ready' },
          icon('check'),
          h('span', {}, lt('Check my device')),
        ),
      ),
      !joinable && next.join?.opensAt
        ? h(
            'p',
            { class: 'small muted' },
            lt('The room opens {when}.', { when: countdownText(next.join.opensAt - Date.now()) }),
          )
        : null,
    ),
    { className: 'hero-card' },
  );
  el._paint = paint;
  return el;
}

function todoCard(todo) {
  const rows = todo.map(t => {
    if (t.kind === 'quiz') {
      return h(
        'li',
        {},
        h('span', { class: 'icon-bubble amber' }, icon('quiz')),
        h(
          'div',
          { class: 'grow' },
          h('div', { class: 'title' }, lt('Quiz open: {title}', { title: t.title })),
          h(
            'div',
            { class: 'sub' },
            `${t.classTitle}${t.timeLimitSec ? ' · ' + lt('{n} min limit', { n: Math.round(t.timeLimitSec / 60) }) : ''}`,
          ),
        ),
        h(
          'a',
          { class: 'btn btn-primary btn-small', href: `#/class/${t.sessionId}/quiz/${t.quizId}` },
          t.started ? lt('Continue quiz') : lt('Start quiz'),
        ),
      );
    }
    return h(
      'li',
      {},
      h('span', { class: 'icon-bubble' }, icon('message')),
      h(
        'div',
        { class: 'grow' },
        h('div', { class: 'title' }, lt('Give feedback on {title}', { title: t.title })),
        h('div', { class: 'sub' }, lt('It takes under a minute and helps your trainer.')),
      ),
      h(
        'a',
        { class: 'btn btn-secondary btn-small', href: `#/classes/${t.sessionId}/feedback` },
        lt('Open form'),
      ),
    );
  });
  return card(lt('To do now'), h('ul', { class: 'rows' }, rows));
}

function standingCard(s) {
  const info = explain(s);
  const pct = s.pct;
  return h(
    'div',
    { class: 'standing' },
    h(
      'div',
      { class: 'standing-ring' },
      ring(pct ?? 0, {
        label: lt('Attendance {pct} percent', { pct: pct ?? 0 }),
        tone: info.tone === 'problem' ? 'problem' : info.tone === 'waiting' ? 'amber-deep' : 'green',
      }),
      h('span', { class: 'standing-pct' }, pctText(pct)),
    ),
    h(
      'div',
      { class: 'grow' },
      h('div', { class: 'title' }, `${s.unit || s.cohortId}`),
      h(
        'div',
        { class: ['chip', toneChip(info.tone)] },
        icon(info.tone === 'covered' ? 'check' : info.tone === 'problem' ? 'alert' : 'info', { size: 15 }),
        info.headline,
      ),
      h('p', { class: 'small' }, info.detail),
      h(
        'div',
        { class: 'small muted' },
        lt('Required {min}% · attended {a} of {c} counted classes · {r} still to come', {
          min: s.minPct,
          a: s.attended,
          c: s.counted,
          r: s.remaining,
        }),
      ),
    ),
  );
}

async function draw(body, hub, ctx) {
  const ob = await onboardingCard(() => draw(body, hub, ctx)).catch(() => null);
  const upcoming = await api
    .get('/api/v1/learner/dates')
    .then(r => nextUp(r.dates, Date.now(), ZONE))
    .catch(() => []);
  const next = hub.upcoming[0] || null;
  const best = hub.standings.reduce((m, s) => Math.max(m, s.streak.current), 0);
  const lede = document.getElementById('hub-lede');
  if (lede)
    lede.textContent = next
      ? next.status === 'live'
        ? lt('{title} is live. Join when you are ready.', { title: next.title })
        : lt('Your next class is {title}, {when}.', {
            title: next.title,
            when: countdownText(next.plannedStart - Date.now()),
          })
      : lt('No classes are booked yet. Your trainer will add them here.');
  const kept = outbox.size();
  mount(
    body,
    ob,
    kept
      ? banner(
          'waiting',
          lt('{n} changes are waiting to be sent', { n: kept }),
          lt('They were saved on this device while you were offline. They send when the connection is back.'),
        )
      : null,
    h('div', { class: 'hub-grid' }, nextClassCard(next), hub.todo.length ? todoCard(hub.todo) : null),
    card(
      lt('Where you stand'),
      hub.standings.length
        ? h('div', { class: 'stack' }, hub.standings.map(standingCard))
        : empty({
            icon: 'chart',
            title: lt('No attendance yet'),
            text: lt('Your record starts with your first live class.'),
          }),
      { actions: h('a', { href: '#/progress' }, lt('Open my progress')) },
    ),
    h(
      'div',
      { class: 'metrics' },
      metric(lt('Classes in a row'), best, { iconName: 'flame', hint: lt('Current attendance streak') }),
      metric(lt('Badges earned'), hub.badges.count, {
        iconName: 'award',
        hint: hub.badges.count ? lt('See them all') : lt('Your first one is close'),
      }),
      metric(
        lt('Classes this week'),
        hub.upcoming.filter(s => s.plannedStart < Date.now() + 7 * 86400000).length,
        { iconName: 'calendar' },
      ),
    ),
    upcoming.length
      ? card(
          lt('Key dates'),
          h(
            'ul',
            { class: 'rows' },
            upcoming.map(d =>
              h(
                'li',
                {},
                h('span', { class: 'icon-bubble amber' }, icon('flag')),
                h(
                  'div',
                  { class: 'grow' },
                  h('div', { class: 'title' }, d.title),
                  h('div', { class: 'sub' }, fmtWeekday(d.at)),
                ),
                h(
                  'span',
                  { class: 'chip chip-waiting' },
                  lt(countdownParts(d, Date.now(), ZONE).text, { n: countdownParts(d, Date.now(), ZONE).n }),
                ),
              ),
            ),
          ),
          { actions: h('a', { href: '#/dates' }, lt('Manage dates')) },
        )
      : null,
    card(
      lt('Coming up'),
      hub.upcoming.length > 1
        ? h(
            'ul',
            { class: 'rows' },
            hub.upcoming
              .slice(1, 5)
              .map(s =>
                h(
                  'li',
                  {},
                  h('span', { class: 'icon-bubble' }, icon('calendar')),
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, s.title),
                    h(
                      'div',
                      { class: 'sub' },
                      `${fmtWeekday(s.plannedStart)} ${fmtRange(s.plannedStart, s.durationMin)}`,
                    ),
                  ),
                  h('a', { class: 'btn btn-tertiary btn-small', href: `#/classes/${s.id}` }, lt('Details')),
                ),
              ),
          )
        : h('p', { class: 'muted' }, lt('Nothing else is booked right now.')),
      { actions: h('a', { href: '#/plan' }, lt('Open planner')) },
    ),
    card(
      lt('Your learning tools'),
      h(
        'div',
        { class: 'tool-grid' },
        TOOLS.map(t =>
          h(
            'a',
            { class: 'tool', href: t.href },
            h('span', { class: 'icon-bubble' }, icon(t.icon)),
            h('span', { class: 'tool-title' }, lt(t.title)),
            h('span', { class: 'small muted' }, lt(t.text)),
          ),
        ),
      ),
    ),
  );
  const hero = body.querySelector('.hero-card');
  if (hero && next) ctx.scope.interval(() => nextHeroTick(body, next), 15000);
}

function nextHeroTick(body, next) {
  const c = body.querySelector('.hero-count');
  if (c && next.status !== 'live') c.textContent = countdownText(next.plannedStart - Date.now());
}

export default async function hubView(ctx) {
  const { root, me, scope } = ctx;
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    h(
      'header',
      { class: 'page-head' },
      h(
        'div',
        {},
        h('h1', { class: 'greeting' }, `${greeting()}, ${me.name.split(' ')[0]}`),
        h('p', { class: 'lede', id: 'hub-lede' }, lt('Loading your day…')),
      ),
    ),
    body,
  );
  const load = async () => {
    const hub = await api.get('/api/v1/learner/hub');
    await draw(body, hub, ctx);
  };
  try {
    await load();
  } catch (e) {
    mount(
      body,
      errorBox(e, () => load().catch(() => {})),
    );
  }
  const p = poller(() => load().catch(() => {}), 30000, { immediate: false });
  scope.add(() => p.stop());
  const off = () => flushOutbox().then(r => r.sent.length && load().catch(() => {}));
  window.addEventListener('online', off);
  scope.add(() => window.removeEventListener('online', off));
}
