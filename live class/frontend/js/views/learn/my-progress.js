// My progress: one screen for a student that answers "how am I doing and what should I do next?".
// Next class, this week, whether I can still reach my attendance target, what I missed and how to catch up,
// how I compare with the class (kindly, never by name), and help with my connection.
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card, pageHead } from '../../ui/misc.js';
import { chip } from '../../ui/chip.js';
import { button } from '../../ui/button.js';
import { progress } from '../../ui/progress.js';
import { lt } from '../../learn/i18n.js';
import { grid, lookup, when } from '../../tools/kit.js';
import { navigate } from '../../core/router.js';

const note = t => h('p', { class: 'muted' }, t);
const tiles = pairs =>
  h(
    'div',
    { class: 'stat-row' },
    pairs.map(([label, value, sub]) =>
      h(
        'div',
        { class: 'stat' },
        h('div', { class: 'stat-label' }, label),
        h('div', { class: 'stat-value' }, value ?? '—'),
        sub ? h('div', { class: 'stat-sub' }, sub) : null,
      ),
    ),
  );
const pct = v => (v == null ? '—' : `${Math.round(v * 10) / 10}%`);

// A box that fills itself, and says so plainly if it could not.
function section(title, lede, load, draw, { actions } = {}) {
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
  const go = async () => {
    try {
      const r = await load();
      body.replaceChildren();
      draw(r, body, go);
    } catch (e) {
      body.replaceChildren(
        h('p', { class: 'error', role: 'alert' }, e.plain || e.message),
        button(lt('Try again'), { small: true, onclick: go }),
      );
    }
  };
  go();
  return {
    el: card(title, h('div', { class: 'stack' }, lede ? note(lede) : null, body), { actions }),
    reload: go,
  };
}

const VERDICT = {
  on_track: lt('You are on track.'),
  reachable: lt('You can still reach it if you attend what is left.'),
  unreachable: lt('You cannot reach this target any more. Talk to your trainer about what you can still do.'),
};

