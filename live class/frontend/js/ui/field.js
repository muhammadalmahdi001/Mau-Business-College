// Form fields: label above, hint under, error in words with an icon. Every control returns
// { el, input, value(), set(v), error(msg), clearError() } so views can validate and read values uniformly.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

let seq = 0;
const nextId = p => `${p}-${++seq}`;

function wrap(labelText, control, { hint, id, required } = {}) {
  const hintId = hint ? id + '-hint' : null;
  const errId = id + '-err';
  const errBox = h('div', { id: errId, class: 'field-error', role: 'alert', hidden: true });
  const el = h(
    'div',
    { class: 'field' },
    labelText
      ? h('label', { for: id }, labelText, required ? h('span', { class: 'faint' }, ' (required)') : null)
      : null,
    control,
    hint ? h('div', { id: hintId, class: 'hint' }, hint) : null,
    errBox,
  );
  control.setAttribute('aria-describedby', [hintId, errId].filter(Boolean).join(' '));
  const api = {
    el,
    input: control,
    error(msg) {
      errBox.replaceChildren(icon('alert', { size: 16 }), h('span', {}, msg));
      errBox.hidden = false;
      el.classList.add('has-error');
      control.setAttribute('aria-invalid', 'true');
    },
    clearError() {
      errBox.hidden = true;
      el.classList.remove('has-error');
      control.removeAttribute('aria-invalid');
    },
  };
  control.addEventListener('input', () => api.clearError());
  return api;
}

export function textField(
  label,
  {
    value = '',
    placeholder,
    hint,
    type = 'text',
    required,
    maxlength,
    autocomplete,
    inputmode,
    min,
    max,
    step,
    onchange,
    pattern,
  } = {},
) {
  const id = nextId('f');
  const input = h('input', {
    id,
    class: 'input',
    type,
    value,
    placeholder,
    maxlength,
    autocomplete,
    inputmode,
    min,
    max,
    step,
    pattern,
    'aria-required': required ? 'true' : undefined,
  });
  const f = wrap(label, input, { hint, id, required });
  f.value = () =>
    type === 'number' ? (input.value === '' ? null : Number(input.value)) : input.value.trim();
  f.set = v => {
    input.value = v ?? '';
  };
  if (onchange) input.addEventListener('change', () => onchange(f.value()));
  return f;
}

export function textArea(label, { value = '', placeholder, hint, rows = 4, required, maxlength } = {}) {
  const id = nextId('f');
  const input = h(
    'textarea',
    { id, class: 'textarea', rows, placeholder, maxlength, 'aria-required': required ? 'true' : undefined },
    value,
  );
  const f = wrap(label, input, { hint, id, required });
  f.value = () => input.value.trim();
  f.set = v => {
    input.value = v ?? '';
  };
  return f;
}

export function selectField(label, options, { value, hint, required, onchange } = {}) {
  const id = nextId('f');
  const input = h(
    'select',
    { id, class: 'select', 'aria-required': required ? 'true' : undefined },
    options.map(o => {
      const opt = typeof o === 'object' ? o : { value: o, label: o };
      return h('option', { value: opt.value, selected: String(opt.value) === String(value) }, opt.label);
    }),
  );
  const f = wrap(label, input, { hint, id, required });
  f.value = () => input.value;
  f.set = v => {
    input.value = v;
  };
  if (onchange) input.addEventListener('change', () => onchange(input.value));
  return f;
}

export function dateTimeField(label, { value, hint, required } = {}) {
  const f = textField(label, { type: 'datetime-local', value: value || '', hint, required });
  f.timestamp = () => (f.input.value ? new Date(f.input.value).getTime() : null);
  return f;
}

export function checkField(label, { checked = false, hint, onchange } = {}) {
  const id = nextId('c');
  const input = h('input', { id, type: 'checkbox', checked });
  const el = h(
    'label',
    { class: 'check', for: id },
    input,
    h(
      'span',
      { class: 'check-text' },
      h('span', {}, label),
      hint ? h('span', { class: 'check-hint' }, hint) : null,
    ),
  );
  if (onchange) input.addEventListener('change', () => onchange(input.checked));
  return {
    el,
    input,
    value: () => input.checked,
    set: v => {
      input.checked = !!v;
    },
  };
}

export function fileField(label, { accept, hint, required } = {}) {
  const id = nextId('f');
  const input = h('input', { id, class: 'input', type: 'file', accept });
  const f = wrap(label, input, { hint, id, required });
  f.value = () => input.files[0] || null;
  return f;
}

// Runs required/validation rules and focuses the first field with a problem.
export function validate(rules) {
  let first = null;
  for (const { field, check, message } of rules) {
    const v = field.value();
    const bad =
      typeof check === 'function'
        ? !check(v)
        : v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
    if (bad) {
      field.error(message);
      first = first || field;
    } else field.clearError();
  }
  if (first) first.input.focus();
  return !first;
}

export function segmented(options, { value, onchange, label } = {}) {
  let current = value;
  const group = h('div', { class: 'segmented', role: 'group', 'aria-label': label });
  const buttons = options.map(o => {
    const opt = typeof o === 'object' ? o : { value: o, label: o };
    const b = h(
      'button',
      {
        type: 'button',
        'aria-pressed': String(opt.value === current),
        onclick: () => {
          current = opt.value;
          buttons.forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === String(current))));
          onchange?.(current);
        },
        dataset: { v: String(opt.value) },
      },
      opt.label,
    );
    return b;
  });
  group.append(...buttons);
  return {
    el: group,
    value: () => current,
    set(v) {
      current = v;
      buttons.forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === String(v))));
    },
  };
}

export function choiceGrid(options, { value, onchange, label } = {}) {
  let current = value;
  const grid = h('div', { class: 'choice-grid', role: 'group', 'aria-label': label });
  const nodes = options.map(o =>
    h(
      'button',
      {
        type: 'button',
        class: 'choice',
        'aria-pressed': String(o.value === current),
        dataset: { v: o.value },
        onclick: () => {
          current = o.value;
          nodes.forEach(n => n.setAttribute('aria-pressed', String(n.dataset.v === current)));
          onchange?.(current);
        },
      },
      h('b', {}, o.label),
      h('span', {}, o.hint || ''),
    ),
  );
  grid.append(...nodes);
  return {
    el: grid,
    value: () => current,
    set(v) {
      current = v;
      nodes.forEach(n => n.setAttribute('aria-pressed', String(n.dataset.v === v)));
    },
  };
}
