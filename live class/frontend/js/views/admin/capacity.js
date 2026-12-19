// Capacity: can the system carry the classes we plan, and what do people's phones and browsers cope with?
// Four sub-tabs: Big classes (media plan), People’s devices, Teaching load, and Release and servers.
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { chip } from '../../ui/chip.js';
import { button, actionButton } from '../../ui/button.js';
import { confirmDialog, formDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';
import { grid, rowsTable, num } from '../../tools/kit.js';
import {
  checkList,
  sectioned,
  tiles,
  note,
  level,
  whenAt,
  mb,
  ms,
  mins,
  yesNo,
  save,
  live,
  row,
  warnNote,
} from '../../tools/watch.js';

const hourOf = s => String(s || '');
const mbps = v => (v == null ? '—' : `${Math.round(v * 10) / 10} Mbps`);

// ---------- 1. Big classes ----------
function bigClasses() {
  // The calculator: type the numbers, read the plan.
  const students = num(lt('Students in one class'), { value: 30, min: 1, max: 2000 });
  const publishers = num(lt('People sending video (trainer, presenters)'), { value: 2, min: 1, max: 50 });
  const kbps = num(lt('Video quality sent (kbps)'), {
    value: 600,
    min: 50,
    max: 8000,
    hint: lt('600 is a clear picture. 250 suits weak connections.'),
  });
  const uplink = num(lt('Upload speed of the trainer’s line (kbps)'), { value: 2000, min: 100, max: 100000 });
  const out = h('div', { class: 'stack' });
  const q = () =>
    `students=${students.value() || 30}&publishers=${publishers.value() || 2}&kbps=${kbps.value() || 600}&uplinkKbps=${uplink.value() || 2000}`;
  const calc = async () => {
    try {
      const r = await api.get('/api/v1/b9/cap/media-architecture?' + q());
      out.replaceChildren(
        h(
          'div',
          { class: 'row-actions' },
          chip(
            lt('Recommended: {a}', {
              a: r.recommendation === 'sfu' ? lt('a media server') : lt('direct connections'),
            }),
            r.recommendation === 'sfu' ? 'info' : 'covered',
            'check',
          ),
        ),
        h('p', {}, r.reasoning),
        grid(r.options || [], [
          {
            label: lt('Way of sending video'),
            get: o =>
              o.name === 'sfu' ? lt('Media server') : o.name === 'mesh' ? lt('Direct connections') : o.name,
          },
          { label: lt('Upload needed from each sender'), get: o => `${o.perPublisherUplinkKbps} kbps` },
          { label: lt('Server traffic out'), get: o => mbps(o.serverEgressMbps) },
          {
            label: lt('Fits the trainer’s line'),
            get: o => level(o.publisherFits ? 'ok' : 'fail', o.publisherFits ? lt('Yes') : lt('No')),
          },
        ]),
        note(
          lt('Direct connections only work for up to {a} people. Beyond that a media server is needed.', {
            a: r.maxMeshParticipants,
          }),
        ),
      );
    } catch (e) {
      out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };
  const planner = card(
    lt('How should video be sent?'),
    h(
      'div',
      { class: 'stack' },
      note(
        lt(
          'With direct connections every sender uploads a copy to every viewer. With a media server each sender uploads once and the server hands it out.',
        ),
      ),
      h('div', { class: 'grid-2' }, students.el, publishers.el, kbps.el, uplink.el),
      row(
        actionButton(lt('Work it out'), calc, { kind: 'primary' }),
        button(lt('Download the decision record'), {
          onclick: () => window.open('/api/v1/b9/cap/media-architecture/record?' + q(), '_blank'),
        }),
      ),
      out,
    ),
  );

  const model = live('/api/v1/b12/arch/capacity-model', (r, box) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('Classes at once'), x.classes],
        [lt('Students per class'), x.perClass],
        [lt('People'), x.people],
        [lt('Video senders'), x.publishers],
        [lt('Traffic in'), mbps(x.ingressMbps)],
        [lt('Traffic out'), mbps(x.egressMbps)],
        [lt('Processor cores needed'), x.mediaCores],
        [lt('Recording space per hour'), `${x.recordingGbPerHour} GB`],
        [lt('Recording space per day'), `${x.recordingGbPerDay} GB`],
      ]),
    );
    if (x.assumptions?.note) box.append(note(x.assumptions.note));
  });

  const checks = [
    {
      id: 'egress',
      title: lt('Server traffic for the classes already booked'),
      why: lt(
        'For each booked class, how much traffic the media server would send out. Over your line’s speed means the class will stutter.',
      ),
      path: '/api/v1/b10/media/egress-capacity',
      filters: [
        { name: 'days', label: lt('Look ahead (days)'), value: 14, min: 1, max: 60 },
        { name: 'kbps', label: lt('Quality (kbps)'), value: 800, min: 50, max: 8000 },
        { name: 'nicMbps', label: lt('Line speed (Mbps)'), value: 1000, min: 10, max: 100000 },
      ],
      count: r => (r.rows || []).filter(x => x.servers > 1).length,
      countWord: n => lt('{a} need more than one server', { a: n }),
      summary: r => r.summary,
      cols: [
        { label: lt('Class'), get: r => r.class },
        { label: lt('Starts'), get: r => hourOf(r.start) },
        { label: lt('Viewers'), get: r => r.viewers },
        { label: lt('Traffic out'), get: r => mbps(r.egressMbps) },
        { label: lt('Traffic in'), get: r => mbps(r.ingressMbps) },
        { label: lt('Servers needed'), get: r => r.servers },
      ],
      good: lt('No class is booked in this period.'),
    },
    {
      id: 'peak',
      title: lt('Busiest hours'),
      why: lt(
        'How many people are in classes at the same time, by weekday and hour, compared with what the system can carry.',
      ),
      path: '/api/v1/b4/capacity/peak-concurrency',
      filters: [
        { name: 'days', label: lt('Look back (days)'), value: 30, min: 1, max: 180 },
        { name: 'capacity', label: lt('Can carry (people)'), value: 100, min: 1, max: 10000 },
      ],
      rows: r => r.slots || [],
      count: r => (r.overCapacity ? 1 : 0),
      countWord: () => lt('Over capacity'),
      summary: r =>
        lt('The busiest moment was {a} people at {b}. The system is set to carry {c}.', {
          a: r.peak,
          b: whenAt(r.peakAt),
          c: r.capacity,
        }),
      cols: [
        { label: lt('Weekday and hour'), get: r => r.slot },
        { label: lt('Most people at once'), get: r => r.peak },
      ],
    },
    {
      id: 'bandwidth',
      title: lt('Internet use through the day'),
      why: lt(
        'Adds up the video of every class that overlaps and compares it with the college’s internet line.',
      ),
      path: '/api/v1/b4/capacity/bandwidth-budget',
      filters: [
        { name: 'days', label: lt('Look ahead (days)'), value: 14, min: 1, max: 60 },
        { name: 'kbps', label: lt('Per stream (kbps)'), value: 250, min: 50, max: 8000 },
        { name: 'budgetMbps', label: lt('College line (Mbps)'), value: 100, min: 1, max: 100000 },
      ],
      rows: r => r.windows || [],
      count: r => (r.windows || []).filter(x => x.over).length,
      countWord: n => lt('{a} times over the line', { a: n }),
      summary: r => lt('{a} classes planned. Peak use {b}.', { a: r.classesPlanned, b: mbps(r.peakMbps) }),
      cols: [
        { label: lt('From'), get: r => whenAt(r.from) },
        { label: lt('To'), get: r => whenAt(r.to) },
        { label: lt('Classes'), get: r => r.classes },
        { label: lt('Streams'), get: r => r.streams },
        { label: lt('Use'), get: r => mbps(r.mbps) },
        { label: lt('Over the line'), get: r => (r.over ? lt('Yes') : '') },
      ],
      good: lt('No classes are booked in this period.'),
    },
    {
      id: 'sfu-egress',
      title: lt('Recordings made on the media server'),
      why: lt('Server-side recordings in progress or finished.'),
      path: '/api/v1/b10/media/egress',
      cols: [
        { label: lt('Class'), get: r => r.session },
        { label: lt('State'), get: r => r.state },
        { label: lt('Recording id'), get: r => r.egressId },
        { label: lt('Note'), get: r => r.note },
      ],
      good: lt('No recording has been made on the media server.'),
    },
    {
      id: 'av',
      title: lt('Sound and picture out of step'),
      why: lt('People whose sound arrives noticeably before or after their picture.'),
      path: '/api/v1/b9/cap/av-sync',
      count: r => (r.rows || []).filter(x => x.verdict && !/ok|good|in sync/i.test(x.verdict)).length,
      cols: [
        { label: lt('Person'), get: r => r.name },
        { label: lt('Readings'), get: r => r.samples },
        { label: lt('Usual difference'), get: r => ms(r.medianMs) },
        { label: lt('Outside the limit'), get: r => `${r.outsidePct}%` },
        { label: lt('Verdict'), get: r => r.verdict },
      ],
      good: lt('No readings yet. They are collected from people in live classes.'),
    },
  ];

  const settings = live('/api/v1/b9/cap/media/settings', (r, box, reload) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('Way video is sent'), x.mode === 'sfu' ? lt('Media server') : lt('Direct connections')],
        [lt('Media server address'), x.sfuUrl || lt('Not set')],
        [lt('Relay (for strict networks)'), x.turn || lt('Not set')],
        [lt('Relay password set'), yesNo(x.turnSecretSet)],
        [lt('Passes are valid for'), mins((x.credentialTtlSec || 0) / 60)],
      ]),
    );
    box.append(
      row(
        button(lt('Change media settings'), {
          kind: 'primary',
          onclick: async () => {
            const v = await formDialog({
              title: lt('Media settings'),
              text: lt('Leave the relay password empty to keep the current one.'),
              fields: [
                {
                  name: 'mode',
                  label: lt('Way video is sent (mesh for direct, sfu for a media server)'),
                  value: x.mode,
                  required: true,
                },
                { name: 'stun', label: lt('Address finder (STUN)'), value: x.stun || '' },
                { name: 'turn', label: lt('Relay (TURN)'), value: x.turn || '' },
                { name: 'sfuUrl', label: lt('Media server address'), value: x.sfuUrl || '' },
                { name: 'turnSecret', label: lt('Relay password (at least 16 characters)'), value: '' },
              ],
              submitLabel: lt('Save settings'),
            });
            if (!v) return;
            const body = { mode: v.mode, stun: v.stun, turn: v.turn, sfuUrl: v.sfuUrl };
            if (v.turnSecret) body.turnSecret = v.turnSecret;
            await save(
              () => api.put('/api/v1/b9/cap/media/settings', body),
              lt('Media settings saved'),
              reload,
            );
          },
        }),
        actionButton(lt('Test that the servers answer'), async () => {
          const res = await save(() => api.post('/api/v1/b9/cap/media/test', {}), lt('Test finished'));
          if (res)
            tested.replaceChildren(
              grid(
                res.rows || [],
                [
                  { label: lt('Server'), get: z => z.url },
                  {
                    label: lt('Answers'),
                    get: z => level(z.ok ? 'ok' : 'fail', z.ok ? lt('Yes') : lt('No')),
                  },
                  { label: lt('Took'), get: z => ms(z.ms) },
                  { label: lt('Reason'), get: z => z.why },
                ],
                { emptyText: lt('No servers are set up to test.') },
              ),
            );
        }),
      ),
    );
  });
  const tested = h('div', { class: 'stack' });
  const sfu = live('/api/v1/b10/media/sfu/status', (r, box) => {
    const x = r.result || {};
    box.append(
      x.configured
        ? chip(lt('Media server is set up'), 'covered', 'check')
        : chip(lt('Media server is not set up'), 'waiting', 'clock'),
    );
    if ((x.missing || []).length) box.append(note(lt('Still needed: {a}.', { a: x.missing.join(', ') })));
  });
  const relayOut = h('div', { class: 'stack' });
  const relay = card(
    lt('Relay for strict networks'),
    h(
      'div',
      { class: 'stack' },
      note(
        lt(
          'Some college and home networks block direct video. A relay (TURN) server carries the video for them. Fill in your relay details to get ready-made files, then apply them.',
        ),
      ),
      actionButton(lt('Prepare relay files'), async () => {
        const v = await formDialog({
          title: lt('Prepare relay files'),
          text: lt(
            'Gives you the settings file for the relay server. Nothing is changed here until you press Apply.',
          ),
          fields: [
            {
              name: 'realm',
              label: lt('Realm (your website name)'),
              required: true,
              placeholder: 'live.example.ac.ke',
            },
            {
              name: 'externalIp',
              label: lt('Public address of the relay server'),
              required: true,
              placeholder: '203.0.113.10',
            },
            { name: 'minPort', label: lt('First port'), type: 'number', value: 49160 },
            { name: 'maxPort', label: lt('Last port'), type: 'number', value: 49300 },
          ],
          submitLabel: lt('Prepare'),
        });
        if (!v) return;
        const res = await save(
          () =>
            api.post('/api/v1/b10/media/turn/plan', {
              ...v,
              minPort: Number(v.minPort),
              maxPort: Number(v.maxPort),
            }),
          lt('Files prepared'),
        );
        if (res)
          relayOut.replaceChildren(
            h(
              'pre',
              { class: 'plain-pre', tabindex: '0' },
              typeof res.result === 'string' ? res.result : JSON.stringify(res.result || res, null, 2),
            ),
            button(lt('Apply to the media settings'), {
              kind: 'primary',
              onclick: async () => {
                if (
                  !(await confirmDialog({
                    title: lt('Apply relay settings?'),
                    text: lt('Browsers will start using this relay straight away.'),
                    confirmLabel: lt('Apply'),
                  }))
                )
                  return;
                await save(
                  () =>
                    api.post('/api/v1/b10/media/turn/apply', { realm: v.realm, externalIp: v.externalIp }),
                  lt('Relay settings applied'),
                );
              },
            }),
          );
      }),
      relayOut,
    ),
  );
  return h(
    'div',
    { class: 'stack' },
    planner,
    card(lt('What the college’s plan needs'), model.el),
    card(lt('Media server'), h('div', { class: 'stack' }, sfu.el, settings.el, tested)),
    relay,
    card(lt('Capacity checks'), checkList(checks, { open: ['egress'] }).el),
  );
}

