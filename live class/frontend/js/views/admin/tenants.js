// Colleges (tenants): separate campuses or partner colleges that share this system but never see each other's people,
// classes or records. Create one, move people in by student or staff number, move classes in, and suspend it if needed.
import { h, clear } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { textField, textArea, checkField } from '../../ui/field.js';
import { chip } from '../../ui/chip.js';
import { banner } from '../../ui/banner.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { rowsTable, verdict } from '../../tools/desk/kit.js';

const say = e =>
  ({
    platform_admin_only: lt('Only an administrator of the main college can manage colleges.'),
    tenant_not_found: lt('That college no longer exists.'),
  })[e.message] ||
  e.plain ||
  e.message;

export default async function tenants({ root: host }) {
  const root = h('div', { class: 'stack' });
  const list = h('div', { class: 'stack', 'aria-live': 'polite' });
  let classes = [];
  const kept = new Map();

  const load = async () => {
    clear(list).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
    try {
      const r = await api.get('/api/v1/b12/tenants');
      clear(list);
      for (const t of r.tenants) list.append(tenantCard(t));
    } catch (e) {
      clear(list).append(banner('problem', lt('Colleges could not be loaded.'), say(e)));
    }
  };

  const tenantCard = t => {
    const out = h('div', { 'aria-live': 'polite' });
    if (kept.has(t.id)) out.append(kept.get(t.id));
    const nums = textArea(lt('Student or staff numbers to move in'), {
      rows: 3,
      hint: lt('One per line or separated by commas.'),
      placeholder: 'ST1042\nTR0007',
    });
    const pickClasses = h('div', { class: 'stack' });
    const chosen = new Set();
    if (t.id !== 'default') {
      for (const c of classes)
        pickClasses.append(
          (() => {
            const f = checkField(`${c.title || c.name || c.id}`, { checked: false });
            f.input.addEventListener('change', () => (f.value() ? chosen.add(c.id) : chosen.delete(c.id)));
            return f.el;
          })(),
        );
    }
    return card(
      t.name,
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'row' },
          chip(t.id, 'neutral', 'building'),
          chip(
            t.status === 'active' ? lt('Active') : lt('Suspended'),
            t.status === 'active' ? 'covered' : 'problem',
            t.status === 'active' ? 'check' : 'alert',
          ),
          chip(lt('{a} people', { a: t.users }), 'info', 'users'),
          chip(lt('{a} classes', { a: t.classes }), 'info', 'book'),
          t.prefixes?.length
            ? chip(lt('Numbers start with {a}', { a: t.prefixes.join(', ') }), 'neutral', 'tag')
            : null,
        ),
        t.id === 'default'
          ? h('p', { class: 'muted' }, lt('This is the main college. It cannot be suspended.'))
          : h(
              'div',
              { class: 'stack' },
              nums.el,
              actionButton(
                lt('Move these people in'),
                async () => {
                  const numbers = nums
                    .value()
                    .split(/[\s,;]+/)
                    .filter(Boolean);
                  if (!numbers.length) return toast(lt('Write at least one number.'), { tone: 'error' });
                  try {
                    const r = await api.post(`/api/v1/b12/tenants/${t.id}/members-by-number`, { numbers });
                    const note = h(
                      'div',
                      {},
                      verdict(
                        r.notFound.length ? 'warn' : 'ok',
                        lt('{a} moved in.', { a: r.moved.length }),
                        [
                          r.alreadyThere.length
                            ? lt('{a} were already there.', { a: r.alreadyThere.length })
                            : '',
                          r.notFound.length ? lt('Not found: {a}', { a: r.notFound.join(', ') }) : '',
                        ]
                          .filter(Boolean)
                          .join(' '),
                      ),
                    );
                    kept.set(t.id, note);
                    clear(out).append(note);
                    load();
                  } catch (e) {
                    clear(out).append(h('p', { class: 'error', role: 'alert' }, say(e)));
                  }
                },
                { kind: 'primary' },
              ),
              classes.length
                ? h(
                    'details',
                    {},
                    h('summary', {}, lt('Move classes into this college')),
                    h(
                      'div',
                      { class: 'stack' },
                      pickClasses,
                      actionButton(lt('Move the chosen classes'), async () => {
                        if (!chosen.size) return toast(lt('Choose at least one class.'), { tone: 'error' });
                        try {
                          const r = await api.post(`/api/v1/b12/tenants/${t.id}/classes`, {
                            classIds: [...chosen],
                          });
                          toast(lt('{a} class(es) moved.', { a: r.moved ?? chosen.size }));
                          load();
                        } catch (e) {
                          toast(say(e), { tone: 'error' });
                        }
                      }),
                    ),
                  )
                : null,
              actionButton(
                t.status === 'active' ? lt('Suspend this college') : lt('Reactivate this college'),
                async () => {
                  const suspend = t.status === 'active';
                  const ok = await confirmDialog({
                    title: suspend ? lt('Suspend {a}?', { a: t.name }) : lt('Reactivate {a}?', { a: t.name }),
                    text: suspend
                      ? lt('Nobody in this college can sign in until it is reactivated.')
                      : lt('People in this college can sign in again.'),
                    confirmLabel: suspend ? lt('Suspend') : lt('Reactivate'),
                    danger: suspend,
                  });
                  if (!ok) return;
                  try {
                    await api.post(`/api/v1/b12/tenants/${t.id}/status`, {
                      status: suspend ? 'suspended' : 'active',
                    });
                    load();
                  } catch (e) {
                    toast(say(e), { tone: 'error' });
                  }
                },
                { kind: t.status === 'active' ? 'danger' : 'secondary' },
              ),
            ),
        out,
      ),
      { headingLevel: 'h3' },
    );
  };

  const id = textField(lt('Short code'), {
    placeholder: 'nakuru',
    hint: lt('Lower-case letters, no spaces. It cannot be changed later.'),
    maxlength: 30,
  });
  const name = textField(lt('Name of the college'), { placeholder: 'Nakuru campus', maxlength: 120 });
  const prefixes = textField(lt('Student numbers start with (optional)'), {
    placeholder: 'NK, NKU',
    hint: lt('Separate several with commas. New people with these numbers join this college automatically.'),
  });
  const createOut = h('div', { 'aria-live': 'polite' });

  try {
    const seen = new Map();
    for (const x of (await api.get('/api/v1/dashboard/upcoming')).sessions || [])
      if (!seen.has(x.classId)) seen.set(x.classId, { id: x.classId, title: x.title });
    classes = [...seen.values()];
  } catch {
    classes = [];
  }
  root.append(
    list,
    card(
      lt('Add a college'),
      h(
        'div',
        { class: 'stack' },
        h('div', { class: 'grid-2' }, id.el, name.el),
        prefixes.el,
        actionButton(
          lt('Add the college'),
          async () => {
            clear(createOut);
            try {
              await api.post('/api/v1/b12/tenants', {
                id: id.value(),
                name: name.value(),
                prefixes: prefixes.value(),
              });
              toast(lt('College added.'));
              load();
            } catch (e) {
              createOut.append(h('p', { class: 'error', role: 'alert' }, say(e)));
            }
          },
          { kind: 'primary' },
        ),
        createOut,
      ),
    ),
  );
  load();
  host.append(root);
  return null;
}
