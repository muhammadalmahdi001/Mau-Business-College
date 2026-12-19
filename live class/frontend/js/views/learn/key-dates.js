// Key dates: exams, CATs, assignment deadlines and anything else the learner wants to count down to. One inline
// form adds or edits a date; the list is grouped by how close each one is and shows a plain countdown.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { pageHead, card } from '../../ui/misc.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { button, actionButton } from '../../ui/button.js';
import { segmented, textField, textArea, checkField } from '../../ui/field.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { ZONE } from '../../learn/common.js';
import { zonedTime, zonedParts, fmtDayLabel, fmtClock } from '../../learn/lib/time.js';
import {
  KINDS,
  KIND_LABEL,
  groupDates,
  countdownParts,
  combine,
  validateDraft,
  paceLine,
} from '../../learn/lib/key-dates.js';

const TONE = {
  overdue: 'problem',
  today: 'problem',
  soon: 'waiting',
  week: 'waiting',
  later: 'info',
  done: 'covered',
};
const KIND_ICON = { exam: 'gavel', cat: 'clipboard', assignment: 'file-text', other: 'flag' };
const two = n => String(n).padStart(2, '0');

function toInputs(at) {
  const p = zonedParts(at, ZONE);
  return { date: `${p.y}-${two(p.m)}-${two(p.d)}`, time: `${two(p.hh)}:${two(p.mm)}` };
}

export default async function keyDatesView({ root }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('Key dates'),
      lede: lt('Exams, CATs and deadlines you want to count down to. Only you can see these.'),
    }),
    body,
  );
  let dates = [];
  let editing = null;

  const formBox = h('div', {});
  const listBox = h('div', { class: 'stack' });
  const pace = h('div', {});

  async function reload() {
    dates = (await api.get('/api/v1/learner/dates')).dates;
    drawList();
  }

  function drawForm() {
    const draft = editing
      ? { ...editing, ...toInputs(editing.at) }
      : { kind: 'exam', title: '', note: '', date: '', time: '09:00' };
    const kind = segmented(
      KINDS.map(k => ({ value: k, label: lt(KIND_LABEL[k]) })),
      {
        value: draft.kind,
        label: lt('What kind of date is it?'),
        onchange: v => {
          draft.kind = v;
        },
      },
    );
    const title = textField(lt('Name'), {
      value: draft.title,
      required: true,
      placeholder: lt('For example: Financial accounting CAT 2'),
    });
    const date = textField(lt('Date'), { type: 'date', value: draft.date, required: true });
    const time = textField(lt('Time'), { type: 'time', value: draft.time });
    const note = textArea(lt('Note (optional)'), {
      value: draft.note,
      rows: 2,
      hint: lt('Room, topics, what to bring.'),
    });
    const errors = h('div', { 'aria-live': 'polite' });
    const save = actionButton(
      editing ? lt('Save changes') : lt('Add date'),
      async () => {
        const at = combine(date.input.value, time.input.value || '09:00', zonedTime.bind(null));
        const probe = { title: title.input.value, kind: draft.kind, at };
        const problems = validateDraft(probe, Date.now());
        if (problems.length)
          return mount(
            errors,
            banner(
              'problem',
              lt('Check the form'),
              h(
                'ul',
                {},
                problems.map(p => h('li', {}, lt(p))),
              ),
            ),
          );
        mount(errors);
        const payload = { title: probe.title.trim(), kind: draft.kind, at, note: note.input.value.trim() };
        try {
          if (editing) await api.put(`/api/v1/learner/dates/${editing.id}`, payload);
          else await api.post('/api/v1/learner/dates', payload);
          toast(editing ? lt('Date updated.') : lt('Date added.'), { tone: 'success' });
          editing = null;
          drawForm();
          await reload();
        } catch (e) {
          mount(
            errors,
            banner(
              'problem',
              lt('Could not save'),
              e.status === 409
                ? lt('You have reached the limit of 100 dates. Delete old ones first.')
                : e.plain || lt('Check that you are online, then try again.'),
            ),
          );
        }
      },
      { kind: 'primary', icon: 'check' },
    );
    mount(
      formBox,
      card(
        editing ? lt('Edit date') : lt('Add a date'),
        h(
          'div',
          { class: 'stack' },
          kind.el,
          title.el,
          h('div', { class: 'grid-2' }, date.el, time.el),
          note.el,
          errors,
          h(
            'div',
            { class: 'row wrap' },
            save,
            editing
              ? button(lt('Cancel'), {
                  onclick: () => {
                    editing = null;
                    drawForm();
                  },
                })
              : null,
          ),
        ),
      ),
    );
  }

  function row(item) {
    const when = countdownParts(item, Date.now(), ZONE);
    return h(
      'li',
      { class: ['kd-row', 'is-' + item.urgency] },
      h('span', { class: 'icon-bubble' }, icon(KIND_ICON[item.kind])),
      h(
        'div',
        { class: 'grow' },
        h(
          'div',
          { class: 'title' },
          item.title,
          ' ',
          h('span', { class: 'chip chip-neutral' }, lt(KIND_LABEL[item.kind])),
        ),
        h('div', { class: 'sub' }, `${fmtDayLabel(item.at, ZONE)} · ${fmtClock(item.at, ZONE)}`),
        item.note ? h('div', { class: 'small' }, item.note) : null,
      ),
      h('span', { class: ['chip', 'chip-' + TONE[item.urgency]] }, lt(when.text, { n: when.n })),
      h(
        'div',
        { class: 'row' },
        checkField(lt('Done'), {
          checked: item.done,
          onchange: async v => {
            await api.put(`/api/v1/learner/dates/${item.id}`, { done: v });
            await reload();
          },
        }).el,
        item.kind === 'exam' || item.kind === 'cat'
          ? h(
              'a',
              { class: 'btn btn-tertiary btn-small', href: `#/revision/${item.id}` },
              icon('book', { size: 16 }),
              h('span', {}, lt('Plan revision')),
            )
          : null,
        button('', {
          kind: 'icon',
          icon: 'pencil',
          ariaLabel: lt('Edit {title}', { title: item.title }),
          onclick: () => {
            editing = item;
            drawForm();
            formBox.scrollIntoView({ behavior: 'smooth' });
          },
        }),
        button('', {
          kind: 'icon',
          icon: 'trash',
          ariaLabel: lt('Delete {title}', { title: item.title }),
          onclick: async () => {
            if (
              !(await confirmDialog({
                title: lt('Delete this date?'),
                text: item.title,
                confirmLabel: lt('Delete'),
                danger: true,
              }))
            )
              return;
            await api.del(`/api/v1/learner/dates/${item.id}`);
            await reload();
          },
        }),
      ),
    );
  }

  function drawList() {
    const groups = groupDates(dates, Date.now(), ZONE);
    const line = paceLine(dates, Date.now(), ZONE);
    mount(pace, line ? banner('info', lt('Your next exam'), line) : null);
    mount(
      listBox,
      groups.length
        ? groups.map(g => card(lt(g.title), h('ul', { class: 'kd-list' }, g.items.map(row))))
        : empty({
            icon: 'calendar',
            title: lt('No dates yet'),
            text: lt(
              'Add your first exam, CAT or deadline above and it will count down here and on your home page.',
            ),
          }),
    );
  }

  try {
    await reload();
  } catch (e) {
    return mount(
      body,
      errorBox(e, () => location.reload()),
    );
  }
  mount(body, pace, formBox, listBox);
  drawForm();
}
