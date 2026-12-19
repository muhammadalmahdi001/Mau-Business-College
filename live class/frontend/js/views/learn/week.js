// My week: what the server knows about the week (classes, minutes, quizzes, notes), the study time kept on this
// device, goals the learner set, and a few plain lines about what went well and what to look at next.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { pageHead, card } from '../../ui/misc.js';
import { statusChip } from '../../ui/chip.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { button } from '../../ui/button.js';
import { formDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { ZONE, safeStorage, metric } from '../../learn/common.js';
import {
  LOG_KEY,
  parseLog,
  weekEntries,
  totalMinutes,
  studyStreak,
  fmtMinutes,
  goalProgress,
} from '../../learn/lib/study-log.js';
import { reviewLines } from '../../learn/lib/week-review.js';
import { addDays, fmtDayLabel, fmtClock, DAY } from '../../learn/lib/time.js';

export default async function weekView({ root }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({ title: lt('My week'), lede: lt('A short look back, and one thing to try next.') }),
    body,
  );
  const store = safeStorage();
  let at = Date.now();

  async function draw() {
    let w;
    try {
      w = await api.get(`/api/v1/learner/week?at=${at}`);
    } catch (e) {
      return mount(body, errorBox(e, draw));
    }
    const log = parseLog(store?.getItem(LOG_KEY));
    const entries = weekEntries(log, at, ZONE);
    const studyMin = totalMinutes(entries);
    const now = Date.now();
    const daysLeft = Math.max(0, Math.ceil((w.weekEnd - now) / DAY));
    const lines = reviewLines({
      classes: w.classes,
      quizzes: w.quizzes,
      notes: w.notes,
      goals: w.goals,
      studyMin,
      streak: studyStreak(log, now, ZONE),
      daysLeft,
    });
    const isThisWeek = now >= w.weekStart && now < w.weekEnd;
    const editGoals = async () => {
      const v = await formDialog({
        title: lt('Weekly goals'),
        text: lt('Leave a box empty for no goal. Goals are private to you.'),
        fields: [
          {
            name: 'hours',
            label: lt('Study hours'),
            type: 'number',
            value: w.goals.studyMinutes ? String(Math.round(w.goals.studyMinutes / 6) / 10) : '',
          },
          { name: 'classes', label: lt('Classes to attend'), type: 'number', value: w.goals.classes ?? '' },
          { name: 'notes', label: lt('Notes to write'), type: 'number', value: w.goals.notes ?? '' },
        ],
        submitLabel: lt('Save goals'),
      });
      if (!v) return;
      const num = x => (x === '' || x === undefined ? null : Math.round(parseFloat(x)));
      const goals = {
        studyMinutes: v.hours === '' ? null : Math.round(parseFloat(v.hours) * 60),
        classes: num(v.classes),
        notes: num(v.notes),
      };
      try {
        await api.put('/api/v1/learner/goals', { goals });
        toast(lt('Goals saved.'), { tone: 'success' });
        draw();
      } catch (e) {
        toast(e.plain || lt('Could not save the goals.'), { tone: 'error' });
      }
    };
    const sg = goalProgress(studyMin, w.goals.studyMinutes);
    mount(
      body,
      h(
        'div',
        { class: 'pl-toolbar' },
        h(
          'div',
          { class: 'row' },
          button('', {
            kind: 'icon',
            icon: 'chevron-left',
            ariaLabel: lt('Previous week'),
            onclick: () => {
              at = addDays(at, -7, ZONE);
              draw();
            },
          }),
          button(lt('This week'), {
            small: true,
            onclick: () => {
              at = Date.now();
              draw();
            },
          }),
          button('', {
            kind: 'icon',
            icon: 'chevron-right',
            ariaLabel: lt('Next week'),
            disabled: isThisWeek,
            onclick: () => {
              at = addDays(at, 7, ZONE);
              draw();
            },
          }),
        ),
        h(
          'h2',
          { class: 'pl-label' },
          `${fmtDayLabel(w.weekStart, ZONE)} – ${fmtDayLabel(w.weekEnd - 1, ZONE)}`,
        ),
      ),
      h(
        'div',
        { class: 'metrics' },
        metric(lt('Classes attended'), `${w.classes.attended} / ${w.classes.scheduled}`, {
          iconName: 'video',
          hint: lt('{m} minutes in class', { m: w.classes.minutes }),
        }),
        metric(lt('Quizzes sent'), w.quizzes.taken, {
          iconName: 'quiz',
          hint: w.quizzes.average === null ? '' : lt('Average {p}%', { p: w.quizzes.average }),
        }),
        metric(lt('Notes written'), w.notes.edited, {
          iconName: 'pencil',
          hint: lt('{n} words', { n: w.notes.words }),
        }),
        metric(lt('Study time'), fmtMinutes(studyMin), {
          iconName: 'clock',
          hint: w.goals.studyMinutes
            ? sg.met
              ? lt('Goal met')
              : lt('{p}% of your goal', { p: sg.pct })
            : lt('No goal set'),
        }),
      ),
      lines.good.length || lines.next.length
        ? card(
            lt('Your week in a few lines'),
            h(
              'div',
              { class: 'stack' },
              lines.good.length
                ? h(
                    'ul',
                    { class: 'wk-good' },
                    lines.good.map(l => h('li', {}, icon('check-circle', { size: 18 }), h('span', {}, l))),
                  )
                : null,
              lines.next.length
                ? h(
                    'div',
                    {},
                    h('h3', {}, lt('To try next')),
                    h(
                      'ul',
                      { class: 'wk-next' },
                      lines.next.map(l => h('li', {}, icon('target', { size: 18 }), h('span', {}, l))),
                    ),
                  )
                : null,
            ),
          )
        : null,
      card(
        lt('Classes this week'),
        w.classes.list.length
          ? h(
              'ul',
              { class: 'rows' },
              w.classes.list.map(c =>
                h(
                  'li',
                  {},
                  h('span', { class: 'icon-bubble' }, icon('calendar')),
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, c.title),
                    h('div', { class: 'sub' }, `${fmtDayLabel(c.at, ZONE)} ${fmtClock(c.at, ZONE)}`),
                  ),
                  c.mine ? statusChip(c.mine) : statusChip(c.status),
                  h('a', { class: 'btn btn-tertiary btn-small', href: `#/study/${c.id}` }, lt('Study sheet')),
                ),
              ),
            )
          : empty({
              icon: 'calendar',
              title: lt('No classes this week'),
              text: lt('Use this week to catch up on replays and notes.'),
            }),
      ),
      h(
        'div',
        { class: 'row wrap' },
        button(lt('Set my goals'), { icon: 'target', onclick: editGoals }),
        h(
          'a',
          { class: 'btn btn-secondary', href: '#/study-timer' },
          icon('clock'),
          h('span', {}, lt('Open the study timer')),
        ),
      ),
    );
  }
  await draw();
}
