// Home: what to do next. Learners see their next class, attendance standing and feedback;
// trainers see classes to run and attendance waiting for their review; administrators also see platform health.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import {
  greeting,
  fmtDateTime,
  fmtRange,
  relative,
  fmtShortDate,
  plural,
  fmtWeekday,
  isToday,
} from '../core/format.js';
import { statusChip } from '../ui/chip.js';
import { card, stat, pageHead, bubble } from '../ui/misc.js';
import { progress } from '../ui/progress.js';
import { empty, loading, errorBox } from '../ui/empty.js';
import { linkButton, actionButton } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { poller } from '../core/poll.js';
import { toast } from '../ui/toast.js';
import { confirmDialog, formDialog } from '../ui/modal.js';
import { toLocalInput } from '../core/format.js';

import { lt } from '../learn/i18n.js';
export default async function home(ctx) {
  const { root, me, scope } = ctx;
  // Learners get the batch L2 learning hub; staff and auditors keep the screens below.
  if (me.role === 'student') return (await import('./learn/hub.js')).default(ctx);
  const body = h('div', { class: 'stack' }, loading());
  const staff = me.role === 'trainer' || me.role === 'admin';
  root.append(
    h(
      'header',
      { class: 'page-head' },
      h(
        'div',
        {},
        h('h1', { class: 'greeting' }, `${greeting()}, ${me.name.split(' ')[0]}`),
        h('p', { class: 'lede', id: 'home-lede' }, lt('Loading your day…')),
      ),
      h(
        'div',
        { class: 'actions' },
        staff ? linkButton(lt('Create a class'), '#/class/new', { kind: 'primary', icon: 'plus' }) : null,
      ),
    ),
    body,
  );
  const lede = root.querySelector('#home-lede');

  async function load() {
    if (me.role === 'auditor') return auditorHome(body, lede);
    if (staff) return trainerHome(body, lede, me);
    return learnerHome(body, lede, me);
  }
  try {
    await load();
  } catch (e) {
    mount(
      body,
      errorBox(e, () => load()),
    );
  }
  const p = poller(() => load().catch(() => {}), 30000, { immediate: false });
  scope.add(() => p.stop());
}

const joinLabel = s =>
  s.status === 'live' ? 'Join the class' : s.join?.ok ? 'Open the room' : 'See class details';

function classRow(s, me) {
  const live = s.status === 'live';
  return h(
    'li',
    {},
    bubble(live ? 'video' : 'calendar', live ? 'red' : ''),
    h(
      'div',
      { class: 'grow' },
      h('div', { class: 'title' }, s.title),
      h(
        'div',
        { class: 'sub' },
        `${isToday(s.plannedStart) ? 'Today' : fmtWeekday(s.plannedStart)} ${fmtRange(s.plannedStart, s.durationMin)} · ${s.cohortId}`,
      ),
      h(
        'div',
        { class: 'sub' },
        s.join?.ok
          ? lt('The room is open.')
          : s.join?.opensAt
            ? lt('The room opens {a}.', { a: relative(s.join.opensAt) })
            : '',
      ),
    ),
    statusChip(s.status),
    h(
      'a',
      {
        class: ['btn', live || s.join?.ok ? 'btn-secondary' : 'btn-tertiary'],
        href: live || s.join?.ok ? `#/class/${s.id}` : `#/classes/${s.id}`,
      },
      joinLabel(s),
    ),
  );
}