// ---------- 2. People's devices ----------
function devices() {
  const checks = [
    {
      id: 'browsers',
      title: lt('Which browsers people use'),
      why: lt(
        'Each browser reports which features it has. “Missing required” means class will not work properly for those people.',
      ),
      path: '/api/v1/b9/cap/browser-matrix',
      count: r => (r.rows || []).filter(x => x.fullPct < 100).length,
      countWord: n => lt('{a} browsers with gaps', { a: n }),
      cols: [
        { label: lt('Browser'), get: r => r.browser },
        { label: lt('People'), get: r => r.people },
        { label: lt('Fully supported'), get: r => `${r.fullPct}%` },
        {
          label: lt('Missing, needed'),
          get: r => (Array.isArray(r.missing) ? r.missing.join(', ') : r.missing),
        },
        {
          label: lt('Missing, nice to have'),
          get: r => (Array.isArray(r.optionalMissing) ? r.optionalMissing.join(', ') : r.optionalMissing),
        },
      ],
      good: lt('No browser has reported yet. Readings arrive when people join a class.'),
    },
    {
      id: 'budget',
      title: lt('How phones and laptops cope'),
      why: lt('Groups devices by power and shows how many struggle: long freezes and dropped video frames.'),
      path: '/api/v1/b9/cap/device-budget',
      count: r => (r.rows || []).filter(x => x.strugglingPct > 20).length,
      countWord: n => lt('{a} groups struggling', { a: n }),
      cols: [
        { label: lt('Kind of device'), get: r => r.class },
        { label: lt('People'), get: r => r.people },
        { label: lt('Usual freezing per minute'), get: r => ms(r.medianLongTaskMs) },
        { label: lt('Frames dropped'), get: r => `${r.medianDropPct}%` },
        { label: lt('Struggling'), get: r => `${r.strugglingPct}%` },
      ],
      good: lt('No device has reported yet.'),
      fix: lt(
        'For groups that struggle, offer the lowest video quality and turn off other people’s video by default.',
      ),
    },
    {
      id: 'a11y',
      title: lt('Accessibility problems found on screens'),
      why: lt(
        'Every time a screen is scanned in a real browser, faults for screen readers and keyboards are counted.',
      ),
      path: '/api/v1/b9/cap/a11y',
      count: r => (r.rows || []).filter(x => x.faults > 0).length,
      cols: [
        { label: lt('Screen'), get: r => r.screen },
        { label: lt('Scans'), get: r => r.scans },
        { label: lt('Faults in the latest'), get: r => r.faults },
        { label: lt('Most common fault'), get: r => r.worst },
      ],
      good: lt('No scan has been reported yet.'),
    },
    {
      id: 'material',
      title: lt('Who has opened class files'),
      why: lt('For each file, how much of the class opened it, and who has not.'),
      path: '/api/v1/b9/cap/material-access',
      filters: [{ name: 'sinceDays', label: lt('Look back (days)'), value: 45, min: 1, max: 365 }],
      count: r => (r.rows || []).filter(x => x.openedPct < 50).length,
      countWord: n => lt('{a} files few have opened', { a: n }),
      cols: [
        { label: lt('File'), get: r => r.title },
        { label: lt('Class'), get: r => r.class },
        { label: lt('Opened by'), get: r => `${r.opened} of ${r.roster}` },
        { label: lt('Share'), get: r => `${r.openedPct}%` },
        {
          label: lt('Not opened (first 5)'),
          get: r => (Array.isArray(r.notOpened) ? r.notOpened.join(', ') : r.notOpened),
        },
        { label: lt('Last opened'), get: r => whenAt(r.last) },
      ],
      good: lt('No class files in this period.'),
    },
  ];
  return checkList(checks, { open: ['browsers', 'budget'] }).el;
}

