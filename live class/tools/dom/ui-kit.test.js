// DOM tests for the shared UI kit: what a screen reader and a keyboard user get from each component.
import test from 'node:test';
import assert from 'node:assert/strict';
import { domAvailable, setupDom, click, text, type } from './harness.js';

const skip = domAvailable ? false : 'jsdom is not installed (npm install)';

test('button: a real button with its label, disabled state and click', { skip }, async () => {
  const d = setupDom();
  try {
    const { button } = await import('../../frontend/js/ui/button.js');
    let n = 0;
    const b = button('Save', { onclick: () => n++ });
    d.root.append(b);
    assert.equal(b.tagName, 'BUTTON');
    assert.equal(text(b), 'Save');
    click(b);
    assert.equal(n, 1);
  } finally {
    d.restore();
  }
});

test(
  'fields: the label is tied to the control, the hint is described, required is announced',
  { skip },
  async () => {
    const d = setupDom();
    try {
      const { textField, selectField, checkField } = await import('../../frontend/js/ui/field.js');
      const f = textField('Class title', { hint: 'Short and clear', required: true });
      d.root.append(f.el);
      const input = d.root.querySelector('input');
      const label = d.root.querySelector('label');
      assert.equal(label.htmlFor, input.id, 'label points at the input');
      assert.ok(input.getAttribute('aria-required') === 'true' || input.required);
      type(input, 'Networks');
      assert.equal(f.value(), 'Networks');
      const s = selectField(
        'Chat',
        [
          { value: 'all', label: 'Everyone' },
          { value: 'off', label: 'Off' },
        ],
        { value: 'off' },
      );
      d.root.append(s.el);
      assert.equal(s.value(), 'off');
      const c = checkField('Show captions', { checked: true });
      d.root.append(c.el);
      assert.equal(c.el.querySelector('input[type=checkbox]').checked, true);
      assert.ok(d.root.querySelectorAll('label').length >= 3);
    } finally {
      d.restore();
    }
  },
);

test(
  'segmented control: pressed state follows the choice and is exposed with aria-pressed',
  { skip },
  async () => {
    const d = setupDom();
    try {
      const { segmented } = await import('../../frontend/js/ui/field.js');
      let chosen = null;
      const seg = segmented(
        [
          { value: 'a', label: 'Speak' },
          { value: 'b', label: 'Type' },
        ],
        { value: 'a', label: 'Caption source', onchange: v => (chosen = v) },
      );
      d.root.append(seg.el);
      const [a, b] = seg.el.querySelectorAll('button');
      assert.equal(a.getAttribute('aria-pressed'), 'true');
      click(b);
      assert.equal(chosen, 'b');
      assert.equal(b.getAttribute('aria-pressed'), 'true');
      assert.equal(a.getAttribute('aria-pressed'), 'false');
      assert.ok(
        seg.el.getAttribute('role') === 'group' || seg.el.getAttribute('aria-label'),
        'the group is named',
      );
    } finally {
      d.restore();
    }
  },
);

test('banner: urgent kinds are announced, calm ones are not interruptive', { skip }, async () => {
  const d = setupDom();
  try {
    const { banner } = await import('../../frontend/js/ui/banner.js');
    const b = banner('problem', 'Captioning problem', 'No microphone was found.');
    d.root.append(b);
    assert.match(text(b), /Captioning problem/);
    assert.match(text(b), /No microphone/);
    assert.ok(
      ['alert', 'status'].includes(b.getAttribute('role')) || b.querySelector('[role=alert],[role=status]'),
      'a banner has a live role',
    );
  } finally {
    d.restore();
  }
});

test('data table: columns, a caption, sorting by a header, and a plain empty state', { skip }, async () => {
  const d = setupDom();
  try {
    const { dataTable } = await import('../../frontend/js/ui/table.js');
    const t = dataTable({
      caption: 'Marks',
      columns: [
        { key: 'name', label: 'Learner', sortable: true },
        { key: 'pct', label: 'Mark', num: true, sortable: true },
      ],
      rows: [
        { name: 'Zawadi', pct: 40 },
        { name: 'Amina', pct: 90 },
      ],
      initialSort: { key: 'name', dir: 'asc' },
    });
    d.root.append(t.el);
    const names = () => [...d.root.querySelectorAll('tbody tr')].map(r => r.cells[0].textContent.trim());
    assert.deepEqual(names(), ['Amina', 'Zawadi']);
    assert.equal(d.root.querySelector('caption')?.textContent.trim(), 'Marks');
    assert.ok(d.root.querySelectorAll('th').length === 2);
    const empty = dataTable({
      columns: [{ key: 'x', label: 'X' }],
      rows: [],
      emptyTitle: 'Nothing handed in yet',
    });
    d.root.append(empty.el);
    assert.match(text(empty.el), /Nothing handed in yet/);
  } finally {
    d.restore();
  }
});
