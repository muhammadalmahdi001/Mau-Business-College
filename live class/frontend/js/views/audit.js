// Audit ledger for auditors and administrators: verify the chain, sign checkpoints, rotate keys, and browse events.
import { h, mount } from '../core/dom.js';
import { api, qstr } from '../core/api.js';
import { fmtDateTime } from '../core/format.js';
import { pageHead, card, stat } from '../ui/misc.js';
import { dataTable, kvList } from '../ui/table.js';
import { actionButton, button } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { textField } from '../ui/field.js';
import { toast } from '../ui/toast.js';
import { chip } from '../ui/chip.js';
import { confirmDialog } from '../ui/modal.js';

import { lt } from '../learn/i18n.js';
export default async function audit({ root, me }) {
  const body = h('div', { class: 'stack' });
  const result = h('div');
  const type = textField(lt('Event type contains'), { placeholder: lt('For example privileged') });
  const limit = 100;
  root.append(
    pageHead({
      title: lt('Audit ledger'),
      lede: lt(
        'Every sensitive action is written to a chain. A check proves nothing was changed after it was signed.',
      ),
    }),
    body,
  );

  async function load() {
    const [st, ev] = await Promise.all([
      api.get('/api/v1/audit/status'),
      api.get('/api/v1/audit/events' + qstr({ limit })),
    ]);
    const term = type.value().toLowerCase();
    const rows = ev.events.filter(e => !term || e.type.toLowerCase().includes(term));
    mount(
      body,
      st.last
        ? banner(
            st.last.ok ? 'covered' : 'problem',
            st.last.ok ? lt('The last check found no problems') : lt('The last check found a problem'),
            fmtDateTime(st.last.at || st.last.verifiedAt),
          )
        : banner('waiting', lt('No check has been run yet'), lt('Run a check to prove the chain is intact.')),
      h(
        'div',
        { class: 'stats' },
        stat(lt('Latest entry'), '#' + st.tip.seq),
        stat(lt('Fingerprint'), st.tip.hash.slice(0, 10) + '…', 'of the latest entry'),
      ),
      card(
        lt('Actions'),
        h(
          'div',
          { class: 'stack' },
          h(
            'div',
            { class: 'row' },
            actionButton(
              'Check the whole chain',
              async () => {
                const r = await api.get('/api/v1/audit/verify');
                mount(
                  result,
                  banner(
                    r.ok ? 'covered' : 'problem',
                    r.ok
                      ? lt('Intact: {a} events and {b} checkpoints agree.', { a: r.events, b: r.checkpoints })
                      : lt('{a} problems found', { a: r.findings.length }),
                    r.note,
                  ),
                  r.findings.length
                    ? h(
                        'ul',
                        {},
                        r.findings.map(f => h('li', {}, JSON.stringify(f))),
                      )
                    : null,
                );
              },
              { kind: 'primary', icon: 'shield' },
            ),
            actionButton(
              'Sign a checkpoint',
              async () => {
                await api.post('/api/v1/audit/checkpoint');
                toast(lt('Checkpoint signed.'), { tone: 'success' });
                load();
              },
              { icon: 'check' },
            ),
            me.role === 'auditor'
              ? actionButton(
                  'Rotate the signing key',
                  async () => {
                    if (
                      await confirmDialog({
                        title: lt('Rotate the signing key?'),
                        text: lt('New checkpoints use a new key. Old ones stay valid.'),
                        confirmLabel: 'Rotate key',
                      })
                    ) {
                      await api.post('/api/v1/audit/keys/rotate');
                      toast(lt('Key rotated.'), { tone: 'success' });
                    }
                  },
                  { icon: 'key' },
                )
              : null,
          ),
          result,
        ),
      ),
      card(
        lt('Recent events'),
        h(
          'div',
          { class: 'stack' },
          h(
            'div',
            { class: 'row', style: { alignItems: 'flex-end' } },
            type.el,
            button(lt('Filter'), { onclick: load }),
          ),
          dataTable({
            caption: lt('Audit events'),
            rows,
            emptyTitle: lt('No events match'),
            columns: [
              { key: 'seq', label: '#', num: true },
              { key: 'ts', label: lt('When'), render: e => fmtDateTime(e.ts) },
              { key: 'type', label: lt('What'), render: e => chip(e.type, 'neutral', 'log') },
              { key: 'actorRole', label: lt('By'), render: e => e.actorRole || 'system' },
              { key: 'sessionId', label: lt('Class'), render: e => e.sessionId || '—' },
              {
                key: 'payload',
                label: lt('Detail'),
                sortable: false,
                render: e => h('code', { class: 'truncate' }, JSON.stringify(e.payload).slice(0, 80)),
              },
            ],
          }).el,
        ),
      ),
    );
  }
  await load();
}
