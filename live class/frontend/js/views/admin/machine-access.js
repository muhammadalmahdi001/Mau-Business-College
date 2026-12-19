// Machine access: accounts for programs rather than people, such as a backup agent that reports it is alive or a job
// that reports when it finishes. Each gets a secret shown once, only the scopes it needs, and a short life.
import { h, clear, copyText } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { textField, checkField, selectField } from '../../ui/field.js';
import { chip } from '../../ui/chip.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { verdict } from '../../tools/desk/kit.js';
import { rowsTable } from '../../tools/desk/kit.js';

const SCOPES = [
  { id: 'heartbeat', label: lt('Say it is alive'), hint: lt('Sends a regular “I am running” signal.') },
  {
    id: 'job.report',
    label: lt('Report finished jobs'),
    hint: lt('Tells the system when a scheduled job succeeded or failed.'),
  },
  {
    id: 'recording.report',
    label: lt('Report recordings'),
    hint: lt('Tells the system when a recording was stored or archived.'),
  },
  { id: 'metrics.push', label: lt('Send numbers'), hint: lt('Pushes measurements such as disk space.') },
];

export default async function machineAccess({ root: host }) {
  const root = h('div', { class: 'stack' });
  const rows = h('div', { class: 'stack', 'aria-live': 'polite' });
  const activity = h('div', { class: 'stack', 'aria-live': 'polite' });
  const secret = h('div', { 'aria-live': 'polite' });

  const loadRows = async () => {
    try {
      const r = await api.get('/api/v1/b6/service/identities');
      clear(rows).append(
        rowsTable(
          r.rows,
          [
            { label: lt('Name'), get: x => x.name },
            { label: lt('May do'), get: x => x.scopes },
            { label: lt('Valid until'), get: x => fmtDateTime(x.expires) },
            { label: lt('Last used'), get: x => (x.lastUsed ? fmtDateTime(x.lastUsed) : lt('Never')) },
            {
              label: lt('State'),
              get: x =>
                x.revoked
                  ? chip(lt('Withdrawn'), 'problem', 'x')
                  : x.expires < Date.now()
                    ? chip(lt('Expired'), 'waiting', 'clock')
                    : chip(lt('Working'), 'covered', 'check'),
            },
            {
              label: '',
              get: x =>
                x.revoked
                  ? ''
                  : actionButton(
                      lt('Withdraw'),
                      async () => {
                        const ok = await confirmDialog({
                          title: lt('Withdraw “{a}”?', { a: x.name }),
                          text: lt(
                            'The program can no longer report. This cannot be undone; issue a new one if needed.',
                          ),
                          confirmLabel: lt('Withdraw'),
                          danger: true,
                        });
                        if (!ok) return;
                        await api.post(`/api/v1/b6/service/identities/${x.id}/revoke`, {});
                        toast(lt('Withdrawn.'));
                        loadRows();
                      },
                      { small: true, kind: 'danger' },
                    ),
            },
          ],
          { emptyText: lt('No program has been given access.') },
        ),
      );
    } catch (e) {
      clear(rows).append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };

  const loadActivity = async () => {
    try {
      const r = await api.get('/api/v1/b6/service/activity?silentMin=10');
      clear(activity).append(
        r.rows.some(x => x.silent)
          ? verdict(
              'warn',
              lt('{a} program(s) have gone quiet.', { a: r.rows.filter(x => x.silent).length }),
              lt('They have not said they are alive for over 10 minutes.'),
            )
          : null,
        rowsTable(
          r.rows,
          [
            { label: lt('Program'), get: x => x.name },
            { label: lt('Reports'), get: x => x.reports, align: 'end' },
            {
              label: lt('Last alive signal'),
              get: x => (x.lastBeat ? fmtDateTime(x.lastBeat) : lt('Never')),
            },
            {
              label: lt('State'),
              get: x =>
                x.silent ? chip(lt('Quiet'), 'problem', 'alert') : chip(lt('Alive'), 'covered', 'check'),
            },
          ],
          { emptyText: lt('No program has reported yet.') },
        ),
      );
    } catch (e) {
      clear(activity).append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };

  const name = textField(lt('What is the program called?'), {
    placeholder: lt('For example: Nightly backup'),
    maxlength: 60,
  });
  const days = selectField(
    lt('How long should it work for?'),
    [1, 3, 7, 14, 30].map(d => ({ value: d, label: d === 1 ? lt('One day') : lt('{a} days', { a: d }) })),
    { value: 7, hint: lt('It stops working after this. Issue a new one when needed.') },
  );
  const checks = SCOPES.map(s => ({
    s,
    f: checkField(s.label, { checked: s.id === 'heartbeat', hint: s.hint }),
  }));

  root.append(
    card(lt('Programs with access'), rows, { headingLevel: 'h3' }),
    card(lt('What they have reported'), activity, { headingLevel: 'h3' }),
    card(
      lt('Give a program access'),
      h(
        'div',
        { class: 'stack' },
        name.el,
        h(
          'fieldset',
          { class: 'stack' },
          h('legend', {}, lt('What may it do?')),
          checks.map(c => c.f.el),
        ),
        days.el,
        actionButton(
          lt('Issue the access'),
          async () => {
            clear(secret);
            const scopes = checks.filter(c => c.f.value()).map(c => c.s.id);
            if (!name.value() || !scopes.length)
              return void secret.append(
                h(
                  'p',
                  { class: 'error', role: 'alert' },
                  lt('Give it a name and choose at least one thing it may do.'),
                ),
              );
            try {
              const r = await api.post('/api/v1/b6/service/identities', {
                name: name.value(),
                scopes: scopes.join(','),
                ttlDays: Number(days.value()),
              });
              secret.append(
                verdict(
                  'warn',
                  lt('Copy the secret now. It is shown only once.'),
                  lt('Give it to the program. If it is lost, withdraw this access and issue a new one.'),
                ),
                h(
                  'pre',
                  {
                    class: 'readable',
                    tabindex: '0',
                    style: { overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
                  },
                  r.token,
                ),
                actionButton(
                  lt('Copy the secret'),
                  async () => (await copyText(r.token), toast(lt('Copied.'))),
                ),
              );
              loadRows();
            } catch (e) {
              secret.append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
            }
          },
          { kind: 'primary' },
        ),
        secret,
      ),
      { headingLevel: 'h3' },
    ),
  );
  loadRows();
  loadActivity();
  host.append(root);
  return null;
}
