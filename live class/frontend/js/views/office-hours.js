// Office hours. A trainer offers consultation slots and sees who booked; a student looks through the open slots, books
// one with a short note about what they need, and cancels if plans change. Slots belong to a trainer, not to a class.
import { h, mount, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { fmtDateTime } from '../core/format.js';
import { pageHead, card } from '../ui/misc.js';
import { button, actionButton } from '../ui/button.js';
import { selectField, textField, dateTimeField, segmented } from '../ui/field.js';
import { chip } from '../ui/chip.js';
import { banner } from '../ui/banner.js';
import { empty, loading, errorBox } from '../ui/empty.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';

const API = '/api/v1/l7/office-hours';
const REASONS = {
  slot_full: lt('That slot is full.'),
  slot_already_started: lt('That slot has already started.'),
  three_open_bookings_at_most: lt('You can have three bookings at a time. Cancel one to book another.'),
  overlaps_another_slot: lt('That overlaps another slot of yours.'),
  slot_in_the_past: lt('Pick a time in the future.'),
  slot_not_started: lt('You can mark who came once the slot has started.'),
};
const why = e => REASONS[e.message] || e.plain || e.message;
const mins = s => Math.round((s.endsAt - s.startsAt) / 60000);
const where = s =>
  s.mode === 'online' ? lt('Online') : s.place ? lt('In person: {a}', { a: s.place }) : lt('In person');

export default async function officeHours({ root, me, scope }) {
  const staff = me.role === 'trainer' || me.role === 'admin';
  const body = h('div', { class: 'stack' });
  mount(
    root,
    pageHead({
      title: lt('Office hours'),
      lede: staff
        ? lt('Offer a time when students can come to you with questions that do not fit in class.')
        : lt('Book a short one-to-one slot with a trainer when you need help between classes.'),
    }),
    body,
  );
  const refresh = () => (staff ? trainerView(body, refresh) : studentView(body, refresh));
  await refresh();
  const t = setInterval(() => refresh(), 60000);
  scope?.add?.(() => clearInterval(t));
}

// ---------------------------------------------------------------- trainer
async function trainerView(body, refresh) {
  clear(body).append(loading());
  let mine;
  try {
    mine = await api.get(`${API}/mine`);
  } catch (e) {
    return void clear(body).append(errorBox(e, refresh));
  }
  const upcoming = mine.slots.filter(s => !s.cancelled && s.endsAt > Date.now());
  const past = mine.slots.filter(s => !s.cancelled && s.endsAt <= Date.now());
  clear(body).append(
    newSlot(refresh),
    h(
      'section',
      { class: 'stack' },
      h('h2', {}, lt('Coming up')),
      upcoming.length
        ? upcoming.map(s => slotCard(s, refresh))
        : empty({
            icon: 'calendar',
            title: lt('No slots offered'),
            text: lt('Add one above and students will be able to book it.'),
          }),
    ),
    past.length
      ? h(
          'section',
          { class: 'stack' },
          h('h2', {}, lt('This past week')),
          past.map(s => slotCard(s, refresh)),
        )
      : null,
  );
}

function newSlot(refresh) {
  const start = dateTimeField(lt('Starts'), { required: true });
  const length = selectField(
    lt('Length'),
    [15, 20, 30, 45, 60].map(m => ({ value: m, label: lt('{a} minutes', { a: m }) })),
    { value: 30 },
  );
  const cap = selectField(
    lt('Students who can book'),
    [1, 2, 3, 5, 8].map(n => ({ value: n, label: String(n) })),
    { value: 1, hint: lt('Use more than one for a group question time.') },
  );
  const topic = textField(lt('What it is for (optional)'), {
    placeholder: lt('For example: database design questions'),
    maxlength: 120,
  });
  const mode = segmented(
    [
      { value: 'online', label: lt('Online') },
      { value: 'in_person', label: lt('In person') },
    ],
    { value: 'online', label: lt('Where') },
  );
  const place = textField(lt('Place (for in person)'), {
    placeholder: lt('For example: Room 4, library'),
    maxlength: 120,
  });
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  return card(
    lt('Offer a slot'),
    h(
      'div',
      { class: 'stack' },
      h('div', { class: 'grid-2' }, start.el, length.el),
      h('div', { class: 'grid-2' }, cap.el, mode.el),
      topic.el,
      place.el,
      err,
      actionButton(
        lt('Offer this slot'),
        async () => {
          err.hidden = true;
          const at = start.timestamp();
          if (!at) {
            err.textContent = lt('Choose when it starts.');
            err.hidden = false;
            return;
          }
          try {
            await api.post(API, {
              startsAt: at,
              minutes: Number(length.value()),
              capacity: Number(cap.value()),
              topic: topic.value(),
              mode: mode.value(),
              place: place.value(),
            });
            toast(lt('Slot offered.'));
            refresh();
          } catch (e) {
            err.textContent = why(e);
            err.hidden = false;
          }
        },
        { kind: 'primary', icon: 'plus' },
      ),
    ),
  );
}

function slotCard(s, refresh) {
  const list = h('div', { class: 'stack' });
  const started = s.startsAt <= Date.now();
  const load = async () => {
    try {
      const r = await api.get(`${API}/${s.id}/bookings`);
      clear(list).append(
        r.bookings.length
          ? h(
              'ul',
              { class: 'rows' },
              r.bookings.map(b =>
                h(
                  'li',
                  {},
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, b.name),
                    h('div', { class: 'sub' }, b.note || lt('No note')),
                  ),
                  b.attended === true
                    ? chip(lt('Came'), 'covered', 'check')
                    : b.attended === false
                      ? chip(lt('Did not come'), 'waiting', 'x')
                      : null,
                  started
                    ? h(
                        'div',
                        { class: 'row' },
                        actionButton(lt('Came'), async () => mark(b, true), { small: true }),
                        actionButton(lt('Did not come'), async () => mark(b, false), { small: true }),
                      )
                    : null,
                ),
              ),
            )
          : h('p', { class: 'muted' }, lt('Nobody has booked yet.')),
      );
    } catch (e) {
      clear(list).append(h('p', { class: 'error', role: 'alert' }, why(e)));
    }
  };
  const mark = async (b, attended) => {
    try {
      await api.post(`${API}/${s.id}/bookings/${b.userId}/attended`, { attended });
      load();
    } catch (e) {
      toast(why(e), { tone: 'error' });
    }
  };
  load();
  return card(
    s.topic || lt('Office hour'),
    h(
      'div',
      { class: 'stack' },
      h(
        'div',
        { class: 'row' },
        chip(fmtDateTime(s.startsAt), 'info', 'calendar'),
        chip(lt('{a} min', { a: mins(s) }), 'neutral', 'clock'),
        chip(where(s), 'neutral', s.mode === 'online' ? 'video' : 'map-pin'),
        chip(
          lt('{a} of {b} booked', { a: s.booked, b: s.capacity }),
          s.left ? 'waiting' : 'covered',
          'users',
        ),
      ),
      list,
      !started
        ? actionButton(
            lt('Cancel this slot'),
            async () => {
              const ok = await confirmDialog({
                title: lt('Cancel this slot?'),
                text: s.booked
                  ? lt('{a} student(s) have booked it and will be told it is cancelled.', { a: s.booked })
                  : lt('Nobody has booked it.'),
                confirmLabel: lt('Cancel the slot'),
                danger: true,
              });
              if (!ok) return;
              await api.del(`${API}/${s.id}`);
              toast(lt('Slot cancelled.'));
              refresh();
            },
            { kind: 'danger', small: true },
          )
        : null,
    ),
    { headingLevel: 'h3' },
  );
}

