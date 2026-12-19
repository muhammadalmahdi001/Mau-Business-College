// Class page (before and after the class): when, who, rules, how to join, materials, and trainer controls
// to reschedule, cancel, change staff, add a substitute, repeat, link to the timetable and invite an observer.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import {
  fmtDateTime,
  fmtRange,
  relative,
  fmtMinutes,
  toLocalInput,
  fromLocalInput,
  MIN,
  fmtBytes,
} from '../core/format.js';
import { statusChip, chip } from '../ui/chip.js';
import { card, pageHead, bubble } from '../ui/misc.js';
import { kvList, dataTable } from '../ui/table.js';
import { button, actionButton, linkButton } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { loading, errorBox, empty } from '../ui/empty.js';
import { formDialog, confirmDialog, messageDialog, openDialog } from '../ui/modal.js';
import { selectField, textField } from '../ui/field.js';
import { toast } from '../ui/toast.js';
import { poller } from '../core/poll.js';
import { copyText } from '../core/dom.js';
import { classCompanion } from '../learn/class-companion.js';

import { lt } from '../learn/i18n.js';
const WAIT = {
  late_only: 'Late arrivals wait to be admitted',
  always: 'Everyone waits to be admitted',
  off: 'Open door',
};
const REC = { optional: 'Optional, decided in the room', required: 'Always recorded', off: 'Never recorded' };
const CHAT = { all: 'Everyone can write', staff_only: 'Trainers only', off: 'Chat is off' };
const LATE = {
  until_minutes: 'Until 15 minutes after the start',
  allow: 'Any time',
  block: 'Not after the start',
};
const REASONS = {
  not_open_yet: 'The room opens a little before the start.',
  closed: 'The room has closed.',
  not_assigned: 'You are not on this class list.',
  cancelled: 'This class was cancelled.',
  ended: 'This class has ended.',
  session_full: 'All 21 seats are taken. Join the waiting list from the room.',
};

