import { t } from '../core/i18n.js';
// People tab: who is in the room, the waiting room, hands, and trainer actions on each person.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { statusChip, chip } from '../ui/chip.js';
import { avatar } from '../ui/misc.js';
import { button, actionButton } from '../ui/button.js';
import { menuButton } from '../ui/menu.js';
import { formDialog, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { empty } from '../ui/empty.js';

import { lt } from '../learn/i18n.js';
const ROLE = {
  lead: 'Lead trainer',
  co: 'Co-trainer',
  assessor: 'Assessor',
  student: 'Learner',
  observer: 'Observer',
  admin: 'Administrator',
};

export default function people(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const el = h('div', { class: 'stack' });
  const head = h('div', { class: 'row' });
  const waitBox = h('div'),
    listBox = h('div');
  el.append(head, waitBox, listBox);
  let roster = [],
    waiting = [],
    feat = null,
    active = null,
    speaking = new Set();

  async function load() {
    const r = await c.api.get(`${S}/roster`);
    roster = r.roster;
    head.replaceChildren(
      chip(
        lt('{a} of {b} in the room', { a: r.count, b: r.limit }),
        r.count >= r.limit ? 'waiting' : 'neutral',
        'users',
      ),
    );
    if (c.isStaff) waiting = (await c.api.get(`${S}/waiting`).catch(() => ({ waiting: [] }))).waiting;
    draw();
  }

  function actions(m) {
    if (!c.isStaff || m.userId === c.me.id || ['lead', 'admin'].includes(m.role)) return null;
    return menuButton({
      label: lt('Actions for {a}', { a: m.displayName }),
      items: [
        {
          label: lt('Mute'),
          icon: 'mic-off',
          run: async () => {
            await c.api.post(`${S}/media/mute/${m.userId}`);
            toast(lt('{a} is muted.', { a: m.displayName }), { tone: 'success' });
          },
        },
        {
          label: lt('Allow them to speak'),
          icon: 'mic',
          run: () =>
            c.api
              .post(`${S}/speaking/${m.userId}/grant`)
              .then(() => toast(lt('Speaking allowed.'), { tone: 'success' }))
              .catch(e => toast(e.plain, { tone: 'error' })),
        },
        {
          label: lt('Stop them speaking'),
          icon: 'mic-off',
          run: () =>
            c.api
              .post(`${S}/speaking/${m.userId}/revoke`)
              .then(() => toast(lt('Speaking stopped.')))
              .catch(e => toast(e.plain, { tone: 'error' })),
        },
        {
          label: lt('Let them share their screen'),
          icon: 'screen',
          run: () =>
            c.api
              .put(`${S}/media/permissions/${m.userId}`, { screen: true })
              .then(() => toast(lt('Screen sharing allowed.'), { tone: 'success' }))
              .catch(e => toast(e.plain, { tone: 'error' })),
        },
        {
          label: lt('Spotlight on stage'),
          icon: 'star',
          run: () =>
            c.api
              .put(`${S}/media/featured`, { userId: m.userId })
              .catch(e => toast(e.plain, { tone: 'error' })),
        },
        { separator: true },
        {
          label: lt('Suspend for a while'),
          icon: 'lock',
          danger: true,
          run: async () => {
            const v = await formDialog({
              title: lt('Suspend {a}', { a: m.displayName }),
              text: lt('They are disconnected and cannot come back until the time ends.'),
              fields: [
                {
                  name: 'minutes',
                  label: lt('Minutes (1 to 120)'),
                  type: 'number',
                  value: 10,
                  required: true,
                  min: 1,
                  max: 120,
                },
                { name: 'reason', label: lt('Reason'), required: true, minLength: 3 },
              ],
              submitLabel: 'Suspend',
              danger: true,
            });
            if (v)
              c.api
                .post(`${S}/members/${m.userId}/suspend`, { minutes: v.minutes, reason: v.reason })
                .then(load)
                .catch(e => toast(e.plain, { tone: 'error' }));
          },
        },
        {
          label: lt('Remove from class'),
          icon: 'x',
          danger: true,
          run: async () => {
            const v = await formDialog({
              title: lt('Remove {a}', { a: m.displayName }),
              text: lt('They are disconnected. You can allow them back in.'),
              fields: [{ name: 'reason', label: lt('Reason'), required: true, minLength: 3 }],
              submitLabel: 'Remove',
              danger: true,
            });
            if (v)
              c.api
                .post(`${S}/members/${m.userId}/remove`, { reason: v.reason, allowReentry: true })
                .then(load)
                .catch(e => toast(e.plain, { tone: 'error' }));
          },
        },
      ],
    });
  }

  function draw() {
    mount(
      waitBox,
      waiting.length
        ? h(
            'div',
            { class: 'notice-box stack' },
            h('h3', {}, lt('{a} in the waiting room', { a: waiting.length })),
            h(
              'ul',
              { class: 'rows' },
              waiting.map(w =>
                h(
                  'li',
                  {},
                  avatar(w.name || w.displayName, true),
                  h('div', { class: 'grow' }, h('div', { class: 'title' }, w.name || w.displayName)),
                  actionButton(
                    'Let in',
                    async () => {
                      await c.api.post(`${S}/waiting/${w.userId}/admit`);
                      load();
                    },
                    { kind: 'primary', small: true },
                  ),
                  actionButton(
                    'Not now',
                    async () => {
                      await c.api.post(`${S}/waiting/${w.userId}/reject`, { reason: 'Not admitted' });
                      load();
                    },
                    { small: true },
                  ),
                ),
              ),
            ),
            waiting.length > 1
              ? actionButton(
                  'Let everyone in',
                  async () => {
                    for (const w of waiting)
                      await c.api.post(`${S}/waiting/${w.userId}/admit`).catch(() => {});
                    load();
                  },
                  { small: true },
                )
              : null,
          )
        : null,
    );
    mount(
      listBox,
      roster.length
        ? h(
            'ul',
            { class: 'rows', 'aria-label': lt('People in the class') },
            roster.map(m =>
              h(
                'li',
                {},
                avatar(m.displayName, true),
                h(
                  'div',
                  { class: 'grow' },
                  h('div', { class: 'title' }, m.displayName, m.userId === c.me.id ? lt(' (you)') : ''),
                  h('div', { class: 'sub' }, ROLE[m.role] || m.role),
                ),
                speaking.has(m.userId) ? chip(lt('Speaking'), 'covered', 'mic') : null,
                m.userId === feat ? chip(lt('On stage'), 'info', 'star') : null,
                m.state !== 'active'
                  ? statusChip(
                      m.state === 'disconnected' ? 'waiting' : 'ended',
                      m.state === 'disconnected' ? 'Reconnecting' : m.state,
                    )
                  : null,
                actions(m),
              ),
            ),
          )
        : empty({ icon: 'users', title: lt('Nobody here yet'), text: lt('People appear as they join.') }),
    );
  }

  c.on('roster.changed', load);
  c.on('waiting.changed', load);
  c.on('speaker.featured', d => {
    feat = d.userId;
    draw();
  });
  c.on('speaker.active', d => {
    active = d.userId;
  });
  c.on('member.suspended', load);
  c.on('admission.decision', load);
  c.on('moderation.report', d => {
    if (c.isStaff) {
      toast(lt('A message was reported.'), { tone: 'info' });
      c.badge('chat', 1);
    }
  });
  return { id: 'people', title: t('room.tab.people'), el, start: load, shown: load };
}
