import { t } from '../core/i18n.js';
// Help tab: report a problem, library links, "who can see what", and for trainers the end-of-class checklist
// and moderation reports. Learners can also see the connection quality the system sees for them.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtDateTime } from '../core/format.js';
import { button, actionButton } from '../ui/button.js';
import { chip, statusChip } from '../ui/chip.js';
import { formDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { card } from '../ui/misc.js';
import { banner } from '../ui/banner.js';
import { selectField, textArea, textField, validate } from '../ui/field.js';
import { troubleshoot } from '../shared/room.js';

import { lt } from '../learn/i18n.js';
export default function helpPanel(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const box = h('div', { class: 'stack' });
  let incidents = [],
    links = [],
    checklist = null,
    moderation = null,
    profile = null;

  async function load() {
    const [i, l, p] = await Promise.all([
      c.isStaff
        ? c.api.get(`${S}/incidents`).catch(() => ({ incidents: [] }))
        : Promise.resolve({ incidents: [] }),
      c.api.get(`${S}/library-links`).catch(() => ({ links: [] })),
      c.api.get(`${S}/media/profile`).catch(() => null),
    ]);
    incidents = i.incidents;
    links = l.links;
    profile = p;
    if (c.isStaff) {
      [checklist, moderation] = await Promise.all([
        c.api.get(`${S}/end-checklist`).catch(() => null),
        c.api.get(`${S}/moderation`).catch(() => null),
      ]);
    }
    draw();
  }

  async function report() {
    const kind = selectField(
      lt('What kind of problem?'),
      [
        { value: 'technical', label: lt('Technical (sound, video, connection)') },
        { value: 'behaviour', label: lt('Behaviour (someone is being unkind)') },
      ],
      { value: 'technical' },
    );
    const text = textArea(lt('What happened?'), {
      rows: 4,
      hint: lt('At least 5 characters. A trainer reads this.'),
    });
    const sev = selectField(
      lt('How serious?'),
      [
        { value: 'low', label: lt('A small problem') },
        { value: 'medium', label: lt('It stops me joining in') },
        { value: 'high', label: lt('Urgent: I need help now') },
      ],
      { value: 'low' },
    );
    const { openDialog } = await import('../ui/modal.js');
    let dlg;
    dlg = openDialog({
      title: lt('Report a problem'),
      body: h('div', {}, kind.el, text.el, sev.el),
      actions: [
        button(lt('Cancel'), { onclick: () => dlg.close() }),
        actionButton(
          'Send report',
          async () => {
            if (
              !validate([
                { field: text, message: lt('Write at least 5 characters.'), check: v => v.length >= 5 },
              ])
            )
              return;
            await c.api.post(`${S}/incidents`, {
              kind: kind.value(),
              text: text.value(),
              severity: sev.value(),
            });
            toast(lt('Sent to the trainers.'), { tone: 'success' });
            dlg.close();
            load();
          },
          { kind: 'primary' },
        ),
      ],
    });
  }

  function draw() {
    const steps = troubleshoot({
      support: { level: 'full' },
      permission: {},
      network: { tier: profile?.tier },
      devices: {},
    });
    mount(
      box,
      profile?.advice ? banner('waiting', lt('Your connection looks weak'), profile.advice) : null,
      card(
        lt('Need help?'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            {},
            lt('Tell the trainers about a technical or behaviour problem. Reports go to the trainers only.'),
          ),
          h(
            'div',
            { class: 'row' },
            button(lt('Report a problem'), { kind: 'primary', icon: 'alert', onclick: report }),
            h(
              'a',
              { class: 'btn btn-secondary', href: '#/help', target: '_blank', rel: 'noopener' },
              icon('external'),
              lt('Open device help'),
            ),
          ),
        ),
      ),
      card(
        lt('Quick fixes'),
        h(
          'ul',
          {},
          steps.slice(0, 2).flatMap(s => s.steps.slice(0, 3).map(t => h('li', {}, t))),
        ),
      ),
      !c.isStaff
        ? null
        : card(
            lt('Reports ({a})', { a: incidents.length }),
            incidents.length
              ? h(
                  'ul',
                  { class: 'rows' },
                  incidents.map(x =>
                    h(
                      'li',
                      {},
                      icon(x.kind === 'technical' ? 'wifi' : 'alert', { size: 20 }),
                      h(
                        'div',
                        { class: 'grow' },
                        h('div', { class: 'title' }, x.text),
                        h(
                          'div',
                          { class: 'sub' },
                          `${x.kind} · ${x.severity} · ${fmtDateTime(x.createdAt || x.ts)}`,
                        ),
                      ),
                      x.resolved || x.status === 'resolved'
                        ? chip(lt('Resolved'), 'covered', 'check')
                        : c.isStaff
                          ? actionButton(
                              'Mark resolved',
                              async () => {
                                await c.api
                                  .post(`${S}/incidents/${x.id}/resolve`, { note: lt('Resolved in class') })
                                  .catch(e => toast(e.plain, { tone: 'error' }));
                                load();
                              },
                              { small: true },
                            )
                          : chip(lt('Open'), 'waiting', 'clock'),
                    ),
                  ),
                )
              : h('p', { class: 'muted' }, lt('No reports.')),
          ),
      card(
        lt('Library links'),
        h(
          'div',
          { class: 'stack' },
          links.length
            ? h(
                'ul',
                { class: 'rows' },
                links.map(l =>
                  h(
                    'li',
                    {},
                    icon('link', { size: 20 }),
                    h(
                      'a',
                      { class: 'grow', href: l.url, target: '_blank', rel: 'noopener noreferrer' },
                      l.title,
                    ),
                    c.isStaff
                      ? button(lt('Remove'), {
                          small: true,
                          onclick: async () => {
                            await c.api.del(`${S}/library-links/${l.id}`);
                            load();
                          },
                        })
                      : null,
                  ),
                ),
              )
            : h('p', { class: 'muted' }, lt('No links shared.')),
          c.isStaff
            ? button(lt('Add a library link'), {
                icon: 'plus',
                small: true,
                onclick: async () => {
                  const v = await formDialog({
                    title: lt('Add a library link'),
                    text: lt('Only approved library websites are accepted.'),
                    fields: [
                      { name: 'title', label: lt('Title'), required: true, minLength: 3 },
                      { name: 'url', label: lt('Web address (https://...)'), required: true, minLength: 10 },
                    ],
                    submitLabel: 'Share link',
                  });
                  if (v)
                    c.api
                      .post(`${S}/library-links`, v)
                      .then(load)
                      .catch(e => toast(e.plain, { tone: 'error' }));
                },
              })
            : null,
        ),
      ),
      c.isStaff && checklist
        ? card(
            lt('Before you end the class'),
            h(
              'ul',
              { class: 'check-list' },
              checklist.items.map(i =>
                h('li', {}, icon(i.done ? 'check-circle' : 'clock', { size: 20 }), h('span', {}, i.label)),
              ),
            ),
          )
        : null,
      c.isStaff && moderation
        ? card(
            lt('Chat reports ({a})', { a: moderation.reports?.length || 0 }),
            moderation.reports?.length
              ? h(
                  'ul',
                  { class: 'rows' },
                  moderation.reports.map(r =>
                    h(
                      'li',
                      {},
                      h(
                        'div',
                        { class: 'grow' },
                        h('div', { class: 'title' }, r.text || r.messageText || lt('Message')),
                        h('div', { class: 'sub' }, r.reason || ''),
                      ),
                    ),
                  ),
                )
              : h('p', { class: 'muted' }, lt('Nobody has reported a message.')),
          )
        : null,
    );
  }
  c.on('incident.new', () => {
    load();
    if (c.isStaff) {
      toast(lt('A new problem report arrived.'));
      c.badge('help', 1);
    }
  });
  c.on('moderation.report', load);
  return { id: 'help', title: t('room.tab.help'), el: box, start: load, shown: load };
}
