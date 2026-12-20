// Messaging: what the college sends to people (in-app, e-mail, SMS, WhatsApp), whether it arrives, whether it is too much,
// and whether the wording is clear. Five sub-tabs: Send, Did it arrive, Too much or too late, Wording and languages, Phone messages.
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { chip } from '../../ui/chip.js';
import { button, actionButton } from '../../ui/button.js';
import { confirmDialog, formDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';
import { grid, lookup } from '../../tools/kit.js';
import {
  checkList,
  sectioned,
  tiles,
  note,
  level,
  whenAt,
  mins,
  yesNo,
  save,
  live,
  row,
  warnNote,
  pc,
} from '../../tools/watch.js';

const list = v => (Array.isArray(v) ? v.join(', ') : v);
const TYPE = t => String(t || '').replace(/[._]/g, ' ');

// ---------- 1. Send ----------
function send() {
  const cohort = h(
    'select',
    { class: 'select', 'aria-label': lt('Group of students') },
    h('option', { value: '' }, lt('Choose a group')),
  );
  lookup('cohorts').then(items =>
    items.forEach(i => cohort.append(h('option', { value: i.value }, i.label))),
  );
  const attend = h('input', {
    class: 'input',
    type: 'number',
    min: 0,
    max: 100,
    placeholder: '75',
    'aria-label': lt('Attendance below (%)'),
  });
  const absent = h('input', {
    class: 'input',
    type: 'number',
    min: 1,
    max: 100,
    placeholder: '3',
    'aria-label': lt('Absences at least'),
  });
  const unopened = h('input', { type: 'checkbox', id: 'unopened' });
  const title = h('input', { class: 'input', type: 'text', maxlength: 120, 'aria-label': lt('Title') });
  const body = h('textarea', { class: 'input', rows: 4, maxlength: 1000, 'aria-label': lt('Message') });
  const out = h('div', { class: 'stack' });
  const query = () => {
    const q = new URLSearchParams({ cohortId: cohort.value });
    if (attend.value) q.set('maxAttendancePct', attend.value);
    if (absent.value) q.set('minAbsences', absent.value);
    if (unopened.checked) q.set('unopenedMaterials', 'true');
    return q;
  };
  const preview = async () => {
    if (!cohort.value) {
      out.replaceChildren(warnNote(lt('Choose a group first.')));
      return;
    }
    try {
      const r = await api.get('/api/v1/b8/comms/segment?' + query());
      out.replaceChildren(
        h('p', {}, lt('{a} students would get this message.', { a: (r.rows || []).length })),
        h(
          'div',
          { class: 'pill-list' },
          (r.rows || []).slice(0, 60).map(x => h('span', { class: 'chip chip-neutral' }, x.name)),
        ),
      );
    } catch (e) {
      out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };
  const sendIt = async () => {
    if (!title.value.trim() || !body.value.trim()) {
      out.replaceChildren(warnNote(lt('Write a title and a message.')));
      return;
    }
    if (
      !(await confirmDialog({
        title: lt('Send this message?'),
        text: lt('It goes to every student who matches. It cannot be taken back.'),
        confirmLabel: lt('Send'),
      }))
    )
      return;
    const b = { cohortId: cohort.value, title: title.value.trim(), body: body.value.trim() };
    if (attend.value) b.maxAttendancePct = Number(attend.value);
    if (absent.value) b.minAbsences = Number(absent.value);
    const r = await save(() => api.post('/api/v1/b8/comms/segment/send', b), lt('Message sent'));
    if (r)
      out.replaceChildren(
        note(lt('Sent to {a} students.', { a: r.sent ?? r.count ?? r.result?.sent ?? '' })),
      );
  };
  const announce = card(
    lt('Write to a group of students'),
    h(
      'div',
      { class: 'stack' },
      note(
        lt(
          'Choose a group, then narrow it down if you wish. For example: students below 75% attendance who have not opened the notes.',
        ),
      ),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, lt('Group')), cohort),
      h(
        'div',
        { class: 'grid-2' },
        h(
          'label',
          { class: 'field' },
          h('span', { class: 'field-label' }, lt('Only those with attendance below (%)')),
          attend,
        ),
        h(
          'label',
          { class: 'field' },
          h('span', { class: 'field-label' }, lt('Only those with at least this many absences')),
          absent,
        ),
      ),
      h(
        'label',
        { class: 'check-inline', for: 'unopened' },
        unopened,
        ' ',
        lt('Only those who have not opened the class notes'),
      ),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, lt('Title')), title),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, lt('Message')), body),
      row(
        actionButton(lt('Who would get it?'), preview),
        actionButton(lt('Send'), sendIt, { kind: 'primary' }),
      ),
      out,
    ),
  );

  const prep = live('/api/v1/b8/comms/prep-digest', (r, box, reload) => {
    box.append(
      grid(
        r.rows || [],
        [
          { label: lt('Class'), get: x => x.title },
          { label: lt('Starts'), get: x => whenAt(x.start) },
          { label: lt('Students'), get: x => x.roster },
          { label: lt('Expected to be absent'), get: x => x.expectedAbsent },
          { label: lt('Files still in draft'), get: x => x.draftFiles },
          { label: lt('Open requests'), get: x => x.openRequests },
        ],
        { emptyText: lt('No classes tomorrow.') },
      ),
    );
    if ((r.rows || []).length)
      box.append(
        actionButton(lt('Send this to every trainer now'), async () => {
          if (
            !(await confirmDialog({
              title: lt('Send tomorrow’s summary?'),
              text: lt(
                'Each trainer gets their own classes. It is normally sent automatically every evening.',
              ),
              confirmLabel: lt('Send'),
            }))
          )
            return;
          await save(() => api.post('/api/v1/b8/comms/prep-digest/send', {}), lt('Sent'), reload);
        }),
      );
  });
  const weekly = card(
    lt('Weekly summary'),
    h(
      'div',
      { class: 'stack' },
      note(lt('Each person’s week in one message: their classes, what is due, what they missed.')),
      actionButton(lt('Send this week’s summary now'), async () => {
        if (
          !(await confirmDialog({
            title: lt('Send the weekly summary to everyone?'),
            text: lt('It is normally sent automatically once a week.'),
            confirmLabel: lt('Send to everyone'),
          }))
        )
          return;
        await save(() => api.post('/api/v1/b8/comms/weekly-summary/send', {}), lt('Summaries sent'));
      }),
    ),
  );
  const wording = (() => {
    const text = h('textarea', { class: 'input', rows: 5, 'aria-label': lt('Text to check') });
    const out2 = h('div', { class: 'stack' });
    return card(
      lt('Is this easy to read?'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'Paste a message before you send it. Short sentences and plain words reach more people, especially on a phone.',
          ),
        ),
        text,
        actionButton(
          lt('Check the wording'),
          async () => {
            const r = await save(
              () => api.post('/api/v1/b8/comms/plain-language', { text: text.value }),
              lt('Checked'),
            );
            const x = r?.result;
            if (x)
              out2.replaceChildren(
                tiles([
                  [lt('Reading ease'), x.score],
                  [lt('Words'), x.words],
                  [lt('Sentences'), x.sentences],
                  [lt('Words per sentence'), x.avgSentence],
                ]),
                (x.notes || []).length
                  ? h(
                      'ul',
                      {},
                      x.notes.map(n => h('li', {}, n)),
                    )
                  : note(lt('This reads clearly.')),
              );
          },
          { kind: 'primary' },
        ),
        out2,
      ),
    );
  })();
  return h(
    'div',
    { class: 'stack' },
    announce,
    card(lt('Tomorrow’s classes, for trainers'), prep.el),
    weekly,
    wording,
  );
}