// ---------------------------------------------------------------- student
async function studentView(body, refresh) {
  clear(body).append(loading());
  let open, mine;
  try {
    [open, mine] = await Promise.all([api.get(API), api.get(`${API}/mine`)]);
  } catch (e) {
    return void clear(body).append(errorBox(e, refresh));
  }
  const bookings = mine.bookings.filter(b => b.endsAt > Date.now() - 3600000);
  const trainers = [...new Map(open.slots.map(s => [s.trainerId, s.trainer])).entries()];
  const filter = selectField(
    lt('Trainer'),
    [{ value: '', label: lt('Any trainer') }, ...trainers.map(([id, name]) => ({ value: id, label: name }))],
    { value: '' },
  );
  const list = h('div', { class: 'stack' });
  const paint = () => {
    clear(list);
    const rows = open.slots.filter(s => !s.mine && (!filter.value() || s.trainerId === filter.value()));
    list.append(
      ...(rows.length
        ? rows.map(s => bookCard(s, refresh))
        : [
            empty({
              icon: 'calendar',
              title: lt('No open slots'),
              text: lt('Trainers have not offered any slots yet. Check again later.'),
            }),
          ]),
    );
  };
  filter.el.querySelector('select')?.addEventListener('change', paint);
  paint();
  clear(body).append(
    bookings.length >= 3
      ? banner('info', lt('You have three bookings.'), lt('Cancel one if you want to book another.'))
      : null,
    h(
      'section',
      { class: 'stack' },
      h('h2', {}, lt('Your bookings')),
      bookings.length
        ? bookings.map(b =>
            card(
              b.topic || lt('Office hour'),
              h(
                'div',
                { class: 'stack' },
                h(
                  'div',
                  { class: 'row' },
                  chip(fmtDateTime(b.startsAt), 'info', 'calendar'),
                  chip(lt('with {a}', { a: b.trainer }), 'neutral', 'user'),
                  chip(where(b), 'neutral', 'video'),
                  b.attended === true ? chip(lt('You came'), 'covered', 'check') : null,
                ),
                b.note ? h('p', { class: 'muted' }, lt('Your note: {a}', { a: b.note })) : null,
                b.startsAt > Date.now()
                  ? actionButton(
                      lt('Cancel my booking'),
                      async () => {
                        await api.del(`${API}/${b.id}/book`);
                        toast(lt('Booking cancelled.'));
                        refresh();
                      },
                      { small: true },
                    )
                  : null,
              ),
              { headingLevel: 'h3' },
            ),
          )
        : h('p', { class: 'muted' }, lt('You have not booked anything.')),
    ),
    h(
      'section',
      { class: 'stack' },
      h('h2', {}, lt('Open slots')),
      trainers.length > 1 ? filter.el : null,
      list,
    ),
  );
}

function bookCard(s, refresh) {
  const note = textField(lt('What do you need help with? (optional)'), { maxlength: 300 });
  return card(
    s.topic || lt('Office hour with {a}', { a: s.trainer }),
    h(
      'div',
      { class: 'stack' },
      h(
        'div',
        { class: 'row' },
        chip(fmtDateTime(s.startsAt), 'info', 'calendar'),
        chip(lt('{a} min', { a: mins(s) }), 'neutral', 'clock'),
        chip(where(s), 'neutral', 'video'),
        chip(lt('{a} seat(s) left', { a: s.left }), s.left ? 'covered' : 'problem', 'users'),
      ),
      h('p', { class: 'muted' }, lt('With {a}', { a: s.trainer })),
      note.el,
      actionButton(
        s.left ? lt('Book this slot') : lt('Full'),
        async () => {
          if (!s.left) return;
          try {
            await api.post(`${API}/${s.id}/book`, { note: note.value() });
            toast(lt('Booked.'));
            refresh();
          } catch (e) {
            toast(why(e), { tone: 'error' });
            refresh();
          }
        },
        { kind: 'primary', disabled: !s.left },
      ),
    ),
    { headingLevel: 'h3' },
  );
}
