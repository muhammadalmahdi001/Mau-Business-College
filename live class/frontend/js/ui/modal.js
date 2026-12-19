// Dialogs with a focus trap, Escape to close and focus restored afterwards.
// These replace window.confirm / prompt / alert so the app looks and speaks the same everywhere.
import { h } from '../core/dom.js';
import { button } from './button.js';
import { textField, textArea, validate } from './field.js';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function openDialog({ title, body, actions = [], wide = false, onClose, dismissible = true }) {
  const previous = document.activeElement;
  const titleId = 'dlg-' + Math.random().toString(36).slice(2, 8);
  const dialog = h(
    'div',
    { class: ['dialog', wide && 'wide'], role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('h2', { id: titleId }, title),
    h('div', { class: 'dialog-body' }, body),
    actions.length ? h('div', { class: 'dialog-actions' }, actions) : null,
  );
  const overlay = h('div', { class: 'overlay' }, dialog);
  const close = value => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    previous?.focus?.();
    onClose?.(value);
  };
  function onKey(e) {
    if (e.key === 'Escape' && dismissible) {
      e.stopPropagation();
      close(undefined);
      return;
    }
    if (e.key !== 'Tab') return;
    const nodes = [...dialog.querySelectorAll(FOCUSABLE)].filter(n => n.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0],
      last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
  document.addEventListener('keydown', onKey, true);
  if (dismissible)
    overlay.addEventListener('mousedown', e => {
      if (e.target === overlay) close(undefined);
    });
  document.body.append(overlay);
  (
    dialog.querySelector('[autofocus]') ||
    dialog.querySelector('input, textarea, select') ||
    dialog.querySelector('.btn-primary, .btn-danger') ||
    dialog.querySelector('button')
  )?.focus();
  return { close, dialog };
}

// Resolves true or false. Destructive actions explain the consequence first.
export function confirmDialog({
  title,
  text,
  confirmLabel = 'Confirm',
  cancelLabel = 'Keep as it is',
  danger = false,
}) {
  return new Promise(resolve => {
    let handle;
    const done = v => {
      handle.close(v);
      resolve(!!v);
    };
    handle = openDialog({
      title,
      body: h('p', {}, text),
      actions: [
        button(cancelLabel, { kind: 'secondary', onclick: () => done(false) }),
        button(confirmLabel, { kind: danger ? 'danger' : 'primary', onclick: () => done(true) }),
      ],
      onClose: v => resolve(!!v),
    });
  });
}

// Asks for one or more text values. fields: [{ name, label, hint, type, required, minLength, multiline, value }]
export function formDialog({
  title,
  text,
  fields,
  submitLabel = 'Save',
  danger = false,
  cancelLabel = 'Cancel',
}) {
  return new Promise(resolve => {
    const controls = fields.map(f => ({
      spec: f,
      field: f.multiline
        ? textArea(f.label, { hint: f.hint, value: f.value || '', required: f.required, rows: f.rows || 3 })
        : textField(f.label, {
            hint: f.hint,
            value: f.value ?? '',
            type: f.type || 'text',
            required: f.required,
            placeholder: f.placeholder,
            min: f.min,
            max: f.max,
          }),
    }));
    const form = h(
      'form',
      { novalidate: true },
      text ? h('p', {}, text) : null,
      controls.map(c => c.field.el),
    );
    let handle;
    const submit = () => {
      const rules = controls
        .filter(c => c.spec.required || c.spec.minLength)
        .map(c => ({
          field: c.field,
          message:
            c.spec.errorText ||
            (c.spec.minLength
              ? `Write at least ${c.spec.minLength} characters.`
              : `Fill in ${c.spec.label.toLowerCase()}.`),
          check: v =>
            (c.spec.required ? v !== '' && v !== null : true) &&
            (!c.spec.minLength || String(v || '').length >= c.spec.minLength),
        }));
      if (!validate(rules)) return;
      const values = Object.fromEntries(controls.map(c => [c.spec.name, c.field.value()]));
      handle.close(values);
      resolve(values);
    };
    form.addEventListener('submit', e => {
      e.preventDefault();
      submit();
    });
    handle = openDialog({
      title,
      body: form,
      actions: [
        button(cancelLabel, {
          kind: 'secondary',
          onclick: () => {
            handle.close(null);
            resolve(null);
          },
        }),
        button(submitLabel, { kind: danger ? 'danger' : 'primary', onclick: submit }),
      ],
      onClose: v => resolve(v ?? null),
    });
  });
}

export function messageDialog({ title, body, closeLabel = 'Close', wide = false }) {
  return new Promise(resolve => {
    let handle;
    handle = openDialog({
      title,
      body,
      wide,
      actions: [
        button(closeLabel, {
          kind: 'primary',
          onclick: () => {
            handle.close(true);
            resolve(true);
          },
        }),
      ],
      onClose: () => resolve(true),
    });
  });
}