// ---------- 2. Did it arrive? ----------
function delivery() {
  const bounces = live('/api/v1/b8/comms/bounces', (r, box, reload) => {
    box.append(
      note(lt('An e-mail address that bounced is switched off so the college does not keep writing to it.')),
    );
    box.append(
      grid(
        r.rows || [],
        [
          { label: lt('Address'), get: x => x.address },
          { label: lt('Reason'), get: x => x.reason },
          { label: lt('Switched off since'), get: x => whenAt(x.at) },
          {
            label: '',
            get: x =>
              button(lt('Switch on again'), {
                small: true,
                onclick: async () => {
                  if (
                    !(await confirmDialog({
                      title: lt('Write to {a} again?', { a: x.address }),
                      text: lt('Only do this if the address has been fixed.'),
                      confirmLabel: lt('Switch on'),
                    }))
                  )
                    return;
                  await save(
                    () => api.post('/api/v1/b8/comms/bounces/lift', { address: x.address }),
                    lt('Switched on'),
                    reload,
                  );
                },
              }),
          },
        ],
        { emptyText: lt('No address is switched off.') },
      ),
    );
    box.append(
      button(lt('Switch off an address'), {
        onclick: async () => {
          const v = await formDialog({
            title: lt('Switch off an e-mail address'),
            fields: [
              { name: 'address', label: lt('E-mail address'), required: true, type: 'email' },
              {
                name: 'kind',
                label: lt('Kind (hard = never arrives, soft = mailbox full)'),
                value: 'hard',
                required: true,
              },
              { name: 'reason', label: lt('Reason'), value: '' },
            ],
            submitLabel: lt('Switch off'),
          });
          if (v)
            await save(
              () =>
                api.post('/api/v1/b8/comms/bounces', {
                  address: v.address,
                  kind: v.kind,
                  reason: v.reason || undefined,
                }),
              lt('Address switched off'),
              reload,
            );
        },
      }),
    );
  });
  const checks = [
    {
      id: 'health',
      title: lt('State of e-mail'),
      why: lt(
        'How many e-mails were delivered, are waiting, failed or were skipped because the person opted out.',
      ),
      path: '/api/v1/b9/comms/email-health',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 7, min: 1, max: 90 }],
      count: r =>
        (r.rows || []).filter(x => /fail|bounce|queued/i.test(x.state)).reduce((n, x) => n + x.count, 0),
      countWord: n => lt('{a} not delivered', { a: n }),
      summary: r =>
        r.oldestQueuedMin
          ? lt('The oldest waiting e-mail has been queued for {a}.', { a: mins(r.oldestQueuedMin) })
          : r.summary,
      cols: [
        { label: lt('State'), get: r => r.state },
        { label: lt('Messages'), get: r => r.count },
        { label: lt('Share'), get: r => `${r.sharePct}%` },
      ],
      good: lt('No e-mail has been sent in this period.'),
    },
    {
      id: 'backlog',
      title: lt('E-mail stuck in the queue'),
      why: lt('E-mail that has waited longer than it should, by kind of message.'),
      path: '/api/v1/b5/comms/email-backlog',
      filters: [{ name: 'limit', label: lt('Show up to'), value: 60, min: 10, max: 500 }],
      count: r => r.backlog || 0,
      summary: r =>
        lt('{a} waiting too long; {b} background jobs pending.', { a: r.backlog, b: r.pendingJobs }),
      cols: [
        { label: lt('Kind'), get: r => TYPE(r.type) },
        { label: lt('Total'), get: r => r.total },
        { label: lt('Waiting too long'), get: r => r.queuedOld },
        { label: lt('Skipped (opted out)'), get: r => r.skipped },
        { label: lt('Other'), get: r => r.other },
      ],
      good: lt('No e-mail is stuck.'),
    },
    {
      id: 'delivery',
      title: lt('Which messages get read'),
      why: lt(
        'For each kind of message: how many were sent, how many were read, and how many e-mails arrived.',
      ),
      path: '/api/v1/b8/comms/delivery-analytics',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 30, min: 1, max: 180 }],
      count: r => (r.rows || []).filter(x => x.sent >= 10 && x.readPct < 30).length,
      countWord: n => lt('{a} kinds rarely read', { a: n }),
      cols: [
        { label: lt('Kind'), get: r => TYPE(r.type) },
        { label: lt('Sent'), get: r => r.sent },
        { label: lt('Read'), get: r => `${r.readPct}%` },
        { label: lt('E-mails delivered'), get: r => r.emailDelivered },
        { label: lt('E-mails not delivered'), get: r => r.emailOther },
      ],
      good: lt('No messages in this period.'),
    },
    {
      id: 'gap',
      title: lt('Students who were not told about a class'),
      why: lt('Classes where some enrolled students received no notification at all.'),
      path: '/api/v1/b8/comms/coverage-gap',
      filters: [{ name: 'hours', label: lt('Classes in the last (hours)'), value: 24, min: 1, max: 168 }],
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Students'), get: r => r.roster },
        { label: lt('Not told'), get: r => r.missed },
        { label: lt('Who'), get: r => list(r.names) },
      ],
      good: lt('Every student was told about their classes.'),
    },
    {
      id: 'stale',
      title: lt('Messages still unread after a few hours'),
      why: lt(
        'Messages that matter (like “class starts now”) lose their point if they are not read quickly.',
      ),
      path: '/api/v1/b8/comms/stale',
      filters: [{ name: 'afterHours', label: lt('Unread after (hours)'), value: 2, min: 1, max: 72 }],
      cols: [
        { label: lt('Kind'), get: r => TYPE(r.type) },
        { label: lt('Still unread'), get: r => r.stale },
      ],
      good: lt('Nothing important is waiting unread.'),
    },
    {
      id: 'escalation',
      title: lt('People who ignore important messages'),
      why: lt('Someone has not opened a message about their own class. A call or an SMS may work better.'),
      path: '/api/v1/b8/comms/quiet-escalation',
      filters: [{ name: 'slaHours', label: lt('Unread for (hours)'), value: 2, min: 1, max: 72 }],
      cols: [
        { label: lt('Person'), get: r => r.person },
        { label: lt('Kind'), get: r => TYPE(r.type) },
        { label: lt('Unread for (hours)'), get: r => r.ageH },
      ],
      good: lt('Everyone has read their important messages.'),
    },
    {
      id: 'ics',
      title: lt('Calendar feeds nobody uses'),
      why: lt(
        'Every person can put their timetable in their phone calendar. This shows who set it up and who stopped using it.',
      ),
      path: '/api/v1/b5/comms/ics-hygiene',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 60, min: 7, max: 365 }],
      count: r => r.needAttention || 0,
      summary: r => lt('{a} calendar links, {b} need attention.', { a: r.linksTotal, b: r.needAttention }),
      cols: [
        { label: lt('Person'), get: r => r.name },
        { label: lt('Role'), get: r => r.role },
        { label: lt('State'), get: r => r.status },
        { label: lt('Last used'), get: r => whenAt(r.lastAt) },
        { label: lt('Times used'), get: r => r.uses },
      ],
      good: lt('No calendar link needs attention.'),
    },
  ];
  return h(
    'div',
    { class: 'stack' },
    card(lt('Did it arrive?'), checkList(checks, { open: ['health'] }).el),
    card(lt('E-mail addresses switched off'), bounces.el),
  );
}

