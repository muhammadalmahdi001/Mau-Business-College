// Admin overview: live numbers, service objectives, security alerts, and integration health.
import { h, mount } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { fmtDateTime, fmtNum, relative } from '../../core/format.js';
import { card, stat } from '../../ui/misc.js';
import { chip, statusChip } from '../../ui/chip.js';
import { dataTable, kvList } from '../../ui/table.js';
import { banner } from '../../ui/banner.js';
import { poller } from '../../core/poll.js';
import { toast } from '../../ui/toast.js';

import { lt } from '../../learn/i18n.js';
export default async function overview({ root, scope }) {
  async function load() {
    const [m, slo, al, ih, hz] = await Promise.all([
      api.get('/api/v1/admin/metrics'),
      api.get('/api/v1/admin/slo'),
      api.get('/api/v1/admin/alerts'),
      api.get('/api/v1/admin/integration/health').catch(() => null),
      api.get('/api/v1/ready').catch(() => null),
    ]);
    const sloTable = dataTable({
      caption: lt('Objectives'),
      rows: slo.objectives,
      columns: [
        { key: 'id', label: lt('Code') },
        { key: 'target', label: lt('Target') },
        {
          key: 'measured',
          label: lt('Measured'),
          render: o =>
            o.measuredMs != null
              ? o.measuredMs.toFixed(0) + ' ms'
              : o.measured != null
                ? String(o.measured)
                : 'Not enough data',
        },
        { key: 'n', label: lt('Samples'), num: true },
        {
          key: 'pass',
          label: lt('Result'),
          render: o =>
            o.pass === null
              ? chip(lt('Not measured yet'), 'neutral', 'clock')
              : o.pass
                ? chip(lt('Met'), 'covered', 'check')
                : chip(lt('Missed'), 'problem', 'alert'),
        },
      ],
    });
    const alertBar = al.alerts.length
      ? banner(
          'waiting',
          al.alerts.length === 1
            ? lt('1 security alert needs a look')
            : lt('{a} security alerts need a look', { a: al.alerts.length }),
          null,
          h('a', { class: 'btn btn-secondary btn-small', href: '#/admin/security' }, lt('Open alerts')),
        )
      : banner('covered', lt('No security alerts'), null);
    const stats = h(
      'div',
      { class: 'stats' },
      stat(lt('Live classes'), m.liveSessions),
      stat(lt('Seats in use'), m.seatsInUse),
      stat(lt('Open streams'), m.streams),
      stat(lt('Requests since start'), fmtNum(m.http.requests), `${m.http.errors} errors`),
      stat(lt('Server memory'), m.memoryMb + ' MB'),
      stat(lt('Ledger entries'), fmtNum(m.ledgerSeq)),
    );
    const sloCard = card(
      lt('Service objectives'),
      h('div', { class: 'stack' }, h('p', { class: 'muted small' }, slo.note), sloTable.el),
    );
    const portal = ih
      ? card(
          lt('College portal link'),
          kvList([
            ['Mode', ih.mode],
            ['Adapter', ih.adapter],
            ['Waiting to send', ih.pending],
            ['Delivered in total', ih.deliveredTotal],
            ['Failures in 24 hours', ih.failures24h],
            ['Last delivered', ih.lastDeliveredAt ? fmtDateTime(ih.lastDeliveredAt) : '—'],
          ]),
        )
      : null;
    mount(root, alertBar, stats, sloCard, portal);
  }
  await load();
  const p = poller(load, 15000, { immediate: false });
  return { stop: () => p.stop() };
}

export async function alertsOnly({ root }) {
  const r = await api.get('/api/v1/admin/alerts');
  mount(
    root,
    card(
      lt('Security alerts'),
      r.alerts.length
        ? h(
            'ul',
            { class: 'rows' },
            r.alerts.map(a =>
              h(
                'li',
                {},
                h(
                  'div',
                  { class: 'grow' },
                  h('div', { class: 'title' }, a.title || a.type || a.kind),
                  h('div', { class: 'sub' }, a.detail || a.message || JSON.stringify(a.payload || {})),
                  h('div', { class: 'sub' }, fmtDateTime(a.ts || a.createdAt)),
                ),
                statusChip('pending', a.severity || 'Open'),
              ),
            ),
          )
        : h(
            'p',
            { class: 'muted' },
            lt('No alerts. Repeated failed sign-ins, unusual access and blocked uploads show here.'),
          ),
    ),
  );
}