export default async function myProgress({ root }) {
  const cohorts = await lookup('cohorts');
  let cohortId = cohorts[0]?.value || '';
  let target = 80;
  const cohortSel = h(
    'select',
    { class: 'select', 'aria-label': lt('My group') },
    cohorts.map(c => h('option', { value: c.value }, c.label)),
  );
  const targetBox = h('input', {
    class: 'input',
    type: 'number',
    min: 10,
    max: 100,
    value: target,
    'aria-label': lt('My attendance goal (%)'),
  });
  const sections = [];
  const reloadAll = () => sections.forEach(s => s.reload());
  cohortSel.addEventListener('change', () => {
    cohortId = cohortSel.value;
    reloadAll();
  });
  targetBox.addEventListener('change', () => {
    target = Math.min(100, Math.max(10, Number(targetBox.value) || 80));
    reloadAll();
  });
  const add = s => {
    sections.push(s);
    return s.el;
  };

  const next = add(
    section(
      lt('My next class'),
      '',
      () => api.get('/api/v1/b5/student/next-class'),
      (r, box) => {
        const n = r.next;
        if (!n)
          return box.append(
            note(lt('You have no class coming up. Enjoy the break, or catch up on a replay.')),
          );
        box.append(
          h('h3', {}, n.title),
          tiles([
            [lt('Starts'), when(n.startsAt || n.start)],
            [lt('Trainer'), n.lead || n.trainer],
            [lt('Files to read first'), n.materials ?? n.files],
          ]),
          button(lt('Get ready'), { kind: 'primary', onclick: () => navigate('/ready') }),
        );
      },
    ),
  );

  const week = add(
    section(
      lt('My week'),
      '',
      () =>
        Promise.all([api.get('/api/v1/b5/student/week-hours'), api.get('/api/v1/b9/me/week-ahead?days=7')]),
      ([w, a], box) => {
        box.append(
          tiles([
            [
              lt('Hours in class, last 7 days'),
              w.attendedHoursLast7d,
              lt('{a} classes', { a: w.classesAttendedLast7d }),
            ],
            [
              lt('Hours coming up, next 7 days'),
              w.scheduledHoursNext7d,
              lt('{a} classes', { a: w.classesNext7d }),
            ],
            [lt('Busiest day'), w.busiestDay || '—'],
          ]),
          grid(
            a.rows || [],
            [
              { label: lt('Day'), get: x => x.day },
              { label: lt('Time'), get: x => x.time },
              { label: lt('Class'), get: x => x.title },
              { label: lt('Trainer'), get: x => x.lead },
              { label: lt('Files'), get: x => x.materials },
            ],
            { emptyText: lt('Nothing is planned for the next seven days.') },
          ),
        );
      },
    ),
  );

  const goal = add(
    section(
      lt('Can I reach my attendance goal?'),
      lt('Pick your group and a goal. This counts only the classes that are left.'),
      () =>
        Promise.all([
          api.get(`/api/v1/b9/me/reach-target?target=${target}`),
          cohortId
            ? api.get(`/api/v1/b5/student/target?cohortId=${encodeURIComponent(cohortId)}&target=${target}`)
            : {},
        ]),
      ([a, b], box) => {
        const x = a.result || {};
        box.append(
          progress({
            value: x.ratePct == null ? 0 : x.ratePct / 100,
            label: lt('Attendance so far'),
            detail: lt('{a} of {b} classes', { a: x.attendedSoFar, b: x.countedSoFar }),
            right: pct(x.ratePct),
          }),
          tiles([
            [lt('Classes left'), x.remainingClasses],
            [lt('I must attend'), x.mustAttend, lt('of the classes left')],
            [lt('I can still miss'), x.canStillMiss],
            [lt('Best I can reach'), pct(x.highestPossiblePct)],
          ]),
          h('p', {}, VERDICT[x.verdict] || x.verdict || ''),
        );
        if (b?.advice) box.append(note(b.advice));
      },
      {
        actions: h(
          'div',
          { class: 'row-actions' },
          h('label', { class: 'field inline' }, h('span', { class: 'field-label' }, lt('Group')), cohortSel),
          h(
            'label',
            { class: 'field inline' },
            h('span', { class: 'field-label' }, lt('Goal (%)')),
            targetBox,
          ),
        ),
      },
    ),
  );

  const streak = add(
    section(
      lt('My streak'),
      '',
      () => (cohortId ? api.get(`/api/v1/b5/student/streaks?cohortId=${encodeURIComponent(cohortId)}`) : {}),
      (r, box) => {
        box.append(
          tiles([
            [lt('Classes in a row right now'), r.current],
            [lt('My best run'), r.best],
            [lt('Classes missed'), r.absences],
            [lt('Classes since my last miss'), r.classesSinceLastAbsence],
          ]),
          note(
            (r.current || 0) >= 3
              ? lt('Keep going. Every class in a row makes the next one easier.')
              : lt('A new run starts with your next class.'),
          ),
        );
      },
    ),
  );

  const punct = add(
    section(
      lt('Do I arrive on time?'),
      '',
      () =>
        Promise.all([
          cohortId ? api.get(`/api/v1/b5/student/punctuality?cohortId=${encodeURIComponent(cohortId)}`) : {},
          api.get('/api/v1/b9/me/lateness-profile'),
        ]),
      ([p, l], box) => {
        if (p.note) box.append(note(p.note));
        if (l.onTimePct != null)
          box.append(
            tiles([
              [lt('On time'), pct(l.onTimePct)],
              [
                lt('Usually'),
                l.medianOffsetMin != null
                  ? l.medianOffsetMin <= 0
                    ? lt('{a} min early', { a: Math.abs(l.medianOffsetMin) })
                    : lt('{a} min late', { a: l.medianOffsetMin })
                  : '—',
              ],
            ]),
          );
        box.append(
          grid(
            l.rows || [],
            [
              { label: lt('Weekday'), get: x => x.day },
              { label: lt('Classes'), get: x => x.classes },
              {
                label: lt('Usually arrive'),
                get: x =>
                  x.medianOffsetMin <= 0
                    ? lt('{a} min early', { a: Math.abs(x.medianOffsetMin) })
                    : lt('{a} min late', { a: x.medianOffsetMin }),
              },
            ],
            { emptyText: '' },
          ),
        );
        if (l.summary) box.append(note(l.summary));
      },
    ),
  );

  const units = add(
    section(
      lt('Attendance by unit'),
      lt('Which units you have been at most, and where you have missed more.'),
      () => api.get('/api/v1/b9/me/attendance-by-unit'),
      (r, box) => {
        box.append(
          grid(
            r.rows || [],
            [
              { label: lt('Unit'), get: x => x.unitId },
              { label: lt('Classes'), get: x => x.counted },
              { label: lt('Attended'), get: x => x.attended },
              { label: lt('Share'), get: x => `${x.pct}%` },
              { label: lt('Note'), get: x => (x.flag ? chip(x.flag, 'waiting', 'clock') : '') },
            ],
            { emptyText: lt('No classes counted yet.') },
          ),
        );
      },
    ),
  );

  const catchUp = add(
    section(
      lt('What I should catch up on'),
      lt('Classes you missed and quizzes you have not done, newest first.'),
      () => api.get('/api/v1/b9/me/catch-up?sinceDays=45'),
      (r, box) => {
        box.append(
          grid(
            r.rows || [],
            [
              { label: lt('To do'), get: x => x.kind },
              { label: lt('Class or quiz'), get: x => x.title },
              { label: lt('Day'), get: x => x.day },
              { label: lt('Note'), get: x => x.note },
            ],
            { emptyText: lt('You are up to date. Nothing to catch up on.') },
          ),
        );
        if ((r.rows || []).length)
          box.append(button(lt('Open replays'), { onclick: () => navigate('/replays') }));
      },
    ),
  );

  const weak = add(
    section(
      lt('Questions to practise'),
      lt('Quiz questions you got wrong, with the right answer and how the class did.'),
      () => api.get('/api/v1/b9/me/weak-questions?top=15'),
      (r, box) => {
        box.append(
          grid(
            r.rows || [],
            [
              { label: lt('Quiz'), get: x => x.quiz },
              { label: lt('Question'), get: x => x.text },
              { label: lt('My answer'), get: x => x.mine },
              { label: lt('Right answer'), get: x => x.correct },
              { label: lt('Class got it right'), get: x => `${x.classPct}%` },
            ],
            { emptyText: lt('No wrong answers to practise. Well done.') },
          ),
        );
        if ((r.rows || []).length)
          box.append(button(lt('Practise with flashcards'), { onclick: () => navigate('/flashcards') }));
      },
    ),
  );

  const engage = add(
    section(
      lt('How much I take part'),
      lt('Compared with the middle of the class. Only you can see this.'),
      () =>
        cohortId
          ? api.get(`/api/v1/b5/student/engagement?cohortId=${encodeURIComponent(cohortId)}`)
          : { rows: [] },
      (r, box) => {
        box.append(
          grid(
            r.rows || [],
            [
              { label: lt('Class'), get: x => x.title },
              { label: lt('Date'), get: x => when(x.at) },
              { label: lt('My questions, answers and chats'), get: x => x.mine },
              { label: lt('Middle of the class'), get: x => x.median },
              {
                label: lt('Compared'),
                get: x =>
                  ({
                    above: lt('More than most'),
                    below: lt('Less than most'),
                    typical: lt('About the same'),
                  })[x.band] || x.band,
              },
            ],
            { emptyText: lt('Nothing to compare yet.') },
          ),
        );
      },
    ),
  );

  const feedback = add(
    section(
      lt('Feedback I have given'),
      lt('How I rated my classes compared with everyone else.'),
      () =>
        Promise.all([
          api.get('/api/v1/b9/me/feedback-vs-class'),
          api.get('/api/v1/b5/student/feedback-owed'),
        ]),
      ([f, owed], box) => {
        if ((owed.rows || []).length) {
          box.append(
            h('p', {}, lt('Your trainers would like to hear from you about:')),
            h(
              'ul',
              {},
              owed.rows.map(x =>
                h(
                  'li',
                  {},
                  x.title,
                  ' — ',
                  button(lt('Give feedback'), {
                    small: true,
                    onclick: () => navigate(`/class/${x.sessionId}`),
                  }),
                ),
              ),
            ),
          );
        }
        box.append(
          grid(
            f.rows || [],
            [
              { label: lt('Class'), get: x => x.title },
              {
                label: lt('Clarity: me / class'),
                get: x => `${x.myClarity ?? '—'} / ${x.classClarity ?? '—'}`,
              },
              { label: lt('Pace: me / class'), get: x => `${x.myPace ?? '—'} / ${x.classPace ?? '—'}` },
              { label: lt('Technical: me / class'), get: x => `${x.myTech ?? '—'} / ${x.classTech ?? '—'}` },
            ],
            { emptyText: lt('You have not given feedback yet. It takes half a minute after a class.') },
          ),
        );
      },
    ),
  );

  const replays = add(
    section(
      lt('Replays I watched'),
      '',
      () => api.get('/api/v1/b5/student/replay-log'),
      (r, box) => {
        box.append(
          grid(
            r.rows || [],
            [
              { label: lt('Class'), get: x => x.title },
              { label: lt('Watched'), get: x => when(x.at) },
              { label: lt('Downloaded'), get: x => (x.download ? lt('Yes') : '') },
            ],
            { emptyText: lt('You have not watched a replay yet.') },
          ),
        );
      },
    ),
  );

  const requests = add(
    section(
      lt('My requests'),
      lt('Excuses, corrections and other requests I made, and where they are.'),
      () => api.get('/api/v1/b5/student/requests'),
      (r, box) => {
        box.append(
          grid(
            r.rows || [],
            [
              { label: lt('Type'), get: x => x.kind },
              { label: lt('Class'), get: x => x.title },
              { label: lt('What I asked'), get: x => x.detail },
              { label: lt('Status'), get: x => x.status },
              { label: lt('Days open'), get: x => x.daysOpen },
            ],
            { emptyText: lt('You have no requests.') },
          ),
        );
      },
    ),
  );

  const coach = add(
    section(
      lt('My connection'),
      '',
      () => api.get('/api/v1/b5/student/connection-coach'),
      (r, box) => {
        if (r.note) box.append(note(r.note));
        if ((r.tips || []).length)
          box.append(
            h(
              'ul',
              {},
              r.tips.map(t => h('li', {}, typeof t === 'string' ? t : t.text || t.tip)),
            ),
          );
        box.append(button(lt('Run a connection test'), { onclick: () => navigate('/connection') }));
      },
    ),
  );

  const digest = add(
    section(
      lt('Messages waiting for me'),
      '',
      () => api.get('/api/v1/b9/me/notification-digest'),
      (r, box) => {
        box.append(
          grid(
            r.rows || [],
            [
              { label: lt('Kind'), get: x => String(x.type || '').replace(/[._]/g, ' ') },
              { label: lt('Unread'), get: x => x.count },
              { label: lt('Newest'), get: x => when(x.newest) },
              { label: lt('Oldest (hours)'), get: x => x.oldestHours },
            ],
            { emptyText: lt('You have read everything.') },
          ),
        );
        box.append(button(lt('Open my notifications'), { onclick: () => navigate('/notifications') }));
      },
    ),
  );

  root.append(
    pageHead({ title: lt('My progress'), lede: lt('How I am doing, and what to do next.') }),
    h(
      'div',
      { class: 'stack' },
      next,
      week,
      goal,
      streak,
      punct,
      units,
      catchUp,
      weak,
      engage,
      feedback,
      replays,
      requests,
      coach,
      digest,
    ),
  );
}