// ---------- 3. Teaching load ----------
function teachingLoad() {
  const checks = [
    {
      id: 'fatigue',
      title: lt('Trainers who may be overloaded'),
      why: lt('Counts hours, long runs of days, evening work and back-to-back classes in the last week.'),
      path: '/api/v1/b4/capacity/fatigue',
      rows: r => r.trainers || [],
      count: r => (r.trainers || []).filter(x => /high|red|overdue/i.test(x.level)).length,
      cols: [
        { label: lt('Trainer'), get: r => r.name },
        { label: lt('Hours this week'), get: r => r.hours },
        { label: lt('Days in a row'), get: r => r.streak },
        { label: lt('After 5 pm (hours)'), get: r => r.eveningHours },
        { label: lt('Back-to-back'), get: r => r.backToBack },
        { label: lt('Level'), get: r => level(r.level) },
      ],
      good: lt('No trainer has classes this week.'),
    },
    {
      id: 'density',
      title: lt('Busy and empty hours'),
      why: lt('Which hours of the week have the most classes, and which working hours are empty.'),
      path: '/api/v1/b4/capacity/density',
      count: () => 0,
      body: (r, el) => {
        el.append(tiles([[lt('Empty working hours'), r.idleWorkingSlots]]));
        el.append(h('h3', {}, lt('Busiest')));
        el.append(
          grid(
            r.busiest || [],
            [
              { label: lt('Weekday and hour'), get: x => x.slot },
              { label: lt('Classes'), get: x => x.classes },
            ],
            { emptyText: lt('No classes yet.') },
          ),
        );
        el.append(h('h3', {}, lt('Empty hours')));
        el.append(
          h(
            'div',
            { class: 'pill-list' },
            (r.idle || []).slice(0, 40).map(s => h('span', { class: 'chip chip-neutral' }, s)),
          ),
        );
      },
    },
    {
      id: 'cancel',
      title: lt('Why classes get cancelled'),
      why: lt('The reasons, how much notice students got, and which weekdays and trainers it happens on.'),
      path: '/api/v1/b4/capacity/cancellations',
      filters: [{ name: 'days', label: lt('Look back (days)'), value: 90, min: 7, max: 365 }],
      count: r => r.total || 0,
      countWord: n => lt('{a} cancelled', { a: n }),
      body: (r, el) => {
        el.append(h('p', {}, r.noticeSummary || ''));
        if (!r.total) return el.append(note(lt('No class was cancelled in this period.')));
        el.append(h('h3', {}, lt('Reasons')), rowsTable(r.reasons || [], { emptyText: '' }));
        el.append(h('h3', {}, lt('Notice given')), rowsTable(r.notice || [], { emptyText: '' }));
        el.append(h('h3', {}, lt('By weekday')), rowsTable(r.weekdays || [], { emptyText: '' }));
        el.append(h('h3', {}, lt('By trainer')), rowsTable(r.leads || [], { emptyText: '' }));
      },
    },
    {
      id: 'workload',
      title: lt('How evenly classes are shared'),
      why: lt('Hours per trainer compared with the average, with suggestions for moving classes.'),
      path: '/api/v1/b3/sched/workload',
      rows: r => r.trainers || [],
      count: r => (r.trainers || []).filter(x => x.flag).length,
      summary: r => r.summaryText,
      cols: [
        { label: lt('Trainer'), get: r => r.name },
        { label: lt('Classes'), get: r => r.classes },
        { label: lt('Hours'), get: r => r.hours },
        { label: lt('Note'), get: r => r.flag },
      ],
      good: lt('No trainer has classes this week.'),
    },
    {
      id: 'clashes',
      title: lt('Students with two classes at once'),
      why: lt('A student cannot be in two classes at the same time.'),
      path: '/api/v1/b3/sched/student-clashes',
      rows: r => r.clashes || [],
      good: lt('No student has two classes at once.'),
    },
    {
      id: 'tight',
      title: lt('Trainers with no gap between classes'),
      why: lt('Back-to-back classes leave no time for a break or for the room to empty.'),
      path: '/api/v1/b3/sched/back-to-back',
      rows: r => r.tight || [],
      good: lt('Every trainer has a gap between classes.'),
    },
    {
      id: 'rooms',
      title: lt('How rooms are used'),
      why: lt('Which rooms are busy and which stand empty.'),
      path: '/api/v1/b3/sched/rooms',
      summary: r => r.text,
      good: lt('No room bookings.'),
    },
  ];
  return checkList(checks, { open: ['fatigue'] }).el;
}

