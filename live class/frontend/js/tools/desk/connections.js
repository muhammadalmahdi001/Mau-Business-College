// Class desk, "Connections": who has a poor line and what to ask them, who cannot use camera or microphone and why,
// how heavy the class is on everyone's upload, how the screen is laid out, and one tap to change the class media rules.
import { h, clear } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { selectField } from '../../ui/field.js';
import { confirmDialog } from '../../ui/modal.js';
import { chip } from '../../ui/chip.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import {
  panel,
  group,
  stack,
  figures,
  verdict,
  bar,
  rowsTable,
  secs,
  ms,
  kbps,
  clock,
  percent,
} from './kit.js';

const TIER = { good: 'covered', fair: 'waiting', poor: 'problem' };
const tierWord = t => ({ good: lt('Good'), fair: lt('Fair'), poor: lt('Poor') })[t] || t;
const RECOMMEND = {
  'audio-only': lt('Ask them to turn video off'),
  'lower-video': lt('Ask them to lower video quality'),
  ok: lt('Fine as it is'),
};
const SHARE = {
  cancelled: lt('Cancelled the share'),
  denied: lt('Browser refused'),
  started: lt('Started sharing'),
  declined: lt('Declined'),
};
const MODE = {
  camera_only: lt('Camera only (no microphone)'),
  mic_only: lt('Microphone only (no camera)'),
  listen_only: lt('Listening only'),
};
const REASON = {
  mic_denied: lt('Microphone blocked'),
  cam_denied: lt('Camera blocked'),
  api_missing: lt('Browser cannot do calls'),
  weak_network: lt('Weak network'),
  no_camera: lt('No camera'),
  data_saver: lt('Saving data'),
  chosen: lt('Their choice'),
};

