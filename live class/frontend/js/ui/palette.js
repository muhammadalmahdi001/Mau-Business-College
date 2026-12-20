// Quick menu (Ctrl K): jump to any page or class, or run a common action, with the keyboard only.
import { h, mount, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { navigate } from '../core/router.js';
import { navFor } from '../layout/shell.js';
import { prefs } from '../core/state.js';
import { showShortcuts } from '../core/shortcuts.js';

let open = false;

export function openPalette(me) {
  if (open) return;
  open = true;
  const previous = document.activeElement;
  const input = h('input', {
    class: 'input',
    type: 'text',
    placeholder: 'Type a page, a class or an action',
    'aria-label': 'Quick menu',
    autocomplete: 'off',
    role: 'combobox',
    'aria-expanded': 'true',
    'aria-controls': 'pal-list',
  });
  const list = h('ul', {
    id: 'pal-list',
    class: 'rows',
    role: 'listbox',
    style: { maxHeight: '50vh', overflowY: 'auto', marginTop: '8px' },
  });
  const dialog = h(
    'div',
    { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Quick menu' },
    input,
    list,
  );
  const overlay = h('div', { class: 'overlay', style: { alignItems: 'start', paddingTop: '12vh' } }, dialog);
  let items = [],
    sel = 0,
    classes = null;

  const pages = navFor(me)
    .flatMap(g => g.items)
    .map(i => ({ label: i.label, hint: 'Page', icon: i.icon, run: () => navigate(i.href) }));
  const actions = [
    {
      label: 'Switch theme',
      hint: 'Action',
      icon: 'moon',
      run: () => prefs.set({ theme: prefs.get().theme === 'dark' ? 'light' : 'dark' }),
    },
    {
      label: 'Use larger text',
      hint: 'Action',
      icon: 'text',
      run: () => prefs.set({ text: prefs.get().text === 'large' ? 'normal' : 'large' }),
    },
    { label: 'Keyboard shortcuts', hint: 'Action', icon: 'info', run: showShortcuts },
  ];

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    open = false;
    previous?.focus?.();
  };
  const choose = i => {
    const it = items[i];
    if (!it) return;
    close();
    it.run();
  };
  function draw() {
    mount(
      list,
      items.length
        ? items.map((it, i) =>
            h(
              'li',
              {
                role: 'option',
                'aria-selected': String(i === sel),
                style: {
                  cursor: 'pointer',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  background: i === sel ? 'var(--mint)' : 'transparent',
                },
                onclick: () => choose(i),
                onmousemove: () => {
                  if (sel !== i) {
                    sel = i;
                    draw();
                  }
                },
              },
              icon(it.icon || 'chevron-right', { size: 20 }),
              h('div', { class: 'grow' }, it.label),
              h('span', { class: 'small muted' }, it.hint),
            ),
          )
        : h('li', { class: 'muted' }, 'Nothing matches. Try a different word.'),
    );
  }
  async function refresh() {
    const q = input.value.trim().toLowerCase();
    if (q && !classes)
      classes = (await api.get('/api/v1/b3/lookup/sessions').catch(() => ({ items: [] }))).items.map(s => ({
        label: s.label,
        hint: 'Class',
        icon: 'calendar',
        run: () => navigate('/classes/' + s.value),
      }));
    items = [...pages, ...(classes || []), ...actions]
      .filter(x => !q || x.label.toLowerCase().includes(q))
      .slice(0, 12);
    sel = 0;
    draw();
  }
  function onKey(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      sel = Math.min(items.length - 1, sel + 1);
      draw();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      sel = Math.max(0, sel - 1);
      draw();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // Make sure the list matches what is typed even if the person pressed Enter quickly.
      refresh().then(() => choose(sel));
    }
  }
  input.addEventListener('input', debounce(refresh, 120));
  document.addEventListener('keydown', onKey, true);
  overlay.addEventListener('mousedown', e => {
    if (e.target === overlay) close();
  });
  document.body.append(overlay);
  input.focus();
  refresh();
}
