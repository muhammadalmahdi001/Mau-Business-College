// Proof and drills: rehearsals the college can run to see for itself that the promises hold
// (a class stays separate from another, a failed disk loses nothing, a student cannot see another’s data).
// Each drill is written for a person who is not a developer: what it proves, whether it touches anything, and what the answer means.
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { chip } from '../../ui/chip.js';
import { button, actionButton } from '../../ui/button.js';
import { confirmDialog, formDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';
import { grid } from '../../tools/kit.js';
import {
  sectioned,
  tiles,
  note,
  level,
  whenAt,
  yesNo,
  save,
  live,
  row,
  warnNote,
  ms,
} from '../../tools/watch.js';

// Each drill: where it is, what to call it, what it proves, and whether it must be confirmed first (it works on a copy of the data).
const DRILLS = {
  privacy: {
    title: lt('People’s privacy'),
    lede: lt('Show that private things stay private.'),
    items: [
      {
        path: '/api/v1/b9/proof/class-isolation',
        title: lt('One class cannot see another'),
        proves: lt('A student or trainer in class A cannot read the chat, files or attendance of class B.'),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/camera-neutral',
        title: lt('Cameras start off, nothing is recorded by surprise'),
        proves: lt(
          'Nobody’s camera or microphone is switched on for them, and a student who says no is not recorded.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/biometric-scan',
        title: lt('No face or voice prints are kept'),
        proves: lt('The system stores no biometric data about anyone.'),
      },
      {
        path: '/api/v1/b9/proof/secret-exposure',
        title: lt('No secret is shown to the wrong person'),
        proves: lt('Passwords, keys and tokens never appear in answers sent to a browser.'),
      },
      {
        path: '/api/v1/b9/proof/recording-access',
        title: lt('Only the right people open a recording'),
        proves: lt(
          'A recording can be watched only by people in that class, and every viewing is written down.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/retention-disposal',
        title: lt('Old data really is deleted'),
        proves: lt('Data past its keeping time is removed, and data on legal hold is not.'),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/export-verification',
        title: lt('An export has only what was approved'),
        proves: lt('A data export contains exactly the approved data, and the file cannot be fetched twice.'),
        ask: true,
      },
    ],
  },
  security: {
    title: lt('Attacks'),
    lede: lt('Try to break in, safely, on a copy.'),
    items: [
      {
        path: '/api/v1/b9/proof/injection',
        title: lt('Hostile text is harmless'),
        proves: lt(
          'Code or tricks typed into a name, message or file title are shown as plain text and never run.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/csrf',
        title: lt('A page on another website cannot act for you'),
        proves: lt('A request that did not come from this system’s own pages is refused.'),
      },
      {
        path: '/api/v1/b9/proof/validation-map',
        title: lt('Every page checks what it is given'),
        proves: lt('Every page that changes something refuses wrong or oversized input.'),
      },
      {
        path: '/api/v1/b9/proof/write-authz-matrix',
        title: lt('Only the right role can change things'),
        proves: lt('Each action that changes data is refused to roles that should not do it.'),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/privileged-abuse',
        title: lt('An administrator cannot hide their tracks'),
        proves: lt(
          'Even an administrator’s actions are recorded, and a single administrator cannot approve their own request.',
        ),
      },
      {
        path: '/api/v1/b9/proof/authority-boundary',
        title: lt('Each role stays inside its limits'),
        proves: lt(
          'Trainers, students, auditors and administrators can each do only what their role allows.',
        ),
      },
      {
        path: '/api/v1/b9/proof/duplicate-identity',
        title: lt('Two accounts cannot share one identity'),
        proves: lt('A second account with the same college ID or email is refused.'),
        ask: true,
      },
      {
        path: '/api/v1/b7/drill/authz-matrix',
        title: lt('Try every page as every role'),
        proves: lt(
          'Calls every page as a student, trainer and visitor and lists any that answers when it should refuse.',
        ),
        kind: 'violations',
      },
      {
        path: '/api/v1/b7/drill/hostile-input',
        title: lt('Strange input does not break anything'),
        proves: lt('Very long, empty and odd input leaves the system working.'),
      },
      {
        path: '/api/v1/b7/drill/double-submit',
        title: lt('Pressing a button twice does it once'),
        proves: lt('Sending the same request twice does not create two bookings or two marks.'),
      },
      {
        path: '/api/v1/b7/drill/idempotency',
        title: lt('Repeating a request is safe'),
        proves: lt('A request repeated after a network failure has the same result as the first.'),
      },
      {
        path: '/api/v1/b7/drill/ledger-tamper',
        title: lt('Changing the audit record is noticed'),
        proves: lt('If one entry in the record is altered, the check finds it.'),
      },
    ],
  },
  failures: {
    title: lt('When things break'),
    lede: lt('Show that a failure does not lose anything.'),
    items: [
      {
        path: '/api/v1/b9/proof/internet-loss',
        title: lt('A student’s internet drops'),
        proves: lt(
          'A student who loses connection comes back in with nothing lost, and attendance is still right.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/device-change',
        title: lt('A student changes phone in the middle'),
        proves: lt(
          'Joining from a second device carries on the same attendance without counting them twice.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/notification-failure',
        title: lt('Messages fail to send'),
        proves: lt('When e-mail or phone messages fail, they are tried again and nothing is lost.'),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/storage-unavailable',
        title: lt('The storage is unavailable'),
        proves: lt('If recordings cannot be stored, the class carries on and the person is told.'),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/recording-failure',
        title: lt('A recording stops half-way'),
        proves: lt('The part that was recorded is kept and the class is flagged for follow-up.'),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/store-recovery',
        title: lt('The database file is damaged'),
        proves: lt('The system restores from the last good copy and tells you how much was lost.'),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/audit-write-failure',
        title: lt('The audit record cannot be written'),
        proves: lt(
          'If the audit record cannot be written, the action that needs it is refused rather than done unrecorded.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/migration-rehearsal',
        title: lt('Moving to a new version'),
        proves: lt('A copy of today’s data is moved to the newest version and checked.'),
        ask: true,
      },
      {
        path: '/api/v1/b11/drill/reconnect-race',
        title: lt('Everyone reconnects at once'),
        proves: lt(
          'When the server restarts and everyone comes back in the same second, nobody is lost or doubled.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b11/drill/smtp-outage',
        title: lt('The e-mail server is down'),
        proves: lt('E-mail waits in a queue and is sent when the server returns.'),
        ask: true,
      },
      {
        path: '/api/v1/b11/drill/full-disk',
        title: lt('The disk is full'),
        proves: lt('Recording stops safely, classes carry on, and administrators are warned.'),
        ask: true,
      },
      {
        path: '/api/v1/b11/drill/failover',
        title: lt('The media server fails'),
        proves: lt('Class switches to direct connections without ending.'),
        ask: true,
      },
      {
        path: '/api/v1/b7/drill/restart-rehearsal',
        title: lt('Restart in the middle of class'),
        proves: lt(
          'After a restart, running classes continue and the record continues from where it stopped.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b7/drill/media-failure',
        title: lt('Camera or microphone fails to start'),
        proves: lt('A person whose device is refused is told what to do and stays in the class.'),
      },
    ],
  },
  correctness: {
    title: lt('Numbers are right'),
    lede: lt('Show that what reports say is true.'),
    items: [
      {
        path: '/api/v1/b9/proof/attendance-recompute',
        title: lt('Attendance adds up'),
        proves: lt(
          'Attendance is worked out again from the raw events and agrees with what the reports show.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/audit-coverage',
        title: lt('Every action is in the audit record'),
        proves: lt('Each kind of important action leaves an entry in the audit record.'),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/evidence-delete',
        title: lt('Evidence cannot be deleted quietly'),
        proves: lt('Deleting evidence is refused or leaves a trace.'),
      },
      {
        path: '/api/v1/b9/proof/recording-lifecycle',
        title: lt('A recording’s whole life'),
        proves: lt(
          'From recording to watching to deleting, each step is allowed, recorded and reversible where it should be.',
        ),
        ask: true,
      },
      {
        path: '/api/v1/b9/proof/low-bandwidth',
        title: lt('Slow connections still work'),
        proves: lt('A very slow connection gets audio and a small picture instead of failing.'),
      },
      {
        path: '/api/v1/b7/drill/seat-race',
        title: lt('The last seat goes to one person'),
        proves: lt('When many students press Join for the last seat at once, exactly one gets it.'),
        ask: true,
      },
      {
        path: '/api/v1/b7/drill/sse-fanout',
        title: lt('Live updates reach everyone fast'),
        proves: lt('A change reaches every connected person within a couple of seconds.'),
        filters: [{ name: 'limitMs', label: lt('Allowed delay (ms)'), value: 2000 }],
      },
      {
        path: '/api/v1/b7/drill/load-ramp',
        title: lt('Slower and slower under more load'),
        proves: lt('Sends more and more requests and stops when the answers become too slow.'),
        ask: true,
        filters: [
          { name: 'rounds', label: lt('Rounds'), value: 3 },
          { name: 'p95LimitMs', label: lt('Slowest allowed (ms)'), value: 1500 },
        ],
      },
    ],
  },
};

// ---------- a drill card ----------
function drillCard(d, remember) {
  const out = h('div', { class: 'stack' });
  const inputs = (d.filters || []).map(f => ({
    f,
    el: h('input', { class: 'input', type: 'number', value: f.value, 'aria-label': f.label }),
  }));
  const status = h('span', { class: 'check-badge' }, chip(lt('Not run yet'), 'neutral', 'info'));
  const run = async () => {
    if (
      d.ask &&
      !(await confirmDialog({
        title: d.title + '?',
        text: lt(
          'This rehearsal works on a copy made just for it. Live classes and real data are not touched. It may take a minute.',
        ),
        confirmLabel: lt('Run it'),
      }))
    )
      return;
    const q = inputs.length ? Object.fromEntries(inputs.map(i => [i.f.name, Number(i.el.value)])) : {};
    out.replaceChildren(note(lt('Running…')));
    try {
      const res = await api.post(d.path, q);
      let ok, shown;
      if (d.kind === 'violations') {
        ok = !(res.violations || []).length;
        shown = [
          note(res.summary || ''),
          ok
            ? note(lt('Every page refused what it should.'))
            : grid(res.violations, [
                { label: lt('Page'), get: x => x.route },
                { label: lt('As'), get: x => x.as },
                { label: lt('Should need'), get: x => x.need },
                { label: lt('Answered'), get: x => x.status },
              ]),
        ];
      } else {
        const rows = res.rows || [];
        const failed = rows.filter(x => !/^(pass|ok|true)/i.test(String(x.result))).length;
        ok = failed === 0;
        shown = [
          ok
            ? note(lt('All {a} checks passed.', { a: rows.length }))
            : warnNote(
                lt(
                  '{a} of {b} checks did not pass. The rows marked “Fail” say what was expected and what happened.',
                  { a: failed, b: rows.length },
                ),
              ),
          grid(rows, [
            {
              label: lt('Result'),
              get: x =>
                level(
                  /^(pass|ok|true)/i.test(String(x.result)) ? 'ok' : 'fail',
                  /^(pass|ok|true)/i.test(String(x.result)) ? lt('Pass') : lt('Fail'),
                ),
            },
            { label: lt('Check'), get: x => x.check },
            { label: lt('Expected'), get: x => x.expected },
            { label: lt('What happened'), get: x => x.actual },
          ]),
        ];
      }
      status.replaceChildren(
        ok ? chip(lt('Passed'), 'covered', 'check') : chip(lt('Did not pass'), 'problem', 'alert'),
      );
      out.replaceChildren(...shown);
      remember(d, ok);
    } catch (e) {
      status.replaceChildren(chip(lt('Could not run'), 'problem', 'alert'));
      out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };
  return h(
    'div',
    { class: 'card drill' },
    h('div', { class: 'card-head' }, h('h3', {}, d.title), status),
    h('p', { class: 'muted' }, d.proves),
    inputs.length
      ? h(
          'div',
          { class: 'row-actions' },
          inputs.map(i =>
            h('label', { class: 'field inline' }, h('span', { class: 'field-label' }, i.f.label), i.el),
          ),
        )
      : null,
    row(actionButton(lt('Run it'), run, { kind: 'primary' })),
    out,
  );
}

function drillGroup(key) {
  const g = DRILLS[key];
  const results = new Map();
  const tally = h('p', { class: 'muted', role: 'status' }, lt('Nothing has been run in this visit.'));
  const remember = (d, ok) => {
    results.set(d.path, ok);
    const passed = [...results.values()].filter(Boolean).length;
    tally.textContent = lt('Run this visit: {a}. Passed: {b}. Did not pass: {c}.', {
      a: results.size,
      b: passed,
      c: results.size - passed,
    });
  };
  const runAll = async el => {
    if (
      !(await confirmDialog({
        title: lt('Run all {a} rehearsals?', { a: g.items.length }),
        text: lt('They run one after another on copies of the data. It can take several minutes.'),
        confirmLabel: lt('Run all'),
      }))
    )
      return;
    for (const b of el.querySelectorAll('.drill .btn-primary')) {
      b.click();
      await new Promise(r => setTimeout(r, 50));
      await waitIdle(b.closest('.drill'));
    }
  };
  const el = h('div', { class: 'stack' }, h('p', {}, g.lede), tally);
  el.append(...g.items.map(d => drillCard(d, remember)));
  el.insertBefore(row(button(lt('Run them all'), { onclick: () => runAll(el) })), tally);
  return el;
}
async function waitIdle(card) {
  const t = Date.now();
  while (Date.now() - t < 120000) {
    const s = card.querySelector('.check-badge')?.textContent || '';
    if (!/Not run|Running/.test(s) && !/Running…/.test(card.textContent)) return;
    await new Promise(r => setTimeout(r, 100));
  }
}

// ---------- ready for real use? ----------
function readiness() {
  const gate = live('/api/v1/b9/proof/readiness', (r, box, reload) => {
    box.append(
      h(
        'div',
        { class: 'row-actions' },
        level(/ready|pass/i.test(r.verdict) && !/not/i.test(r.verdict) ? 'ok' : 'watch', r.verdict),
      ),
    );
    box.append(
      tiles([
        [lt('Proofs shown here'), (r.rows || []).length],
        [lt('Done automatically'), yesNo(r.automated)],
        [lt('Independent review'), r.review ? lt('Recorded') : lt('Not yet')],
      ]),
    );
    box.append(
      grid(r.rows || [], [
        { label: lt('Proof'), get: x => x.code },
        {
          label: lt('Result'),
          get: x =>
            level(
              /pass|ok|proved/i.test(x.status) ? 'ok' : /stale|old/i.test(x.status) ? 'watch' : 'missing',
              x.status,
            ),
        },
        {
          label: lt('Last run'),
          get: x => (x.ageDays == null ? lt('Never') : lt('{a} days ago', { a: x.ageDays })),
        },
        { label: lt('Detail'), get: x => x.detail },
      ]),
    );
    box.append(
      note(
        lt(
          'A proof older than 14 days no longer counts: run it again before you tell the board the system is ready.',
        ),
      ),
    );
    if (r.review)
      box.append(
        tiles([
          [lt('Reviewed by'), r.review.reviewer],
          [lt('Scope'), r.review.scope],
          [lt('When'), whenAt(r.review.at)],
        ]),
      );
    box.append(
      button(lt('Record an independent review'), {
        onclick: async () => {
          const v = await formDialog({
            title: lt('Record an independent review'),
            text: lt(
              'Someone outside the team that built this tested it and wrote a report. Record who, what they covered, and the fingerprint (SHA-256) of their report.',
            ),
            fields: [
              { name: 'reviewer', label: lt('Who reviewed'), required: true },
              { name: 'scope', label: lt('What they covered'), required: true },
              {
                name: 'reportSha256',
                label: lt('Fingerprint of the report (64 characters)'),
                required: true,
                minLength: 64,
              },
            ],
            submitLabel: lt('Record review'),
          });
          if (!v) return;
          if (
            !(await confirmDialog({
              title: lt('Record this review?'),
              text: lt('This goes into the audit record under your name.'),
              confirmLabel: lt('Record'),
            }))
          )
            return;
          await save(() => api.post('/api/v1/b9/proof/readiness/review', v), lt('Review recorded'), reload);
        },
      }),
    );
  });
  const script = live('/api/v1/b9/proof/acceptance-script', (r, box) => {
    const x = r.result || {};
    box.append(
      note(
        lt(
          'A script a person can follow on a real phone and laptop to test the things a machine cannot: sound, picture, touch.',
        ),
      ),
    );
    box.append(
      tiles([
        [lt('Lines'), x.lines],
        [lt('Things to check'), x.checks],
        [lt('Fingerprint'), String(x.sha256 || '').slice(0, 12)],
      ]),
    );
    box.append(
      button(lt('Download the script'), {
        onclick: () => window.open('/api/v1/b9/proof/acceptance-script/file', '_blank'),
      }),
    );
  });
  const crash = live('/api/v1/b11/drill/media-crash', (r, box, reload) => {
    const x = r.result || {};
    box.append(
      note(
        x.watching
          ? lt(
              'The system is watching. Now stop the media server on purpose, and see what happens to a live class.',
            )
          : lt(
              'Press Start, then stop the media server during a test class. The system writes down what happened.',
            ),
      ),
    );
    box.append(
      row(
        actionButton(
          x.watching ? lt('Watching…') : lt('Start watching'),
          async () => {
            await save(
              () => api.post('/api/v1/b11/drill/media-crash/start', {}),
              lt('Watching started'),
              reload,
            );
          },
          { kind: 'primary' },
        ),
      ),
    );
    if ((x.history || []).length)
      box.append(
        grid(x.history, [
          { label: lt('When'), get: z => whenAt(z.at) },
          { label: lt('Result'), get: z => z.result || z.verdict },
          { label: lt('Detail'), get: z => z.detail || z.note },
        ]),
      );
  });
  const judge = live('/api/v1/b11/drill/remote/judge', (r, box) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('Passed'), x.passed],
        [lt('Did not pass'), x.failed],
      ]),
    );
    box.append(
      grid(
        x.rows || [],
        [
          { label: lt('Result'), get: z => level(z.pass ? 'ok' : 'fail', z.pass ? lt('Pass') : lt('Fail')) },
          { label: lt('Check'), get: z => z.check },
          { label: lt('Expected'), get: z => z.expected },
          { label: lt('What happened'), get: z => z.actual },
        ],
        { emptyText: lt('No report from another machine yet.') },
      ),
    );
  });
  return h(
    'div',
    { class: 'stack' },
    card(lt('Is the system ready for real use?'), gate.el),
    card(lt('Test by hand'), script.el),
    card(lt('Media server crash test'), crash.el),
    card(lt('Reports from another machine'), judge.el),
  );
}

export default async function evidence(ctx) {
  const { root } = ctx;
  root.append(
    note(
      lt('Rehearsals that prove the system keeps its promises. They run on copies; nothing real is changed.'),
    ),
  );
  sectioned(
    root,
    ctx,
    [
      { id: 'ready', label: lt('Ready for real use?'), build: () => readiness() },
      ...Object.entries(DRILLS).map(([id, g]) => ({ id, label: g.title, build: () => drillGroup(id) })),
    ],
    { label: lt('Proof sections'), idPrefix: 'prf' },
  );
}
