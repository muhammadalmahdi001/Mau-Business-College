// Access and approvals: emergency recording access requests, attendance corrections, substitute approvals, identity switches.
import { h, mount } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { card } from '../../ui/misc.js';
import { dataTable } from '../../ui/table.js';
import { statusChip } from '../../ui/chip.js';
import { button, actionButton } from '../../ui/button.js';
import { formDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { selectField } from '../../ui/field.js';

import { lt } from '../../learn/i18n.js';
export default async function access({ root, me }) {
  async function load() {
    const [ar, co, map, sessions] = await Promise.all([
      api.get('/api/v1/admin/access-requests'),
      api.get('/api/v1/attendance/corrections'),
      api.get('/api/v1/identity/mappings').catch(() => ({ mappings: [] })),
      api.get('/api/v1/b3/lookup/sessions').catch(() => ({ items: [] })),
    ]);

    const req = card(
      lt('Requests to see recordings or evidence'),
      h(
        'div',
        { class: 'stack' },
        dataTable({
          caption: lt('Access requests'),
          rows: ar.requests,
          emptyTitle: lt('No requests'),
          emptyText: lt(
            'When a person asks for access to a class recording, it appears here for a second person to approve.',
          ),
          columns: [
            { key: 'sessionId', label: lt('Class') },
            { key: 'justification', label: lt('Reason') },
            {
              key: 'emergency',
              label: lt('Urgent'),
              render: x => (x.emergency ? statusChip('pending', 'Emergency') : '—'),
            },
            {
              key: 'status',
              label: lt('Status'),
              render: x =>
                statusChip(
                  x.status === 'pending' ? 'pending' : x.status === 'approved' ? 'approved' : 'closed',
                  x.status === 'pending' ? 'Waiting for approval' : undefined,
                ),
            },
            {
              key: 'at',
              label: '',
              sortable: false,
              render: x =>
                h(
                  'div',
                  { class: 'actions' },
                  x.status === 'pending'
                    ? actionButton(
                        'Approve',
                        async () => {
                          const v = await formDialog({
                            title: lt('Approve access'),
                            text: lt(
                              'Access lasts for a limited time and is logged. You cannot approve your own request.',
                            ),
                            fields: [
                              {
                                name: 'minutes',
                                label: lt('Minutes of access (5 to 240)'),
                                type: 'number',
                                value: 60,
                                required: true,
                                min: 5,
                                max: 240,
                              },
                            ],
                            submitLabel: 'Approve access',
                          });
                          if (v) {
                            await api.post(`/api/v1/admin/access-requests/${x.id}/approve`, {
                              minutes: v.minutes,
                            });
                            toast(lt('Approved.'), { tone: 'success' });
                            load();
                          }
                        },
                        { small: true, kind: 'primary' },
                      )
                    : null,
                  x.status === 'approved' || x.emergency
                    ? button(lt('Review use'), {
                        small: true,
                        onclick: async () => {
                          const v = await formDialog({
                            title: lt('Review how access was used'),
                            fields: [
                              {
                                name: 'outcome',
                                label: lt('Outcome (justified or unjustified)'),
                                value: 'justified',
                                required: true,
                              },
                              {
                                name: 'note',
                                label: lt('Note'),
                                multiline: true,
                                required: true,
                                minLength: 5,
                              },
                            ],
                            submitLabel: 'Record review',
                          });
                          if (v) {
                            await api
                              .post(`/api/v1/admin/access-requests/${x.id}/review`, {
                                outcome: v.outcome === 'unjustified' ? 'unjustified' : 'justified',
                                note: v.note,
                              })
                              .then(() => {
                                toast(lt('Review recorded.'), { tone: 'success' });
                                load();
                              })
                              .catch(e => toast(e.plain, { tone: 'error' }));
                          }
                        },
                      })
                    : null,
                ),
            },
          ],
        }).el,
        button(lt('Request access to a class'), {
          icon: 'plus',
          onclick: async () => {
            const pick = selectField(lt('Class'), sessions.items, {});
            const { openDialog } = await import('../../ui/modal.js');
            const { textArea } = await import('../../ui/field.js');
            const why = textArea(lt('Why do you need it?'), { rows: 3, hint: lt('At least 20 characters.') });
            let dlg;
            dlg = openDialog({
              title: lt('Request access'),
              body: h('div', {}, pick.el, why.el),
              actions: [
                button(lt('Cancel'), { onclick: () => dlg.close() }),
                actionButton(
                  'Send request',
                  async () => {
                    if (why.value().length < 20) {
                      why.error(lt('Write at least 20 characters.'));
                      return;
                    }
                    await api.post('/api/v1/admin/access-requests', {
                      sessionId: pick.value(),
                      justification: why.value(),
                    });
                    toast(lt('Request sent for a second approver.'), { tone: 'success' });
                    dlg.close();
                    load();
                  },
                  { kind: 'primary' },
                ),
              ],
            });
          },
        }),
      ),
    );

    const corr = card(
      lt('Attendance corrections to approve'),
      dataTable({
        caption: lt('Corrections'),
        rows: co.corrections,
        emptyTitle: lt('Nothing waiting'),
        emptyText: lt('Trainers send corrections here. You cannot approve a correction you proposed.'),
        columns: [
          { key: 'userName', label: lt('Learner'), render: x => x.userName || x.userId },
          { key: 'fromStatus', label: lt('From') },
          { key: 'toStatus', label: lt('To') },
          { key: 'reason', label: lt('Reason') },
          {
            key: 'status',
            label: lt('Status'),
            render: x =>
              statusChip(
                x.status === 'pending' ? 'pending' : x.status === 'approved' ? 'approved' : 'rejected',
                x.status === 'pending' ? 'Waiting for approval' : undefined,
              ),
          },
          {
            key: 'a',
            label: '',
            sortable: false,
            render: x =>
              x.status === 'pending'
                ? h(
                    'div',
                    { class: 'actions' },
                    actionButton(
                      'Approve',
                      async () => {
                        await api.post(`/api/v1/attendance/corrections/${x.id}/approve`, {});
                        toast(lt('Approved.'), { tone: 'success' });
                        load();
                      },
                      { small: true, kind: 'primary' },
                    ),
                    actionButton(
                      'Reject',
                      async () => {
                        const v = await formDialog({
                          title: lt('Reject this correction'),
                          fields: [{ name: 'note', label: lt('Why'), required: true, minLength: 3 }],
                          submitLabel: 'Reject',
                        });
                        if (v) {
                          await api.post(`/api/v1/attendance/corrections/${x.id}/reject`, { note: v.note });
                          load();
                        }
                      },
                      { small: true },
                    ),
                  )
                : null,
          },
        ],
      }).el,
    );

    const ident = card(
      lt('Portal identity mappings'),
      dataTable({
        caption: lt('Identity mappings'),
        rows: (map.mappings || []).slice(0, 50),
        emptyTitle: lt('No mappings'),
        columns: [
          { key: 'externalId', label: lt('Portal ID') },
          { key: 'role', label: lt('Role') },
          { key: 'internalId', label: lt('Account') },
          {
            key: 'active',
            label: lt('Active'),
            render: x =>
              x.active === false ? statusChip('closed', 'Switched off') : statusChip('active', 'Active'),
          },
        ],
      }).el,
    );
    mount(root, req, corr, ident);
  }
  await load();
}
