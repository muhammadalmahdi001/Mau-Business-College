// Message wording: the text of the notifications people receive, such as class reminders. Pick a notification, edit its
// wording with the allowed placeholders, see how it will read with sample values, and propose it. A different
// administrator must approve before anyone receives the new wording.
import { h, clear } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { actionButton, button } from '../../ui/button.js';
import { textField, textArea, selectField } from '../../ui/field.js';
import { chip } from '../../ui/chip.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { group, verdict, rowsTable } from '../../tools/desk/kit.js';

const SAMPLE = { title: 'Database Systems', minutes: 10, time: '10:30', room: 'Lab 2' };
const render = s => String(s).replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (_, k) => SAMPLE[k] ?? '?');
const STATE = {
  pending: lt('Waiting for a second administrator'),
  approved: lt('Live'),
  rejected: lt('Turned down'),
};
const TONE = { pending: 'waiting', approved: 'covered', rejected: 'problem' };
const say = e =>
  ({
    unknown_placeholders: lt('The new wording uses a placeholder this notification does not have: {a}.', {
      a: (e.data?.extra || []).join(', '),
    }),
    second_administrator_required: lt('A different administrator must approve this.'),
    proposal_not_pending: lt('That proposal is no longer waiting.'),
  })[e.message] ||
  e.plain ||
  e.message;

export default async function messageWording({ root, me }) {
  let templates = [];
  try {
    templates = (await api.get('/api/v1/b7/comms/templates')).rows;
  } catch (e) {
    return void root.append(h('p', { class: 'error', role: 'alert' }, say(e)));
  }

  const edit = () => {
    if (!templates.length)
      return { el: verdict('info', lt('No notification wording is set up yet.')), stop() {} };
    const pick = selectField(
      lt('Which notification'),
      templates.map(t => ({ value: t.type, label: `${t.type} (${lt('version {a}', { a: t.version })})` })),
      { value: templates[0].type, onchange: load },
    );
    const title = textField(lt('Title'), { maxlength: 100 });
    const body = textArea(lt('Message'), { rows: 4, maxlength: 400 });
    const chips = h('div', { class: 'row', role: 'group', 'aria-label': lt('Placeholders you can insert') });
    const preview = h('div', { class: 'desk-note', 'aria-live': 'polite' });
    const out = h('div', { 'aria-live': 'polite' });
    const cur = () => templates.find(t => t.type === pick.value());
    const paint = () => {
      clear(preview).append(h('strong', {}, render(title.value()) || '…'), h('p', {}, render(body.value())));
    };
    function load() {
      const t = cur();
      title.set?.(t.title);
      body.set?.(t.body);
      const ti = title.el.querySelector('input'),
        bo = body.el.querySelector('textarea');
      if (ti) ti.value = t.title;
      if (bo) bo.value = t.body;
      clear(chips).append(
        ...t.placeholders.map(p =>
          button(`{{${p}}}`, {
            small: true,
            onclick: () => {
              if (!bo) return;
              bo.value += (bo.value && !/\s$/.test(bo.value) ? ' ' : '') + `{{${p}}}`;
              paint();
            },
          }),
        ),
      );
      clear(out);
      paint();
    }
    title.el.addEventListener('input', paint);
    body.el.addEventListener('input', paint);
    load();
    return {
      el: card(
        lt('Change the wording'),
        h(
          'div',
          { class: 'stack' },
          pick.el,
          title.el,
          body.el,
          h(
            'div',
            {},
            h(
              'p',
              { class: 'muted small' },
              lt('Placeholders this notification allows. Tap one to add it to the message:'),
            ),
            chips,
          ),
          h(
            'div',
            {},
            h('h4', {}, lt('How it will read')),
            preview,
            h('p', { class: 'muted small' }, lt('Shown with example values.')),
          ),
          actionButton(
            lt('Propose this wording'),
            async () => {
              clear(out);
              try {
                await api.post('/api/v1/b7/comms/template-proposals', {
                  type: pick.value(),
                  title: title.value(),
                  body: body.value(),
                });
                toast(lt('Proposed. A different administrator must approve it.'));
                out.append(
                  verdict(
                    'ok',
                    lt('Proposed.'),
                    lt('Nothing changes until a different administrator approves it.'),
                  ),
                );
              } catch (e) {
                out.append(h('p', { class: 'error', role: 'alert' }, say(e)));
              }
            },
            { kind: 'primary' },
          ),
          out,
        ),
      ),
      stop() {},
    };
  };

  const proposals = () => {
    const box = h('div', { class: 'stack', 'aria-live': 'polite' });
    const load = async () => {
      clear(box).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
      try {
        const r = await api.get('/api/v1/b7/comms/template-proposals');
        clear(box).append(
          rowsTable(
            r.rows,
            [
              { label: lt('Notification'), get: x => x.type },
              { label: lt('Proposed title'), get: x => x.previewTitle ?? render(x.title) },
              { label: lt('Proposed message'), get: x => x.previewBody ?? render(x.body) },
              { label: lt('By'), get: x => x.proposedBy },
              {
                label: lt('State'),
                get: x => chip(STATE[x.status] || x.status, TONE[x.status] || 'neutral', 'flag'),
              },
              {
                label: '',
                get: x =>
                  x.status === 'pending'
                    ? actionButton(
                        lt('Approve'),
                        async () => {
                          const ok = await confirmDialog({
                            title: lt('Make this wording live?'),
                            text: lt('Everyone receives this wording from now on.'),
                            confirmLabel: lt('Approve'),
                          });
                          if (!ok) return;
                          try {
                            await api.post('/api/v1/b7/comms/template-proposals/approve', { id: x.id });
                            toast(lt('Approved. The new wording is live.'));
                            load();
                          } catch (e) {
                            toast(say(e), { tone: 'error' });
                          }
                        },
                        { small: true },
                      )
                    : '',
              },
            ],
            { emptyText: lt('No wording change has been proposed.') },
          ),
        );
      } catch (e) {
        clear(box).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    load();
    return { el: card(lt('Proposed changes'), box), stop() {} };
  };

  const g = group(
    [
      { id: 'edit', label: lt('Change wording'), build: edit },
      { id: 'proposals', label: lt('Waiting for approval'), build: proposals },
    ],
    { label: lt('Message wording'), prefix: 'wording' },
  );
  root.append(g.el);
  return g;
}