// ---------- 3. Too much, or at the wrong time ----------
function tooMuch() {
  const checks = [
    {
      id: 'volume',
      title: lt('How many messages, by kind'),
      why: lt('A kind of message that spikes far above its usual level is probably a loop.'),
      path: '/api/v1/b9/comms/volume',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 14, min: 1, max: 90 }],
      count: r => (r.rows || []).filter(x => x.burstRatio > 5).length,
      countWord: n => lt('{a} spiked', { a: n }),
      cols: [
        { label: lt('Kind'), get: r => TYPE(r.type) },
        { label: lt('Total'), get: r => r.total },
        { label: lt('Per day'), get: r => r.perDay },
        { label: lt('Busiest day'), get: r => r.peakDay },
        { label: lt('That day'), get: r => r.peakCount },
        { label: lt('Spike (× the usual)'), get: r => r.burstRatio },
      ],
    },
    {
      id: 'noisy',
      title: lt('Classes that send the most'),
      why: lt('A class where each person gets very many notifications trains people to ignore all of them.'),
      path: '/api/v1/b9/comms/noisy-classes',
      filters: [
        { name: 'sinceDays', label: lt('Look back (days)'), value: 30, min: 1, max: 180 },
        { name: 'top', label: lt('Show top'), value: 15, min: 3, max: 100 },
      ],
      count: () => 0,
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Notifications'), get: r => r.notifications },
        { label: lt('People'), get: r => r.audience },
        { label: lt('Per person'), get: r => r.perPerson },
        { label: lt('Main kinds'), get: r => list(r.topTypes) },
      ],
    },
    {
      id: 'burst',
      title: lt('The same message again and again'),
      why: lt('One person getting the same title several times in a few minutes.'),
      path: '/api/v1/b9/comms/same-title-burst',
      filters: [
        { name: 'minCount', label: lt('At least (times)'), value: 4, min: 2, max: 50 },
        { name: 'windowMin', label: lt('Within (minutes)'), value: 10, min: 1, max: 120 },
        { name: 'sinceDays', label: lt('Look back (days)'), value: 7, min: 1, max: 60 },
      ],
      cols: [
        { label: lt('Person'), get: r => r.name },
        { label: lt('Title'), get: r => r.title },
        { label: lt('Times'), get: r => r.count },
        { label: lt('First'), get: r => whenAt(r.first) },
        { label: lt('Kind'), get: r => TYPE(r.type) },
      ],
      good: lt('Nobody got the same message repeatedly.'),
    },
    {
      id: 'quiet',
      title: lt('Messages sent at night'),
      why: lt('Messages between night hours wake people up. Most should wait until morning.'),
      path: '/api/v1/b5/comms/quiet-hours',
      filters: [
        { name: 'days', label: lt('Look back (days)'), value: 14, min: 1, max: 90 },
        { name: 'from', label: lt('Night starts (hour)'), value: 22, min: 0, max: 23 },
        { name: 'to', label: lt('Night ends (hour)'), value: 6, min: 0, max: 23 },
      ],
      count: r => (r.rows || []).filter(x => x.night > 0).length,
      summary: r => lt('Night is {a}.', { a: r.window }),
      cols: [
        { label: lt('Kind'), get: r => TYPE(r.type) },
        { label: lt('At night'), get: r => r.night },
        { label: lt('All'), get: r => r.total },
        { label: lt('Night share'), get: r => `${r.pct}%` },
        { label: lt('People woken'), get: r => r.people },
      ],
      good: lt('No message was sent at night.'),
    },
    {
      id: 'audience',
      title: lt('Who receives each kind of message'),
      why: lt('A kind meant for trainers that mostly reaches students is a sign of a wrong audience.'),
      path: '/api/v1/b9/comms/audience-mix',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 30, min: 1, max: 180 }],
      count: r => (r.rows || []).filter(x => x.flag).length,
      cols: [
        { label: lt('Kind'), get: r => TYPE(r.type) },
        { label: lt('Total'), get: r => r.total },
        { label: lt('Students'), get: r => `${r.studentPct}%` },
        { label: lt('Trainers'), get: r => `${r.trainerPct}%` },
        { label: lt('Administrators'), get: r => `${r.adminPct}%` },
        { label: lt('Note'), get: r => r.flag },
      ],
    },
    {
      id: 'unread',
      title: lt('People with a mountain of unread messages'),
      why: lt('Anyone with dozens unread has stopped looking. Important things get lost among them.'),
      path: '/api/v1/b9/comms/unread-backlog',
      filters: [{ name: 'minUnread', label: lt('At least (unread)'), value: 20, min: 5, max: 1000 }],
      cols: [
        { label: lt('Person'), get: r => r.name },
        { label: lt('Role'), get: r => r.role },
        { label: lt('Unread'), get: r => r.unread },
        { label: lt('Oldest (days)'), get: r => r.oldestDays },
        { label: lt('Mostly about'), get: r => TYPE(r.topType) },
      ],
      good: lt('Nobody has a large pile of unread messages.'),
    },
    {
      id: 'mute',
      title: lt('What people switch off'),
      why: lt('Kinds of message that many people mute. Those that cannot be muted are marked.'),
      path: '/api/v1/b9/comms/mute-coverage',
      count: () => 0,
      summary: r =>
        lt('{a} people have e-mail off; {b} have muted something, out of {c}.', {
          a: r.emailOff,
          b: r.withMutes,
          c: r.people,
        }),
      cols: [
        { label: lt('Muted kind'), get: r => TYPE(r.type) },
        { label: lt('People'), get: r => r.people },
        { label: lt('Cannot be muted'), get: r => yesNo(r.mandatory) },
      ],
      good: lt('Nobody has muted anything.'),
    },
    {
      id: 'readlat',
      title: lt('How quickly each kind is read'),
      why: lt('The usual wait before a message is opened, and the share still unread after a day.'),
      path: '/api/v1/b5/comms/read-latency',
      count: () => 0,
      cols: [
        { label: lt('Kind'), get: r => TYPE(r.type) },
        { label: lt('Read'), get: r => r.read },
        { label: lt('Usual wait'), get: r => mins(r.medianMin) },
        { label: lt('Slowest 1 in 10'), get: r => mins(r.p90Min) },
        { label: lt('Unread after a day'), get: r => `${r.unread24h}%` },
      ],
      good: lt('No messages have been read yet.'),
    },
    {
      id: 'lead',
      title: lt('How early to send a class reminder'),
      why: lt(
        'Reminders sent too close to the start are read after the class began. This finds the best lead time.',
      ),
      path: '/api/v1/b5/comms/lead-time',
      count: () => 0,
      summary: r => r.recommendation,
      cols: [
        { label: lt('Sent before class'), get: r => r.bucket },
        { label: lt('Messages'), get: r => r.n },
        {
          label: lt('Read before the start'),
          get: r => (r.readBeforePct == null ? '—' : `${r.readBeforePct}%`),
        },
        { label: lt('Usual delay to read'), get: r => mins(r.medianReadAfterMin) },
      ],
    },
    {
      id: 'priority',
      title: lt('What a person should read first'),
      why: lt('The college’s own ranking of notifications by how much they matter right now.'),
      path: '/api/v1/b8/comms/priority',
      count: () => 0,
      cols: [
        { label: lt('Priority'), get: r => r.score },
        { label: lt('Notification'), get: r => r.title },
        { label: lt('Why'), get: r => r.why },
      ],
      good: lt('Nothing is waiting for you.'),
    },
  ];
  const sendTime = (() => {
    const cohort = h(
      'select',
      { class: 'select', 'aria-label': lt('Group of students') },
      h('option', { value: '' }, lt('Choose a group')),
    );
    lookup('cohorts').then(items =>
      items.forEach(i => cohort.append(h('option', { value: i.value }, i.label))),
    );
    const out = h('div', { class: 'stack' });
    return card(
      lt('When does this group read messages?'),
      h(
        'div',
        { class: 'stack' },
        note(lt('Hours of the day when the group is most active. Send important messages then.')),
        h(
          'div',
          { class: 'row-actions' },
          cohort,
          actionButton(
            lt('Show the best hours'),
            async () => {
              if (!cohort.value) return;
              try {
                const r = await api.get(
                  '/api/v1/b8/comms/send-time?cohortId=' + encodeURIComponent(cohort.value),
                );
                out.replaceChildren(
                  grid(
                    (r.rows || []).filter(x => x.rank <= 6),
                    [
                      {
                        label: lt('Best hours, in order'),
                        get: x => `${String(x.hour).padStart(2, '0')}:00`,
                      },
                      { label: lt('Activity'), get: x => x.score },
                      { label: lt('Rank'), get: x => x.rank },
                    ],
                    { emptyText: lt('Not enough activity to tell yet.') },
                  ),
                );
              } catch (e) {
                out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
              }
            },
            { kind: 'primary' },
          ),
        ),
        out,
      ),
    );
  })();
  return h(
    'div',
    { class: 'stack' },
    card(lt('Too much, or at the wrong time'), checkList(checks, { open: ['volume'] }).el),
    sendTime,
  );
}