export default function connections(c) {
  const S = `/api/v1/sessions/${c.sid}`;

  // ---- Quality now
  const score = () =>
    panel(c, {
      title: lt('How is the line for the whole class?'),
      why: lt('One score from delay, lost packets and how many people have a poor line.'),
      path: `${S}/b3/quality-score`,
      every: 30,
      draw(r, box) {
        if (r.score == null) return box.append(verdict('info', lt('Not enough measurements yet.'), r.note));
        const tone = r.grade === 'good' ? 'ok' : r.grade === 'fair' ? 'warn' : 'bad';
        box.append(
          verdict(
            tone,
            lt('Class quality is {a} ({b} out of 100).', { a: tierWord(r.grade).toLowerCase(), b: r.score }),
          ),
          figures([
            { label: lt('People measured'), value: r.participants },
            { label: lt('Typical delay'), value: ms(r.medianRttMs) },
            { label: lt('Packets lost'), value: percent(r.meanLossPct) },
            {
              label: lt('On a poor line'),
              value: percent(r.poorSharePct),
              tone: r.poorSharePct > 25 ? 'warn' : undefined,
            },
          ]),
          r.penalties
            ? h('p', { class: 'muted small' }, lt('Points taken off: {a}', { a: r.penalties }))
            : null,
        );
      },
    });

  const people = () =>
    panel(c, {
      title: lt('Each student’s connection'),
      why: lt(
        'Latest reading from each student’s browser. Score is out of 100; a low one means they may freeze or drop.',
      ),
      path: `${S}/b11/quality`,
      every: 20,
      draw(r, box) {
        const res = r.result;
        box.append(
          res.weak
            ? verdict('warn', lt('{a} student(s) have a weak connection.', { a: res.weak }))
            : verdict('ok', lt('Nobody has a weak connection.')),
          rowsTable(
            [...res.rows].sort((a, b) => a.score - b.score),
            [
              { label: lt('Student'), get: x => x.name },
              {
                label: lt('Line'),
                get: x =>
                  chip(tierWord(x.tier), TIER[x.tier] || 'neutral', x.tier === 'poor' ? 'alert' : 'check'),
              },
              { label: lt('Score'), get: x => x.score, align: 'end' },
              { label: lt('Delay'), get: x => ms(x.rttMs), align: 'end' },
              { label: lt('Packets lost'), get: x => percent(x.lossPct), align: 'end' },
            ],
            { emptyText: lt('No readings yet. They arrive once students have joined with video.') },
          ),
        );
      },
    });

  const advice = () =>
    panel(c, {
      title: lt('Who should turn their video off'),
      why: lt('Students whose last ten minutes of readings suggest they cannot keep video going.'),
      path: `${S}/b3/bandwidth-advice`,
      every: 30,
      draw(r, box) {
        const rows = r.advice.filter(a => a.recommend && a.recommend !== 'ok');
        box.append(
          rows.length
            ? verdict(
                'warn',
                lt('Ask {a} student(s) to save data: {b}.', {
                  a: rows.length,
                  b: r.askAudioOnly.join(', ') || '—',
                }),
              )
            : verdict('ok', lt('Nobody needs to change anything.')),
          rowsTable(r.advice, [
            { label: lt('Student'), get: a => a.name },
            { label: lt('Speed'), get: a => kbps(a.kbps), align: 'end' },
            { label: lt('Delay'), get: a => ms(a.rttMs), align: 'end' },
            { label: lt('Packets lost'), get: a => percent(a.lossPct), align: 'end' },
            { label: lt('Readings'), get: a => a.samples, align: 'end' },
            { label: lt('Advice'), get: a => RECOMMEND[a.recommend] || a.recommend },
          ]),
        );
      },
    });

  const blame = () =>
    panel(c, {
      title: lt('Is it the college network or the student?'),
      why: lt(
        'If many students have a poor line in the same minute, the cause is shared. If it is one person, it is their own line.',
      ),
      path: `${S}/b3/network-blame`,
      draw(r, box) {
        box.append(
          r.classWideWindows
            ? verdict(
                'warn',
                lt(
                  'In {a} of {b} minutes, many students had a poor line together. That points to a shared cause.',
                  { a: r.classWideWindows, b: r.windows },
                ),
              )
            : verdict('ok', lt('No shared trouble. Problems are one student at a time.')),
          rowsTable(r.students, [
            { label: lt('Student'), get: s => s.name },
            { label: lt('Poor minutes'), get: s => s.poorWindows ?? s.poor, align: 'end' },
            { label: lt('Of'), get: s => s.windows ?? s.total, align: 'end' },
            { label: lt('Likely cause'), get: s => s.cause || s.verdict || '' },
          ]),
        );
      },
    });

  const summary = () =>
    panel(c, {
      title: lt('Averages for each student'),
      why: lt('Average delay and packet loss over the whole class so far.'),
      path: `${S}/media/quality-summary`,
      draw(r, box) {
        box.append(
          figures([
            {
              label: lt('Media failures'),
              value: r.mediaFailures,
              tone: r.mediaFailures ? 'warn' : undefined,
            },
          ]),
          rowsTable(r.participants, [
            { label: lt('Student'), get: p => p.name },
            { label: lt('Readings'), get: p => p.samples, align: 'end' },
            { label: lt('Average delay'), get: p => ms(p.avgRttMs), align: 'end' },
            { label: lt('Average loss'), get: p => percent(p.avgLossPct), align: 'end' },
            { label: lt('Time on a poor line'), get: p => percent(p.poorShare * 100), align: 'end' },
          ]),
          r.estimates?.note ? h('p', { class: 'muted small' }, r.estimates.note) : null,
        );
      },
    });

  const qualityScreen = () => stack(score(), people(), advice(), blame(), summary());

  // ---- Reconnections
  const stats = () =>
    panel(c, {
      title: lt('Dropped and reconnected'),
      why: lt(
        'How quickly students get back after losing the connection, and how many times the browser had to restart the link.',
      ),
      path: `${S}/b11/reconnect-stats`,
      draw(r, box) {
        box.append(
          figures([
            { label: lt('Recoveries'), value: r.result.recoveries },
            { label: lt('People affected'), value: r.result.people },
            { label: lt('Usual time to return'), value: ms(r.result.medianMs) },
            { label: lt('Slowest'), value: ms(r.result.worstMs) },
          ]),
        );
      },
    });

  const ice = () =>
    panel(c, {
      title: lt('Link restarts'),
      why: lt(
        'When a call link breaks the browser restarts it. Many restarts for the same reason point to a network fault.',
      ),
      path: `${S}/b11/ice-restarts`,
      draw(r, box) {
        const reasons = Object.entries(r.result.byReason);
        box.append(
          figures([
            { label: lt('Restarts'), value: r.result.total },
            { label: lt('People'), value: r.result.people },
          ]),
          reasons.length
            ? rowsTable(reasons, [
                { label: lt('Reason'), get: ([k]) => k.replace(/[_-]/g, ' ') },
                { label: lt('Times'), get: ([, n]) => n, align: 'end' },
              ])
            : h('p', { class: 'muted' }, lt('No link has needed a restart.')),
        );
      },
    });

  const storm = () =>
    panel(c, {
      title: lt('Students who keep dropping'),
      why: lt('Students who reconnected several times close together.'),
      path: `${S}/b4/reconnects`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.students,
            [
              { label: lt('Student'), get: s => s.name },
              { label: lt('Reconnects'), get: s => s.reconnects, align: 'end' },
              { label: lt('Drops'), get: s => s.disconnects, align: 'end' },
              { label: lt('Most in a short time'), get: s => s.worstWindowReconnects, align: 'end' },
              { label: lt('Advice'), get: s => s.advice || '' },
            ],
            { emptyText: lt('Nobody has dropped and reconnected.') },
          ),
        );
      },
    });

  const policy = () =>
    panel(c, {
      title: lt('How long a seat is kept'),
      why: lt('When a student drops, their seat is kept for a while so they can come back.'),
      path: `${S}/b11/disconnect-policy`,
      draw(r, box) {
        const p = r.result;
        box.append(
          figures([
            { label: lt('Quiet period'), value: ms(p.grace), hint: lt('No message shown') },
            { label: lt('Gentle warning after'), value: ms(p.warn) },
            { label: lt('Urgent warning after'), value: ms(p.urgent) },
            { label: lt('Seat at risk after'), value: ms(p.seatRiskMs) },
          ]),
        );
      },
    });

  const dropScreen = () => stack(stats(), ice(), storm(), policy());

  // ---- Devices and permissions
  const perms = () =>
    panel(c, {
      title: lt('Why camera or microphone failed'),
      why: lt('Reports from students’ browsers about permission problems, with what to tell each of them.'),
      path: `${S}/b3/permission-failures`,
      draw(r, box) {
        box.append(
          h('p', {}, lt('{a} student(s) have reported.', { a: r.reports })),
          rowsTable(
            r.reasons,
            [
              { label: lt('Problem'), get: x => x.reason },
              { label: lt('Students'), get: x => x.students, align: 'end' },
              { label: lt('Who'), get: x => x.names },
              { label: lt('What to tell them'), get: x => x.fix },
            ],
            { emptyText: lt('No permission problems reported.') },
          ),
        );
      },
    });

  const census = () =>
    panel(c, {
      title: lt('What devices the class is using'),
      why: lt('Browsers, systems and screen types from the students’ own reports.'),
      path: `${S}/b3/devices`,
      draw(r, box) {
        const dims = [...new Set(r.groups.map(g => g.dimension))];
        box.append(
          h('p', {}, lt('{a} report(s).', { a: r.reports })),
          h(
            'div',
            { class: 'desk-two' },
            dims.map(d =>
              card(
                d,
                h(
                  'div',
                  { class: 'stack' },
                  r.groups
                    .filter(g => g.dimension === d)
                    .map(g => bar(g.value, g.pct, { text: `${g.count} (${g.pct}%)` })),
                ),
                { headingLevel: 'h4' },
              ),
            ),
          ),
        );
      },
    });

  const blocked = () =>
    panel(c, {
      title: lt('Blocked in the browser'),
      why: lt('Students whose browser blocks the microphone or camera.'),
      path: `${S}/b11/permission-summary`,
      draw(r, box) {
        const x = r.result;
        box.append(
          figures([
            { label: lt('Reported'), value: x.reported },
            {
              label: lt('Microphone blocked'),
              value: x.microphoneBlocked.length,
              tone: x.microphoneBlocked.length ? 'warn' : undefined,
            },
            {
              label: lt('Camera blocked'),
              value: x.cameraBlocked.length,
              tone: x.cameraBlocked.length ? 'warn' : undefined,
            },
          ]),
          x.microphoneBlocked.length
            ? h('p', {}, lt('Microphone: {a}', { a: x.microphoneBlocked.map(n => n.name || n).join(', ') }))
            : null,
          x.cameraBlocked.length
            ? h('p', {}, lt('Camera: {a}', { a: x.cameraBlocked.map(n => n.name || n).join(', ') }))
            : null,
        );
      },
    });

  const failures = () =>
    panel(c, {
      title: lt('Device failures during the class'),
      why: lt('Times a camera or microphone stopped working mid-class, and what the system suggested.'),
      path: `${S}/b6/device-failures`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.rows,
            [
              { label: lt('When'), get: x => clock(x.ts ?? x.at) },
              { label: lt('Student'), get: x => x.name },
              { label: lt('What failed'), get: x => x.kind || x.device },
              { label: lt('Error'), get: x => x.error || x.reason },
              { label: lt('Suggested'), get: x => x.advice || x.suggestion },
            ],
            { emptyText: lt('No device has failed.') },
          ),
        );
      },
    });

  const prejoin = () =>
    panel(c, {
      title: lt('Who tested their setup before joining'),
      why: lt('The camera, microphone and speaker test students can run before the class.'),
      path: `${S}/b11/prejoin-status`,
      draw(r, box) {
        const rows = r.result.rows;
        const tested = rows.filter(x => x.tested);
        box.append(
          figures([
            { label: lt('Tested'), value: `${tested.length} / ${rows.length}` },
            { label: lt('Ready'), value: tested.filter(x => x.ready).length, tone: 'ok' },
            { label: lt('Had a problem'), value: tested.filter(x => x.ready === false).length, tone: 'warn' },
          ]),
          rowsTable(
            [...rows].sort((a, b) => Number(b.tested) - Number(a.tested)),
            [
              { label: lt('Student'), get: x => x.name },
              { label: lt('Tested'), get: x => (x.tested ? lt('Yes') : lt('No')) },
              { label: lt('Ready'), get: x => (x.ready == null ? '—' : x.ready ? lt('Yes') : lt('No')) },
              { label: lt('Issues'), get: x => x.issues },
            ],
          ),
        );
      },
    });

  const deviceScreen = () => stack(perms(), blocked(), census(), failures(), prejoin());

  // ---- Who is on reduced media
  const reduced = (title, why, path, cols, emptyText) =>
    panel(c, {
      title,
      why,
      path,
      every: 30,
      draw: (r, box) => box.append(rowsTable(r.result.rows, cols, { emptyText })),
    });

  const modes = () =>
    stack(
      reduced(
        lt('Students on audio only'),
        lt(
          'Students who turned video off to save data or because their line is weak. Attendance is not affected.',
        ),
        `${S}/b11/audio-only`,
        [
          { label: lt('Student'), get: x => x.name },
          { label: lt('Why'), get: x => REASON[x.reason] || x.reason },
          { label: lt('Since'), get: x => clock(x.since) },
        ],
        lt('Nobody is on audio only.'),
      ),
      reduced(
        lt('Students who can only listen or speak'),
        lt('Students whose browser blocked the camera or microphone, so they take part in a smaller way.'),
        `${S}/b11/listen-only`,
        [
          { label: lt('Student'), get: x => x.name },
          { label: lt('How they take part'), get: x => MODE[x.mode] || x.mode },
          { label: lt('Why'), get: x => REASON[x.reason] || x.reason },
        ],
        lt('Everyone can use camera and microphone.'),
      ),
      reduced(
        lt('Muted by themselves'),
        lt('Students who switched their own microphone off.'),
        `${S}/b11/self-mute`,
        [
          { label: lt('Student'), get: x => x.name },
          { label: lt('Microphone'), get: x => (x.state === 'muted' ? lt('Off') : lt('On')) },
          { label: lt('Since'), get: x => clock(x.since) },
        ],
        lt('Nobody has changed their microphone.'),
      ),
      reduced(
        lt('Cameras switched off by students'),
        lt('Students who switched their own camera off.'),
        `${S}/b11/camera`,
        [
          { label: lt('Student'), get: x => x.name },
          { label: lt('Camera'), get: x => (x.state === 'off' ? lt('Off') : lt('On')) },
          { label: lt('Since'), get: x => clock(x.since) },
        ],
        lt('Nobody has changed their camera.'),
      ),
    );

  // ---- Load on the network
  const mesh = () =>
    panel(c, {
      title: lt('How heavy is the class on each upload?'),
      why: lt(
        'In this class every video sender sends a copy to every other person. This shows what that costs and how many cameras are safe.',
      ),
      path: `${S}/b3/mesh-load`,
      every: 30,
      draw(r, box) {
        box.append(
          figures([
            { label: lt('People in the room'), value: r.activeParticipants },
            { label: lt('Links between browsers'), value: r.peerConnectionsTotal },
            { label: lt('Links each browser keeps'), value: r.connectionsPerBrowser },
            { label: lt('Upload with video'), value: kbps(r.uploadWithVideoKbps) },
            { label: lt('Upload, audio only'), value: kbps(r.uploadAudioOnlyKbps) },
            {
              label: lt('Safe cameras at once'),
              value: r.suggestedMaxSimultaneousVideo ?? '—',
              tone: r.suggestedMaxSimultaneousVideo === 0 ? 'warn' : undefined,
            },
          ]),
          verdict('info', r.guidance, r.note),
        );
      },
    });

  const uplink = () =>
    panel(c, {
      title: lt('Can each person’s upload carry their video?'),
      why: lt('Measured upload speed compared with what sending video to everyone needs.'),
      path: `${S}/b6/uplink-budget`,
      draw(r, box) {
        box.append(
          verdict(
            'info',
            lt('{a} camera(s) can safely send at once. Suggested video speed: {b}.', {
              a: r.safeConcurrentVideoPublishers,
              b: kbps(r.recommendedStreamKbps),
            }),
            r.note,
          ),
          rowsTable(r.rows, [
            { label: lt('Person'), get: x => x.name },
            { label: lt('Measured'), get: x => kbps(x.medianKbps), align: 'end' },
            { label: lt('Needed'), get: x => kbps(x.neededKbps), align: 'end' },
            { label: lt('Fits'), get: x => (x.ok == null ? '—' : x.ok ? lt('Yes') : lt('No')) },
            { label: lt('Advice'), get: x => x.advice },
          ]),
        );
      },
    });

  const relay = () =>
    panel(c, {
      title: lt('Relay server for hard networks'),
      why: lt(
        'Some college and mobile networks block direct calls. A relay server lets those students connect.',
      ),
      path: `${S}/b6/turn`,
      draw(r, box) {
        box.append(
          r.configured
            ? verdict('ok', lt('A relay server is set up.'))
            : verdict(
                'warn',
                lt('No relay server is set up.'),
                lt('Students behind strict networks may not be able to connect. {a}', { a: r.reason || '' }),
              ),
        );
      },
    });

  const sync = () =>
    panel(c, {
      title: lt('Sound and picture out of step'),
      why: lt(
        'Browsers measure whether sound arrives before or after the picture. These are the limits that count as a problem.',
      ),
      path: `${S}/b12/avsync/config`,
      draw(r, box) {
        box.append(
          figures([
            { label: lt('Sound early by more than'), value: ms(r.limits.audioAheadMs) },
            { label: lt('Sound late by more than'), value: ms(r.limits.audioBehindMs) },
            { label: lt('Reading every'), value: ms(r.intervalMs) },
            { label: lt('Readings per report'), value: r.samplesPerReport },
          ]),
        );
      },
    });

  const noise = () =>
    panel(c, {
      title: lt('Open microphones with noise'),
      why: lt(
        'Students whose microphone has been on and noisy for a while, usually background noise or an echo.',
      ),
      path: `${S}/b7/audio-idle`,
      query: () => 'idleMin=5&noiseSec=60',
      every: 20,
      draw(r, box) {
        box.append(
          rowsTable(
            r.rows,
            [
              { label: lt('Student'), get: x => x.name },
              { label: lt('Noisy for'), get: x => secs(x.noisySec ?? x.noisyFor) },
              {
                label: lt('Level'),
                get: x => (x.level == null ? '—' : Math.round(x.level * 100) + '%'),
                align: 'end',
              },
            ],
            { emptyText: lt('No open microphone is making noise.') },
          ),
        );
      },
    });

  const cross = () =>
    panel(c, {
      title: lt('Several people talking at once'),
      why: lt('Moments when {a} or more people spoke together for {b} seconds or more.', { a: 3, b: 5 }),
      path: `${S}/b7/crosstalk`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.events,
            [
              { label: lt('When'), get: x => clock(x.ts ?? x.at) },
              { label: lt('People'), get: x => (x.names || x.speakers || []).join?.(', ') ?? x.speakers },
              { label: lt('Seconds'), get: x => x.seconds ?? x.sec, align: 'end' },
            ],
            { emptyText: lt('Nobody talked over each other.') },
          ),
        );
      },
    });

  const loadScreen = () => stack(mesh(), uplink(), relay(), sync(), noise(), cross());

  // ---- Screen layout and sharing
  const layoutOf = (cells, names) => {
    const w = Math.max(...cells.map(x => x.x + x.w), 1);
    const hh = Math.max(...cells.map(x => x.y + x.h), 1);
    return h(
      'div',
      {
        class: 'desk-layout',
        style: { aspectRatio: `${w} / ${hh}` },
        role: 'img',
        'aria-label': lt('Picture of the screen layout'),
      },
      cells.map(x =>
        h(
          'div',
          {
            class: x.role === 'main' ? 'desk-main' : '',
            style: {
              left: `${(x.x / w) * 100}%`,
              top: `${(x.y / hh) * 100}%`,
              width: `${(x.w / w) * 100}%`,
              height: `${(x.h / hh) * 100}%`,
            },
          },
          names.get(x.id) || '',
        ),
      ),
    );
  };

  const layout = () => {
    const names = new Map();
    const box = h('div', { class: 'stack' });
    const draw = async () => {
      clear(box).append(h('p', { class: 'muted' }, lt('Loading…')));
      try {
        const [ro, sp, ga, pin, who] = await Promise.all([
          c.api.get(`${S}/roster`),
          c.api.get(`${S}/b11/layout/speaker`),
          c.api.get(`${S}/b11/layout/gallery`),
          c.api.get(`${S}/b11/pin`),
          c.api.get(`${S}/b11/speaker`),
        ]);
        ro.roster.forEach(m => names.set(m.userId, m.displayName));
        const pinned = pin.result.forced || pin.result.pinned;
        const choose = selectField(
          lt('Show this person to everyone'),
          [
            { value: '', label: lt('Nobody (let the room decide)') },
            ...ro.roster.map(m => ({ value: m.userId, label: m.displayName })),
          ],
          { value: pin.result.forced || '' },
        );
        clear(box).append(
          verdict(
            'info',
            pinned ? lt('{a} is pinned.', { a: names.get(pinned) || pinned }) : lt('Nobody is pinned.'),
            who.result.current
              ? lt('{a} is speaking.', { a: who.result.name || names.get(who.result.current) })
              : lt('Nobody is speaking.'),
          ),
          h(
            'div',
            { class: 'row' },
            choose.el,
            actionButton(
              lt('Show to everyone'),
              async () => {
                await c.api.put(`${S}/b11/pin/forced`, choose.value() ? { userId: choose.value() } : {});
                toast(choose.value() ? lt('Pinned for everyone.') : lt('Pin removed.'));
                draw();
              },
              { kind: 'primary' },
            ),
          ),
          h(
            'div',
            { class: 'desk-two' },
            card(
              lt('Speaker view'),
              h(
                'div',
                { class: 'stack' },
                layoutOf(sp.result.cells, names),
                sp.result.hidden
                  ? h('p', { class: 'muted small' }, lt('{a} more are hidden.', { a: sp.result.hidden }))
                  : null,
              ),
              { headingLevel: 'h4' },
            ),
            card(lt('Gallery view'), layoutOf(ga.result.cells, names), { headingLevel: 'h4' }),
          ),
        );
      } catch (e) {
        clear(box).append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
      }
    };
    draw();
    return {
      el: card(
        lt('How the screen is laid out'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('Pin one person for everyone, for example a speaker or a sign-language interpreter.'),
          ),
          box,
        ),
      ),
      stop() {},
    };
  };

  const shareNow = () =>
    panel(c, {
      title: lt('Screen sharing now'),
      why: lt('Whether someone is sharing their screen, and how it ended each time before.'),
      path: `${S}/b11/share/state`,
      every: 10,
      draw(r, box) {
        const s = r.result;
        box.append(
          s.active
            ? verdict(
                'info',
                lt('{a} is sharing their screen.', { a: s.name || s.by }),
                lt('Since {a}.', { a: clock(s.since) }),
              )
            : verdict('ok', lt('Nobody is sharing.')),
        );
      },
    });

  const shareOutcomes = () =>
    panel(c, {
      title: lt('Screen sharing attempts'),
      why: lt('What happened when students tried to share: started, cancelled, or refused by the browser.'),
      path: `${S}/b11/share/outcomes`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.result.rows,
            [
              { label: lt('When'), get: x => clock(x.at) },
              { label: lt('Student'), get: x => x.name },
              { label: lt('What happened'), get: x => SHARE[x.outcome] || x.outcome },
            ],
            { emptyText: lt('Nobody has tried to share.') },
          ),
        );
      },
    });

  const screenScreen = () => stack(layout(), shareNow(), shareOutcomes());

  // ---- Change the media rules
  const PRESETS = [
    {
      value: 'lecture',
      label: lt('Lecture: trainer speaks, students muted'),
      note: lt('Students’ microphones are off; cameras are optional.'),
    },
    {
      value: 'discussion',
      label: lt('Discussion: everyone may speak'),
      note: lt('Microphones and cameras are open to everyone.'),
    },
    {
      value: 'save-data',
      label: lt('Save data: cameras off'),
      note: lt('For weak networks. Sound and chat continue.'),
    },
    {
      value: 'exam',
      label: lt('Exam: cameras on, microphones off'),
      note: lt('Students are seen but cannot speak.'),
    },
  ];
  const rules = () => {
    const pick = selectField(
      lt('Class media rules'),
      PRESETS.map(p => ({ value: p.value, label: p.label })),
      { value: 'lecture' },
    );
    const note = h('p', { class: 'muted' }, PRESETS[0].note);
    pick.el.querySelector('select')?.addEventListener('change', () => {
      note.textContent = PRESETS.find(p => p.value === pick.value())?.note || '';
    });
    return card(
      lt('Change the media rules for the whole class'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          lt('One choice sets who may use the microphone and camera. It works only while the class is live.'),
        ),
        pick.el,
        note,
        actionButton(
          lt('Apply to the class'),
          async () => {
            const p = PRESETS.find(x => x.value === pick.value());
            const ok = await confirmDialog({
              title: lt('Apply “{a}”?', { a: p.label }),
              text: p.note,
              confirmLabel: lt('Apply'),
            });
            if (!ok) return;
            try {
              await c.api.post(`${S}/b3/media-directive`, { preset: p.value });
              toast(lt('Media rules changed.'));
            } catch (e) {
              toast(e.status === 409 ? lt('The class is not live yet.') : e.plain || e.message, {
                tone: 'error',
              });
            }
          },
          { kind: 'primary' },
        ),
      ),
    );
  };

  const mediaScreen = () => stack(rules());

  return group(
    [
      { id: 'quality', label: lt('Quality'), build: qualityScreen },
      { id: 'drops', label: lt('Drops'), build: dropScreen },
      { id: 'devices', label: lt('Devices'), build: deviceScreen },
      { id: 'modes', label: lt('Reduced media'), build: modes },
      { id: 'load', label: lt('Network load'), build: loadScreen },
      { id: 'screen', label: lt('Screen and sharing'), build: screenScreen },
      { id: 'rules', label: lt('Media rules'), build: mediaScreen },
    ],
    { label: lt('Connections'), prefix: 'desk-conn' },
  );
}