async function learnerHome(body, lede, me) {
  const [dash, att, notes] = await Promise.all([
    api.get('/api/v1/dashboard/student'),
    api.get('/api/v1/attendance/me'),
    api.get('/api/v1/notifications'),
  ]);
  const history = att.history || [];
  const attended = history.filter(x => ['present', 'late'].includes(x.status)).length;
  const pct = history.length ? Math.round((attended / history.length) * 100) : 0;
  const next = dash.upcoming[0];
  lede.textContent = next
    ? next.status === 'live'
      ? lt('{a} is live. Join when you are ready.', { a: next.title })
      : lt('Your next class is {a}, {b}.', { a: next.title, b: relative(next.plannedStart) })
    : history.length
      ? lt('You have attended {a} of {b} classes.', { a: attended, b: history.length })
      : lt('No classes are booked yet. Your trainer will add them here.');

  const nextCard = card(
    lt('Next for you'),
    dash.upcoming.length
      ? h(
          'ul',
          { class: 'rows' },
          dash.upcoming.slice(0, 5).map(s => classRow(s, me)),
        )
      : empty({
          icon: 'calendar',
          title: lt('Nothing to join right now'),
          text: lt('When a trainer schedules a class for your cohort it appears here with a button to join.'),
        }),
    { actions: h('a', { href: '#/schedule' }, lt('See the full schedule')) },
  );

  const progressCard = card(
    lt('Your attendance'),
    history.length
      ? h(
          'div',
          { class: 'stack' },
          progress({
            value: pct,
            label: lt('Classes attended'),
            detail: `${attended} of ${plural(history.length, 'class', 'classes')}`,
            right: 'Late counts as attended',
          }),
          h(
            'div',
            {
              class: 'att-strip',
              role: 'img',
              'aria-label':
                'Last classes: ' +
                history
                  .slice(0, 20)
                  .map(x => x.status)
                  .join(', '),
            },
            history
              .slice(0, 24)
              .reverse()
              .map(x => h('span', { class: 'att-dot ' + x.status, title: `${x.title}: ${x.status}` })),
          ),
          h(
            'div',
            { class: 'row' },
            statusChip('provisional', 'Provisional'),
            h('span', { class: 'small muted' }, lt('Attendance is official once your trainer approves it.')),
          ),
          h('a', { href: '#/attendance' }, lt('See every class and raise a dispute')),
        )
      : empty({
          icon: 'check-circle',
          title: lt('No attendance yet'),
          text: lt('Your record starts with your first live class.'),
        }),
  );

  const unread = notes.notifications.slice(0, 5);
  const activity = card(
    lt('Recent activity'),
    unread.length
      ? h(
          'ul',
          { class: 'rows' },
          unread.map(n =>
            h(
              'li',
              {},
              bubble('bell', n.readAt ? '' : 'amber'),
              h(
                'div',
                { class: 'grow' },
                h('div', { class: 'title' }, n.title),
                h('div', { class: 'sub' }, n.body),
              ),
              h('span', { class: 'sub nowrap' }, relative(n.createdAt)),
            ),
          ),
        )
      : empty({
          icon: 'bell',
          title: lt('No news yet'),
          text: lt('Reminders and trainer decisions show up here.'),
        }),
  );

  const recent = dash.past.slice(0, 4);
  const past = card(
    lt('Catch up on a class'),
    recent.length
      ? h(
          'ul',
          { class: 'rows' },
          recent.map(s =>
            h(
              'li',
              {},
              bubble('play'),
              h(
                'div',
                { class: 'grow' },
                h('div', { class: 'title' }, s.title),
                h('div', { class: 'sub' }, fmtDateTime(s.plannedStart)),
              ),
              h(
                'a',
                { class: 'btn btn-secondary btn-small', href: `#/classes/${s.id}/summary` },
                lt('Open summary'),
              ),
            ),
          ),
        )
      : empty({
          icon: 'play',
          title: lt('No past classes yet'),
          text: lt('Recordings and notes appear here after a class.'),
        }),
  );
  mount(body, nextCard, h('div', { class: 'split' }, progressCard, activity), past);
}

