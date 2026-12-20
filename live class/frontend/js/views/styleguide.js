// Style guide: every component in every state, in the MAU Business College brand (same palette and type as the main portal). Used for design review and visual testing.
import { h, mount } from '../core/dom.js';
import { icon, iconNames } from '../core/icons.js';
import { pageHead, card, stat, avatar, bubble } from '../ui/misc.js';
import { button, iconButton, linkButton } from '../ui/button.js';
import { chip, statusChip } from '../ui/chip.js';
import { progress, meter } from '../ui/progress.js';
import {
  textField,
  textArea,
  selectField,
  checkField,
  segmented,
  choiceGrid,
  validate,
} from '../ui/field.js';
import { dataTable, kvList } from '../ui/table.js';
import { tabs } from '../ui/tabs.js';
import { banner } from '../ui/banner.js';
import { empty, skeleton } from '../ui/empty.js';
import { menuButton, splitButton } from '../ui/menu.js';
import { toast } from '../ui/toast.js';
import { confirmDialog, formDialog, messageDialog } from '../ui/modal.js';
import { openDrawer } from '../ui/drawer.js';
import { barChart, sparkline, donut, legend, hbars } from '../ui/charts.js';

const SWATCHES = [
  ['Portal navy', '#1B3A4B', 'Brand, primary actions', '#fff'],
  ['Portal gold', '#E8A33D', 'Highlights, active menu bar, progress', '#14181B'],
  ['Ink', '#14181B', 'Text, dark surfaces', '#fff'],
  ['Navy wash', '#EDEFF1', 'Selected, soft fills', '#1B3A4B'],
  ['Paper', '#F7F5EF', 'Page background', '#14181B'],
  ['Covered', '#1E7B4A', 'Done, present', '#fff'],
  ['Waiting', '#8A5300', 'Needs review', '#fff'],
  ['Problem', '#B3261E', 'Missing, error', '#fff'],
  ['Information', '#1D5FA8', 'Provisional, notes', '#fff'],
];