export default async function classDetail({ root, me, params, scope, navigate }) {
  const sid = params.sid;
  const S = `/api/v1/sessions/${sid}`;
  const box = h('div', { class: 'stack' }, loading());
  root.append(box);

  async function load() {
    const [info, access, seats, mats, hist, outcomes] = await Promise.all([
      api.get(S),
      api
        .get(`${S}/access`)
        .catch(() => ({ allowed: false, reason: 'forbidden', explanation: 'You cannot open this class.' })),
      api.get(`${S}/seats`).catch(() => null),
      api.get(`${S}/materials`).catch(() => ({ materials: [] })),
      api.get(`${S}/schedule-history`).catch(() => ({ history: [] })),
      api.get(`${S}/outcomes`).catch(() => ({ outcomes: [] })),
    ]);
    draw(info, access, seats, mats.materials, hist.history, outcomes.outcomes);
  }

  function draw(info, access, seats, materials, history, outcomes) {
    const s = info.session,
      c = info.class;
    const staff = ['lead', 'co', 'admin'].includes(access.relation || s.relation);
    const lead = ['lead', 'admin'].includes(access.relation || s.relation);
    const editable = ['draft', 'scheduled', 'open'].includes(s.status);
    document.title = s.title + ' · MAU Business College Live Class';

    const joinable = access.allowed && (s.status === 'live' || s.join?.ok || staff);
    const primary =
      s.status === 'ended'
        ? linkButton(lt('Open the summary'), `#/classes/${sid}/summary`, {
            kind: 'primary',
            icon: 'file-text',
          })
        : s.status === 'cancelled'
          ? null
          : joinable
            ? linkButton(
                staff
                  ? s.status === 'live'
                    ? lt('Return to the class')
                    : lt('Open the room')
                  : lt('Join the class'),
                `#/class/${sid}`,
                { kind: 'primary', icon: 'video' },
              )
            : button(
                s.join?.opensAt ? lt('Opens {a}', { a: relative(s.join.opensAt) }) : lt('Not open yet'),
                {
                  kind: 'primary',
                  disabled: true,
                },
              );

    const head = pageHead({
      title: s.title,
      crumbs: [{ label: lt('Schedule'), href: '#/schedule' }, { label: s.title }],
      lede: `${fmtDateTime(s.plannedStart)} · ${fmtRange(s.plannedStart, s.durationMin)} · ${s.cohortId} · ${c.unitId || ''}`,
      actions: [
        primary,
        s.status === 'ended' ? null : linkButton(lt('Add to my calendar'), '#', { kind: 'tertiary' }),
      ].filter(Boolean),
    });
    head.querySelector('a[href="#"]')?.addEventListener('click', e => {
      e.preventDefault();
      downloadIcs(s, c);
    });

    const notices = [];
    if (s.status === 'cancelled')
      notices.push(
        banner('problem', lt('This class was cancelled'), lt('Check your schedule for the new time.')),
      );
    if (!access.allowed)
      notices.push(
        banner(
          'waiting',
          lt('You cannot join this class'),
          access.explanation || REASONS[access.reason] || '',
        ),
      );
    else if (!joinable && s.join?.reason && REASONS[s.join.reason])
      notices.push(
        banner(
          'info',
          REASONS[s.join.reason],
          s.join.opensAt ? lt('The room opens {a}.', { a: fmtDateTime(s.join.opensAt) }) : null,
        ),
      );
    if (!s.official && s.status !== 'cancelled')
      notices.push(
        banner(
          'waiting',
          lt('Not yet confirmed on the college timetable'),
          lt('The class works, but attendance results are provisional until the timetable confirms it.'),
        ),
      );
    if (s.status === 'live') notices.push(banner('live', lt('This class is live now')));

    const overview = card(
      lt('About this class'),
      h(
        'div',
        { class: 'stack' },
        c.description ? h('p', {}, c.description) : null,
        h(
          'div',
          { class: 'row' },
          statusChip(s.status),
          s.official
            ? statusChip('approved', 'On the timetable')
            : statusChip('provisional', 'Timetable not confirmed'),
          seats
            ? chip(
                lt('{a} of {b} seats taken', { a: seats.occupied, b: seats.limit }),
                seats.available ? 'neutral' : 'waiting',
                'users',
              )
            : null,
        ),
        kvList([
          ['Trainer', 'See the people list in the room'],
          ['Time zone', c.tz],
          ['Opens', s.join?.opensAt ? fmtDateTime(s.join.opensAt) : 'When the trainer arrives'],
        ]),
      ),
    );

    const outcomesCard = card(
      lt('Learning outcomes'),
      outcomes.length
        ? h(
            'ul',
            { class: 'check-list' },
            outcomes.map(o =>
              h(
                'li',
                {},
                icon(o.done ? 'check-circle' : 'clock', { size: 20 }),
                h('span', {}, o.text),
                o.done ? chip(lt('Covered'), 'covered', 'check') : null,
              ),
            ),
          )
        : h('p', { class: 'muted' }, lt('No outcomes were added for this class.')),
    );

    const rules = card(
      lt('Rules for this class'),
      kvList([
        ['Waiting room', WAIT[c.policy.waitingRoom] || c.policy.waitingRoom],
        ['Recording', REC[c.policy.recording] || c.policy.recording],
        ['Chat', CHAT[c.policy.chat] || c.policy.chat],
        ['Late joining', LATE[c.policy.lateJoin] || c.policy.lateJoin],
        ['Private messages', c.policy.privateChat ? 'Allowed to trainers' : 'Off'],
        ['Audio only', c.policy.audioOnlyAllowed ? 'Allowed on a weak connection' : 'Not allowed'],
        [
          'How it is run',
          {
            large: 'Large class (media server, learners listen and watch)',
            broadcast: 'Streamed on YouTube',
          }[c.policy.mediaTier] || 'Interactive',
        ],
        ['Seats', `${c.policy.maxParticipants} including trainers`],
        ['Replay kept for', `${c.policy.replayDays} days`],
        ['Download', c.policy.downloadAllowed ? 'Learners may download' : 'Watch online only'],
      ]),
    );

    const mat = card(
      lt('Materials'),
      materials.length
        ? h(
            'ul',
            { class: 'rows' },
            materials
              .filter(m => m.status !== 'removed')
              .map(m =>
                h(
                  'li',
                  {},
                  bubble('file'),
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, m.title),
                    h(
                      'div',
                      { class: 'sub' },
                      lt('Version {a} · {b}', { a: m.currentVersion, b: fmtBytes(m.size) }),
                    ),
                  ),
                  actionButton(
                    'Open file',
                    async () => {
                      const r = await api.post(`${S}/materials/${m.id}/link`);
                      window.open(r.url, '_blank', 'noopener');
                    },
                    { kind: 'secondary', small: true },
                  ),
                ),
              ),
          )
        : empty({
            icon: 'file',
            title: lt('No materials yet'),
            text: staff
              ? lt('Upload files from the Materials tab inside the room.')
              : lt('Your trainer has not shared files yet.'),
          }),
    );

    const trail = history.length
      ? card(
          lt('Schedule changes'),
          h(
            'ul',
            { class: 'rows' },
            history.map(x =>
              h(
                'li',
                {},
                bubble('clock'),
                h(
                  'div',
                  { class: 'grow' },
                  h('div', { class: 'title' }, x.reason || x.kind || lt('Changed')),
                  h(
                    'div',
                    { class: 'sub' },
                    `${fmtDateTime(x.from || x.oldStart)} → ${fmtDateTime(x.to || x.newStart)}`,
                  ),
                ),
              ),
            ),
          ),
        )
      : null;

    const controls = staff
      ? card(
          lt('Trainer controls'),
          h(
            'div',
            { class: 'stack' },
            h(
              'div',
              { class: 'row' },
              editable && lead
                ? button(lt('Reschedule class'), { icon: 'calendar', onclick: () => reschedule(s) })
                : null,
              editable ? button(lt('Edit details'), { icon: 'pencil', onclick: () => editDetails(c) }) : null,
              lead ? button(lt('Add trainers'), { icon: 'users', onclick: () => editStaff(c) }) : null,
              lead && editable
                ? button(lt('Arrange a substitute'), { icon: 'user', onclick: () => substitute() })
                : null,
              editable
                ? button(lt('Repeat this class'), { icon: 'refresh', onclick: () => repeat(c) })
                : null,
              button(lt('Link to timetable'), { icon: 'link', onclick: () => linkTimetable(c) }),
              button(lt('Invite an observer'), { icon: 'eye', onclick: () => invite() }),
            ),
            editable && lead
              ? h(
                  'div',
                  { class: 'row' },
                  button(lt('Cancel this class'), {
                    kind: 'danger-outline',
                    icon: 'x',
                    onclick: () => cancel(s),
                  }),
                )
              : null,
          ),
        )
      : null;

    mount(
      box,
      head,
      ...notices,
      h(
        'div',
        { class: 'grid-2' },
        h(
          'div',
          { class: 'stack' },
          me.role === 'student' && !staff ? classCompanion({ session: s, outcomes, materials }) : null,
          overview,
          outcomesCard,
          mat,
          trail,
        ),
        h('div', { class: 'stack' }, controls, rules),
      ),
    );
  }

  // ----- trainer actions
  async function reschedule(s) {
    const v = await formDialog({
      title: lt('Reschedule class'),
      text: lt('Everyone on the cohort is told the new time.'),
      submitLabel: 'Move the class',
      fields: [
        {
          name: 'start',
          label: lt('New start'),
          type: 'datetime-local',
          value: toLocalInput(s.plannedStart),
          required: true,
        },
        {
          name: 'mins',
          label: lt('Length in minutes'),
          type: 'number',
          value: s.durationMin,
          required: true,
          min: 15,
          max: 240,
        },
        { name: 'reason', label: lt('Reason'), required: true, minLength: 5, hint: lt('Learners see this.') },
      ],
    });
    if (!v) return;
    try {
      const st = fromLocalInput(v.start);
      await api.post(`${S}/reschedule`, {
        startAt: new Date(st).toISOString(),
        endAt: new Date(st + v.mins * MIN).toISOString(),
        reason: v.reason,
      });
      toast(lt('Class moved. Learners have been told.'), { tone: 'success' });
      load();
    } catch (e) {
      toast(e.message === 'schedule_conflict' ? lt('That time clashes with another class.') : e.plain, {
        tone: 'error',
      });
    }
  }
  async function cancel(s) {
    const ok = await confirmDialog({
      title: lt('Cancel this class?'),
      text: lt(
        'Everyone on the cohort will be told it is cancelled. This cannot be undone, but you can create a new class.',
      ),
      confirmLabel: 'Cancel the class',
      cancelLabel: 'Keep the class',
      danger: true,
    });
    if (!ok) return;
    const v = await formDialog({
      title: lt('Why is it cancelled?'),
      fields: [
        { name: 'reason', label: lt('Reason'), required: true, minLength: 5, hint: lt('Learners see this.') },
      ],
      submitLabel: 'Send cancellation',
      danger: true,
    });
    if (!v) return;
    try {
      await api.post(`${S}/cancel`, { reason: v.reason });
      toast(lt('Class cancelled.'), { tone: 'success' });
      load();
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }
  async function editDetails(c) {
    const v = await formDialog({
      title: lt('Edit class details'),
      submitLabel: 'Save details',
      fields: [
        { name: 'title', label: lt('Title'), value: c.title, required: true, minLength: 3 },
        { name: 'description', label: lt('Description'), value: c.description, multiline: true },
        {
          name: 'outcomes',
          label: lt('Learning outcomes (one per line)'),
          value: (c.outcomes || []).join('\n'),
          multiline: true,
          rows: 4,
        },
      ],
    });
    if (!v) return;
    try {
      await api.patch(`/api/v1/classes/${c.id}`, {
        title: v.title,
        description: v.description,
        outcomes: v.outcomes
          .split('\n')
          .map(x => x.trim())
          .filter(Boolean),
      });
      toast(lt('Details saved.'), { tone: 'success' });
      load();
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }
  async function trainerOptions() {
    return (await api.get('/api/v1/b3/lookup/trainers').catch(() => ({ items: [] }))).items.filter(
      t => t.value !== me.id,
    );
  }
  async function editStaff(c) {
    const opts = await trainerOptions();
    const co = selectField(lt('Co-trainer'), [{ value: '', label: lt('None') }, ...opts], {
      value: c.coIds?.[0] || '',
    });
    const as = selectField(lt('Assessor'), [{ value: '', label: lt('None') }, ...opts], {
      value: c.assessorIds?.[0] || '',
    });
    let dlg;
    dlg = openDialog({
      title: lt('Trainers for this class'),
      body: h(
        'div',
        {},
        h(
          'p',
          { class: 'muted' },
          lt('A co-trainer can run the room with you. An assessor can watch and mark quizzes.'),
        ),
        co.el,
        as.el,
      ),
      actions: [
        button(lt('Cancel'), { onclick: () => dlg.close() }),
        actionButton(
          'Save trainers',
          async () => {
            await api.put(`/api/v1/classes/${c.id}/staff`, {
              coIds: co.value() ? [co.value()] : [],
              assessorIds: as.value() ? [as.value()] : [],
            });
            toast(lt('Trainers saved.'), { tone: 'success' });
            dlg.close();
            load();
          },
          { kind: 'primary' },
        ),
      ],
    });
  }
  async function substitute() {
    const opts = await trainerOptions();
    const who = selectField(lt('Substitute trainer'), opts, {});
    const why = textField(lt('Reason'), {
      required: true,
      hint: lt('At least 5 characters. An administrator approves it.'),
    });
    let dlg;
    dlg = openDialog({
      title: lt('Arrange a substitute'),
      body: h('div', {}, who.el, why.el),
      actions: [
        button(lt('Cancel'), { onclick: () => dlg.close() }),
        actionButton(
          'Ask for a substitute',
          async () => {
            if (why.value().length < 5) {
              why.error(lt('Write at least 5 characters.'));
              return;
            }
            await api.post(`${S}/substitute`, { substituteId: who.value(), reason: why.value() });
            toast(lt('Sent to an administrator for approval.'), { tone: 'success' });
            dlg.close();
          },
          { kind: 'primary' },
        ),
      ],
    });
  }
  async function repeat(c) {
    const v = await formDialog({
      title: lt('Repeat this class'),
      text: lt('New classes keep the same time of day. Any that clash are skipped.'),
      submitLabel: 'Create repeats',
      fields: [
        { name: 'freq', label: lt('Every (weekly or daily)'), value: 'weekly', required: true },
        {
          name: 'count',
          label: lt('How many more times'),
          type: 'number',
          value: 3,
          required: true,
          min: 1,
          max: 30,
        },
      ],
    });
    if (!v) return;
    try {
      const r = await api.post(`/api/v1/classes/${c.id}/recurrence`, {
        freq: v.freq === 'daily' ? 'daily' : 'weekly',
        count: v.count,
      });
      toast(lt('{a} created, {b} skipped.', { a: r.created?.length ?? 0, b: r.skipped?.length ?? 0 }), {
        tone: 'success',
      });
      load();
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }
  async function linkTimetable(c) {
    const v = await formDialog({
      title: lt('Link to the timetable'),
      fields: [{ name: 'ref', label: lt('Timetable reference'), required: true }],
      submitLabel: 'Link class',
    });
    if (!v) return;
    try {
      const r = await api.post(`/api/v1/classes/${c.id}/timetable-link`, { ref: v.ref });
      toast(
        r.official
          ? lt('Confirmed on the timetable.')
          : lt('Linked, but the timetable has not confirmed it yet.'),
        { tone: r.official ? 'success' : 'info' },
      );
      load();
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }
  async function invite() {
    const who = await api.get('/api/v1/b3/lookup/students').catch(() => ({ items: [] }));
    const pick = selectField(lt('Person to invite'), who.items, {});
    const out = h('div');
    let dlg;
    dlg = openDialog({
      title: lt('Invite an observer'),
      body: h(
        'div',
        {},
        h(
          'p',
          { class: 'muted' },
          lt(
            'An observer can watch and listen. They use one of the seats. The link works once and expires after an hour.',
          ),
        ),
        pick.el,
        out,
      ),
      actions: [
        button(lt('Close'), { onclick: () => dlg.close() }),
        actionButton(
          'Create invitation',
          async () => {
            const r = await api.post(`${S}/invites`, { role: 'observer', userId: pick.value(), ttlMin: 60 });
            mount(
              out,
              h(
                'div',
                { class: 'notice-box' },
                h('p', {}, lt('Share this code with them:')),
                h(
                  'div',
                  { class: 'code-line' },
                  h('code', {}, r.token),
                  button(lt('Copy code'), {
                    kind: 'secondary',
                    small: true,
                    onclick: async () =>
                      toast((await copyText(r.token)) ? lt('Copied.') : lt('Select the code and copy it.')),
                  }),
                ),
              ),
            );
          },
          { kind: 'primary' },
        ),
      ],
    });
  }

  function downloadIcs(s, c) {
    const f = t => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//MAU Business College//Live Class//EN',
      'BEGIN:VEVENT',
      `UID:${s.id}@measur`,
      `DTSTAMP:${f(Date.now())}`,
      `DTSTART:${f(s.plannedStart)}`,
      `DTEND:${f(s.plannedEnd)}`,
      `SUMMARY:${s.title}`,
      `DESCRIPTION:Join from the MAU Business College live class page.`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const a = h('a', {
      href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })),
      download: `${s.title}.ics`,
    });
    a.click();
  }

  try {
    await load();
  } catch (e) {
    mount(box, errorBox(e, load));
  }
  const p = poller(() => load().catch(() => {}), 20000, { immediate: false });
  scope.add(() => p.stop());
}
