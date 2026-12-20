// Who can do what in a class: a grid of things people do in a live class (chat, raise a hand, run a poll, record…) against
// the roles that take part. Tick a box to allow it. A few powers can never be taken from the lead trainer, and those boxes
// are locked so a mistake cannot leave a class without anyone able to run it.
import { h, clear } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { chip } from '../../ui/chip.js';
import { lt } from '../../learn/i18n.js';
import { verdict } from '../../tools/desk/kit.js';

const ROLE = {
  lead: lt('Lead trainer'),
  assistant: lt('Assistant'),
  guest: lt('Guest speaker'),
  student: lt('Student'),
  observer: lt('Observer'),
  assessor: lt('Assessor'),
  interpreter: lt('Interpreter'),
  admin: lt('Administrator'),
};
const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));

export default async function classPermissions({ root }) {
  const body = h('div', { class: 'stack', 'aria-live': 'polite' });
  root.append(body);
  const load = async () => {
    clear(body).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
    try {
      const { result } = await api.get('/api/v1/b11/roles/matrix');
      draw(result);
    } catch (e) {
      clear(body).append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };

  const draw = r => {
    const draft = Object.fromEntries(Object.entries(r.matrix).map(([k, v]) => [k, new Set(v)]));
    const changed = () =>
      r.capabilities.filter(c => !same([...draft[c.id]].sort(), [...r.matrix[c.id]].sort()));
    const save = actionButton(
      lt('Save changes'),
      async () => {
        const diff = changed();
        if (!diff.length) return toast(lt('Nothing has changed.'));
        const ok = await confirmDialog({
          title: lt('Change {a} permission(s)?', { a: diff.length }),
          text: lt('It applies to every class from the next time someone joins. The change is recorded.'),
          confirmLabel: lt('Save'),
        });
        if (!ok) return;
        try {
          await api.put('/api/v1/b11/roles/matrix', {
            matrix: Object.fromEntries(diff.map(c => [c.id, [...draft[c.id]]])),
          });
          toast(lt('Saved.'));
          load();
        } catch (e) {
          toast(e.data?.errors?.join(' ') || e.plain || e.message, { tone: 'error' });
        }
      },
      { kind: 'primary' },
    );
    const state = h('span', { class: 'muted small', role: 'status' });
    const mark = () =>
      (state.textContent = changed().length ? lt('{a} change(s) not saved', { a: changed().length }) : '');

    const head = h(
      'tr',
      {},
      h('th', { scope: 'col' }, lt('What people do')),
      ...r.roles.map(x => h('th', { scope: 'col' }, ROLE[x] || x)),
    );
    const rows = r.capabilities.map(c =>
      h(
        'tr',
        {},
        h(
          'th',
          { scope: 'row' },
          c.label,
          same([...draft[c.id]].sort(), [...r.defaults[c.id]].sort())
            ? null
            : h('span', { class: 'small muted' }, ' ', lt('(changed from the usual)')),
        ),
        ...r.roles.map(role => {
          const locked = c.floor.includes(role);
          const input = h('input', {
            type: 'checkbox',
            checked: draft[c.id].has(role),
            disabled: locked,
            'aria-label': `${ROLE[role] || role}: ${c.label}`,
          });
          input.addEventListener('change', () => {
            input.checked ? draft[c.id].add(role) : draft[c.id].delete(role);
            mark();
          });
          return h(
            'td',
            { class: 'center' },
            input,
            locked ? h('span', { class: 'sr-only' }, lt('Always allowed')) : null,
          );
        }),
      ),
    );
    clear(body).append(
      verdict(
        'info',
        lt('Locked boxes are powers that always stay with the lead trainer and the administrator.'),
      ),
      h(
        'div',
        {
          class: 'table-wrap',
          tabindex: '0',
          role: 'region',
          'aria-label': lt('Permissions grid, scrolls sideways'),
        },
        h('table', { class: 'table' }, h('thead', {}, head), h('tbody', {}, rows)),
      ),
      h(
        'div',
        { class: 'row' },
        save,
        actionButton(lt('Go back to the usual settings'), async () => {
          const ok = await confirmDialog({
            title: lt('Go back to the usual settings?'),
            text: lt('Every change you made to this grid is removed.'),
            confirmLabel: lt('Go back'),
            danger: true,
          });
          if (!ok) return;
          await api.post('/api/v1/b11/roles/matrix/reset', {});
          toast(lt('Back to the usual settings.'));
          load();
        }),
        state,
      ),
    );
  };
  load();
  return null;
}
