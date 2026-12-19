// Three more trainer screens for a class:
//   Live monitor   - how the room is doing right now, in plain sentences, refreshed every 15 seconds
//   Plan and share - what students may share, the agenda and its timing, links to lessons in the college LMS
//   After class    - who needs attention, competency, feedback, why students were late or left early
import { h, clear } from '../core/dom.js';
import { card } from '../ui/misc.js';
import { actionButton, button } from '../ui/button.js';
import { chip } from '../ui/chip.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import { grid, run, rowsTable } from './kit.js';

export default function classLive(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const get = p => c.api.get(`${S}/${p}`).catch(() => null);

  // ------------------------------------------------------------ Live monitor
  function monitorScreen() {
    const box = h('div', { class: 'stack' });
    const tile = (title, state, text, extra) =>
      card(title, h('div', { class: 'stack' }, state, h('p', {}, text), extra || null));
    const names = rows =>
      rows
        .slice(0, 8)
        .map(r => r.name)
        .join(', ') + (rows.length > 8 ? lt(' and {a} more', { a: rows.length - 8 }) : '');
    async function refresh() {
      const [quorum, head, ratio, pulse, cadence, hands, silent, arrivals, drop, wait] = await Promise.all(
        [
          'b5/quorum',
          'b5/headroom',
          'b5/staff-ratio',
          'b5/pulse',
          'b5/poll-cadence',
          'b5/hand-backlog',
          'b5/silent-now',
          'b4/expected-arrivals',
          'b5/dropoff',
          'b5/wait-times',
        ].map(get),
      );
      const t = [];
      if (quorum)
        t.push(
          tile(
            lt('Who is here'),
            quorum.met
              ? chip(lt('Enough students'), 'covered', 'check')
              : chip(lt('Not enough yet'), 'waiting', 'clock'),
            lt('{a} of {b} students are here ({c}%).', {
              a: quorum.active,
              b: quorum.roster,
              c: quorum.pct,
            }) +
              (quorum.met
                ? ''
                : ' ' + lt('{a} more are needed to reach {b}%.', { a: quorum.needed, b: quorum.threshold })),
          ),
        );
      if (head)
        t.push(
          tile(
            lt('Seats'),
            head.seatsLeft > 3
              ? chip(lt('Room to spare'), 'covered', 'check')
              : chip(lt('Nearly full'), 'waiting', 'alert'),
            lt('{a} seats are left of {b}.', { a: head.seatsLeft, b: head.max }) +
              (head.fullInMin != null
                ? ' ' + lt('The room fills in about {a} minutes.', { a: head.fullInMin })
                : ''),
          ),
        );
      if (ratio)
        t.push(
          tile(
            lt('Staff for the room'),
            ratio.ok
              ? chip(lt('Enough staff'), 'covered', 'check')
              : chip(lt('Needs more staff'), 'problem', 'alert'),
            ratio.ok
              ? lt('{a} students for {b} staff.', { a: ratio.students, b: ratio.staff })
              : lt('Add {a} more staff to stay within {b} students each.', {
                  a: ratio.extraStaffNeeded,
                  b: ratio.limit,
                }),
          ),
        );
      if (pulse) {
        const n = pulse.counts || {};
        t.push(
          tile(
            lt('How students feel about the pace'),
            pulse.responders
              ? chip(lt('{a} answered', { a: pulse.responders }), 'info', 'info')
              : chip(lt('No answers yet'), 'neutral', 'info'),
            pulse.responders
              ? lt('Too fast: {a}. Unclear: {b}. Too slow: {c}. All fine: {d}.', {
                  a: n.too_fast,
                  b: n.unclear,
                  c: n.too_slow,
                  d: n.ok,
                })
              : lt(
                  'Students can tell you if you are going too fast or if something is unclear. Nobody has in the last {a} minutes.',
                  { a: pulse.windowMin },
                ),
          ),
        );
      }
      if (cadence)
        t.push(
          tile(
            lt('Checking understanding'),
            cadence.due
              ? chip(lt('Time for a quick poll'), 'waiting', 'clock')
              : chip(lt('On track'), 'covered', 'check'),
            lt('Last check was {a} minutes ago.', { a: cadence.minutesSince }),
          ),
        );
      if (hands)
        t.push(
          tile(
            lt('Raised hands'),
            hands.overLimit
              ? chip(lt('Too many waiting'), 'problem', 'alert')
              : hands.waiting
                ? chip(lt('{a} waiting', { a: hands.waiting }), 'waiting', 'clock')
                : chip(lt('None waiting'), 'covered', 'check'),
            hands.waiting
              ? lt('The longest wait is {a} minutes.', { a: hands.oldestMin })
              : lt('No one is waiting to speak.'),
          ),
        );
      if (wait && wait.waiting?.length)
        t.push(
          tile(
            lt('Waiting room'),
            chip(lt('{a} waiting', { a: wait.waiting.length }), 'waiting', 'clock'),
            names(wait.waiting),
          ),
        );
      if (silent)
        t.push(
          tile(
            lt('Quiet students'),
            silent.count
              ? chip(lt('{a} students', { a: silent.count }), 'info', 'info')
              : chip(lt('Everyone has joined in'), 'covered', 'check'),
            silent.count
              ? lt('Have not written, asked or answered for {a} minutes: {b}.', {
                  a: silent.min,
                  b: names(silent.rows),
                })
              : lt('Everyone here has taken part.'),
          ),
        );
      if (arrivals?.students?.length)
        t.push(
          tile(
            lt('Students who may still arrive'),
            chip(lt('{a} students', { a: arrivals.students.length }), 'info', 'info'),
            arrivals.students.filter(s => s.likelihoodPct >= 50).length
              ? lt('Likely to join: {a}.', { a: names(arrivals.students.filter(s => s.likelihoodPct >= 50)) })
              : lt('No one is very likely to join now.'),
          ),
        );
      if (drop && drop.total)
        t.push(
          tile(
            lt('Students who left'),
            chip(lt('{a} left', { a: drop.total }), 'waiting', 'alert'),
            drop.peak ? lt('Most left around minute {a}.', { a: drop.peak.atMin ?? drop.peak }) : '',
          ),
        );
      clear(box).append(...(t.length ? t : [h('p', { class: 'muted' }, lt('Nothing to show yet.'))]));
    }
    refresh();
    const timer = setInterval(refresh, 15000);
    return {
      el: h(
        'div',
        { class: 'stack' },
        h('p', { class: 'muted' }, lt('Updates by itself every 15 seconds.')),
        box,
      ),
      stop: () => clearInterval(timer),
    };
  }

  // ------------------------------------------------------------ Plan and share
  const SURFACES = [
    ['monitor', lt('Whole screen')],
    ['window', lt('One window')],
    ['browser', lt('One browser tab')],
  ];
  function planScreen() {
    // sharing
    const shareBox = h('div');
    const loadShare = () =>
      run(
        shareBox,
        () => c.api.get(`${S}/b11/share/policy`),
        r => {
          const on = new Set(r.result.allowed);
          const boxes = SURFACES.map(([k, label]) => {
            const input = h('input', { type: 'checkbox', checked: on.has(k), id: 'surf-' + k });
            return {
              k,
              input,
              el: h(
                'label',
                { class: 'check', for: 'surf-' + k },
                input,
                h('span', { class: 'check-text' }, h('span', {}, label)),
              ),
            };
          });
          shareBox.append(
            h(
              'div',
              { class: 'stack' },
              h('p', { class: 'muted' }, lt('Choose what students may share when you let them present.')),
              boxes.map(b => b.el),
              actionButton(
                lt('Save'),
                async () => {
                  const allowed = boxes.filter(b => b.input.checked).map(b => b.k);
                  if (!allowed.length)
                    return toast(lt('Allow at least one way to share.'), { tone: 'error' });
                  await c.api.put(`${S}/b11/share/policy`, { allowed });
                  toast(lt('Sharing options saved'), { tone: 'success' });
                },
                { kind: 'primary' },
              ),
            ),
          );
        },
      );

    // agenda
    const agendaText = h('textarea', { class: 'input', rows: '6', 'aria-label': lt('Agenda lines') });
    const agendaOut = h('div', { class: 'stack' });
    const parse = () =>
      agendaText.value
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean)
        .map(l => {
          const m = l.match(/^(.*?)[,;:\-–]\s*(\d+)\s*(?:min\w*)?$/);
          return m ? { title: m[1].trim(), minutes: Number(m[2]) } : { title: l, minutes: 10 };
        });
    const showPlan = plan => {
      clear(agendaOut).append(
        grid(plan.items, [
          { label: lt('Topic'), get: x => x.title },
          { label: lt('Minutes'), get: x => x.minutes },
          { label: lt('Starts at minute'), get: x => x.startsAtMin },
        ]),
        h(
          'p',
          {},
          plan.fits
            ? chip(lt('Fits the class'), 'covered', 'check')
            : chip(lt('Too long for the class'), 'problem', 'alert'),
          ' ',
          lt('{a} of {b} minutes planned.', { a: plan.totalMinutes, b: plan.classMinutes }),
        ),
        ...(plan.warnings || []).map(w => h('p', { class: 'muted' }, w)),
      );
    };
    const preview = async () => {
      const r = await c.api.post(`${S}/b11/agenda-plan`, { items: parse() });
      showPlan(r.result);
    };
    const use = async () => {
      if (
        !(await confirmDialog({
          title: lt('Use this agenda?'),
          text: lt('Students see it in the room straight away.'),
          confirmLabel: lt('Use this agenda'),
        }))
      )
        return;
      const r = await c.api.post(`${S}/b11/agenda-plan`, { items: parse(), save: true });
      showPlan(r.result);
      toast(lt('Agenda saved'), { tone: 'success' });
    };
    (async () => {
      const cur = await get('b11/agenda-plan');
      if (cur?.result?.items?.length) {
        agendaText.value = cur.result.items.map(i => `${i.title}, ${i.minutes}`).join('\n');
        showPlan(cur.result);
      }
    })();

    // LMS lesson links
    const linkBox = h('div');
    const title = h('input', {
      class: 'input',
      type: 'text',
      maxlength: '120',
      'aria-label': lt('Link title'),
    });
    const url = h('input', {
      class: 'input',
      type: 'url',
      placeholder: 'https://',
      'aria-label': lt('Link address'),
    });
    const whenSel = h(
      'select',
      { class: 'input', 'aria-label': lt('When students use it') },
      [
        ['before', lt('Before class')],
        ['during', lt('During class')],
        ['after', lt('After class')],
      ].map(([v, l]) => h('option', { value: v }, l)),
    );
    const loadLinks = () =>
      run(
        linkBox,
        () => c.api.get(`${S}/b12/lms-links`),
        r =>
          linkBox.append(
            grid(
              r.links || [],
              [
                { label: lt('Link'), get: l => l.title },
                {
                  label: lt('When'),
                  get: l =>
                    ({ before: lt('Before class'), during: lt('During class'), after: lt('After class') })[
                      l.when
                    ] || l.when,
                },
                {
                  label: lt('Status'),
                  get: l =>
                    l.health === 'unchecked'
                      ? chip(lt('Not checked'), 'neutral', 'info')
                      : l.health === 'ok'
                        ? chip(lt('Working'), 'covered', 'check')
                        : chip(lt('Not working'), 'problem', 'alert'),
                },
                { label: lt('Opened'), get: l => l.opens ?? 0 },
                {
                  label: '',
                  get: l =>
                    button(lt('Remove'), {
                      small: true,
                      onclick: async () => {
                        await c.api.del(`${S}/b12/lms-links/${l.id}`);
                        loadLinks();
                      },
                    }),
                },
              ],
              { emptyText: lt('No lesson links yet.') },
            ),
          ),
      );
    const addLink = async () => {
      if (title.value.trim().length < 3 || !url.value.trim())
        return toast(lt('Write a title and paste the link.'), { tone: 'error' });
      try {
        await c.api.post(`${S}/b12/lms-links`, {
          title: title.value.trim(),
          url: url.value.trim(),
          when: whenSel.value,
        });
        title.value = '';
        url.value = '';
        toast(lt('Link added'), { tone: 'success' });
        loadLinks();
      } catch (e) {
        toast(
          e.data?.error === 'origin_not_approved'
            ? lt('This website is not on the approved list: {a}. Ask an administrator to approve it.', {
                a: e.data.origin,
              })
            : e.plain || e.message,
          { tone: 'error' },
        );
      }
    };
    loadShare();
    loadLinks();
    return h(
      'div',
      { class: 'stack' },
      card(lt('What students may share'), shareBox),
      card(
        lt('Agenda and timing'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('One topic per line, with its minutes after a comma. For example: Recap, 10'),
          ),
          agendaText,
          h(
            'div',
            { class: 'row' },
            actionButton(lt('Check the timing'), preview),
            actionButton(lt('Use this agenda'), use, { kind: 'primary' }),
          ),
          agendaOut,
        ),
      ),
      card(
        lt('Lesson links'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('Links to lessons in the college LMS. Only addresses the college has approved are accepted.'),
          ),
          h(
            'div',
            { class: 'row' },
            title,
            url,
            whenSel,
            actionButton(lt('Add link'), addLink, { kind: 'primary' }),
          ),
          actionButton(lt('Check that links work'), async () => {
            const r = await c.api.post(`${S}/b12/lms-links/check`, {});
            toast(
              r.broken?.length
                ? lt('{a} links are not working', { a: r.broken.length })
                : lt('All links work'),
              { tone: r.broken?.length ? 'error' : 'success' },
            );
            loadLinks();
          }),
          linkBox,
        ),
      ),
    );
  }

  // ------------------------------------------------------------ After class
  function reviewScreen() {
    const box = h('div', { class: 'stack' });
    const part = (title, text, body) =>
      card(title, h('div', { class: 'stack' }, text ? h('p', { class: 'muted' }, text) : null, body));
    (async () => {
      const [hand, comp, fb, late, early, conf] = await Promise.all(
        [
          'b5/handover',
          'b7/competency',
          'b7/feedback-sentiment',
          'b8/late-causes',
          'b8/early-exits',
          'b8/attendance-confidence',
        ].map(get),
      );
      clear(box);
      if (hand)
        box.append(
          part(
            lt('Students who need attention'),
            lt('Worth a word before the next class.'),
            grid(
              (hand.needAttention || []).filter(s => s.score > 0),
              [
                { label: lt('Student'), get: s => s.name },
                { label: lt('Why'), get: s => s.reasons },
              ],
              { emptyText: lt('No student stands out.') },
            ),
          ),
        );
      if (comp)
        box.append(
          part(
            lt('Competency'),
            comp.outcomes?.length ? null : lt('No outcomes are set for this class yet.'),
            grid(comp.rows || [], [
              { label: lt('Student'), get: r => r.name },
              { label: lt('Outcomes met'), get: r => r.competent },
              { label: lt('Still to do'), get: r => r.outstanding },
              { label: lt('Attempts'), get: r => r.attempts },
              { label: lt('Unit'), get: r => r.unit },
            ]),
          ),
        );
      if (fb)
        box.append(
          part(
            lt('What students wrote'),
            fb.comments
              ? lt('{a} comments: {b} positive, {c} negative.', {
                  a: fb.comments,
                  b: fb.positive,
                  c: fb.negative,
                })
              : lt('No written comments yet.'),
            fb.worst?.length ? rowsTable(fb.worst) : null,
          ),
        );
      if (late)
        box.append(
          part(
            lt('Why students were late'),
            null,
            rowsTable(late.rows, { emptyText: lt('No one was late.') }),
          ),
        );
      if (early)
        box.append(
          part(
            lt('Why students left early'),
            null,
            rowsTable(early.rows, { emptyText: lt('No one left early.') }),
          ),
        );
      if (conf)
        box.append(
          part(
            lt('Attendance records to double-check'),
            lt('Records the system is not sure about.'),
            rowsTable(conf.rows, { emptyText: lt('Every record is solid.') }),
          ),
        );
      if (!box.children.length) box.append(h('p', { class: 'muted' }, lt('Nothing to show yet.')));
    })();
    return box;
  }

  return [
    { value: 'monitor', label: lt('Live monitor'), build: monitorScreen },
    { value: 'plan', label: lt('Plan and share'), build: planScreen },
    { value: 'review', label: lt('After class'), build: reviewScreen },
  ];
}