async function trainerHome(body, lede, me) {
  const [dash, review] = await Promise.all([
    api.get('/api/v1/dashboard/trainer'),
    api.get('/api/v1/dashboard/attendance-review'),
  ]);
  const live = dash.upcoming.filter(s => s.status === 'live' || s.join?.ok);
  lede.textContent = live.length
    ? lt('{a} open or live now.', { a: plural(live.length, 'class is', 'classes are') })
    : dash.upcoming.length
      ? lt('Next class: {a}, {b}.', { a: dash.upcoming[0].title, b: relative(dash.upcoming[0].plannedStart) })
      : lt('No classes are scheduled. Create one to get started.');
  const pending = review.sessions.reduce((a, s) => a + (s.pending || 0), 0);
  const stats = h(
    'div',
    { class: 'stats' },
    stat(
      lt('Upcoming classes'),
      dash.upcoming.length,
      live.length ? `${live.length} open now` : 'None open yet',
    ),
    stat(lt('Attendance to review'), pending, plural(review.sessions.length, 'class', 'classes')),
    stat(lt('Open incidents'), dash.incidents, dash.incidents ? 'Check Help in the room' : 'All clear'),
    stat(lt('Past classes'), dash.past.length),
  );

  const rows = dash.upcoming.length
    ? h(
        'ul',
        { class: 'rows' },
        dash.upcoming.map(s =>
          h(
            'li',
            {},
            bubble(s.status === 'live' ? 'video' : 'calendar', s.status === 'live' ? 'red' : ''),
            h(
              'div',
              { class: 'grow' },
              h('div', { class: 'title' }, s.title),
              h(
                'div',
                { class: 'sub' },
                lt('{a} · {b} min · {c}', {
                  a: fmtDateTime(s.plannedStart),
                  b: s.durationMin,
                  c: s.cohortId,
                }),
              ),
              h(
                'div',
                { class: 'sub' },
                lt('{a} of {c} seats{b}', {
                  c: s.limit ?? 21,
                  a: s.occupied ?? 0,
                  b: s.waiting ? ` · ${s.waiting} waiting` : '',
                }),
              ),
            ),
            statusChip(s.status),
            s.official ? statusChip('approved', 'On timetable') : statusChip('pending', 'Not on timetable'),
            h(
              'a',
              { class: 'btn btn-primary btn-small', href: `#/class/${s.id}` },
              s.status === 'live' ? lt('Return to class') : lt('Open class'),
            ),
            h('a', { class: 'btn btn-secondary btn-small', href: `#/classes/${s.id}` }, lt('Details')),
          ),
        ),
      )
    : empty({
        icon: 'calendar',
        title: lt('No upcoming classes'),
        text: lt('Create a class to give your cohort a room, a timetable slot and a join button.'),
        action: linkButton(lt('Create a class'), '#/class/new', { kind: 'primary', icon: 'plus' }),
      });

  const reviewCard = card(
    lt('Attendance waiting for you'),
    review.sessions.length
      ? h(
          'ul',
          { class: 'rows' },
          review.sessions.map(s =>
            h(
              'li',
              {},
              bubble('check-circle', 'amber'),
              h(
                'div',
                { class: 'grow' },
                h('div', { class: 'title' }, s.title),
                h('div', { class: 'sub' }, lt('{a} to review', { a: s.pending })),
              ),
              h(
                'a',
                { class: 'btn btn-secondary btn-small', href: `#/attendance?sid=${s.id}` },
                lt('Review attendance'),
              ),
            ),
          ),
        )
      : empty({
          icon: 'check-circle',
          title: lt('Nothing waiting'),
          text: lt('After a class ends, attendance that needs a decision shows here.'),
        }),
  );

  const past = card(
    lt('Recent classes'),
    dash.past.length
      ? h(
          'ul',
          { class: 'rows' },
          dash.past
            .slice(0, 6)
            .map(s =>
              h(
                'li',
                {},
                bubble('clock'),
                h(
                  'div',
                  { class: 'grow' },
                  h('div', { class: 'title' }, s.title),
                  h('div', { class: 'sub' }, fmtDateTime(s.plannedStart)),
                ),
                h(
                  'a',
                  { class: 'btn btn-tertiary btn-small', href: `#/classes/${s.id}/summary` },
                  lt('Summary'),
                ),
              ),
            ),
        )
      : h('p', { class: 'muted' }, lt('Classes you have run will be listed here.')),
  );
  mount(body, stats, card(lt('Your classes'), rows), h('div', { class: 'split' }, reviewCard, past));
  if (me.role === 'admin') {
    const [m, al] = await Promise.all([
      api.get('/api/v1/admin/metrics').catch(() => null),
      api.get('/api/v1/admin/alerts').catch(() => null),
    ]);
    const alerts = al?.alerts || [];
    body.append(
      card(
        lt('Platform at a glance'),
        h(
          'div',
          { class: 'stack' },
          alerts.length
            ? banner(
                'waiting',
                lt('{a} to look at', { a: plural(alerts.length, 'security alert') }),
                null,
                h('a', { class: 'btn btn-secondary btn-small', href: '#/admin/security' }, lt('Open alerts')),
              )
            : banner('covered', lt('No security alerts'), null),
          m
            ? h(
                'div',
                { class: 'stats' },
                stat(lt('Requests since start'), m.http?.requests ?? '—'),
                stat(lt('Errors'), m.http?.errors ?? 0),
                stat(lt('Live classes'), m.liveSessions ?? '—'),
                stat(lt('Seats in use'), m.seatsInUse ?? '—'),
              )
            : null,
          h('a', { href: '#/admin' }, lt('Open administration')),
        ),
      ),
    );
  }
}

async function auditorHome(body, lede) {
  const st = await api.get('/api/v1/audit/status').catch(() => ({}));
  lede.textContent = lt('Verify the ledger, sign checkpoints and review emergency access.');
  mount(
    body,
    card(
      lt('Ledger status'),
      h(
        'div',
        { class: 'stack' },
        st.last
          ? banner(
              st.last.ok ? 'covered' : 'problem',
              st.last.ok ? lt('The last check found no problems') : lt('The last check found a problem'),
              fmtDateTime(st.last.at || st.last.ts),
            )
          : banner('waiting', lt('No verification has been run yet'), lt('Run one from the audit page.')),
        linkButton(lt('Open the audit ledger'), '#/audit', { kind: 'primary', icon: 'shield' }),
      ),
    ),
  );
}
