// LMS sync: send results and attendance to the college portal safely. Each send is previewed first, shows exactly what
// changed since the last send, and is committed only when an administrator agrees. Also checks that student numbers
// follow the format the portal expects, because one wrong number silently drops a student's marks.
import { h, clear } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { selectField, textField } from '../../ui/field.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { group, figures, verdict, rowsTable } from '../../tools/desk/kit.js';

const say = e =>
  ({
    invalid_pattern: lt('That pattern is not valid.'),
    batch_not_current: lt('New attendance came in since you built this batch. Build it again.'),
  })[e.message] ||
  e.plain ||
  e.message;

export default async function lmsSync({ root }) {
  let cohorts = [];
  try {
    cohorts = (await api.get('/api/v1/cohorts')).cohorts;
  } catch {
    cohorts = [];
  }

  const results = () => {
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    if (!cohorts.length) return { el: verdict('info', lt('There are no cohorts yet.')), stop() {} };
    const pick = selectField(
      lt('Cohort'),
      cohorts.map(c => ({ value: c.cohortId, label: `${c.course} · ${c.unit}` })),
      { value: cohorts[0].cohortId },
    );
    const preview = async () => {
      clear(out).append(h('p', { class: 'muted', role: 'status' }, lt('Comparing with the last send…')));
      try {
        const r = await api.get(
          `/api/v1/b5/integration/passback/preview?cohortId=${encodeURIComponent(pick.value())}`,
        );
        clear(out).append(
          verdict(
            r.changed ? 'info' : 'ok',
            r.changed
              ? lt('{a} student(s) have new or changed results since the last send.', { a: r.changed })
              : lt('Nothing has changed since the last send.'),
            r.previousCommittedAt
              ? lt('Last sent {a}.', { a: fmtDateTime(r.previousCommittedAt) })
              : lt('Nothing has been sent for this cohort before.'),
          ),
          figures([
            { label: lt('Students'), value: r.total },
            { label: lt('Changed'), value: r.changed, tone: r.changed ? 'warn' : undefined },
            { label: lt('Unchanged'), value: r.unchanged },
          ]),
          r.delta.length
            ? rowsTable(r.delta, [
                { label: lt('Student'), get: x => x.name || x.studentId || x.externalId },
                { label: lt('Before'), get: x => (x.before == null ? lt('Not sent') : x.before) },
                { label: lt('Now'), get: x => x.after ?? x.now },
              ])
            : null,
          h(
            'p',
            { class: 'muted small' },
            lt('Fingerprint of this version: {a}', { a: String(r.checksum).slice(0, 16) }),
          ),
          actionButton(
            lt('Record this as sent'),
            async () => {
              const ok = await confirmDialog({
                title: lt('Record this version as sent?'),
                text: lt('The college portal reads this version. Later changes will be compared with it.'),
                confirmLabel: lt('Record it'),
              });
              if (!ok) return;
              try {
                const c = await api.post('/api/v1/b5/integration/passback/commit', {
                  cohortId: pick.value(),
                });
                toast(lt('Recorded: {a} change(s).', { a: c.changed }));
                preview();
              } catch (e) {
                toast(say(e), { tone: 'error' });
              }
            },
            { kind: 'primary' },
          ),
        );
      } catch (e) {
        clear(out).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    return {
      el: card(
        lt('Results for the portal'),
        h(
          'div',
          { class: 'stack' },
          h('p', { class: 'muted' }, lt('Check what would be sent before anything is recorded.')),
          pick.el,
          actionButton(lt('Show what changed'), preview, { kind: 'primary' }),
          out,
        ),
      ),
      stop() {},
    };
  };

  const attendance = () => {
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    const build = async () => {
      clear(out).append(h('p', { class: 'muted', role: 'status' }, lt('Building the batch…')));
      try {
        const r = await api.get('/api/v1/b5/integration/attendance-batch');
        clear(out).append(
          r.count
            ? verdict('info', lt('{a} attendance line(s) are waiting to be sent.', { a: r.count }))
            : verdict('ok', lt('Everything has been sent.')),
          r.count
            ? rowsTable(r.items.slice(0, 50), [
                { label: lt('Student'), get: x => x.name || x.studentId || x.externalId },
                { label: lt('Class'), get: x => x.title || x.sessionId },
                { label: lt('Status'), get: x => x.status },
              ])
            : null,
          r.count > 50 ? h('p', { class: 'muted small' }, lt('Showing 50 of {a}.', { a: r.count })) : null,
          r.count
            ? actionButton(
                lt('Record this batch as sent'),
                async () => {
                  const ok = await confirmDialog({
                    title: lt('Record {a} line(s) as sent?', { a: r.count }),
                    text: lt('They will not be offered again.'),
                    confirmLabel: lt('Record them'),
                  });
                  if (!ok) return;
                  try {
                    const c = await api.post('/api/v1/b5/integration/attendance-batch/commit', {
                      batchId: r.batchId,
                    });
                    toast(
                      c.alreadyCommitted ? lt('This batch was already recorded.') : lt('Batch recorded.'),
                    );
                    build();
                  } catch (e) {
                    toast(say(e), { tone: 'error' });
                    build();
                  }
                },
                { kind: 'primary' },
              )
            : null,
        );
      } catch (e) {
        clear(out).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    return {
      el: card(
        lt('Attendance for the portal'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('Attendance lines not yet sent, in one batch. A batch can be recorded only once.'),
          ),
          actionButton(lt('Build the batch'), build, { kind: 'primary' }),
          out,
        ),
      ),
      stop() {},
    };
  };

  const ids = () => {
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    const pattern = textField(lt('Format students’ numbers should follow (optional)'), {
      placeholder: '^ST\\d{4,6}$',
      hint: lt('Leave empty to use the usual format. Write it as a pattern.'),
    });
    const run = async () => {
      clear(out).append(h('p', { class: 'muted', role: 'status' }, lt('Checking…')));
      try {
        const r = await api.get(
          `/api/v1/b5/integration/id-format${pattern.value() ? '?studentPattern=' + encodeURIComponent(pattern.value()) : ''}`,
        );
        clear(out).append(
          verdict(
            r.count ? 'warn' : 'ok',
            r.count
              ? lt('{a} of {b} number(s) have a problem.', { a: r.count, b: r.checked })
              : lt('All {a} numbers look right.', { a: r.checked }),
          ),
          rowsTable(r.rows, [
            { label: lt('Number'), get: x => x.externalId },
            { label: lt('Person'), get: x => x.name },
            { label: lt('Role'), get: x => x.role },
            { label: lt('Problem'), get: x => x.problem },
          ]),
        );
      } catch (e) {
        clear(out).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    return {
      el: card(
        lt('Are the numbers right?'),
        h(
          'div',
          { class: 'stack' },
          pattern.el,
          actionButton(lt('Check the numbers'), run, { kind: 'primary' }),
          out,
        ),
      ),
      stop() {},
    };
  };

  const g = group(
    [
      { id: 'results', label: lt('Results'), build: results },
      { id: 'attendance', label: lt('Attendance'), build: attendance },
      { id: 'ids', label: lt('Student numbers'), build: ids },
    ],
    { label: lt('LMS sync'), prefix: 'lms' },
  );
  root.append(g.el);
  return g;
}
