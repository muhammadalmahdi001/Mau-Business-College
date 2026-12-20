// Attendance. Learners see their record per class and can dispute it. Trainers review a class:
// approve, propose corrections (an administrator approves), manual attendance for technical failures, disputes.
import { h, mount, download } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { fmtDateTime, fmtMinutes, plural, fmtPct } from '../core/format.js';
import { pageHead, card, stat } from '../ui/misc.js';
import { statusChip, chip } from '../ui/chip.js';
import { dataTable, kvList } from '../ui/table.js';
import { button, actionButton } from '../ui/button.js';
import { empty, loading, errorBox } from '../ui/empty.js';
import { banner } from '../ui/banner.js';
import { formDialog, confirmDialog } from '../ui/modal.js';
import { selectField } from '../ui/field.js';
import { toast } from '../ui/toast.js';
import { progress } from '../ui/progress.js';
import { tabs } from '../ui/tabs.js';

import { lt } from '../learn/i18n.js';
export default async function attendance(ctx) {
  const staff = ctx.me.role === 'trainer' || ctx.me.role === 'admin';
  return staff ? staffView(ctx) : learnerView(ctx);
}

// ---------- learner
async function learnerView({ root, scope }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('My attendance'),
      lede: lt('Every class you were expected at. Results are provisional until your trainer approves them.'),
    }),
    body,
  );
  async function load() {
    const { history } = await api.get('/api/v1/attendance/me');
    const attended = history.filter(x => ['present', 'late'].includes(x.status)).length;
    const pct = history.length ? (attended / history.length) * 100 : 0;
    mount(
      body,
      h(
        'div',
        { class: 'stats' },
        stat(lt('Classes'), history.length),
        stat(lt('Attended'), attended),
        stat(lt('Absent'), history.filter(x => x.status === 'absent').length),
        stat(lt('Attendance'), fmtPct(pct)),
      ),
      history.length
        ? progress({
            value: pct,
            label: lt('Attendance so far'),
            detail: `${attended} of ${history.length} classes`,
            right: 'Late counts as attended',
          })
        : null,
      dataTable({
        caption: lt('Attendance by class'),
        rows: history,
        initialSort: { key: 'date', dir: 'desc' },
        emptyTitle: lt('No attendance yet'),
        emptyText: lt('Your record starts with your first live class.'),
        columns: [
          {
            key: 'title',
            label: lt('Class'),
            render: x => h('a', { href: `#/classes/${x.sessionId}/summary` }, x.title),
          },
          { key: 'date', label: lt('When'), render: x => fmtDateTime(x.date) },
          {
            key: 'status',
            label: lt('Result'),
            render: x =>
              h(
                'span',
                { class: 'row' },
                statusChip(x.status),
                x.official === false ? statusChip('provisional', 'Provisional') : null,
              ),
          },
          {
            key: 'attendedMin',
            label: lt('Time in class'),
            num: true,
            render: x => fmtMinutes(x.attendedMin),
          },
          {
            key: 'a',
            label: '',
            sortable: false,
            render: x =>
              h(
                'div',
                { class: 'actions' },
                button(lt('Raise a concern'), { small: true, onclick: () => dispute(x) }),
              ),
          },
        ],
      }).el,
    );
  }
  async function dispute(x) {
    const v = await formDialog({
      title: lt('Raise a concern about this result'),
      text: lt('Class: {a}. Your trainer reads this and replies.', { a: x.title }),
      submitLabel: 'Send concern',
      fields: [
        {
          name: 'reason',
          label: lt('What is wrong?'),
          multiline: true,
          required: true,
          minLength: 10,
          hint: lt('For example: my connection dropped but I rejoined within a minute.'),
        },
      ],
    });
    if (!v) return;
    try {
      await api.post(`/api/v1/sessions/${x.sessionId}/attendance/dispute`, { reason: v.reason });
      toast(lt('Sent to your trainer.'), { tone: 'success' });
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }
  try {
    await load();
  } catch (e) {
    mount(body, errorBox(e, load));
  }
}

