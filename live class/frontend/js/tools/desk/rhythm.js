// Class desk, "Rhythm": who is next to speak, which questions pile up where, what the chat is about, how the energy
// moved through the lesson, who held the screen, whether the agenda will fit the time left, and who read announcements.
import { h } from '../../core/dom.js';
import { actionButton } from '../../ui/button.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { chip } from '../../ui/chip.js';
import { lt } from '../../learn/i18n.js';
import { panel, group, stack, figures, verdict, bar, rowsTable, mins, secs, clock, percent } from './kit.js';

const KIND = {
  poll: 'Poll',
  question: 'Question',
  chat: 'Chat',
  quiz: 'Quiz',
  hand: 'Hand',
  share: 'Share',
  attendance: 'Register',
};
const kindName = k => lt(KIND[k] || String(k).replace(/[_.]/g, ' '));

export default function rhythm(c) {
  const S = `/api/v1/sessions/${c.sid}`;

  // ---- Hands and questions
  const queue = () =>
    panel(c, {
      title: lt('Who should speak next'),
      why: lt(
        'Raised hands, ordered so that students who have spoken less come before those who have spoken a lot.',
      ),
      path: `${S}/b4/speaker-queue`,
      every: 15,
      draw(r, box) {
        box.append(
          r.queue.length
            ? rowsTable(r.queue, [
                { label: '#', get: x => x.pos, align: 'end' },
                { label: lt('Student'), get: x => x.name },
                { label: lt('Hand up for'), get: x => secs(x.raisedAgoS), align: 'end' },
                { label: lt('Times taken part'), get: x => x.interactions, align: 'end' },
                {
                  label: lt('Order of raising'),
                  get: x => (x.fifoPos === x.pos ? lt('Same') : lt('Was {a}', { a: x.fifoPos })),
                },
              ])
            : verdict('ok', lt('No hands are up.')),
          h(
            'p',
            { class: 'muted small' },
            lt(
              '“Order of raising” shows where the student would stand if the first hand up always went first.',
            ),
          ),
        );
      },
    });

  const hotspots = () =>
    panel(c, {
      title: lt('Where the questions pile up'),
      why: lt('Open questions grouped by the part of the lesson they were asked in.'),
      path: `${S}/b5/question-hotspots`,
      draw(r, box) {
        box.append(
          h('p', {}, lt('{a} question(s) so far.', { a: r.total })),
          rowsTable(
            r.rows,
            [
              { label: lt('Part of the lesson'), get: x => x.segment },
              { label: lt('Questions'), get: x => x.questions, align: 'end' },
              { label: lt('Still open'), get: x => x.open, align: 'end' },
              { label: lt('Votes'), get: x => x.votes, align: 'end' },
              { label: lt('Per minute'), get: x => (x.perMin == null ? '—' : x.perMin), align: 'end' },
            ],
            { emptyText: lt('No questions yet.') },
          ),
        );
      },
    });

  const latency = () =>
    panel(c, {
      title: lt('How long students wait for an answer'),
      why: lt('Time from a student asking to staff answering.'),
      path: `${S}/b5/answer-latency`,
      draw(r, box) {
        box.append(
          verdict(
            r.stillOpen > 3 ? 'warn' : 'ok',
            r.stillOpen
              ? lt('{a} question(s) are still waiting.', { a: r.stillOpen })
              : lt('No question is waiting.'),
          ),
          figures([
            { label: lt('Answered'), value: r.answered },
            { label: lt('Usual wait'), value: secs(r.medianSec) },
            { label: lt('Slowest 1 in 10'), value: secs(r.p90Sec) },
            { label: lt('Longest'), value: secs(r.slowestSec) },
          ]),
          r.rows.length
            ? rowsTable(r.rows, [
                { label: lt('Question'), get: x => x.text },
                { label: lt('Answered by'), get: x => x.by },
                { label: lt('Wait'), get: x => secs(x.latencySec), align: 'end' },
              ])
            : null,
        );
      },
    });

  const handsScreen = () => stack(queue(), hotspots(), latency());

  // ---- Chat
  const repeats = () =>
    panel(c, {
      title: lt('The same message sent again and again'),
      why: lt('Identical chat messages from several people, often a copied answer or spam.'),
      path: `${S}/b4/chat-repeats`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.repeats,
            [
              { label: lt('Message'), get: x => x.sample },
              { label: lt('Times sent'), get: x => x.count, align: 'end' },
              { label: lt('By how many people'), get: x => x.senders, align: 'end' },
            ],
            { emptyText: lt('No message has been repeated.') },
          ),
        );
      },
    });

  const topics = () =>
    panel(c, {
      title: lt('What the chat is about'),
      why: lt('The words that stand out in public chat, with common words left out.'),
      path: `${S}/chat/topics`,
      draw(r, box) {
        const top = Math.max(...r.terms.map(t => t.weight), 1);
        box.append(
          h('p', { class: 'muted' }, r.text),
          ...r.terms
            .slice(0, 15)
            .map(t => bar(t.term, t.weight, { max: top, text: lt('{a} message(s)', { a: t.messages }) })),
        );
        if (!r.terms.length) box.append(h('p', { class: 'muted' }, lt('Not enough chat yet.')));
      },
    });

  const chatScreen = () => stack(topics(), repeats());

  // ---- Polls and energy
  const pollGaps = () =>
    panel(c, {
      title: lt('Polls many students skipped'),
      why: lt('For each poll, how many of the people who could answer did.'),
      path: `${S}/b4/poll-gaps`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.polls,
            [
              { label: lt('Poll'), get: p => p.title },
              { label: lt('State'), get: p => p.status },
              { label: lt('Answered'), get: p => `${p.answered} / ${p.eligible}`, align: 'end' },
              { label: lt('Share'), get: p => percent(p.ratePct), align: 'end' },
              { label: lt('Missing'), get: p => p.missing },
              { label: lt('Advice'), get: p => p.advice },
            ],
            { emptyText: lt('No polls yet.') },
          ),
        );
      },
    });

  const energy = () =>
    panel(c, {
      title: lt('Energy through the lesson'),
      why: lt(
        'Chat, questions, polls and quizzes counted in slices of the lesson. Quiet slices are good places for an activity.',
      ),
      path: `${S}/b5/energy`,
      draw(r, box) {
        const top = Math.max(...r.rows.map(x => x.total), 1);
        box.append(
          r.total
            ? h('p', {}, lt('The quietest part was minutes {a}.', { a: r.quietestSlice }))
            : h('p', { class: 'muted' }, lt('Nothing has happened yet.')),
          ...r.rows.map(x =>
            bar(lt('Minutes {a}', { a: x.slice }), x.total, {
              max: top,
              text: lt('{a} chat, {b} questions, {c} polls, {d} quizzes', {
                a: x.chat,
                b: x.questions,
                c: x.polls,
                d: x.quizzes,
              }),
              tone: x.slice === r.quietestSlice && r.total ? 'warn' : 'ok',
            }),
          ),
        );
      },
    });

  const timeline = () =>
    panel(c, {
      title: lt('What happened, in order'),
      why: lt('Polls, quizzes, questions and other moments as the lesson went on.'),
      path: `${S}/b5/timeline`,
      every: 30,
      draw(r, box) {
        box.append(
          h(
            'div',
            { class: 'pill-list' },
            Object.entries(r.counts).map(([k, n]) => chip(`${kindName(k)}: ${n}`, 'neutral', 'info')),
          ),
          rowsTable([...r.rows].reverse(), [
            { label: lt('Time'), get: x => clock(x.ts) },
            { label: lt('Kind'), get: x => kindName(x.kind) },
            { label: lt('What'), get: x => x.what },
          ]),
        );
      },
    });

  const pollScreen = () => stack(pollGaps(), energy(), timeline());

  // ---- Screen sharing and talking
  const ledger = () =>
    panel(c, {
      title: lt('Who shared their screen'),
      why: lt('Every screen share: who, when, for how long and who stopped it.'),
      path: `${S}/b5/share-ledger`,
      draw(r, box) {
        box.append(
          h('p', {}, lt('{a} minutes of sharing in total.', { a: r.totalMinutes })),
          rowsTable(
            r.rows,
            [
              { label: lt('Who'), get: x => x.name },
              { label: lt('Started'), get: x => clock(x.startedAt) },
              { label: lt('Length'), get: x => mins(x.minutes), align: 'end' },
              {
                label: lt('Stopped by'),
                get: x =>
                  x.open ? lt('Still sharing') : x.stoppedBy === 'self' ? lt('Themselves') : x.stoppedBy,
              },
            ],
            { emptyText: lt('Nobody has shared their screen.') },
          ),
        );
      },
    });

  const dwell = () =>
    panel(c, {
      title: lt('Did one screen stay up too long?'),
      why: lt(
        'Shows how long each shared screen stayed up and whether one person held it for most of the lesson.',
      ),
      path: `${S}/b8/share-dwell`,
      draw(r, box) {
        box.append(
          verdict(r.monopolised ? 'warn' : 'ok', r.summary),
          rowsTable(r.rows, [
            { label: lt('Who'), get: x => x.name },
            { label: lt('Minutes'), get: x => mins(x.minutes), align: 'end' },
            { label: lt('Share of the class'), get: x => percent(x.pct), align: 'end' },
          ]),
        );
      },
    });

  const pace = () =>
    panel(c, {
      title: lt('Speaking too fast or too slow'),
      why: lt(
        'Stretches of the lesson where the speaker went much faster or slower than a comfortable pace, from caption text.',
      ),
      path: `${S}/b8/talk-pace`,
      draw(r, box) {
        box.append(
          verdict('info', r.summary),
          rowsTable(
            r.rows,
            [
              { label: lt('Time'), get: x => clock(x.ts ?? x.at) },
              { label: lt('Words per minute'), get: x => x.wpm, align: 'end' },
              {
                label: lt('Verdict'),
                get: x => (x.kind === 'fast' ? lt('Too fast') : x.kind === 'slow' ? lt('Too slow') : x.kind),
              },
            ],
            { emptyText: lt('No stretch was far from a comfortable pace.') },
          ),
        );
      },
    });

  const shareScreen = () => stack(ledger(), dwell(), pace());

  // ---- Agenda and time
  const agenda = () => {
    const p = panel(c, {
      title: lt('Agenda'),
      why: lt('The plan for the lesson as students see it. Mark an item done when you finish it.'),
      path: `${S}/b12/agenda`,
      every: 20,
      draw(r, box, reload) {
        const sum = r.summary;
        box.append(
          figures([
            { label: lt('Items'), value: `${sum.done} / ${sum.items}` },
            { label: lt('Minutes planned'), value: sum.plannedMinutes },
            { label: lt('Minutes done'), value: sum.completedMinutes },
            {
              label: lt('Left on this item'),
              value: sum.currentMinutesLeft == null ? '—' : mins(sum.currentMinutesLeft),
            },
          ]),
          r.timer
            ? verdict(
                'info',
                lt('{a}: {b} left on the timer.', {
                  a: r.timer.label || lt('Timer'),
                  b: secs(r.timer.secondsLeft),
                }),
              )
            : null,
          rowsTable(
            r.items,
            [
              { label: lt('Item'), get: i => i.title },
              { label: lt('Minutes'), get: i => i.minutes ?? '—', align: 'end' },
              {
                label: lt('State'),
                get: i =>
                  chip(
                    i.state === 'done' ? lt('Done') : i.state === 'now' ? lt('Now') : lt('Next'),
                    i.state === 'done' ? 'covered' : i.state === 'now' ? 'info' : 'neutral',
                    i.state === 'done' ? 'check' : 'clock',
                  ),
              },
              {
                label: '',
                get: i =>
                  i.state === 'done'
                    ? ''
                    : actionButton(
                        lt('Mark done'),
                        async () => {
                          await c.api.post(`${S}/agenda/${i.id}/done`, {});
                          toast(lt('“{a}” is done.', { a: i.title }));
                          reload();
                        },
                        { small: true },
                      ),
              },
            ],
            { emptyText: lt('No agenda has been set for this class.') },
          ),
        );
      },
      actions: [
        actionButton(
          lt('Bring in unfinished items from the last class'),
          async () => {
            const ok = await confirmDialog({
              title: lt('Bring in unfinished items?'),
              text: lt(
                'Items from the previous class in this series that were not marked done are added here. Items already listed are skipped.',
              ),
              confirmLabel: lt('Bring them in'),
            });
            if (!ok) return;
            try {
              const r = await c.api.post(`${S}/b5/agenda-carry`, {});
              toast(
                r.added
                  ? lt('{a} item(s) added from the last class.', { a: r.added })
                  : lt('Nothing to add: {a} item(s) were already here.', { a: r.skippedDuplicates }),
              );
              p.reload();
            } catch (e) {
              toast(
                e.status === 404 ? lt('There is no earlier class in this series.') : e.plain || e.message,
                { tone: 'error' },
              );
            }
          },
          { small: true },
        ),
      ],
    });
    return p;
  };

  const fit = () =>
    panel(c, {
      title: lt('Will the agenda fit the time left?'),
      why: lt('Adds up the minutes still planned and compares them with the time until the class ends.'),
      path: `${S}/b4/agenda-fit`,
      every: 30,
      draw(r, box) {
        box.append(
          verdict(
            r.fits ? 'ok' : 'warn',
            r.fits
              ? lt('Yes: {a} minutes left and {b} planned.', { a: r.minutesLeft, b: r.remainingMin })
              : lt('No: over by {a} minutes.', { a: r.overBy }),
            r.note,
          ),
          bar(lt('Time used by the plan'), r.remainingMin, {
            max: Math.max(r.minutesLeft, r.remainingMin, 1),
            text: `${r.remainingMin} / ${r.minutesLeft} min`,
            tone: r.fits ? 'ok' : 'warn',
          }),
          r.items?.length
            ? rowsTable(r.items, [
                { label: lt('Still to do'), get: i => i.title },
                { label: lt('Minutes'), get: i => i.minutes, align: 'end' },
              ])
            : null,
        );
      },
    });

  const reads = () =>
    panel(c, {
      title: lt('Who has read your announcements'),
      why: lt(
        'For each announcement, how many active students confirmed they saw it, and the first few who have not.',
      ),
      path: `${S}/b5/announcement-reads`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.rows,
            [
              { label: lt('Announcement'), get: x => x.text },
              { label: lt('Sent'), get: x => clock(x.ts) },
              { label: lt('Read'), get: x => `${x.acked} / ${x.active}`, align: 'end' },
              { label: lt('Share'), get: x => percent(x.pct), align: 'end' },
              { label: lt('Not yet read'), get: x => x.unread || '—' },
            ],
            { emptyText: lt('No announcements have been sent.') },
          ),
        );
      },
    });

  const recap = () =>
    panel(c, {
      title: lt('Class recap'),
      why: lt(
        'The factual summary students receive after a class ends. It appears a few minutes after the end.',
      ),
      path: `${S}/b5/recap`,
      missing: lt('The recap is not ready yet. It appears shortly after the class ends.'),
      draw(r, box) {
        const x = r.recap || {};
        box.append(
          figures(
            [
              ['agendaDone', lt('Agenda items done')],
              ['polls', lt('Polls run')],
              ['quizzes', lt('Quizzes run')],
              ['questionsAnswered', lt('Questions answered')],
              ['materials', lt('Materials shared')],
            ]
              .filter(([k]) => x[k] != null)
              .map(([k, label]) => ({ label, value: Array.isArray(x[k]) ? x[k].length : x[k] })),
          ),
          x.text ? h('p', { class: 'readable' }, x.text) : null,
        );
      },
    });

  const timeScreen = () => stack(agenda(), fit(), reads(), recap());

  return group(
    [
      { id: 'hands', label: lt('Hands and questions'), build: handsScreen },
      { id: 'chat', label: lt('Chat'), build: chatScreen },
      { id: 'polls', label: lt('Polls and energy'), build: pollScreen },
      { id: 'share', label: lt('Screens and talking'), build: shareScreen },
      { id: 'time', label: lt('Agenda and time'), build: timeScreen },
    ],
    { label: lt('Rhythm of the lesson'), prefix: 'desk-rhythm' },
  );
}
