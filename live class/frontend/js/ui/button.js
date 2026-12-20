// Buttons say what they do: a verb and an object. One filled button per screen.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from './toast.js';
import { plainError } from '../core/errors.js';

const KINDS = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  tertiary: 'btn-tertiary',
  danger: 'btn-danger',
  'danger-outline': 'btn-danger-outline',
  icon: 'btn-icon',
};

export function button(
  label,
  {
    kind = 'secondary',
    icon: iconName,
    onclick,
    type = 'button',
    small = false,
    block = false,
    disabled = false,
    ariaLabel,
    title,
    pressed,
    className = '',
    id,
  } = {},
) {
  const el = h('button', {
    type,
    id,
    title,
    disabled,
    class: ['btn', KINDS[kind] || KINDS.secondary, small && 'btn-small', block && 'btn-block', className],
    'aria-label': ariaLabel || (kind === 'icon' ? label : undefined),
    'aria-pressed': pressed === undefined ? undefined : String(pressed),
  });
  if (iconName) el.append(icon(iconName));
  if (kind !== 'icon' && label) el.append(h('span', {}, label));
  if (onclick) el.addEventListener('click', e => onclick(e, el));
  return el;
}

// Button whose handler is async: it shows a spinner, ignores double clicks and reports failures in plain words.
export function actionButton(label, handler, opts = {}) {
  const { successMessage, ...rest } = opts;
  const el = button(label, {
    ...rest,
    onclick: async (e, self) => {
      if (self.classList.contains('is-loading')) return;
      const original = [...self.childNodes];
      self.classList.add('is-loading');
      self.setAttribute('aria-busy', 'true');
      self.disabled = true;
      self.replaceChildren(
        icon('loader', { className: 'spin' }),
        h('span', {}, label.replace(/…$/, '') + '…'),
      );
      try {
        const result = await handler(e, self);
        if (successMessage) toast(successMessage, { tone: 'success' });
        return result;
      } catch (err) {
        toast(err.plain || plainError(err), { tone: 'error' });
      } finally {
        self.classList.remove('is-loading');
        self.removeAttribute('aria-busy');
        self.disabled = false;
        self.replaceChildren(...original);
      }
    },
  });
  return el;
}

export function iconButton(iconName, label, onclick, opts = {}) {
  const el = h('button', {
    type: 'button',
    class: ['btn', 'btn-icon', opts.className],
    'aria-label': label,
    title: label,
    'aria-pressed': opts.pressed === undefined ? undefined : String(opts.pressed),
  });
  el.append(icon(iconName));
  if (onclick) el.addEventListener('click', e => onclick(e, el));
  return el;
}

export function linkButton(
  label,
  href,
  { kind = 'secondary', icon: iconName, small = false, external = false } = {},
) {
  const el = h('a', {
    href,
    class: ['btn', KINDS[kind], small && 'btn-small'],
    ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
  });
  if (iconName) el.append(icon(iconName));
  el.append(h('span', {}, label));
  return el;
}
