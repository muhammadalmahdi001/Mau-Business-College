// After the class: what happened, what was covered, recordings, feedback, action items and downloads.
import { h, mount, download } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { fmtDateTime, fmtMinutes, fmtDuration, plural, fmtPct } from '../core/format.js';
import { card, stat, pageHead, bubble } from '../ui/misc.js';
import { kvList, objectRows, dataTable } from '../ui/table.js';
import { statusChip, chip } from '../ui/chip.js';
import { actionButton, linkButton, button } from '../ui/button.js';
import { loading, errorBox, empty } from '../ui/empty.js';
import { banner } from '../ui/banner.js';
import { formDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { tabs } from '../ui/tabs.js';
import { barChart } from '../ui/charts.js';

import { lt } from '../learn/i18n.js';
export default async function classSummary({ root, me, params, scope }) {
  const sid = params.sid,
    S = `/api/v1/sessions/${sid}`;
  const body = h('div', { class: 'stack' }, loading());
  root.append(body);
  const settle = p => p.catch(() => null);

  async function load() {
    const info = await api.get(S);
    const staff = ['lead', 'co', 'admin'].includes(info.session.relation);
    const [summary, outcomes, recs, actions, glossary, fb, myAtt, recap, agenda] = await Promise.all([
      settle(api.get(`${S}/summary`)),
      settle(api.get(`${S}/outcomes`)),
      settle(api.get(`${S}/recordings`)),
      settle(api.get(`${S}/action-items`)),
      settle(api.get(`${S}/glossary`)),
      staff ? settle(api.get(`${S}/feedback/summary`)) : null,
      !staff ? settle(api.get(`${S}/attendance/live`)) : null,
      settle(api.get(`${S}/b8/recap`)),
      settle(api.get(`${S}/agenda`)),
    ]);
    draw({
      info,
      staff,
      summary: summary?.summary,
      outcomes: outcomes?.outcomes || [],
      recs: recs?.recordings || [],
      actions: actions?.items || actions?.actionItems || [],
      glossary: glossary?.terms || glossary?.glossary || [],
      fb,
      myAtt,
      recap,
      agenda,
    });
  }

  function draw({ info, staff, summary, outcomes, recs, actions, glossary, fb, myAtt, recap, agenda }) {
    const s = info.session;
    const head = pageHead({
      title: s.title,
      crumbs: [
        { label: lt('Schedule'), href: '#/schedule' },
        { label: s.title, href: `#/classes/${sid}` },
        { label: lt('Summary') },
      ],
      lede: `${fmtDateTime(s.plannedStart)} · ${s.cohortId}`,
      actions: [
        staff
          ? actionButton(
              'Download class report (PDF)',
              async () => download(`class-${sid}.pdf`, await api.blob(`${S}/b3/report.pdf`)),
              { kind: 'primary', icon: 'download' },
            )
          : null,
      ],
    });
    const covered = outcomes.filter(o => o.done).length;
    const stats = h(
      'div',
      { class: 'stats' },
      stat(lt('Status'), statusChip(s.status)),
      stat(lt('Admitted'), summary?.admitted ?? '—'),
      stat(lt('Outcomes covered'), outcomes.length ? `${covered} of ${outcomes.length}` : '—'),
      stat(lt('Chat messages'), summary?.chatMessages ?? '—'),
      stat(lt('Polls run'), summary?.polls ?? '—'),
      stat(lt('Recordings'), recs.length),
    );
    const t = tabs(
      [
        { id: 'overview', label: lt('Overview') },
        { id: 'replay', label: lt('Recordings'), count: recs.length || undefined },
        { id: 'notes', label: lt('Notes and actions') },
        ...(staff ? [{ id: 'staff', label: lt('For trainers') }] : []),
      ],
      { label: lt('Summary sections'), idPrefix: 'sum', onselect: id => paint(id) },
    );
    const panel = h('div', { class: 'tab-panel', ...t.panelAttrs });

    function paint(id) {
      if (id === 'overview')
        mount(
          panel,
          h(
            'div',
            { class: 'grid-2' },
            h(
              'div',
              { class: 'stack' },
              card(
                lt('What was covered'),
                outcomes.length
                  ? h(
                      'ul',
                      { class: 'check-list' },
                      outcomes.map(o =>
                        h(
                          'li',
                          {},
                          icon(o.done ? 'check-circle' : 'clock', { size: 20 }),
                          h('span', {}, o.text),
                          o.done
                            ? chip(lt('Covered'), 'covered', 'check')
                            : chip(lt('Not covered'), 'waiting', 'clock'),
                        ),
                      ),
                    )
                  : h('p', { class: 'muted' }, lt('No outcomes were set.')),
              ),
              agenda?.items?.length
                ? card(
                    lt('Agenda'),
                    h(
                      'ol',
                      {},
                      agenda.items.map(i =>
                        h('li', {}, lt('{a} ({b} min)', { a: i.title, b: i.minutes }), i.done ? ' ✓' : ''),
                      ),
                    ),
                  )
                : null,
              recap
                ? card(
                    lt('Recap'),
                    kvList(
                      objectRows(recap, {
                        skip: ['generatedAt', 'tz', 'filters', 'dataVersion', 'measured'],
                      }),
                    ),
                  )
                : null,
            ),
            h(
              'div',
              { class: 'stack' },
              !staff && s.status === 'ended'
                ? card(
                    lt('Tell us how it went'),
                    h(
                      'div',
                      { class: 'stack' },
                      h('p', {}, lt('Three quick questions help your trainer improve the class.')),
                      linkButton(lt('Give feedback'), `#/classes/${sid}/feedback`, {
                        kind: 'primary',
                        icon: 'message',
                      }),
                    ),
                  )
                : null,
              !staff && myAtt
                ? card(
                    lt('Your attendance'),
                    h(
                      'div',
                      { class: 'stack' },
                      h(
                        'div',
                        { class: 'row' },
                        statusChip(myAtt.status),
                        h('span', {}, lt('{a} attended', { a: fmtMinutes(myAtt.attendedMin) })),
                      ),
                      myAtt.note ? h('p', { class: 'muted' }, myAtt.note) : null,
                      h(
                        'a',
                        { class: 'btn btn-secondary', href: `#/attendance?sid=${sid}` },
                        lt('See details or dispute'),
                      ),
                    ),
                  )
                : null,
              summary
                ? card(
                    lt('Class numbers'),
                    kvList(objectRows(summary, { skip: ['sessionId', 'title', 'status', 'plannedStart'] })),
                  )
                : null,
            ),
          ),
        );
      if (id === 'replay')
        mount(
          panel,
          recs.length
            ? h(
                'ul',
                { class: 'rows' },
                recs.map(r =>
                  h(
                    'li',
                    {},
                    bubble('play'),
                    h(
                      'div',
                      { class: 'grow' },
                      h('div', { class: 'title' }, fmtDateTime(r.startedAt)),
                      h(
                        'div',
                        { class: 'sub' },
                        r.durationMs ? fmtDuration(r.durationMs) : lt('Length unknown'),
                      ),
                    ),
                    statusChip(r.state),
                    r.state === 'complete' && r.playable !== false
                      ? h(
                          'a',
                          { class: 'btn btn-primary btn-small', href: `#/replays?sid=${sid}&rid=${r.id}` },
                          lt('Watch replay'),
                        )
                      : null,
                  ),
                ),
              )
            : empty({
                icon: 'play',
                title: lt('No recording'),
                text: lt('This class was not recorded, or the recording is still being prepared.'),
              }),
        );
      if (id === 'notes')
        mount(
          panel,
          h(
            'div',
            { class: 'split' },
            card(
              lt('Action items'),
              actions.length
                ? h(
                    'ul',
                    { class: 'check-list' },
                    actions.map(a =>
                      h('li', {}, icon('check', { size: 20 }), h('span', {}, a.text || String(a))),
                    ),
                  )
                : h('p', { class: 'muted' }, lt('No action items were picked out of the chat.')),
            ),
            card(
              lt('Terms from the class'),
              glossary.length
                ? h(
                    'dl',
                    { class: 'kv' },
                    glossary.flatMap(g => [
                      h('dt', {}, g.term || g.word || String(g)),
                      h('dd', {}, g.definition || g.count ? lt('{a} mentions', { a: g.count }) : ''),
                    ]),
                  )
                : h('p', { class: 'muted' }, lt('No glossary was built.')),
            ),
          ),
        );
      if (id === 'staff') mount(panel, staffPanel(fb));
    }

    function staffPanel(fbData) {
      const rows = fbData?.summary || fbData;
      const dist = fbData?.distribution || null;
      return h(
        'div',
        { class: 'stack' },
        card(
          lt('Learner feedback'),
          rows ? kvList(objectRows(rows)) : h('p', { class: 'muted' }, lt('No feedback has been sent yet.')),
        ),
        card(
          lt('Downloads for your records'),
          h(
            'div',
            { class: 'row' },
            actionButton(
              'Attendance sheet (CSV)',
              async () =>
                download(`attendance-${sid}.csv`, await api.text(`${S}/attendance.csv`), 'text/csv'),
              { icon: 'download' },
            ),
            actionButton(
              'Printable roll sheet',
              async () => {
                // The server returns a finished, printable page: open it as it is and offer the print dialog.
                const html = await api.text(`${S}/b3/roll-sheet`);
                const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
                const w = window.open(url, '_blank', 'noopener');
                if (!w) toast(lt('Allow pop-ups to open the roll sheet.'), { tone: 'error' });
                setTimeout(() => URL.revokeObjectURL(url), 60000);
              },
              { icon: 'file-text' },
            ),
            actionButton(
              'Minutes (Word)',
              async () => download(`minutes-${sid}.docx`, await api.blob(`${S}/b7/minutes.docx`)),
              { icon: 'file-text' },
            ),
            actionButton(
              'Evidence pack (ZIP)',
              async () => download(`evidence-${sid}.zip`, await api.blob(`${S}/b7/evidence.zip`)),
              { icon: 'download' },
            ),
            actionButton(
              'Poll results (CSV)',
              async () => download(`polls-${sid}.csv`, await api.text(`${S}/polls-report.csv`), 'text/csv'),
              { icon: 'poll' },
            ),
          ),
        ),
      );
    }
    mount(body, head, stats, t.el, panel);
    paint('overview');
  }

  try {
    await load();
  } catch (e) {
    mount(body, errorBox(e, load));
  }
}