// ---------- 4. Release and servers ----------
function releaseAndServers() {
  const release = live('/api/v1/b9/cap/release', (r, box, reload) => {
    const x = r.result || {};
    box.append(
      h(
        'div',
        { class: 'row-actions' },
        level(
          x.state === 'unchanged' || x.state === 'recorded' ? 'ok' : 'watch',
          lt('State: {a}', { a: x.state }),
        ),
      ),
    );
    box.append(
      tiles([
        [lt('Version'), x.version],
        [lt('Files'), x.files],
        [lt('Last release recorded'), whenAt(x.lastRelease?.at || x.lastRelease)],
        [lt('Added since'), x.changed?.added],
        [lt('Removed since'), x.changed?.removed],
        [lt('Changed since'), x.changed?.modified],
      ]),
    );
    box.append(
      note(lt('Fingerprint of all program files: {a}', { a: String(x.treeHash || '').slice(0, 16) })),
    );
    box.append(
      tiles([
        [lt('Previous release recorded'), yesNo(x.rollbackReady?.previousReleaseRecorded)],
        [lt('Backup in the last 7 days'), yesNo(x.rollbackReady?.backupWithin7Days)],
      ]),
    );
    if (!x.rollbackReady?.backupWithin7Days)
      box.append(warnNote(lt('Make a backup before releasing a new version so you can go back.')));
    box.append(
      button(lt('Record this release'), {
        kind: 'primary',
        onclick: async () => {
          const v = await formDialog({
            title: lt('Record this release'),
            text: lt(
              'Writes down the fingerprint of the program as it is now, so a later change can be noticed.',
            ),
            fields: [
              {
                name: 'notes',
                label: lt('What is in this release'),
                multiline: true,
                required: true,
                minLength: 5,
              },
            ],
            submitLabel: lt('Record'),
          });
          if (v)
            await save(
              () => api.post('/api/v1/b9/cap/release', { notes: v.notes }),
              lt('Release recorded'),
              reload,
            );
        },
      }),
    );
  });
  const arch = live('/api/v1/b12/arch/processes', (r, box) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('This process is'), x.role],
        [lt('Split into several programs'), yesNo(x.split)],
        [lt('Background jobs run inside it'), yesNo(x.inProcessTimers)],
        [lt('Job runner last seen'), x.jobDriverLastSeenMs ? whenAt(x.jobDriverLastSeenMs) : lt('Never')],
      ]),
    );
    if ((x.missing || []).length) box.append(note(lt('Not started yet: {a}.', { a: x.missing.join(', ') })));
    if ((x.processes || []).length) box.append(rowsTable(x.processes));
  });
  const audit = live('/api/v1/b12/arch/audit-service', (r, box, reload) => {
    const x = r.result || {};
    box.append(
      h(
        'div',
        { class: 'row-actions' },
        x.externalSigner
          ? chip(lt('Signed by a separate program'), 'covered', 'check')
          : chip(lt('Signed by this program'), 'waiting', 'clock'),
      ),
    );
    box.append(
      tiles([
        [lt('State'), x.state],
        [lt('Last report'), x.reportAgeMs != null ? mins(x.reportAgeMs / 60000) : '—'],
        [lt('Checked up to'), x.verifiedSeq ?? '—'],
        [lt('Signed up to'), x.signedSeq ?? '—'],
        [lt('Record is at'), x.ledgerSeq],
        [lt('Behind by'), x.lagEvents ?? '—'],
      ]),
    );
    if (x.broken)
      box.append(
        warnNote(lt('The separate program found a break in the audit record at event {a}.', { a: x.broken })),
      );
    box.append(
      button(
        x.externalSigner ? lt('Sign inside this program again') : lt('Hand signing to a separate program'),
        {
          onclick: async () => {
            if (
              !(await confirmDialog({
                title: lt('Change who signs the audit record?'),
                text: x.externalSigner
                  ? lt('This program will sign checkpoints itself again.')
                  : lt(
                      'A separate program, which this one cannot control, will sign checkpoints. It must be running first.',
                    ),
                confirmLabel: lt('Change'),
              }))
            )
              return;
            await save(
              () => api.post('/api/v1/b12/arch/audit-service/mode', { external: !x.externalSigner }),
              lt('Changed'),
              reload,
            );
          },
        },
      ),
    );
  });
  const topo = live('/api/v1/b12/arch/topology', (r, box) => {
    const x = r.result || {};
    box.append(rowsTable(x.parts || []));
    box.append(
      h('h3', {}, lt('Rules to keep to')),
      h(
        'ul',
        {},
        (x.rules || []).map(s => h('li', {}, s)),
      ),
    );
  });
  const findings = live('/api/v1/b9/cap/findings', (r, box, reload) => {
    box.append(h('p', {}, r.summary || ''));
    box.append(
      grid(
        r.rows || [],
        [
          { label: lt('Finding'), get: f => f.title },
          { label: lt('Level'), get: f => level(f.severity) },
          { label: lt('Owner'), get: f => f.owner },
          { label: lt('Status'), get: f => f.status },
          { label: lt('Days left'), get: f => (f.daysLeft == null ? '—' : f.daysLeft) },
          {
            label: '',
            get: f =>
              /closed|fixed/i.test(f.status)
                ? ''
                : button(lt('Close after retest'), {
                    small: true,
                    onclick: async () => {
                      const v = await formDialog({
                        title: lt('Close “{a}”', { a: f.title }),
                        text: lt(
                          'A finding is closed only after someone else tested it again. Paste the fingerprint (SHA-256) of the retest report.',
                        ),
                        fields: [
                          {
                            name: 'outcome',
                            label: lt('Result (fixed or not_fixed)'),
                            value: 'fixed',
                            required: true,
                          },
                          { name: 'retester', label: lt('Who retested'), required: true },
                          {
                            name: 'evidenceSha256',
                            label: lt('Fingerprint of the report'),
                            required: true,
                            minLength: 64,
                            hint: lt('64 letters and digits.'),
                          },
                        ],
                        submitLabel: lt('Close finding'),
                      });
                      if (v)
                        await save(
                          () => api.post('/api/v1/b9/cap/findings/close', { id: f.id, ...v }),
                          lt('Finding updated'),
                          reload,
                        );
                    },
                  }),
          },
        ],
        { emptyText: lt('No security test findings recorded.') },
      ),
    );
    box.append(
      button(lt('Add a finding'), {
        onclick: async () => {
          const v = await formDialog({
            title: lt('Add a finding from a security test'),
            fields: [
              { name: 'title', label: lt('What was found'), required: true, minLength: 5 },
              {
                name: 'severity',
                label: lt('How serious (critical, high, medium, low)'),
                value: 'medium',
                required: true,
              },
              { name: 'source', label: lt('Who found it'), required: true },
              { name: 'owner', label: lt('Who will fix it'), required: true },
            ],
            submitLabel: lt('Add finding'),
          });
          if (v) await save(() => api.post('/api/v1/b9/cap/findings', v), lt('Finding added'), reload);
        },
      }),
    );
  });
  const checks = [
    {
      id: 'topology',
      title: lt('Which part writes what'),
      why: lt('The parts of the system, how many copies run, and which one may write to the data.'),
      path: '/api/v1/b9/cap/process-topology',
      count: () => 0,
      cols: [
        { label: lt('Part'), get: r => r.part },
        { label: lt('Copies'), get: r => r.count },
        { label: lt('Writes'), get: r => r.writes },
        { label: lt('Plan for growth'), get: r => r.plan },
      ],
    },
    {
      id: 'portable',
      title: lt('What is tied to this one computer'),
      why: lt('Things that would need work to move the system to another server.'),
      path: '/api/v1/b9/cap/portability',
      count: () => 0,
      cols: [
        { label: lt('Area'), get: r => r.area },
        { label: lt('Item'), get: r => r.item },
        { label: lt('Detail'), get: r => r.detail },
      ],
    },
  ];
  const drills = [
    [
      '/api/v1/b12/arch/capacity-drill',
      lt('Run the many-classes drill'),
      lt('Starts many pretend classes on a copy to see how far the system goes.'),
    ],
    [
      '/api/v1/b12/arch/ledger-full-disk-drill',
      lt('Run the full-disk drill'),
      lt('Pretends the disk is full and checks that the audit record stays safe.'),
    ],
  ].map(([path, label, text]) => {
    const out = h('div', { class: 'stack' });
    return card(
      label,
      h(
        'div',
        { class: 'stack' },
        note(text),
        actionButton(
          label,
          async () => {
            if (
              !(await confirmDialog({
                title: label + '?',
                text: lt('It works on a copy. Live classes are not affected.'),
                confirmLabel: lt('Run'),
              }))
            )
              return;
            const res = await save(() => api.post(path, {}), lt('Drill finished'));
            if (res)
              out.replaceChildren(
                grid(res.rows || [], [
                  {
                    label: lt('Result'),
                    get: x => level(/pass|ok/i.test(x.result) ? 'ok' : 'fail', x.result),
                  },
                  { label: lt('Check'), get: x => x.check },
                  { label: lt('Expected'), get: x => x.expected },
                  { label: lt('Found'), get: x => x.actual },
                ]),
              );
          },
          { kind: 'primary' },
        ),
        out,
      ),
    );
  });
  return h(
    'div',
    { class: 'stack' },
    card(lt('This version of the program'), release.el),
    card(lt('How the system is split up'), h('div', { class: 'stack' }, arch.el, topo.el)),
    card(lt('Who signs the audit record'), audit.el),
    card(lt('Findings from security tests'), findings.el),
    card(lt('Growth checks'), checkList(checks).el),
    ...drills,
  );
}

export default async function capacity(ctx) {
  const { root } = ctx;
  root.append(note(lt('Can the system carry the classes you plan, and how do people’s devices cope?')));
  sectioned(
    root,
    ctx,
    [
      { id: 'big', label: lt('Big classes'), build: () => bigClasses() },
      { id: 'devices', label: lt('People’s devices'), build: () => devices() },
      { id: 'load', label: lt('Teaching load'), build: () => teachingLoad() },
      { id: 'release', label: lt('Release and servers'), build: () => releaseAndServers() },
    ],
    { label: lt('Capacity sections'), idPrefix: 'cap' },
  );
}
