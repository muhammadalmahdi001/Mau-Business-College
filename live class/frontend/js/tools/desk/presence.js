// Class desk, "Who is here": how many are in the room against what you need, who is waiting at the door, who is
// probably still coming, who needs to confirm recording consent, and who has said nothing since they arrived.
import { h } from '../../core/dom.js';
import { actionButton } from '../../ui/button.js';
import { confirmDialog } from '../../ui/modal.js';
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
  mins,
  secs,
  clock,
  percent,
  dayTime,
  plain,
} from './kit.js';

export default function presence(c) {
  const S = `/api/v1/sessions/${c.sid}`;

  const curve = () =>
    panel(c, {
      title: lt('How the class filled up'),
      why: lt('Share of the roster who had joined, minute by minute from the planned start.'),
      path: `${S}/b5/join-curve`,
      draw(r, box) {
        box.append(
          h('p', {}, lt('{a} of {b} students have joined at some point.', { a: r.joinedEver, b: r.roster })),
          ...r.rows.map(x =>
            bar(lt('{a} min in', { a: x.atMin }), x.pct, { text: `${x.joined} (${percent(x.pct)})` }),
          ),
        );
      },
    });

  // ---- Checks before the lesson: consent, duplicate names, two devices

  const cutoff = () =>
    panel(c, {
      title: lt('When to close the door'),
      why: lt('Compares the late minute you have set with how late students usually arrive for this cohort.'),
      path: `${S}/b5/cutoff-advice`,
      draw(r, box) {
        box.append(
          r.samples
            ? verdict(
                'info',
                r.advice || r.note || '',
                lt('Based on {a} earlier arrivals.', { a: r.samples }),
              )
            : verdict('info', lt('Not enough history yet.'), r.note),
          figures([
            { label: lt('Late after'), value: mins(r.currentLateMin) },
            { label: lt('Arrivals to learn from'), value: r.samples },
            ...(r.p90LateMin != null
              ? [{ label: lt('9 in 10 arrive within'), value: mins(r.p90LateMin) }]
              : []),
          ]),
        );
      },
    });

  const suspended = () => {
    const p = panel(c, {
      title: lt('Students who were suspended'),
      why: lt('Students you removed from the room for now. Bring one back when the reason has passed.'),
      path: `${S}/roster`,
      draw(r, box, reload) {
        const rows = r.roster.filter(m => m.state === 'suspended');
        box.append(
          rowsTable(
            rows,
            [
              { label: lt('Student'), get: m => m.displayName },
              { label: lt('Student number'), get: m => m.externalId },
              {
                label: '',
                get: m =>
                  actionButton(
                    lt('Let back in'),
                    async () => {
                      const ok = await confirmDialog({
                        title: lt('Let {a} back in?', { a: m.displayName }),
                        text: lt('The student returns to the room with their seat.'),
                        confirmLabel: lt('Let back in'),
                      });
                      if (!ok) return;
                      await c.api.post(`${S}/members/${m.userId}/unsuspend`, {});
                      toast(lt('{a} is back in the room.', { a: m.displayName }));
                      reload();
                    },
                    { small: true },
                  ),
              },
            ],
            { emptyText: lt('Nobody is suspended.') },
          ),
        );
      },
    });
    return p;
  };

  const arrival = () => stack(curve(), cutoff(), suspended());

  const consent = () =>
    panel(c, {
      title: lt('Recording consent'),
      why: lt('Before a recording starts, everyone present should have seen the notice and confirmed it.'),
      path: `${S}/b4/consent-gate`,
      every: 20,
      draw(r, box) {
        box.append(
          verdict(r.ready ? 'ok' : 'warn', r.verdict, r.recording ? lt('A recording is running now.') : null),
          figures([
            { label: lt('Present'), value: r.present },
            { label: lt('Confirmed'), value: r.acknowledged, tone: 'ok' },
            { label: lt('Not yet'), value: r.missing.length, tone: r.missing.length ? 'warn' : undefined },
          ]),
          r.missing.length
            ? h(
                'div',
                {},
                h('h4', {}, lt('Still to confirm')),
                h(
                  'ul',
                  { class: 'rows' },
                  r.missing.map(m => h('li', {}, m.name)),
                ),
              )
            : null,
        );
      },
    });

  const names = () =>
    panel(c, {
      title: lt('Names that look the same'),
      why: lt('Two people with the same or very close names can be mistaken for each other in the register.'),
      path: `${S}/b4/name-check`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.findings,
            [
              { label: lt('Name'), get: f => f.name },
              { label: lt('Problem'), get: f => f.kind },
              { label: lt('Looks like'), get: f => f.resembles },
            ],
            { emptyText: lt('No two names look alike.') },
          ),
        );
      },
    });

  const devices = () => {
    const p = panel(c, {
      title: lt('Signed in on two devices'),
      why: lt(
        'A student who joins from a second device can fill a second seat. Resetting disconnects every device; the student can join again once.',
      ),
      path: `${S}/b4/multi-device`,
      every: 30,
      draw(r, box, reload) {
        box.append(
          rowsTable(
            r.students,
            [
              { label: lt('Student'), get: s => s.name },
              { label: lt('Times'), get: s => s.times, align: 'end' },
              { label: lt('Devices'), get: s => s.devices, align: 'end' },
              { label: lt('Last seen'), get: s => clock(s.lastAt) },
              {
                label: '',
                get: s =>
                  actionButton(
                    lt('Reset connections'),
                    async () => {
                      const ok = await confirmDialog({
                        title: lt('Reset {a}’s connections?', { a: s.name }),
                        text: lt('Every device is disconnected. {a} can join again from one device.', {
                          a: s.name,
                        }),
                        confirmLabel: lt('Reset'),
                      });
                      if (!ok) return;
                      await c.api.post(`${S}/b4/multi-device/${s.userId}/reset`, {});
                      toast(lt('Connections reset.'));
                      reload();
                    },
                    { small: true },
                  ),
              },
            ],
            { emptyText: lt('Nobody has joined from two devices.') },
          ),
        );
      },
    });
    return p;
  };

  const history = () =>
    panel(c, {
      title: lt('Who joined, left or was moved'),
      why: lt('Every change to who was in the room, in order.'),
      path: `${S}/membership-history`,
      draw(r, box) {
        box.append(
          rowsTable(
            [...r.events].reverse(),
            [
              { label: lt('When'), get: e => clock(e.ts ?? e.at) },
              { label: lt('Who'), get: e => e.name || e.displayName || e.userId },
              {
                label: lt('What happened'),
                get: e => String(e.type || e.event || e.state || '').replace(/[_.]/g, ' '),
              },
              { label: lt('By'), get: e => e.actor || e.by || '' },
            ],
            { emptyText: lt('No changes yet.') },
          ),
        );
      },
    });

  const checks = () => stack(consent(), names(), devices(), history());

  const contribution = () =>
    panel(c, {
      title: lt('What staff have contributed'),
      why: lt(
        'Messages, announcements, questions answered, polls run and minutes of screen sharing, for each staff member.',
      ),
      path: `${S}/b5/contribution`,
      draw(r, box) {
        box.append(
          rowsTable(r.rows, [
            { label: lt('Name'), get: x => x.name },
            { label: lt('Role'), get: x => x.role },
            { label: lt('Messages'), get: x => x.messages, align: 'end' },
            { label: lt('Announcements'), get: x => x.announcements, align: 'end' },
            { label: lt('Answered'), get: x => x.answered, align: 'end' },
            { label: lt('Polls'), get: x => x.polls, align: 'end' },
            { label: lt('Sharing'), get: x => mins(x.shareMin), align: 'end' },
          ]),
        );
      },
    });

  const participation = () =>
    panel(c, {
      title: lt('Polls answered and chat messages'),
      why: lt('A simple count for each student. It is a hint for who to talk to, not a mark.'),
      path: `${S}/participation-summary`,
      draw(r, box) {
        box.append(
          h('p', { class: 'muted' }, r.disclaimer),
          h('p', {}, lt('{a} poll(s) have been run.', { a: r.pollsRun })),
          rowsTable(
            [...r.rows].sort((a, b) => a.pollsAnswered + a.chatMessages - (b.pollsAnswered + b.chatMessages)),
            [
              { label: lt('Student'), get: x => x.name },
              { label: lt('Polls answered'), get: x => `${x.pollsAnswered} / ${r.pollsRun}`, align: 'end' },
              { label: lt('Chat messages'), get: x => x.chatMessages, align: 'end' },
            ],
          ),
        );
      },
    });

  const people = () => stack(participation(), contribution());

  return group(
    [
      { id: 'arrival', label: lt('Arrival'), build: arrival },
      { id: 'checks', label: lt('Checks'), build: checks },
      { id: 'people', label: lt('Taking part'), build: people },
    ],
    { label: lt('Who is here'), prefix: 'desk-presence' },
  );
}
