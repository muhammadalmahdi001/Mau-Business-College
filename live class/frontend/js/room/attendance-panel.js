import { t } from '../core/i18n.js';
// Attendance tab inside the room: learners see their own measured time live; trainers see everyone so far.
import { h, mount } from '../core/dom.js';
import { fmtMinutes } from '../core/format.js';
import { statusChip, chip } from '../ui/chip.js';
import { dataTable } from '../ui/table.js';
import { progress } from '../ui/progress.js';
import { card } from '../ui/misc.js';
import { poller } from '../core/poll.js';

import { lt } from '../learn/i18n.js';
export default function attendancePanel(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const box = h('div', { class: 'stack' });
  let p = null;
  async function load() {
    if (c.isStaff) {
      const a = await c.api.get(`${S}/attendance`);
      mount(
        box,
        h(
          'p',
          { class: 'muted' },
          lt('This is what the system has measured so far. It becomes final when the class ends.'),
        ),
        dataTable({
          caption: lt('Live attendance'),
          rows: a.rows,
          emptyTitle: lt('Nobody yet'),
          columns: [
            { key: 'name', label: lt('Learner') },
            { key: 'technicalStatus', label: lt('So far'), render: r => statusChip(r.technicalStatus) },
            { key: 'attendedMin', label: lt('Time'), num: true, render: r => fmtMinutes(r.attendedMin) },
          ],
        }).el,
      );
      return;
    }
    const a = await c.api.get(`${S}/attendance/live`).catch(() => null);
    const planned = c.session.durationMin || 60;
    mount(
      box,
      card(
        lt('Your attendance so far'),
        a
          ? h(
              'div',
              { class: 'stack' },
              h(
                'div',
                { class: 'row' },
                statusChip(a.status),
                h('span', {}, fmtMinutes(a.attendedMin) + ' in the class'),
              ),
              progress({
                value: Math.min(100, ((a.attendedMin || 0) / planned) * 100),
                label: lt('Time in class'),
                detail: `${fmtMinutes(a.attendedMin)} of ${fmtMinutes(planned)}`,
              }),
              a.note ? h('p', { class: 'muted' }, a.note) : null,
              h('p', { class: 'small muted' }, lt('Your trainer approves the final result after class.')),
            )
          : h('p', { class: 'muted' }, lt('Your attendance starts counting when you are admitted.')),
      ),
    );
  }
  return {
    id: 'attendance',
    title: t('room.tab.attendance'),
    el: box,
    start() {
      p = poller(load, 30000);
    },
    shown: load,
    stop() {
      p?.stop();
    },
  };
}