// ---------- 4. Wording and languages ----------
function wordingAndLanguages() {
  const lang = live('/api/v1/b8/comms/language', (r, box) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('Language used for me'), x.lang],
        [lt('Chosen by'), x.source],
        [lt('How sure'), x.confidence != null ? pc(x.confidence * 100) : '—'],
      ]),
    );
  });
  const render = (() => {
    const key = h('input', {
      class: 'input',
      type: 'text',
      value: 'class.starting_soon',
      'aria-label': lt('Message name'),
    });
    const out = h('div', { class: 'stack' });
    return card(
      lt('See a message in your language'),
      h(
        'div',
        { class: 'stack' },
        note(lt('Type the name of a message to see how it reads for you.')),
        h(
          'div',
          { class: 'row-actions' },
          key,
          actionButton(
            lt('Show'),
            async () => {
              const r = await save(
                () => api.post('/api/v1/b8/comms/language/render', { key: key.value.trim() }),
                lt('Shown'),
              );
              if (r)
                out.replaceChildren(
                  h('blockquote', {}, r.result?.text ?? r.result?.rendered ?? JSON.stringify(r.result || r)),
                );
            },
            { kind: 'primary' },
          ),
        ),
        out,
      ),
    );
  })();
  const checks = [
    {
      id: 'leaks',
      title: lt('Messages with a gap in them'),
      why: lt(
        'A message that went out with something like “{name}” still showing means a placeholder was not filled in.',
      ),
      path: '/api/v1/b9/comms/template-leaks',
      filters: [{ name: 'sinceDays', label: lt('Look back (days)'), value: 30, min: 1, max: 180 }],
      cols: [
        { label: lt('Kind'), get: r => TYPE(r.type) },
        { label: lt('Messages affected'), get: r => r.leaks },
        { label: lt('Example'), get: r => r.example },
        { label: lt('Last'), get: r => whenAt(r.lastSeen) },
      ],
      good: lt('No message went out with a gap in it.'),
      fix: lt('Ask a developer to fill the missing value for that kind of message.'),
    },
    {
      id: 'translation',
      title: lt('How much is translated'),
      why: lt('Each area of the system, and how much of it is still in English only.'),
      path: '/api/v1/b5/comms/translation-coverage',
      count: r => r.untranslated || 0,
      countWord: n => lt('{a} not translated', { a: n }),
      summary: r => lt('{a} sentences in all, {b} still in English.', { a: r.keys, b: r.untranslated }),
      cols: [
        { label: lt('Area'), get: r => r.prefix },
        { label: lt('Sentences'), get: r => r.keys },
        { label: lt('Still English'), get: r => r.same },
        { label: lt('Translated'), get: r => `${r.coveragePct}%` },
      ],
      limit: 40,
    },
    {
      id: 'readiness',
      title: lt('How ready each class is'),
      why: lt('A score for how prepared each upcoming class is, with the next thing to do.'),
      path: '/api/v1/b8/comms/readiness',
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Readiness'), get: r => `${r.score}%` },
        { label: lt('Next step'), get: r => r.next },
      ],
      good: lt('No upcoming classes.'),
    },
  ];
  return h(
    'div',
    { class: 'stack' },
    card(lt('Language used for you'), lang.el),
    render,
    card(lt('Wording and translation checks'), checkList(checks, { open: ['leaks'] }).el),
  );
}

