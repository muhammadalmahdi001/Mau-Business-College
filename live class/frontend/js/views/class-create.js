// Create a class in four steps: details, time, rules, review. Shows the server's clash list in plain words.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { toLocalInput, fmtDateTime, MIN, HOUR } from '../core/format.js';
import { pageHead, card } from '../ui/misc.js';
import {
  textField,
  textArea,
  selectField,
  checkField,
  choiceGrid,
  validate,
  segmented,
} from '../ui/field.js';
import { button, actionButton } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { toast } from '../ui/toast.js';
import { kvList } from '../ui/table.js';

import { lt } from '../learn/i18n.js';
const STEPS = ['Details', 'Time', 'Rules', 'Review'];

export default async function classCreate({ root, me, scope, navigate, query }) {
  const cohorts = (await api.get('/api/v1/cohorts')).cohorts;
  const first = Date.now() + 30 * MIN;
  const start0 = new Date(first);
  start0.setMinutes(Math.ceil(start0.getMinutes() / 15) * 15, 0, 0);
  const state = { step: 0 };

  const f = {
    title: textField(lt('Class title'), {
      required: true,
      placeholder: lt('For example: Measure and mark out'),
      maxlength: 120,
      hint: lt('Learners see this title in their schedule and reminders.'),
    }),
    cohort: selectField(
      lt('Cohort'),
      cohorts.map(c => ({
        value: c.cohortId,
        label: lt('{a} · {b} {c} · {d} learners', { a: c.cohortId, b: c.course, c: c.unit, d: c.size }),
      })),
      { required: true, hint: lt('Only the cohort you are assigned to can join.') },
    ),
    desc: textArea(lt('What will you cover?'), { rows: 3, hint: lt('Optional. Shown on the class page.') }),
    outcomes: textArea(lt('Learning outcomes'), {
      rows: 4,
      hint: lt('One outcome per line. You can tick these off during the class.'),
    }),
    start: textField(lt('Starts'), {
      type: 'datetime-local',
      value: toLocalInput(start0.getTime()),
      required: true,
    }),
    length: selectField(
      lt('Length'),
      [30, 45, 60, 90, 120, 180].map(m => ({ value: m, label: lt('{a} minutes', { a: m }) })),
      { value: 60 },
    ),
    repeat: segmented(
      [
        { value: 'once', label: lt('Once') },
        { value: 'weekly', label: lt('Every week') },
        { value: 'daily', label: lt('Every day') },
      ],
      { value: 'once', label: lt('Repeat') },
    ),
    count: textField(lt('How many more times?'), {
      type: 'number',
      value: '3',
      min: 1,
      max: 30,
      hint: lt('Clashes are skipped and listed afterwards.'),
    }),
    waiting: choiceGrid(
      [
        {
          value: 'late_only',
          label: lt('Late arrivals wait'),
          hint: lt('People who join after the start wait for you to admit them.'),
        },
        { value: 'always', label: lt('Everyone waits'), hint: lt('You admit every person.') },
        { value: 'off', label: lt('Open door'), hint: lt('Anyone on the cohort list joins straight away.') },
      ],
      { value: 'late_only', label: lt('Waiting room') },
    ),
    recording: choiceGrid(
      [
        { value: 'optional', label: lt('Recording is optional'), hint: lt('You decide in the room.') },
        { value: 'required', label: lt('Always record'), hint: lt('Learners must accept a notice to join.') },
        { value: 'off', label: lt('Never record'), hint: lt('No recording is possible.') },
      ],
      { value: 'optional', label: lt('Recording') },
    ),
    late: selectField(
      lt('Late joining'),
      [
        { value: 'until_minutes', label: lt('Until 15 minutes after the start') },
        { value: 'allow', label: lt('Any time during the class') },
        { value: 'block', label: lt('Not allowed after the start') },
      ],
      { value: 'until_minutes' },
    ),
    device: selectField(
      lt('If someone joins on a second device'),
      [
        { value: 'single_replace', label: lt('Move them to the new device') },
        { value: 'single_reject', label: lt('Keep the first device') },
        { value: 'allow_multi', label: lt('Allow both devices') },
      ],
      { value: 'single_replace' },
    ),
    chat: selectField(
      lt('Chat'),
      [
        { value: 'all', label: lt('Everyone can write') },
        { value: 'staff_only', label: lt('Trainers only') },
        { value: 'off', label: lt('Chat is off') },
      ],
      { value: 'all' },
    ),
    privateChat: checkField(lt('Allow private messages to trainers'), { checked: true }),
    audioOnly: checkField(lt('Let learners switch to audio only on a weak connection'), { checked: true }),
    download: checkField(lt('Learners may download the recording'), { checked: false }),
    replayDays: textField(lt('Keep the replay available for (days)'), {
      type: 'number',
      value: '90',
      min: 1,
      max: 365,
    }),
    tier: selectField(
      lt('How the class is run'),
      [
        { value: 'interactive', label: lt('Interactive: up to 21 people, everyone can use a camera') },
        { value: 'large', label: lt('Large class: up to 70, learners listen and watch the trainer') },
        { value: 'broadcast', label: lt('Streamed on YouTube: learners watch and take part by chat') },
      ],
      { value: 'interactive', onchange: () => drawSize() },
    ),
    seats: textField(lt('Seats including trainers'), { type: 'number', value: '21', min: 2, max: 200 }),
    stream: textField(lt('YouTube live link'), {
      hint: lt('Make an unlisted live in YouTube Studio and paste its link here.'),
      placeholder: 'https://www.youtube.com/live/...',
    }),
    timetable: textField(lt('Timetable reference'), {
      hint: lt('Optional. Marks the class as confirmed on the college timetable.'),
      placeholder: lt('For example TT-2026-114'),
    }),
  };

  const host = h('div');
  const steps = h('ol', { class: 'wizard-steps', 'aria-label': lt('Steps') });
  const msg = h('div');
  const actions = h('div', { class: 'form-actions' });

  const outcomes = () =>
    f.outcomes
      .value()
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean);
  function payload(instant = false) {
    const startMs = f.start.input.value ? new Date(f.start.input.value).getTime() : Date.now();
    const body = {
      title: f.title.value(),
      cohortId: f.cohort.value(),
      description: f.desc.value() || undefined,
      outcomes: outcomes(),
      policy: {
        waitingRoom: f.waiting.value(),
        recording: f.recording.value(),
        lateJoin: f.late.value(),
        devicePolicy: f.device.value(),
        chat: f.chat.value(),
        privateChat: f.privateChat.value(),
        audioOnlyAllowed: f.audioOnly.value(),
        downloadAllowed: f.download.value(),
        replayDays: f.replayDays.value() || 90,
        mediaTier: f.tier.value(),
        ...(f.tier.value() !== 'interactive' && { maxParticipants: Number(f.seats.value()) || 70 }),
        ...(f.tier.value() === 'broadcast' && { streamId: f.stream.value() }),
      },
    };
    if (!instant) {
      body.startAt = new Date(startMs).toISOString();
      body.endAt = new Date(startMs + Number(f.length.value()) * MIN).toISOString();
    }
    return body;
  }

  function drawSteps() {
    mount(
      steps,
      STEPS.map((s, i) =>
        h(
          'li',
          {
            class: i === state.step ? 'is-current' : i < state.step ? 'is-done' : '',
            'aria-current': i === state.step ? 'step' : undefined,
          },
          i < state.step ? icon('check') : null,
          `${i + 1}. ${s}`,
        ),
      ),
    );
  }

  // Larger classes show their extra fields, and say plainly when the college cannot run them yet.
  const sizeNote = h('div', { role: 'status', 'aria-live': 'polite' });
  let sizeOptions = null;
  api
    .get('/api/v1/l3/large-class/options')
    .then(o => {
      sizeOptions = o;
      drawSize();
    })
    .catch(() => {});
  const sizeExtra = h('div', { class: 'form-grid' });
  function drawSize() {
    const t = f.tier.value();
    const info = sizeOptions?.tiers.find(x => x.tier === t);
    mount(
      sizeNote,
      info && !info.available
        ? banner(
            'waiting',
            lt('This is not available yet'),
            {
              large_class_needs_media_server: 'The media server is not set up.',
              broadcast_not_enabled: 'Streaming is not turned on for this college.',
            }[info.why] || lt('Ask the administrator.'),
          )
        : null,
    );
    if (t !== 'interactive' && sizeOptions && Number(f.seats.value()) > sizeOptions.largeMax)
      f.seats.input.value = String(sizeOptions.largeMax);
    mount(sizeExtra, t === 'interactive' ? null : f.seats.el, t === 'broadcast' ? f.stream.el : null);
  }
  const sizeBody = () => {
    drawSize();
    return h('div', { class: 'stack' }, f.tier.el, sizeNote, sizeExtra);
  };

  function show() {
    drawSteps();
    msg.replaceChildren();
    const s = state.step;
    if (s === 0)
      mount(
        host,
        card(lt('Class details'), h('div', { class: 'form-grid' }, f.title.el, f.cohort.el), {
          headingLevel: 'h2',
        }),
        card(lt('Content'), h('div', {}, f.desc.el, f.outcomes.el)),
      );
    if (s === 1)
      mount(
        host,
        card(
          lt('When does it start?'),
          h(
            'div',
            {},
            h('div', { class: 'form-grid' }, f.start.el, f.length.el),
            h(
              'div',
              { class: 'field' },
              h('div', { class: 'label' }, lt('Repeat')),
              f.repeat.el,
              h('div', { class: 'hint' }, lt('Repeats are created after the first class.')),
            ),
            f.count.el,
          ),
        ),
      );
    if (s === 2)
      mount(
        host,
        card(lt('Waiting room'), f.waiting.el),
        card(lt('Recording'), f.recording.el),
        card(
          lt('Joining and chat'),
          h('div', { class: 'form-grid' }, f.late.el, f.device.el, f.chat.el, f.replayDays.el),
          f.privateChat.el,
          f.audioOnly.el,
          f.download.el,
        ),
        card(lt('Class size'), sizeBody()),
        card(lt('Timetable'), f.timetable.el),
      );
    if (s === 3) mount(host, review());
    drawActions();
  }

  function review() {
    const p = payload();
    return card(
      lt('Check before you create it'),
      h(
        'div',
        { class: 'stack' },
        kvList([
          ['Title', p.title],
          ['Cohort', p.cohortId],
          ['Starts', fmtDateTime(new Date(p.startAt).getTime())],
          ['Length', `${f.length.value()} minutes`],
          [
            'Repeats',
            f.repeat.value() === 'once'
              ? 'Once'
              : `${f.repeat.value() === 'weekly' ? 'Every week' : 'Every day'}, ${f.count.value()} more times`,
          ],
          ['Waiting room', f.waiting.value()],
          ['Recording', f.recording.value()],
          ['Outcomes', p.outcomes.length ? p.outcomes.join('; ') : 'None added'],
        ]),
        banner(
          'info',
          lt('Seats are limited'),
          lt(
            'An interactive class holds 21 people including trainers; a large class up to 70. Extra learners join a waiting list and move up when a seat frees.',
          ),
        ),
      ),
    );
  }

  function drawActions() {
    const s = state.step;
    mount(
      actions,
      s > 0
        ? button(lt('Back'), {
            kind: 'secondary',
            onclick: () => {
              state.step--;
              show();
            },
          })
        : null,
      s < 3
        ? button(lt('Continue'), { kind: 'primary', onclick: next })
        : actionButton('Create the class', create, { kind: 'primary', icon: 'check' }),
      s === 3 || s === 2
        ? actionButton('Start an instant class now', startNow, { kind: 'secondary', icon: 'video' })
        : null,
      h('a', { class: 'btn btn-tertiary', href: '#/' }, lt('Cancel')),
    );
  }

  function next() {
    if (state.step === 0) {
      if (
        !validate([
          {
            field: f.title,
            message: lt('Give the class a title of at least 3 characters.'),
            check: v => v.length >= 3,
          },
          { field: f.cohort, message: lt('Choose a cohort.') },
        ])
      )
        return;
    }
    if (state.step === 1) {
      if (
        !validate([
          { field: f.start, message: lt('Choose when the class starts.') },
          {
            field: f.start,
            check: () => new Date(f.start.input.value).getTime() > Date.now() - 5 * MIN,
            message: lt('Choose a time that has not passed.'),
          },
        ])
      )
        return;
    }
    state.step++;
    show();
  }

  function showConflicts(e) {
    const list = e.data?.conflicts || [];
    msg.replaceChildren(
      banner('problem', lt('That time clashes with another class'), null),
      h(
        'ul',
        {},
        list.map(c =>
          h(
            'li',
            {},
            c.kind === 'student'
              ? lt('{a} of your learners are already in "{b}".', { a: c.sharedStudents, b: c.title })
              : c.kind === 'trainer'
                ? lt('You are already teaching "{a}".', { a: c.title })
                : c.kind === 'room'
                  ? lt('The room is used by "{a}".', { a: c.title })
                  : lt('Clash with "{a}".', { a: c.title }),
          ),
        ),
      ),
    );
    msg.scrollIntoView({ block: 'center' });
  }

  async function finishRecurrence(cid) {
    if (f.repeat.value() === 'once') return null;
    return api.post(`/api/v1/classes/${cid}/recurrence`, {
      freq: f.repeat.value(),
      count: Math.min(30, Math.max(1, f.count.value() || 1)),
    });
  }

  async function create() {
    try {
      const r = await api.post('/api/v1/classes', payload());
      if (f.timetable.value())
        await api
          .post(`/api/v1/classes/${r.class.id}/timetable-link`, { ref: f.timetable.value() })
          .catch(e => toast(e.plain, { tone: 'error' }));
      const rec = await finishRecurrence(r.class.id).catch(e => {
        toast('The first class was created but the repeats failed: ' + e.plain, { tone: 'error' });
        return null;
      });
      if (rec?.skipped?.length)
        toast(
          lt('{a} repeats created, {b} skipped because of clashes.', {
            a: rec.created?.length ?? 0,
            b: rec.skipped.length,
          }),
          { ms: 9000 },
        );
      else toast(lt('Class created. Learners have been told.'), { tone: 'success' });
      navigate('/classes/' + r.session.id);
    } catch (e) {
      if (e.message === 'schedule_conflict') showConflicts(e);
      else throw e;
    }
  }

  async function startNow() {
    try {
      const r = await api.post('/api/v1/classes/instant', payload(true));
      navigate('/class/' + r.session.id);
    } catch (e) {
      if (e.message === 'schedule_conflict') showConflicts(e);
      else throw e;
    }
  }

  root.append(
    pageHead({
      title: lt('Create a class'),
      lede: lt('Four short steps. Learners are told as soon as the class exists.'),
      crumbs: [{ label: lt('Home'), href: '#/' }, { label: lt('New class') }],
    }),
    steps,
    msg,
    host,
    actions,
  );
  show();
}
