import { t } from '../core/i18n.js';
// Chat tab: public chat, private messages, announcements, pinned messages, topics, reporting, moderation and export.
import { h, mount, download, announce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtTime } from '../core/format.js';
import { button, actionButton } from '../ui/button.js';
import { selectField } from '../ui/field.js';
import { formDialog, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { banner } from '../ui/banner.js';
import { menuButton } from '../ui/menu.js';

import { lt } from '../learn/i18n.js';
export default function chat(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const log = h('div', {
    class: 'chat-log',
    role: 'log',
    'aria-live': 'polite',
    'aria-label': lt('Chat messages'),
  });
  const notice = h('div');
  const input = h('input', {
    class: 'input',
    type: 'text',
    maxlength: 500,
    placeholder: lt('Write to everyone'),
    'aria-label': lt('Message'),
    autocomplete: 'off',
  });
  const send = button(lt('Send'), { kind: 'primary', icon: 'send', type: 'submit' });
  const toSel = h(
    'select',
    { class: 'select', 'aria-label': lt('Send to'), style: { maxWidth: '170px' } },
    h('option', { value: '' }, lt('Everyone')),
  );
  let mode = 'all',
    topics = [],
    messages = [],
    pinnedId = null;

  const form = h(
    'form',
    {
      class: 'composer',
      onsubmit: async e => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        try {
          if (toSel.value) await c.api.post(`${S}/chat/private`, { to: toSel.value, text });
          else await c.api.post(`${S}/chat`, { text });
          input.value = '';
        } catch (err) {
          toast(err.plain, { tone: 'error' });
        }
      },
    },
    toSel,
    input,
    send,
  );

  function bubbleFor(m) {
    const mine = m.userId === c.me.id;
    const actions = h(
      'div',
      { class: 'bubble-actions' },
      !mine && !m.deleted ? h('button', { type: 'button', onclick: () => report(m) }, lt('Report')) : null,
      c.isStaff && !m.deleted
        ? h(
            'button',
            {
              type: 'button',
              onclick: () =>
                c.api
                  .post(`${S}/chat/${m.id}/pin`, { pinned: !m.pinned })
                  .catch(e => toast(e.plain, { tone: 'error' })),
            },
            m.pinned ? lt('Unpin') : lt('Pin'),
          )
        : null,
      c.isStaff && !m.deleted
        ? h('button', { type: 'button', onclick: () => moderate(m) }, lt('Remove'))
        : null,
    );
    return h(
      'div',
      {
        class: ['bubble', mine && 'mine', m.kind === 'announce' && 'announce', m.to && 'private'],
        id: 'msg-' + m.id,
      },
      h(
        'div',
        { class: 'who-line' },
        m.pinned ? icon('pin', { size: 14 }) : null,
        m.name,
        m.kind === 'announce' ? lt(' (announcement)') : m.to ? lt(' (private)') : '',
        h('time', {}, fmtTime(m.ts)),
      ),
      m.deleted ? h('em', { class: 'muted' }, lt('This message was removed.')) : m.text,
      actions,
    );
  }
  async function report(m) {
    const v = await formDialog({
      title: lt('Report this message'),
      text: lt('Trainers are told. Only they can see who reported.'),
      fields: [{ name: 'reason', label: lt('What is wrong?'), required: true, minLength: 3 }],
      submitLabel: 'Send report',
    });
    if (v)
      c.api
        .post(`${S}/chat/${m.id}/report`, { reason: v.reason })
        .then(() => toast(lt('Reported to the trainers.'), { tone: 'success' }))
        .catch(e => toast(e.plain, { tone: 'error' }));
  }
  async function moderate(m) {
    const v = await formDialog({
      title: lt('Remove this message'),
      fields: [{ name: 'reason', label: lt('Reason (kept in the audit log)'), required: true, minLength: 3 }],
      submitLabel: 'Remove message',
      danger: true,
    });
    if (v)
      c.api
        .post(`${S}/chat/${m.id}/moderate`, { reason: v.reason })
        .catch(e => toast(e.plain, { tone: 'error' }));
  }
  function draw() {
    mount(
      log,
      messages.filter(m => !m.to || m.to === c.me.id || m.userId === c.me.id || c.isStaff).map(bubbleFor),
    );
    log.scrollTop = log.scrollHeight;
    const pinned = messages.find(m => m.pinned && !m.deleted);
    mount(
      notice,
      mode === 'off'
        ? banner('waiting', lt('Chat is switched off'), lt('The trainer turned chat off.'))
        : mode === 'staff_only' && !c.isStaff
          ? banner('info', lt('Only trainers can write right now'), null)
          : null,
      pinned ? banner('info', lt('Pinned'), pinned.text) : null,
    );
    const blocked = (mode === 'off' || (mode === 'staff_only' && !c.isStaff)) && !c.isStaff;
    input.disabled = blocked;
    send.disabled = blocked;
  }
  async function load() {
    messages = (await c.api.get(`${S}/chat`)).messages;
    const roster = (await c.api.get(`${S}/roster`).catch(() => ({ roster: [] }))).roster;
    const targets = c.isStaff
      ? roster.filter(m => m.userId !== c.me.id)
      : roster.filter(m => ['lead', 'co', 'assessor'].includes(m.role));
    toSel.replaceChildren(
      h('option', { value: '' }, lt('Everyone')),
      ...targets.map(m => h('option', { value: m.userId }, lt('Private: {a}', { a: m.displayName }))),
    );
    if (!c.cls.policy.privateChat && !c.isStaff) toSel.hidden = true;
    draw();
  }
  c.on('chat.message', d => {
    const m = d.message || d;
    if (!messages.some(x => x.id === m.id)) messages.push(m);
    draw();
    if (m.userId !== c.me.id) {
      c.badge('chat', 1);
      if (m.kind === 'announce') announce(m.text, 'assertive');
    }
  });
  c.on('chat.pin', load);
  c.on('chat.deleted', load);
  c.on('chat.config', d => {
    mode = d.mode;
    draw();
  });

  const staffTools = c.isStaff
    ? h(
        'div',
        { class: 'row', style: { marginTop: '12px' } },
        menuButton({
          label: lt('Chat settings'),
          kind: 'text',
          iconName: 'settings',
          align: 'left',
          items: [
            ['all', lt('Everyone can write')],
            ['staff_only', lt('Trainers only')],
            ['off', lt('Turn chat off')],
          ].map(([m, l]) => ({
            label: l,
            run: () =>
              c.api
                .put(`${S}/chat/config`, { mode: m })
                .then(() => toast(lt('Chat updated.'), { tone: 'success' }))
                .catch(e => toast(e.plain, { tone: 'error' })),
          })),
        }),
        button(lt('Make an announcement'), {
          icon: 'message',
          onclick: async () => {
            const v = await formDialog({
              title: lt('Announce to everyone'),
              fields: [{ name: 'text', label: lt('Message'), required: true, multiline: true }],
              submitLabel: 'Send announcement',
            });
            if (v)
              c.api.post(`${S}/announce`, { text: v.text }).catch(e => toast(e.plain, { tone: 'error' }));
          },
        }),
        actionButton(
          'Download chat',
          async () => download(`chat-${c.sid}.txt`, await c.api.text(`${S}/chat-export`)),
          { icon: 'download' },
        ),
      )
    : null;

  const el = h('div', {}, notice, log, form, staffTools);
  return {
    id: 'chat',
    title: t('room.tab.chat'),
    el,
    start: load,
    shown: () => {
      draw();
    },
  };
}