// ---------- 5. Phone messages (SMS and WhatsApp) ----------
function phone() {
  const cfg = live('/api/v1/b12/channels/config', (r, box, reload) => {
    const x = r.result || {};
    const one = (ch, label, fields) => {
      const on = x[ch]?.approved,
        ready = x.ready?.[ch];
      return h(
        'div',
        { class: 'stack' },
        h('h3', {}, label),
        h(
          'div',
          { class: 'row-actions' },
          on ? chip(lt('Approved'), 'covered', 'check') : chip(lt('Not approved'), 'waiting', 'clock'),
          ready
            ? chip(lt('Ready to send'), 'covered', 'check')
            : chip(lt('Not ready: details missing'), 'waiting', 'clock'),
        ),
        row(
          button(lt('Enter the provider details'), {
            onclick: async () => {
              const v = await formDialog({
                title: lt('{a}: provider details', { a: label }),
                text: lt(
                  'From your provider’s account page. Secret values are never shown again once saved.',
                ),
                fields: fields.map(f => ({ ...f })),
                submitLabel: lt('Save'),
              });
              if (!v) return;
              const body = { channel: ch, approved: !!on };
              fields.forEach(f => {
                if (v[f.name]) body[f.name] = v[f.name];
              });
              await save(() => api.put('/api/v1/b12/channels/config', body), lt('Details saved'), reload);
            },
          }),
          button(on ? lt('Stop approving') : lt('Approve sending'), {
            kind: on ? 'danger-outline' : 'primary',
            onclick: async () => {
              if (
                !(await confirmDialog({
                  title: on ? lt('Stop {a}?', { a: label }) : lt('Approve {a}?', { a: label }),
                  text: on
                    ? lt('No more messages will be sent this way.')
                    : lt(
                        'Messages may cost money and need each person’s consent. Approve only when the contract is in place.',
                      ),
                  confirmLabel: on ? lt('Stop') : lt('Approve'),
                }))
              )
                return;
              await save(
                () => api.put('/api/v1/b12/channels/config', { channel: ch, approved: !on }),
                lt('Saved'),
                reload,
              );
            },
          }),
        ),
      );
    };
    box.append(
      one('sms', lt('SMS'), [
        { name: 'baseUrl', label: lt('Provider address') },
        { name: 'username', label: lt('Account name') },
        { name: 'apiKey', label: lt('Key') },
        { name: 'sender', label: lt('Sender name (up to 11 letters)') },
      ]),
      one('whatsapp', lt('WhatsApp'), [
        { name: 'phoneNumberId', label: lt('Phone number id') },
        { name: 'accessToken', label: lt('Access token') },
        { name: 'templateName', label: lt('Approved message template') },
      ]),
    );
  });
  const mine = live('/api/v1/b12/channels/me', (r, box, reload) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('My phone'), x.phone || lt('Not added')],
        [lt('Sent to me today'), x.sentToday],
        [lt('Most per day'), x.dailyCap],
      ]),
    );
    box.append(
      grid(
        ['sms', 'whatsapp'].map(c => ({ c })),
        [
          { label: lt('Way'), get: o => (o.c === 'sms' ? lt('SMS') : lt('WhatsApp')) },
          { label: lt('The college offers it'), get: o => yesNo(x.available?.[o.c]) },
          { label: lt('I want it'), get: o => yesNo(x.wants?.[o.c]) },
          { label: lt('My number is confirmed'), get: o => yesNo(x.verified?.[o.c]) },
          {
            label: '',
            get: o =>
              x.phone && !x.verified?.[o.c] && x.wants?.[o.c]
                ? button(lt('Enter the code'), {
                    small: true,
                    onclick: async () => {
                      const v = await formDialog({
                        title: lt('Enter the 6-digit code'),
                        text: lt('It was sent to your phone.'),
                        fields: [{ name: 'code', label: lt('Code'), required: true, minLength: 6 }],
                        submitLabel: lt('Confirm'),
                      });
                      if (v)
                        await save(
                          () =>
                            api.post('/api/v1/b12/channels/me/verify', { channel: o.c, code: v.code.trim() }),
                          lt('Number confirmed'),
                          reload,
                        );
                    },
                  })
                : '',
          },
        ],
      ),
    );
    box.append(
      row(
        button(x.phone ? lt('Change my phone and choices') : lt('Add my phone'), {
          kind: 'primary',
          onclick: async () => {
            const v = await formDialog({
              title: lt('Messages to my phone'),
              text: lt(
                'Use the full number with the country code, such as +254712345678. Say yes or no for each way.',
              ),
              fields: [
                { name: 'phone', label: lt('Phone number'), value: x.phone || '', required: true },
                { name: 'sms', label: lt('Send SMS (yes or no)'), value: x.wants?.sms ? 'yes' : 'no' },
                {
                  name: 'whatsapp',
                  label: lt('Send WhatsApp (yes or no)'),
                  value: x.wants?.whatsapp ? 'yes' : 'no',
                },
              ],
              submitLabel: lt('Save'),
            });
            if (v)
              await save(
                () =>
                  api.put('/api/v1/b12/channels/me', {
                    phone: v.phone.trim(),
                    sms: /^y/i.test(v.sms),
                    whatsapp: /^y/i.test(v.whatsapp),
                  }),
                lt('Saved. A code was sent to confirm the number.'),
                reload,
              );
          },
        }),
        x.phone
          ? button(lt('Remove my phone'), {
              kind: 'danger-outline',
              onclick: async () => {
                if (
                  !(await confirmDialog({
                    title: lt('Remove your phone number?'),
                    text: lt('You will stop getting phone messages.'),
                    confirmLabel: lt('Remove'),
                    danger: true,
                  }))
                )
                  return;
                await save(() => api.del('/api/v1/b12/channels/me'), lt('Phone removed'), reload);
              },
            })
          : null,
      ),
    );
  });
  return h(
    'div',
    { class: 'stack' },
    card(lt('Provider set-up'), cfg.el),
    card(lt('My own phone messages'), mine.el),
  );
}

export default async function messaging(ctx) {
  const { root } = ctx;
  root.append(note(lt('What the college sends, whether it arrives, and whether it is too much.')));
  sectioned(
    root,
    ctx,
    [
      { id: 'send', label: lt('Send'), build: () => send() },
      { id: 'arrive', label: lt('Did it arrive?'), build: () => delivery() },
      { id: 'much', label: lt('Too much or too late'), build: () => tooMuch() },
      { id: 'words', label: lt('Wording and languages'), build: () => wordingAndLanguages() },
      { id: 'phone', label: lt('Phone messages'), build: () => phone() },
    ],
    { label: lt('Messaging sections'), idPrefix: 'msg' },
  );
}
