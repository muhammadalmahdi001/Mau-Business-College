// People and message wording: who has an account, switch an account off, and edit the words in notifications.
import { h, mount } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { dataTable } from '../../ui/table.js';
import { statusChip } from '../../ui/chip.js';
import { actionButton, button } from '../../ui/button.js';
import { confirmDialog, formDialog } from '../../ui/modal.js';
import { selectField, textField } from '../../ui/field.js';
import { toast } from '../../ui/toast.js';
import { roleLabel } from '../../core/session.js';

import { lt } from '../../learn/i18n.js';
const TEMPLATES = [
  ['session.reminder', lt('Reminder before a class')],
  ['session.scheduled', lt('A class was scheduled')],
  ['session.rescheduled', lt('A class was moved')],
  ['session.cancelled', lt('A class was cancelled')],
  ['session.started', lt('A class started')],
  ['attendance.dispute.decision', lt('Answer to an attendance concern')],
];

export default async function people({ root, me }) {
  async function load() {
    const [map, cohorts] = await Promise.all([
      api.get('/api/v1/identity/mappings'),
      api.get('/api/v1/cohorts'),
    ]);
    const q = textField(lt('Find a person'), { placeholder: lt('Portal ID or role') });
    const holder = h('div');
    const draw = () => {
      const term = q.value().toLowerCase();
      const rows = map.mappings.filter(
        m => !term || (m.externalId + ' ' + m.role).toLowerCase().includes(term),
      );
      mount(
        holder,
        dataTable({
          caption: lt('People'),
          rows,
          initialSort: { key: 'externalId', dir: 'asc' },
          emptyTitle: lt('No one matches'),
          columns: [
            { key: 'externalId', label: lt('Portal ID') },
            { key: 'role', label: lt('Role'), render: m => roleLabel(m.role) },
            {
              key: 'active',
              label: lt('Account'),
              render: m => (m.active ? statusChip('active', 'Active') : statusChip('closed', 'Switched off')),
            },
            {
              key: 'a',
              label: '',
              sortable: false,
              render: m =>
                m.active && m.internalId !== me.id
                  ? button(lt('Switch off'), {
                      small: true,
                      kind: 'danger-outline',
                      onclick: async () => {
                        if (
                          await confirmDialog({
                            title: lt('Switch off {a}?', { a: m.externalId }),
                            text: lt(
                              'They are signed out and cannot join classes until an administrator switches them back on.',
                            ),
                            confirmLabel: 'Switch off account',
                            danger: true,
                          })
                        ) {
                          await api
                            .post(`/api/v1/identity/${m.internalId}/deactivate`)
                            .then(() => {
                              toast(lt('Account switched off.'), { tone: 'success' });
                              load();
                            })
                            .catch(e => toast(e.plain, { tone: 'error' }));
                        }
                      },
                    })
                  : null,
            },
          ],
        }).el,
      );
    };
    q.input.addEventListener('input', draw);
    const tpl = selectField(
      lt('Message to change'),
      TEMPLATES.map(([value, label]) => ({ value, label })),
      {},
    );
    mount(
      root,
      card(
        lt('Cohorts'),
        dataTable({
          caption: lt('Cohorts'),
          rows: cohorts.cohorts,
          columns: [
            { key: 'cohortId', label: lt('Cohort') },
            { key: 'course', label: lt('Course') },
            { key: 'unit', label: lt('Unit') },
            { key: 'size', label: lt('Learners'), num: true },
          ],
        }).el,
      ),
      card(lt('Accounts'), h('div', { class: 'stack' }, q.el, holder)),
      card(
        lt('Words in notifications'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt(
              'Change the title and text people receive. Use plain words: what happened and what to do next.',
            ),
          ),
          tpl.el,
          button(lt('Edit this message'), {
            icon: 'pencil',
            onclick: async () => {
              const v = await formDialog({
                title: lt('Edit message'),
                fields: [
                  { name: 'title', label: lt('Title (3 to 100 characters)'), required: true, minLength: 3 },
                  {
                    name: 'body',
                    label: lt('Text (3 to 400 characters)'),
                    multiline: true,
                    required: true,
                    minLength: 3,
                  },
                ],
                submitLabel: 'Save wording',
              });
              if (v)
                api
                  .put(`/api/v1/admin/notification-templates/${tpl.value()}`, v)
                  .then(() => toast(lt('Wording saved.'), { tone: 'success' }))
                  .catch(e => toast(e.plain, { tone: 'error' }));
            },
          }),
        ),
      ),
    );
    draw();
  }
  await load();
}
