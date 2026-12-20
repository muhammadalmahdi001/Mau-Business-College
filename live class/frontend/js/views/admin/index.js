// Administration: tabs for overview, settings, access and approvals, compliance, and operations.
import { h, mount } from '../../core/dom.js';
import { pageHead } from '../../ui/misc.js';
import { tabs } from '../../ui/tabs.js';
import { loading, errorBox } from '../../ui/empty.js';
import { navigate } from '../../core/router.js';

import { lt } from '../../learn/i18n.js';
const TABS = [
  { id: 'overview', label: lt('Overview'), load: () => import('./overview.js') },
  { id: 'settings', label: lt('Settings'), load: () => import('./config.js') },
  { id: 'access', label: lt('Access and approvals'), load: () => import('./access.js') },
  { id: 'compliance', label: lt('Privacy and compliance'), load: () => import('./compliance.js') },
  { id: 'operations', label: lt('Operations'), load: () => import('./operations.js') },
  { id: 'people', label: lt('People and wording'), load: () => import('./people.js') },
  { id: 'automations', label: lt('Automations'), load: () => import('./automations.js') },
  { id: 'connections', label: lt('Connections'), load: () => import('./connections.js') },
  { id: 'portal-link', label: lt('College portal'), load: () => import('./portal-link.js') },
  { id: 'timetable', label: lt('Timetable rules'), load: () => import('./timetable-rules.js') },
  { id: 'portal-link', label: lt('College portal'), load: () => import('./portal-link.js') },
  { id: 'timetable', label: lt('Timetable health'), load: () => import('./timetable.js') },
  { id: 'evidence', label: lt('Proof and drills'), load: () => import('./evidence.js') },
  { id: 'messaging', label: lt('Messaging'), load: () => import('./messaging.js') },
  { id: 'colleges', label: lt('Colleges'), load: () => import('./tenants.js') },
  { id: 'lms-sync', label: lt('LMS sync'), load: () => import('./lms-sync.js') },
  { id: 'machine', label: lt('Machine access'), load: () => import('./machine-access.js') },
  { id: 'sealing', label: lt('Keys and sealing'), load: () => import('./sealing.js') },
  { id: 'permissions', label: lt('Class permissions'), load: () => import('./class-permissions.js') },
  { id: 'data-protection', label: lt('Data protection'), load: () => import('./data-protection.js') },
  { id: 'downtime', label: lt('Downtime'), load: () => import('./downtime.js') },
  { id: 'wording', label: lt('Message wording'), load: () => import('./message-wording.js') },
  { id: 'certificates', label: lt('Certificates'), load: () => import('./certificates.js') },
  { id: 'privacy-data', label: lt('Data rights'), load: () => import('./privacy-data.js') },
  { id: 'capacity', label: lt('Capacity'), load: () => import('./capacity.js') },
  { id: 'health', label: lt('System health'), load: () => import('./system-health.js') },
  { id: 'watch', label: lt('Security watch'), load: () => import('./security-watch.js') },
  {
    id: 'security',
    label: lt('Security alerts'),
    load: () => import('./overview.js').then(m => ({ default: ctx => m.alertsOnly(ctx) })),
  },
];

export default async function admin(ctx) {
  const { root, params, scope } = ctx;
  let active = TABS.find(t => t.id === params.tab)?.id || 'overview';
  let stopper = null;
  const panel = h('div', { class: 'tab-panel' });
  const t = tabs(
    TABS.map(x => ({ id: x.id, label: x.label })),
    {
      selected: active,
      label: lt('Administration sections'),
      idPrefix: 'adm',
      onselect: id => {
        active = id;
        history.replaceState(null, '', '#/admin/' + id);
        draw();
      },
    },
  );
  Object.entries(t.panelAttrs).forEach(([k, v]) => panel.setAttribute(k, v));
  root.append(
    pageHead({
      title: lt('Administration'),
      lede: lt('Platform health, settings, approvals, privacy and operations.'),
    }),
    t.el,
    panel,
  );
  async function draw() {
    stopper?.stop?.();
    stopper = null;
    mount(panel, loading());
    try {
      const mod = await TABS.find(x => x.id === active).load();
      const holder = h('div', { class: 'stack' });
      mount(panel, holder);
      stopper = await mod.default({ ...ctx, root: holder });
    } catch (e) {
      mount(panel, errorBox(e, draw));
    }
  }
  scope.add(() => stopper?.stop?.());
  await draw();
}
