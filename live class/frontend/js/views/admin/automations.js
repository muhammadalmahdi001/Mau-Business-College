// Automations: the 200+ jobs that run by themselves (close abandoned polls, nudge late students, check backups ...).
// One hand-made screen replaces a form per job: find a job, see when it last ran and what it did, switch it on or off,
// run it once now, and change its settings (each setting is shown with the right kind of box for its value).
import { h, clear } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { relative } from '../../core/format.js';
import { card, stat } from '../../ui/misc.js';
import { segmented } from '../../ui/field.js';
import { button, actionButton } from '../../ui/button.js';
import { chip } from '../../ui/chip.js';
import { openDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { human } from '../../tools/kit.js';

export const everyText = s => {
  s = Number(s) || 0;
  if (s < 90) return lt('every {a} seconds', { a: s });
  if (s < 5400) return lt('every {a} minutes', { a: Math.round(s / 60) });
  if (s < 129600) return lt('every {a} hours', { a: Math.round(s / 3600) });
  return lt('every {a} days', { a: Math.round(s / 86400) });
};

// One setting, drawn with a box that suits its value: switch for yes/no, number box for numbers, text box otherwise.
export function settingControl(key, value) {
  const label = human(key);
  const id = 'set-' + key + '-' + Math.random().toString(36).slice(2, 6);
  if (typeof value === 'boolean') {
    const input = h('input', { id, type: 'checkbox', checked: value });
    return {
      key,
      el: h(
        'label',
        { class: 'check', for: id },
        input,
        h('span', { class: 'check-text' }, h('span', {}, label)),
      ),
      read: () => input.checked,
      changed: () => input.checked !== value,
    };
  }
  if (typeof value === 'number') {
    const input = h('input', {
      id,
      class: 'input',
      type: 'number',
      value: String(value),
      step: Number.isInteger(value) ? '1' : 'any',
    });
    return {
      key,
      el: h('div', { class: 'field' }, h('label', { for: id }, label), input),
      read: () => (input.value === '' ? value : Number(input.value)),
      changed: () => input.value !== '' && Number(input.value) !== value,
    };
  }
  if (typeof value === 'string') {
    const input = h('input', { id, class: 'input', type: 'text', value });
    return {
      key,
      el: h('div', { class: 'field' }, h('label', { for: id }, label), input),
      read: () => input.value,
      changed: () => input.value !== value,
    };
  }
  return null; // lists and nested objects are not edited here; they are shown as read-only notes
}

export default async function automations({ root }) {
  const list = h('div', { class: 'stack' });
  const summary = h('div', { class: 'stats' });
  const search = h('input', {
    class: 'input',
    type: 'search',
    placeholder: lt('Find an automation'),
    'aria-label': lt('Find an automation'),
  });
  let rows = [];
  let filter = 'all';
  const filters = segmented(
    [
      { value: 'all', label: lt('All') },
      { value: 'problems', label: lt('With errors') },
      { value: 'off', label: lt('Switched off') },
      { value: 'ran', label: lt('Ran recently') },
    ],
    {
      value: 'all',
      onchange: v => {
        filter = v;
        draw();
      },
      label: lt('Show'),
    },
  );

  async function load() {
    const r = await api.get('/api/v1/b3/automations');
    rows = r.automations || [];
    draw();
  }

  function draw() {
    const on = rows.filter(a => a.enabled).length;
    const bad = rows.filter(a => a.errors > 0 || a.lastError).length;
    clear(summary).append(
      stat(lt('Automations'), rows.length),
      stat(lt('Switched on'), on),
      stat(lt('Switched off'), rows.length - on),
      stat(lt('With errors'), bad),
    );
    const q = search.value.trim().toLowerCase();
    const shown = rows.filter(a => {
      if (q && !(a.title + ' ' + a.id).toLowerCase().includes(q)) return false;
      if (filter === 'problems') return a.errors > 0 || a.lastError;
      if (filter === 'off') return !a.enabled;
      if (filter === 'ran') return a.lastRunAt && Date.now() - a.lastRunAt < 86400000;
      return true;
    });
    clear(list);
    if (!shown.length) return list.append(h('p', { class: 'muted' }, lt('No automation matches.')));
    list.append(
      h(
        'ul',
        { class: 'rows automation-list' },
        shown.slice(0, 100).map(a => rowFor(a)),
      ),
      shown.length > 100
        ? h('p', { class: 'muted' }, lt('Showing the first 100. Type in the box to narrow the list.'))
        : null,
    );
  }

  function rowFor(a) {
    const state = a.lastError
      ? chip(lt('Last run failed'), 'problem', 'alert')
      : a.enabled
        ? chip(lt('On'), 'covered', 'check')
        : chip(lt('Off'), 'neutral', 'pause');
    return h(
      'li',
      { class: 'row automation-row', dataset: { id: a.id } },
      h(
        'div',
        { class: 'grow' },
        h('strong', {}, a.title),
        h(
          'div',
          { class: 'muted' },
          `${everyText(a.everyS)} · ${a.lastRunAt ? lt('last ran {a}', { a: relative(a.lastRunAt) }) : lt('has not run yet')}${a.runs ? ' · ' + lt('{a} runs', { a: a.runs }) : ''}`,
        ),
        a.lastError ? h('div', { class: 'error' }, a.lastError) : null,
      ),
      state,
      actionButton(
        a.enabled ? lt('Switch off') : lt('Switch on'),
        async () => {
          await api.post(`/api/v1/b3/automations/${encodeURIComponent(a.id)}/toggle`, {
            enabled: !a.enabled,
          });
          toast(a.enabled ? lt('Switched off') : lt('Switched on'), { tone: 'success' });
          await load();
        },
        { small: true },
      ),
      actionButton(
        lt('Run once now'),
        async () => {
          const r = await api.post(`/api/v1/b3/automations/${encodeURIComponent(a.id)}/run`, {});
          toast(lt('Done: {a}', { a: resultText(r.result) }), { tone: 'success' });
          await load();
        },
        { small: true },
      ),
      button(lt('Settings'), { small: true, onclick: () => openSettings(a) }),
    );
  }

  const resultText = res => {
    if (res == null) return lt('nothing to do');
    if (typeof res !== 'object') return String(res);
    const parts = Object.entries(res)
      .filter(([, v]) => typeof v !== 'object')
      .map(([k, v]) => `${human(k).toLowerCase()} ${v}`);
    return parts.join(', ') || lt('finished');
  };

  async function openSettings(a) {
    const st = await api.get(`/api/v1/b3/auto/${encodeURIComponent(a.id)}/status`);
    const controls = Object.entries(st.config || {})
      .map(([k, v]) => settingControl(k, v))
      .filter(Boolean);
    const notes = Object.entries(st.config || {})
      .filter(([, v]) => v && typeof v === 'object')
      .map(([k]) => human(k));
    const err = h('p', { class: 'error', role: 'alert', hidden: true });
    let dlg;
    const save = async () => {
      const body = {};
      for (const c of controls) if (c.changed()) body[c.key] = c.read();
      if (!Object.keys(body).length) return dlg.close();
      try {
        await api.put(`/api/v1/b3/auto/${encodeURIComponent(a.id)}/config`, body);
        toast(lt('Settings saved'), { tone: 'success' });
        dlg.close();
        load();
      } catch (e) {
        err.hidden = false;
        err.textContent = e.plain || e.message;
      }
    };
    dlg = openDialog({
      title: a.title,
      body: h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          `${everyText(a.everyS)}. ${st.automation?.lastResult ? lt('Last result: {a}', { a: resultText(st.automation.lastResult) }) : ''}`,
        ),
        controls.length
          ? h(
              'div',
              { class: 'form-grid' },
              controls.map(c => c.el),
            )
          : h('p', { class: 'muted' }, lt('This automation has no settings to change.')),
        notes.length
          ? h(
              'p',
              { class: 'muted' },
              lt('Also has: {a}. These are managed by the college setup.', { a: notes.join(', ') }),
            )
          : null,
        err,
      ),
      actions: controls.length
        ? [
            button(lt('Cancel'), { onclick: () => dlg.close() }),
            button(lt('Save'), { kind: 'primary', onclick: save }),
          ]
        : [button(lt('Close'), { onclick: () => dlg.close() })],
    });
  }

  search.addEventListener('input', draw);
  root.append(
    card(
      lt('Automations that run by themselves'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          lt(
            'These jobs keep the system tidy and send reminders without anyone pressing a button. Switch off any you do not want. Nothing here changes a class that is already running.',
          ),
        ),
        summary,
        h('div', { class: 'row' }, search, filters.el),
        list,
      ),
    ),
  );
  await load();
}
