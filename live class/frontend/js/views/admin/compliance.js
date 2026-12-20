// Privacy and compliance: data requests, legal holds, privacy incidents, retention, processors and cross-border transfers.
import { h, mount, download } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { card } from '../../ui/misc.js';
import { dataTable, kvList } from '../../ui/table.js';
import { statusChip } from '../../ui/chip.js';
import { button, actionButton } from '../../ui/button.js';
import { formDialog, confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { selectField } from '../../ui/field.js';

import { lt } from '../../learn/i18n.js';
export default async function compliance({ root, me }) {
  async function load() {
    const [pr, holds, proc, cats, sessions] = await Promise.all([
      api.get('/api/v1/privacy/requests'),
      api.get('/api/v1/admin/legal-holds'),
      api.get('/api/v1/compliance/processors').catch(() => ({ processors: [] })),
      api.get('/api/v1/compliance/data-categories').catch(() => ({ categories: [] })),
      api.get('/api/v1/b3/lookup/sessions').catch(() => ({ items: [] })),
    ]);

    const reqs = card(
      lt('Data requests'),
      dataTable({
        caption: lt('Data requests'),
        rows: pr.requests,
        emptyTitle: lt('No requests'),
        columns: [
          { key: 'userName', label: lt('Person'), render: x => x.userName || x.userId },
          { key: 'kind', label: lt('Request') },
          { key: 'dueAt', label: lt('Answer by'), render: x => fmtDateTime(x.dueAt) },
          {
            key: 'status',
            label: lt('Status'),
            render: x =>
              statusChip(
                ['open', 'pending', 'in_review'].includes(x.status)
                  ? 'pending'
                  : x.status === 'fulfilled'
                    ? 'fulfilled'
                    : 'rejected',
                ['open', 'pending'].includes(x.status)
                  ? 'Open'
                  : x.status === 'in_review'
                    ? 'Being reviewed'
                    : undefined,
              ),
          },
          {
            key: 'a',
            label: '',
            sortable: false,
            render: x =>
              h(
                'div',
                { class: 'actions' },
                actionButton(
                  'Download their data',
                  async () =>
                    download(
                      `data-${x.id}.json`,
                      await api.text(`/api/v1/admin/privacy/requests/${x.id}/export`),
                      'application/json',
                    ),
                  { small: true },
                ),
                ['open', 'pending', 'in_review'].includes(x.status)
                  ? button(lt('Answer'), {
                      small: true,
                      kind: 'primary',
                      onclick: async () => {
                        const v = await formDialog({
                          title: lt('Answer this request'),
                          fields: [
                            {
                              name: 'decision',
                              label: lt('Decision (fulfilled, rejected or in_review)'),
                              value: 'fulfilled',
                              required: true,
                            },
                            {
                              name: 'note',
                              label: lt('Explanation the person will read'),
                              multiline: true,
                              required: true,
                              minLength: 5,
                            },
                          ],
                          submitLabel: 'Send answer',
                        });
                        if (v) {
                          await api
                            .post(`/api/v1/admin/privacy/requests/${x.id}/decide`, {
                              decision: ['fulfilled', 'rejected', 'in_review'].includes(v.decision)
                                ? v.decision
                                : 'in_review',
                              note: v.note,
                            })
                            .then(() => {
                              toast(lt('Answer sent.'), { tone: 'success' });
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
    );

    const hold = card(
      lt('Legal holds'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          lt('A hold stops a class recording and its records from being deleted by the retention rules.'),
        ),
        dataTable({
          caption: lt('Legal holds'),
          rows: holds.holds,
          emptyTitle: lt('No holds'),
          columns: [
            { key: 'sessionId', label: lt('Class') },
            { key: 'reason', label: lt('Reason') },
            {
              key: 'status',
              label: lt('Status'),
              render: x => (x.releasedAt ? statusChip('closed', 'Released') : statusChip('waiting', 'Held')),
            },
            {
              key: 'a',
              label: '',
              sortable: false,
              render: x =>
                !x.releasedAt
                  ? actionButton(
                      'Release hold',
                      async () => {
                        if (
                          await confirmDialog({
                            title: lt('Release this hold?'),
                            text: lt('The retention rules apply again.'),
                            confirmLabel: 'Release hold',
                          })
                        ) {
                          await api.post(`/api/v1/admin/legal-holds/${x.id}/release`);
                          load();
                        }
                      },
                      { small: true },
                    )
                  : null,
            },
          ],
        }).el,
        button(lt('Place a hold'), {
          icon: 'lock',
          onclick: async () => {
            const pick = selectField(lt('Class'), sessions.items, {});
            const { openDialog } = await import('../../ui/modal.js');
            const { textArea } = await import('../../ui/field.js');
            const why = textArea(lt('Reason'), { rows: 3, hint: lt('At least 10 characters.') });
            let dlg;
            dlg = openDialog({
              title: lt('Place a legal hold'),
              body: h('div', {}, pick.el, why.el),
              actions: [
                button(lt('Cancel'), { onclick: () => dlg.close() }),
                actionButton(
                  'Place hold',
                  async () => {
                    if (why.value().length < 10) {
                      why.error(lt('Write at least 10 characters.'));
                      return;
                    }
                    await api.post('/api/v1/admin/legal-holds', {
                      sessionId: pick.value(),
                      reason: why.value(),
                    });
                    dlg.close();
                    toast(lt('Hold placed.'), { tone: 'success' });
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

    const actions = card(
      lt('Records and incidents'),
      h(
        'div',
        { class: 'row' },
        actionButton(
          'Run retention now',
          async () => {
            if (
              await confirmDialog({
                title: lt('Run the retention rules now?'),
                text: lt('Records past their retention time are deleted unless a legal hold applies.'),
                confirmLabel: 'Run retention',
                danger: true,
              })
            ) {
              const r = await api.post('/api/v1/admin/retention/run');
              toast(lt('Retention finished.'), { tone: 'success' });
            }
          },
          { icon: 'trash' },
        ),
        button(lt('Record a privacy incident'), {
          icon: 'alert',
          onclick: async () => {
            const v = await formDialog({
              title: lt('Record a privacy incident'),
              text: lt(
                'This starts the notification clock. Describe what happened and how many people could be affected.',
              ),
              fields: [
                { name: 'text', label: lt('What happened'), multiline: true, required: true, minLength: 10 },
                {
                  name: 'affected',
                  label: lt('People affected'),
                  type: 'number',
                  value: 0,
                  required: true,
                  min: 0,
                },
              ],
              submitLabel: 'Record incident',
              danger: true,
            });
            if (v)
              api
                .post('/api/v1/admin/privacy-incidents', { text: v.text, affected: v.affected })
                .then(() => toast(lt('Incident recorded.'), { tone: 'success' }))
                .catch(e => toast(e.plain, { tone: 'error' }));
          },
        }),
        button(lt('Record a cross-border transfer'), {
          icon: 'globe',
          onclick: async () => {
            const v = await formDialog({
              title: lt('Cross-border transfer'),
              fields: [
                { name: 'region', label: lt('Region'), required: true, minLength: 2 },
                {
                  name: 'assessment',
                  label: lt('Assessment'),
                  multiline: true,
                  required: true,
                  minLength: 10,
                },
                { name: 'approvedBy', label: lt('Approved by'), required: true, minLength: 2 },
              ],
              submitLabel: 'Record transfer',
            });
            if (v)
              api
                .post('/api/v1/admin/compliance/cross-border', v)
                .then(() => toast(lt('Recorded.'), { tone: 'success' }))
                .catch(e => toast(e.plain, { tone: 'error' }));
          },
        }),
      ),
    );

    const info = card(
      lt('Processors and data categories'),
      h(
        'div',
        { class: 'stack' },
        h('h3', {}, lt('Who processes data for us')),
        proc.processors.length
          ? h(
              'ul',
              {},
              proc.processors.map(p => h('li', {}, `${p.name}: ${p.purpose || p.role || ''}`)),
            )
          : h('p', { class: 'muted' }, lt('None listed.')),
        h('h3', {}, lt('What we keep')),
        kvList(cats.categories.map(c => [c.category, `${c.purpose} Kept ${c.retention || ''}`])),
      ),
    );
    mount(root, reqs, hold, actions, info);
  }
  await load();
}
