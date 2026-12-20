import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { app } from '../core/state.js';
import { fmtDateTime, relative } from '../core/format.js';
import { pageHead, card, bubble } from '../ui/misc.js';
import { checkField } from '../ui/field.js';
import { empty, loading, errorBox } from '../ui/empty.js';
import { statusChip } from '../ui/chip.js';
import { toast } from '../ui/toast.js';
import { prefs } from '../core/state.js';

import { lt } from '../learn/i18n.js';
export default async function notifications({ root }) {
  const list = h('div', {}, loading());
  const email = checkField(lt('Send me an email copy of each notification'), {
    checked: prefs.get().emailCopies,
    hint: lt('Reminders and decisions always appear here as well.'),
    onchange: async v => {
      try {
        await api.put('/api/v1/notifications/preferences', { email: v });
        prefs.set({ emailCopies: v });
        toast(v ? lt('Email copies are on.') : lt('Email copies are off.'), { tone: 'success' });
      } catch (e) {
        toast(e.plain, { tone: 'error' });
        email.set(!v);
      }
    },
  });
  root.append(
    pageHead({
      title: lt('Notifications'),
      lede: lt('Reminders before class, schedule changes and decisions about your attendance.'),
    }),
    card(lt('Email'), email.el),
    h('div', { style: { height: '16px' } }),
    list,
  );
  try {
    const r = await api.get('/api/v1/notifications');
    mount(
      list,
      card(
        lt('All notifications'),
        r.notifications.length
          ? h(
              'ul',
              { class: 'rows' },
              r.notifications.map(n =>
                h(
                  'li',
                  {},
                  bubble('bell', n.readAt ? '' : 'amber'),
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, n.title),
                    h('div', { class: 'sub' }, n.body),
                    h('div', { class: 'sub' }, `${fmtDateTime(n.createdAt)} (${relative(n.createdAt)})`),
                  ),
                  n.emailStatus
                    ? statusChip(
                        n.emailStatus === 'sent' ? 'approved' : 'pending',
                        n.emailStatus === 'sent' ? 'Emailed' : 'Email ' + n.emailStatus,
                      )
                    : null,
                ),
              ),
            )
          : empty({
              icon: 'bell',
              title: lt('Nothing yet'),
              text: lt('When something needs your attention it will appear here.'),
            }),
      ),
    );
    await api.post('/api/v1/notifications/read').catch(() => {});
    app.set({ unread: 0 });
  } catch (e) {
    mount(list, errorBox(e));
  }
}