export default async function styleguide({ root }) {
  const section = (title, ...kids) => card(title, h('div', { class: 'stack' }, ...kids));
  const nameField = textField('Title of this evidence', { value: 'Marking out the joint' });
  const criteria = selectField(
    'Which criteria does it show?',
    [{ value: '', label: 'Choose a criterion' }, 'Criterion 1.1', 'Criterion 1.2'],
    {},
  );
  criteria.error('Choose at least one criterion so your assessor knows what this shows.');
  const t = tabs(
    [
      { id: 'a', label: 'Overview' },
      { id: 'b', label: 'Evidence', count: 3 },
      { id: 'c', label: 'History' },
    ],
    { label: 'Example tabs', idPrefix: 'sg' },
  );
  const rows = [
    { unit: 'Measure and mark out', pct: 60, state: 'covered' },
    { unit: 'Cut and join timber', pct: 30, state: 'pending' },
    { unit: 'Finish and protect', pct: 0, state: 'missing' },
  ];

  root.append(
    pageHead({
      title: 'Buttons say what they do',
      lede: 'One filled button per screen. Labels are a verb and an object. Destructive actions look different and explain the consequence first.',
      crumbs: [{ label: 'Components' }],
    }),
    h(
      'div',
      { class: 'stack' },
      section(
        'Colour',
        h(
          'div',
          { class: 'stats' },
          SWATCHES.map(([n, hex, use, ink]) =>
            h(
              'div',
              { class: 'stat', style: { background: hex, color: ink, borderColor: 'transparent' } },
              h('div', { style: { fontWeight: 700 } }, n),
              h('div', { class: 'small' }, hex),
              h('div', { class: 'small' }, use),
            ),
          ),
        ),
      ),
      section(
        'Buttons',
        h(
          'div',
          { class: 'row' },
          button('Submit portfolio', { kind: 'primary' }),
          button('Save draft'),
          button('View history', { kind: 'tertiary' }),
        ),
        h(
          'div',
          { class: 'row' },
          button('Withdraw submission', { kind: 'danger' }),
          button('Remove evidence', { kind: 'danger-outline' }),
          iconButton('download', 'Download the file'),
        ),
        h(
          'div',
          { class: 'row' },
          splitButton({
            label: 'Approve',
            items: [
              { label: 'Approve and add a note', run: () => toast('Approve with note') },
              { label: 'Approve all', run: () => toast('Approve all') },
            ],
          }),
          button('Sending…', { kind: 'primary', icon: 'loader', className: 'is-loading' }),
          button('Return to learner', { disabled: true }),
        ),
        h(
          'p',
          { class: 'muted small' },
          'Primary, secondary, tertiary, destructive filled and outlined, icon, split, loading, disabled. Minimum height 44 px. Keyboard focus draws a 3 px amber-edged ring on every one.',
        ),
        button('Add evidence', { kind: 'primary', icon: 'plus' }),
      ),
      section(
        'Status chips: icon, word and colour',
        h(
          'div',
          { class: 'row' },
          statusChip('present', 'Covered'),
          statusChip('pending'),
          statusChip('missing'),
          statusChip('provisional'),
          statusChip('live'),
          statusChip('closed'),
        ),
      ),
      section(
        'Fields',
        h(
          'div',
          { class: 'form-grid' },
          nameField.el,
          criteria.el,
          selectField('Time zone', ['Africa/Nairobi'], {}).el,
        ),
        h(
          'div',
          { class: 'row' },
          checkField('Send me an email copy', { checked: true }).el,
          segmented(['Week', 'List'], { value: 'Week', label: 'View' }).el,
        ),
        choiceGrid(
          [
            { value: 'a', label: 'Open door', hint: 'Anyone on the list joins at once.' },
            { value: 'b', label: 'Waiting room', hint: 'You admit each person.' },
          ],
          { value: 'a', label: 'Waiting room' },
        ).el,
      ),
      section(
        'Progress',
        h(
          'div',
          { class: 'stats' },
          stat('Unit 1', '60%', '3 of 5 criteria covered'),
          stat('Target date', '28 Nov'),
        ),
        progress({
          value: 60,
          label: 'Unit 1 · Measure and mark out',
          detail: '3 of 5 criteria covered',
          right: 'Target date 28 Nov',
        }),
        h(
          'div',
          { class: 'field' },
          h('div', { class: 'label' }, 'Microphone level'),
          (() => {
            const m = meter(0.55);
            return m;
          })(),
        ),
      ),
      section(
        'Table',
        dataTable({
          caption: 'Units',
          rows,
          columns: [
            { key: 'unit', label: 'Unit' },
            { key: 'pct', label: 'Covered', num: true, render: r => r.pct + '%' },
            {
              key: 'state',
              label: 'Status',
              render: r =>
                statusChip(r.state === 'covered' ? 'present' : r.state === 'pending' ? 'pending' : 'missing'),
            },
          ],
        }).el,
      ),
      section(
        'Tabs',
        t.el,
        h(
          'div',
          { class: 'tab-panel', ...t.panelAttrs },
          'Tab content sits here. Arrow keys move between tabs.',
        ),
      ),
      section(
        'Banners',
        banner('info', 'Provisional', 'Results are not official until your verifier signs them off.'),
        banner('waiting', 'Waiting for review', 'Your assessor Asha will be told as soon as you send it.'),
        banner(
          'problem',
          'We couldn’t submit yet',
          'Two things are missing: a declaration and Unit 2 evidence.',
        ),
        banner('covered', 'Covered', 'Unit 1 is ready to submit.'),
      ),
      section(
        'Menus, dialogs and messages',
        h(
          'div',
          { class: 'row' },
          menuButton({
            label: 'Class actions',
            kind: 'text',
            iconName: 'settings',
            align: 'left',
            items: [
              { label: 'Reschedule', icon: 'calendar', run: () => toast('Reschedule') },
              { separator: true },
              {
                label: 'Cancel class',
                icon: 'x',
                danger: true,
                run: () => toast('Cancel', { tone: 'error' }),
              },
            ],
          }),
          button('Show a message', {
            onclick: () => toast('Saved. Learners have been told.', { tone: 'success' }),
          }),
          button('Show an error', {
            onclick: () => toast('That did not work. Try again.', { tone: 'error' }),
          }),
          button('Ask to confirm', {
            onclick: () =>
              confirmDialog({
                title: 'End the class for everyone?',
                text: 'Everyone is disconnected and attendance is worked out.',
                confirmLabel: 'End the class',
                cancelLabel: 'Keep teaching',
                danger: true,
              }),
          }),
          button('Ask for text', {
            onclick: () =>
              formDialog({
                title: 'Why is it cancelled?',
                fields: [{ name: 'reason', label: 'Reason', required: true, minLength: 5 }],
                submitLabel: 'Send cancellation',
                danger: true,
              }),
          }),
          button('Open a drawer', {
            onclick: () =>
              openDrawer({
                title: 'Notifications',
                body: h('p', {}, 'Drawers hold lists that do not need a full page.'),
              }),
          }),
        ),
      ),
      section(
        'Empty and loading',
        empty({
          icon: 'folder',
          title: 'No evidence yet',
          text: 'Add a photo of your work to start Unit 1.',
          action: button('Add evidence', { kind: 'primary', icon: 'plus' }),
        }),
        skeleton(3),
      ),
      section(
        'Rows and data',
        h(
          'ul',
          { class: 'rows' },
          h(
            'li',
            {},
            bubble('camera'),
            h(
              'div',
              { class: 'grow' },
              h('div', { class: 'title' }, 'Add evidence for “Marks out to the drawing”'),
              h('div', { class: 'sub' }, 'Criterion 1.2 · Unit 1 · no evidence yet'),
            ),
            button('Add photo'),
          ),
          h(
            'li',
            {},
            avatar('Amina Learner'),
            h(
              'div',
              { class: 'grow' },
              h('div', { class: 'title' }, 'Amina Learner'),
              h('div', { class: 'sub' }, 'Learner · Carpentry'),
            ),
          ),
        ),
        kvList([
          ['Cohort', 'C2026-ICT'],
          ['Seats', '21'],
        ]),
      ),
      section(
        'Charts',
        h(
          'div',
          { class: 'split' },
          barChart([
            { label: 'Mon', value: 12 },
            { label: 'Tue', value: 18 },
            { label: 'Wed', value: 9 },
            { label: 'Thu', value: 21 },
          ]),
          h(
            'div',
            { class: 'stack' },
            sparkline([3, 5, 4, 8, 9, 12]),
            donut([
              { label: 'Present', value: 18, color: 'var(--covered)' },
              { label: 'Late', value: 3, color: 'var(--amber-deep)' },
              { label: 'Absent', value: 2, color: 'var(--problem-solid)' },
            ]),
            legend([
              { label: 'Present', value: 18, color: 'var(--covered)' },
              { label: 'Late', value: 3, color: 'var(--amber-deep)' },
              { label: 'Absent', value: 2, color: 'var(--problem-solid)' },
            ]),
          ),
          hbars(
            [
              { label: 'Unit 1', value: 60 },
              { label: 'Unit 2', value: 30 },
            ],
            { format: v => v + '%', max: 100 },
          ),
        ),
      ),
      section(
        'Icons',
        h(
          'div',
          { class: 'row' },
          iconNames.map(n =>
            h(
              'span',
              {
                class: 'stack-sm',
                style: { width: '78px', textAlign: 'center', justifyItems: 'center' },
                title: n,
              },
              icon(n, { size: 26 }),
              h('span', { class: 'small muted' }, n),
            ),
          ),
        ),
      ),
    ),
  );
}