// ---------- staff
async function staffView({ root, me, scope, query, navigate }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('Attendance review'),
      lede: lt('Approve what the system measured, correct what it got wrong, and answer learner concerns.'),
    }),
    body,
  );
  let sid = query.sid || null;

  async function pick() {
    const [rev, dash] = await Promise.all([
      api.get('/api/v1/dashboard/attendance-review'),
      api.get('/api/v1/dashboard/trainer'),
    ]);
    const options = new Map();
    for (const s of rev.sessions) options.set(s.id, `${s.title} — ${s.pending} to review`);
    for (const s of dash.past || [])
      if (!options.has(s.id)) options.set(s.id, `${s.title} — ${fmtDateTime(s.plannedStart)}`);
    return { rev, options };
  }

  async function load() {
    const { rev, options } = await pick();
    if (!sid && options.size) sid = [...options.keys()][0];
    const sel = selectField(
      lt('Class'),
      [...options].map(([value, label]) => ({ value, label })),
      {
        value: sid,
        onchange: v => {
          sid = v;
          navigate(`/attendance?sid=${v}`, { replace: true });
        },
      },
    );
    sel.el.style.maxWidth = '560px';
    if (!sid) {
      mount(
        body,
        empty({
          icon: 'check-circle',
          title: lt('No classes to review'),
          text: lt('Attendance for finished classes appears here.'),
        }),
      );
      return;
    }
    const container = h('div', { class: 'stack' });
    mount(body, sel.el, container);
    await drawSession(container, sid, me);
  }
  try {
    await load();
  } catch (e) {
    mount(body, errorBox(e, load));
  }
}

