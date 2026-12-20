// Incident desk: put right what a technical problem broke. After a power cut or network outage it lists students who
// were marked absent or late only because they lost connection and files excuse requests for them in one step; it also
// finds polls someone forgot to close and closes them.
import { h, mount, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { pageHead, card } from '../ui/misc.js';
import { actionButton } from '../ui/button.js';
import { textField } from '../ui/field.js';
import { chip } from '../ui/chip.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import { group, figures, verdict, rowsTable } from '../tools/desk/kit.js';

const STATUS = {
  absent: lt('Marked absent'),
  late: lt('Marked late'),
  left_early: lt('Marked as left early'),
  present: lt('Present'),
};
const say = e => e.plain || e.message;

export default async function incidentDesk({ root }) {
  const body = h('div', { class: 'stack' });
  mount(
    root,
    pageHead({
      title: lt('Incident desk'),
      lede: lt(
        'Fix attendance and polls after something went wrong in a class. Nothing is changed until you confirm.',
      ),
    }),
    body,
  );

  const excusals = () => {
    const box = h('div', { class: 'stack', 'aria-live': 'polite' });
    const load = async () => {
      clear(box).append(
        h('p', { class: 'muted', role: 'status' }, lt('Looking for students affected by an incident…')),
      );
      try {
        const r = await api.get('/api/v1/b9/attend/incident-excusals');
        clear(box).append(
          r.rows.length
            ? verdict(
                'warn',
                lt('{a} student(s) look like they were marked down because of a technical problem.', {
                  a: r.rows.length,
                }),
                lt('Look at each one, then file the requests. A person still approves every request.'),
              )
            : verdict('ok', lt('Nobody needs an excuse for a technical problem.')),
          rowsTable(r.rows, [
            { label: lt('Student'), get: x => x.student },
            { label: lt('Class'), get: x => x.title },
            { label: lt('Marked'), get: x => STATUS[x.status] || x.status },
            { label: lt('Lost connection for'), get: x => lt('{a} min', { a: x.gapMin }), align: 'end' },
            { label: lt('Times dropped'), get: x => x.disconnects, align: 'end' },
            { label: lt('Incident on file'), get: x => x.incidents },
          ]),
          r.rows.length
            ? actionButton(
                lt('File excuse requests for all {a}', { a: r.rows.length }),
                async () => {
                  const ok = await confirmDialog({
                    title: lt('File {a} excuse request(s)?', { a: r.rows.length }),
                    text: lt(
                      'Each is filed as a technical excuse and waits for approval. Marks do not change until someone approves.',
                    ),
                    confirmLabel: lt('File the requests'),
                  });
                  if (!ok) return;
                  try {
                    const res = await api.post('/api/v1/b9/attend/incident-excusals', {});
                    toast(lt('{a} request(s) filed.', { a: res.result.filed }));
                    load();
                  } catch (e) {
                    toast(say(e), { tone: 'error' });
                  }
                },
                { kind: 'primary' },
              )
            : null,
        );
      } catch (e) {
        clear(box).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    load();
    return { el: card(lt('Excuse students hit by a technical problem'), box), stop() {} };
  };

  const polls = () => {
    const box = h('div', { class: 'stack', 'aria-live': 'polite' });
    const limit = textField(lt('Count a poll as forgotten after (minutes)'), {
      type: 'number',
      value: '15',
      min: 1,
      max: 600,
    });
    const load = async () => {
      clear(box).append(h('p', { class: 'muted', role: 'status' }, lt('Looking…')));
      const maxMin = Math.max(1, Math.min(600, Number(limit.value()) || 15));
      try {
        const r = await api.get(`/api/v1/b9/live/poll-left-open?maxMin=${maxMin}`);
        clear(box).append(
          r.rows.length
            ? verdict('warn', lt('{a} poll(s) are still open.', { a: r.rows.length }))
            : verdict('ok', lt('No poll has been left open.')),
          rowsTable(r.rows, [
            { label: lt('Class'), get: x => x.title },
            { label: lt('Poll'), get: x => x.poll },
            { label: lt('Open for'), get: x => lt('{a} min', { a: x.ageMin }), align: 'end' },
            { label: lt('Why it counts'), get: x => x.why },
          ]),
          r.rows.length
            ? actionButton(
                lt('Close all {a}', { a: r.rows.length }),
                async () => {
                  const ok = await confirmDialog({
                    title: lt('Close {a} poll(s)?', { a: r.rows.length }),
                    text: lt('Students can no longer answer them. Answers already given are kept.'),
                    confirmLabel: lt('Close them'),
                  });
                  if (!ok) return;
                  try {
                    const res = await api.post('/api/v1/b9/live/poll-left-open/close', { maxMin });
                    toast(lt('{a} poll(s) closed.', { a: res.result.closed }));
                    load();
                  } catch (e) {
                    toast(say(e), { tone: 'error' });
                  }
                },
                { kind: 'primary' },
              )
            : null,
        );
      } catch (e) {
        clear(box).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    load();
    return {
      el: card(
        lt('Polls left open'),
        h(
          'div',
          { class: 'stack' },
          h('div', { class: 'row' }, limit.el, actionButton(lt('Check again'), load)),
          box,
        ),
      ),
      stop() {},
    };
  };

  const g = group(
    [
      { id: 'excuse', label: lt('Attendance'), build: excusals },
      { id: 'polls', label: lt('Polls'), build: polls },
    ],
    { label: lt('Incident desk'), prefix: 'incident' },
  );
  body.append(g.el);
  return () => g.stop();
}
