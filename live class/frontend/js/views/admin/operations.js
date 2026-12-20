// Operations: backups, failed jobs and recordings, integration conflicts, evidence packs, schema, notification templates.
import { h, mount, copyText } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDateTime, fmtBytes } from '../../core/format.js';
import { card } from '../../ui/misc.js';
import { dataTable, kvList } from '../../ui/table.js';
import { statusChip } from '../../ui/chip.js';
import { button, actionButton } from '../../ui/button.js';
import { formDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { selectField, textArea } from '../../ui/field.js';

import { lt } from '../../learn/i18n.js';
export default async function operations({ root }) {
  async function load() {
    const [bk, fj, conf, sch, cust, sessions] = await Promise.all([
      api.get('/api/v1/admin/backups'),
      api.get('/api/v1/admin/failed-jobs'),
      api.get('/api/v1/admin/integration/conflicts').catch(() => ({ conflicts: [] })),
      api.get('/api/v1/admin/schema').catch(() => null),
      api.get('/api/v1/admin/evidence-custody').catch(() => ({ custody: [] })),
      api.get('/api/v1/b3/lookup/sessions').catch(() => ({ items: [] })),
    ]);

    const backups = card(
      lt('Backups'),
      h(
        'div',
        { class: 'stack' },
        dataTable({
          caption: lt('Backups'),
          rows: bk.backups,
          emptyTitle: lt('No backups yet'),
          columns: [
            { key: 'id', label: lt('Backup') },
            { key: 'createdAt', label: lt('Made'), render: b => fmtDateTime(b.createdAt || b.ts) },
            { key: 'size', label: lt('Size'), num: true, render: b => fmtBytes(b.size || b.bytes) },
            {
              key: 'verified',
              label: lt('Checked'),
              render: b =>
                b.verifiedAt ? statusChip('approved', 'Verified') : statusChip('pending', 'Not checked'),
            },
          ],
        }).el,
        h(
          'div',
          { class: 'row' },
          actionButton(
            'Make a backup now',
            async () => {
              await api.post('/api/v1/admin/backup');
              toast(lt('Backup made.'), { tone: 'success' });
              load();
            },
            { kind: 'primary', icon: 'database' },
          ),
          actionButton(
            'Check the latest backup',
            async () => {
              const r = await api.post('/api/v1/admin/backup/verify');
              toast(r.ok ? lt('The backup is intact.') : lt('The backup has a problem. Make a new one.'), {
                tone: r.ok ? 'success' : 'error',
              });
              load();
            },
            { icon: 'shield' },
          ),
        ),
      ),
    );

    const jobs = card(
      lt('Failed jobs and recordings'),
      h(
        'div',
        { class: 'stack' },
        dataTable({
          caption: lt('Failed jobs'),
          rows: fj.jobs,
          emptyTitle: lt('No failed jobs'),
          emptyText: lt('Emails, exports and other background work that failed are listed here to retry.'),
          columns: [
            { key: 'type', label: lt('Job') },
            { key: 'error', label: lt('Problem') },
            { key: 'attempts', label: lt('Tries'), num: true },
            {
              key: 'a',
              label: '',
              sortable: false,
              render: j =>
                actionButton(
                  'Try again',
                  async () => {
                    await api.post(`/api/v1/admin/jobs/${j.id}/retry`);
                    toast(lt('Queued again.'), { tone: 'success' });
                    load();
                  },
                  { small: true },
                ),
            },
          ],
        }).el,
        fj.recordings.length
          ? dataTable({
              caption: lt('Recordings that failed'),
              rows: fj.recordings,
              columns: [
                { key: 'id', label: lt('Recording') },
                { key: 'sessionId', label: lt('Class') },
                { key: 'failure', label: lt('Problem') },
              ],
            }).el
          : null,
      ),
    );

    const integ = card(
      lt('College portal conflicts'),
      h(
        'div',
        { class: 'stack' },
        dataTable({
          caption: lt('Conflicts'),
          rows: conf.conflicts,
          emptyTitle: lt('No conflicts'),
          columns: [
            { key: 'sessionId', label: lt('Class') },
            { key: 'kind', label: lt('Problem') },
            { key: 'detail', label: lt('Detail'), render: c => c.detail || JSON.stringify(c.data || {}) },
          ],
        }).el,
        actionButton(
          'Reconcile with the portal',
          async () => {
            const r = await api.post('/api/v1/admin/integration/reconcile');
            toast(lt('Reconciled.'), { tone: 'success' });
            load();
          },
          { icon: 'refresh' },
        ),
      ),
    );

    const evidence = card(
      lt('Evidence packs'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          lt(
            'Create a sealed pack of a class for a dispute or inquiry. Each pack is logged in the chain of custody.',
          ),
        ),
        button(lt('Create an evidence pack'), {
          icon: 'file-text',
          onclick: async () => {
            const pick = selectField(lt('Class'), sessions.items, {});
            const why = textArea(lt('Purpose'), { rows: 3, hint: lt('At least 10 characters.') });
            const { openDialog } = await import('../../ui/modal.js');
            let dlg;
            dlg = openDialog({
              title: lt('Evidence pack'),
              body: h('div', {}, pick.el, why.el),
              actions: [
                button(lt('Cancel'), { onclick: () => dlg.close() }),
                actionButton(
                  'Create pack',
                  async () => {
                    if (why.value().length < 10) {
                      why.error(lt('Write at least 10 characters.'));
                      return;
                    }
                    await api.post(`/api/v1/admin/evidence/${pick.value()}`, { purpose: why.value() });
                    toast(lt('Pack created.'), { tone: 'success' });
                    dlg.close();
                    load();
                  },
                  { kind: 'primary' },
                ),
              ],
            });
          },
        }),
        dataTable({
          caption: lt('Chain of custody'),
          rows: cust.custody,
          emptyTitle: lt('No packs yet'),
          columns: [
            { key: 'sessionId', label: lt('Class') },
            { key: 'purpose', label: lt('Purpose') },
            { key: 'ts', label: lt('When'), render: x => fmtDateTime(x.ts || x.createdAt) },
          ],
        }).el,
      ),
    );

    const ik = await api.get('/api/v1/admin/integration/key').catch(() => null);
    const portalKey = ik
      ? card(
          lt('College portal key'),
          h(
            'div',
            { class: 'stack' },
            h(
              'p',
              { class: 'muted' },
              lt('The college portal sends this key in the {a} header. Treat it like a password.', {
                a: ik.header,
              }),
            ),
            h(
              'div',
              { class: 'row' },
              h('code', {}, ik.key.slice(0, 8) + '…' + ik.key.slice(-4)),
              button(lt('Copy the key'), {
                small: true,
                icon: 'key',
                onclick: async () =>
                  toast((await copyText(ik.key)) ? lt('Copied.') : lt('Select and copy it by hand.'), {
                    tone: 'success',
                  }),
              }),
            ),
          ),
        )
      : null;
    const sys = sch
      ? card(
          lt('System'),
          kvList([
            ['Schema version', sch.version],
            ['Last change', sch.history.at(-1)?.name],
          ]),
        )
      : null;
    mount(root, backups, jobs, integ, portalKey, evidence, sys);
  }
  await load();
}