async function drawSession(container, sid, me) {
  const S = `/api/v1/sessions/${sid}`;
  const [att, flags, disputes, corrections] = await Promise.all([
    api.get(`${S}/attendance`),
    api.get(`${S}/attendance/flags`).catch(() => ({ flags: [] })),
    api.get(`${S}/attendance/disputes`).catch(() => ({ disputes: [] })),
    api.get(`${S}/b12/corrections`).catch(() => ({ corrections: [] })),
  ]);
  const openDisputes = (disputes.disputes || []).filter(d => d.status === 'open');
  const refresh = () => drawSession(container, sid, me);

  const summary = att.summary || {};
  const stats = h(
    'div',
    { class: 'stats' },
    ...Object.entries(summary)
      .filter(([, v]) => typeof v === 'number')
      .map(([k, v]) =>
        stat(
          k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()),
          v,
        ),
      ),
  );

  const table = dataTable({
    caption: lt('Attendance for this class'),
    rows: att.rows,
    rowKey: r => r.userId,
    emptyTitle: lt('Nobody joined'),
    emptyText: lt('No attendance was recorded for this class.'),
    columns: [
      { key: 'name', label: lt('Learner') },
      {
        key: 'officialStatus',
        label: lt('Result'),
        value: r => r.officialStatus || r.technicalStatus,
        render: r =>
          h(
            'span',
            { class: 'row' },
            statusChip(r.officialStatus || r.technicalStatus),
            r.officialStatus ? null : statusChip('pending', 'Waiting for review'),
          ),
      },
      { key: 'attendedMin', label: lt('Time in class'), num: true, render: r => fmtMinutes(r.attendedMin) },
      { key: 'state', label: lt('Left as'), render: r => r.state },
      {
        key: 'a',
        label: '',
        sortable: false,
        render: r =>
          h(
            'div',
            { class: 'actions' },
            button(lt('Correct'), { small: true, onclick: () => correct(r) }),
            button(lt('Add manually'), { small: true, onclick: () => manual(r) }),
            button(lt('Timeline'), { small: true, onclick: () => timeline(r) }),
          ),
      },
    ],
  });

  async function correct(r) {
    const v = await formDialog({
      title: lt("Correct {a}'s attendance", { a: r.name }),
      text: lt('An administrator approves corrections before they count.'),
      submitLabel: 'Send for approval',
      fields: [
        {
          name: 'to',
          label: lt('New result (present, late, left_early, excused or absent)'),
          value: r.technicalStatus,
          required: true,
        },
        { name: 'reason', label: lt('Reason'), multiline: true, required: true, minLength: 10 },
      ],
    });
    if (!v) return;
    try {
      await api.post(`${S}/attendance/${r.userId}/correction`, { to: v.to, reason: v.reason });
      toast(lt('Sent for approval.'), { tone: 'success' });
      refresh();
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }
  async function manual(r) {
    const v = await formDialog({
      title: lt('Add {a} manually', { a: r.name }),
      text: lt('Use this when a technical failure kept someone out of the measured record.'),
      submitLabel: 'Send for approval',
      fields: [{ name: 'reason', label: lt('What failed?'), multiline: true, required: true, minLength: 10 }],
    });
    if (!v) return;
    try {
      await api.post(`${S}/attendance/${r.userId}/manual`, { reason: v.reason });
      toast(lt('Sent for approval.'), { tone: 'success' });
      refresh();
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }
  async function timeline(r) {
    const t = await api.get(`${S}/attendance/timeline/${r.userId}`).catch(e => ({ error: e }));
    const { messageDialog } = await import('../ui/modal.js');
    messageDialog({
      title: lt('{a}: joins and leaves', { a: r.name }),
      wide: true,
      body: t.error
        ? t.error.plain
        : h(
            'ul',
            { class: 'rows' },
            (t.timeline || t.events || []).map(e =>
              h(
                'li',
                {},
                h(
                  'div',
                  { class: 'grow' },
                  h('div', { class: 'title' }, e.type || e.kind),
                  h('div', { class: 'sub' }, fmtDateTime(e.ts || e.at)),
                ),
              ),
            ),
          ),
    });
  }

  const approveBar = h(
    'div',
    { class: 'row' },
    actionButton(
      'Approve attendance',
      async () => {
        const a = await api.post(`${S}/attendance/approve`);
        toast(
          lt('Approved {a}. {b}', {
            a: a.approved,
            b: a.stillNeedReview ? a.stillNeedReview + ' still need review.' : '',
          }),
          { tone: 'success' },
        );
        refresh();
      },
      { kind: 'primary', icon: 'check', disabled: !att.finalised },
    ),
    actionButton(
      'Download CSV',
      async () => download(`attendance-${sid}.csv`, await api.text(`${S}/attendance.csv`), 'text/csv'),
      { icon: 'download' },
    ),
    !att.finalised
      ? chip(lt('Final when the class ends'), 'waiting', 'clock')
      : chip(lt('Class finished'), 'covered', 'check'),
  );

  const flagCard = card(
    lt('Worth a second look'),
    flags.flags.length
      ? h(
          'div',
          { class: 'stack' },
          flags.disclaimer ? h('p', { class: 'muted small' }, flags.disclaimer) : null,
          h(
            'ul',
            { class: 'rows' },
            flags.flags.map(f =>
              h(
                'li',
                {},
                icon('alert', { size: 20 }),
                h(
                  'div',
                  { class: 'grow' },
                  h('div', { class: 'title' }, f.name),
                  h('div', { class: 'sub' }, f.reasons.join('; ')),
                ),
              ),
            ),
          ),
        )
      : h('p', { class: 'muted' }, lt('No unusual patterns were found.')),
  );

  const disputeCard = card(
    lt('Learner concerns ({a} open)', { a: openDisputes.length }),
    (disputes.disputes || []).length
      ? h(
          'ul',
          { class: 'rows' },
          disputes.disputes.map(d =>
            h(
              'li',
              {},
              h(
                'div',
                { class: 'grow' },
                h('div', { class: 'title' }, d.name || d.userName || lt('Learner')),
                h('div', { class: 'sub' }, d.reason),
              ),
              statusChip(
                d.status === 'open' ? 'pending' : d.status === 'upheld' ? 'approved' : 'rejected',
                d.status === 'open' ? 'Needs an answer' : d.status === 'upheld' ? 'Upheld' : 'Not upheld',
              ),
              d.status === 'open'
                ? button(lt('Answer'), {
                    small: true,
                    kind: 'primary',
                    onclick: async () => {
                      const v = await formDialog({
                        title: lt('Answer this concern'),
                        fields: [
                          {
                            name: 'decision',
                            label: lt('Decision (upheld or rejected)'),
                            value: 'upheld',
                            required: true,
                          },
                          {
                            name: 'note',
                            label: lt('Explanation the learner will read'),
                            multiline: true,
                            required: true,
                            minLength: 5,
                          },
                          { name: 'toStatus', label: lt('New result if upheld (optional)') },
                        ],
                        submitLabel: 'Send answer',
                      });
                      if (!v) return;
                      try {
                        await api.post(`${S}/attendance/disputes/${d.id}/decide`, {
                          decision: v.decision === 'rejected' ? 'rejected' : 'upheld',
                          note: v.note,
                          toStatus: v.toStatus || undefined,
                        });
                        toast(lt('Answer sent.'), { tone: 'success' });
                        refresh();
                      } catch (e) {
                        toast(e.plain, { tone: 'error' });
                      }
                    },
                  })
                : null,
            ),
          ),
        )
      : h('p', { class: 'muted' }, lt('No concerns were raised.')),
  );

  const corrCard = card(
    lt('Corrections sent for approval'),
    (corrections.corrections || []).length
      ? dataTable({
          caption: lt('Corrections'),
          rows: corrections.corrections,
          columns: [
            { key: 'userName', label: lt('Learner'), render: c => c.userName || c.userId },
            { key: 'fromStatus', label: lt('From') },
            { key: 'toStatus', label: lt('To') },
            {
              key: 'status',
              label: lt('Decision'),
              render: c =>
                statusChip(
                  c.status === 'pending'
                    ? 'pending'
                    : c.status === 'approved'
                      ? 'approved'
                      : c.status === 'rejected'
                        ? 'rejected'
                        : 'closed',
                  c.status === 'pending' ? 'Waiting for approval' : undefined,
                ),
            },
            { key: 'reason', label: lt('Reason') },
            {
              key: 'a',
              label: '',
              sortable: false,
              render: c =>
                c.status === 'pending'
                  ? button(lt('Withdraw'), {
                      small: true,
                      onclick: async () => {
                        try {
                          await api.post(`${S}/b12/corrections/${c.id}/withdraw`);
                          toast(lt('Withdrawn.'));
                          refresh();
                        } catch (e) {
                          toast(e.plain, { tone: 'error' });
                        }
                      },
                    })
                  : null,
            },
          ],
        }).el
      : h('p', { class: 'muted' }, lt('Nothing is waiting for an administrator.')),
  );

  const techCard = await techExcusals(S, refresh);
  mount(
    container,
    approveBar,
    stats,
    table.el,
    h('div', { class: 'split' }, flagCard, disputeCard),
    techCard,
    corrCard,
  );
}

async function techExcusals(S, refresh) {
  const r = await api.get(`${S}/attendance/tech-excusals`).catch(() => null);
  const list = r?.candidates || [];
  return card(
    lt('Possible technical failures'),
    list.length
      ? h(
          'ul',
          { class: 'rows' },
          list.map(c =>
            h(
              'li',
              {},
              icon('wifi', { size: 20 }),
              h(
                'div',
                { class: 'grow' },
                h('div', { class: 'title' }, c.name),
                h('div', { class: 'sub' }, lt('{a} · evidence strength {b}', { a: c.status, b: c.strength })),
              ),
              actionButton(
                'Propose excused',
                async () => {
                  await api.post(`${S}/attendance/tech-excusals/submit`, {
                    userId: c.userId,
                    toStatus: 'excused',
                  });
                  toast(lt('Sent for approval.'), { tone: 'success' });
                  refresh();
                },
                { small: true },
              ),
            ),
          ),
        )
      : h('p', { class: 'muted' }, lt('No one looks like they were kept out by a technical problem.')),
  );
}
