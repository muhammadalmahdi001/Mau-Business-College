// Class desk, "Records": the tamper-evident log of what happened in the class, the signed evidence summary, cleaned
// transcripts and chat to hand to someone else, caption quality, and what to do with each recording (see what was
// watched, cut a short clip, hide a sensitive part, publish captions).
import { h, clear, copyText } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { selectField, textField, textArea } from '../../ui/field.js';
import { confirmDialog } from '../../ui/modal.js';
import { chip } from '../../ui/chip.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { downloadButton } from '../kit.js';
import {
  panel,
  group,
  stack,
  figures,
  verdict,
  bar,
  rowsTable,
  clock,
  dayTime,
  percent,
  secs,
  plain,
} from './kit.js';

const bytes = n =>
  n == null ? '—' : n > 1048576 ? `${Math.round(n / 104857.6) / 10} MB` : `${Math.round(n / 102.4) / 10} KB`;
const clipTime = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const STATE = {
  complete: lt('Ready'),
  recording: lt('Recording'),
  failed: lt('Failed'),
  processing: lt('Processing'),
};
const TYPE = (t = '') => String(t).replace(/[_.]/g, ' ');

export default function records(c) {
  const S = `/api/v1/sessions/${c.sid}`;

  // ---- Evidence
  const ledger = () =>
    panel(c, {
      title: lt('The class log'),
      why: lt(
        'Every important thing that happened, in order. Each line is chained to the one before, so a change afterwards would show.',
      ),
      path: `${S}/b7/ledger`,
      every: 30,
      draw(r, box) {
        box.append(
          h('p', {}, lt('{a} entries.', { a: r.total })),
          rowsTable(r.events, [
            { label: '#', get: e => e.seq, align: 'end' },
            { label: lt('Time'), get: e => clock(e.ts) },
            { label: lt('What happened'), get: e => TYPE(e.type) },
            { label: lt('By'), get: e => e.actorRole || '' },
            { label: lt('Fingerprint'), get: e => h('code', {}, String(e.hash).slice(0, 10)) },
          ]),
        );
      },
    });

  const audit = () =>
    panel(c, {
      title: lt('Actions by staff'),
      why: lt(
        'Who created polls, changed settings or moved students. Sign-in and security events are kept elsewhere.',
      ),
      path: `${S}/audit`,
      draw(r, box) {
        box.append(
          rowsTable([...r.events].reverse(), [
            { label: lt('Time'), get: e => clock(e.ts) },
            { label: lt('Who'), get: e => e.actor },
            { label: lt('Role'), get: e => e.role },
            { label: lt('What'), get: e => TYPE(e.type) },
          ]),
          r.note ? h('p', { class: 'muted small' }, r.note) : null,
        );
      },
    });

  const manifest = () =>
    panel(c, {
      title: lt('Signed evidence summary'),
      why: lt(
        'A short record of what this class produced, with a signature. Give it to an auditor to prove nothing was altered after the class.',
      ),
      path: `${S}/b3/evidence-manifest`,
      actions: [
        downloadButton(
          lt('Download evidence file'),
          'GET',
          `${S}/b3/evidence-manifest/download`,
          `evidence-${c.sid}.json`,
        ),
      ],
      draw(r, box) {
        box.append(
          figures([
            { label: lt('Register lines'), value: r.counts.attendance },
            { label: lt('Chat messages'), value: r.counts.chat },
            { label: lt('Polls'), value: r.counts.polls },
            { label: lt('Quizzes'), value: r.counts.quizzes },
            { label: lt('Consents'), value: r.counts.consents },
            { label: lt('Recordings'), value: r.recordings.length },
          ]),
          h(
            'dl',
            { class: 'facts' },
            [
              [lt('Created'), dayTime(Date.parse(r.generatedAt))],
              [lt('Log entries'), `${r.ledger.events} (${r.ledger.firstSeq}–${r.ledger.lastSeq})`],
              [lt('Log fingerprint'), h('code', {}, r.ledger.rollup)],
              [lt('Signature'), h('code', {}, r.signature)],
            ].map(([k, v]) => h('div', { class: 'fact' }, h('dt', {}, k), h('dd', {}, v))),
          ),
        );
      },
    });

  const handout = () =>
    panel(c, {
      title: lt('One-page summary'),
      why: lt(
        'A single printable page: who came, how the quiz went, what was asked and whether a recording exists.',
      ),
      path: `${S}/b3/evidence-manifest`,
      draw(r, box) {
        box.append(
          h(
            'div',
            { class: 'row' },
            downloadButton(
              lt('Download one-page summary (PDF)'),
              'GET',
              `${S}/b8/one-pager.pdf`,
              `class-summary-${c.sid}.pdf`,
            ),
          ),
        );
      },
    });

  const evidence = () => stack(manifest(), handout(), ledger(), audit());

  // ---- Transcripts and chat
  const copyable = (text, name) =>
    h(
      'div',
      { class: 'stack' },
      h(
        'pre',
        {
          class: 'readable',
          style: { whiteSpace: 'pre-wrap', maxHeight: '22rem', overflow: 'auto' },
          tabindex: '0',
        },
        text || lt('Nothing here yet.'),
      ),
      text
        ? h(
            'div',
            { class: 'row' },
            actionButton(lt('Copy text'), async () => (await copyText(text), toast(lt('Copied.')))),
            actionButton(lt('Download text file'), async () => {
              const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
              const a = h('a', { href: url, download: name });
              document.body.append(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 5000);
            }),
          )
        : null,
    );

  const transcript = () =>
    panel(c, {
      title: lt('Transcript with personal details hidden'),
      why: lt(
        'The spoken captions with phone numbers, emails and ID numbers replaced, safe to share outside the class.',
      ),
      path: `${S}/b4/transcript-redacted`,
      draw(r, box) {
        const hidden = Object.entries(r.counts);
        box.append(
          verdict('info', r.summary),
          hidden.length
            ? h(
                'div',
                { class: 'pill-list' },
                hidden.map(([k, n]) => chip(`${TYPE(k)}: ${n}`, 'neutral', 'info')),
              )
            : null,
          copyable(r.text, `transcript-${c.sid}.txt`),
        );
      },
    });

  const chat = () =>
    panel(c, {
      title: lt('Chat with personal details hidden'),
      why: lt('The public chat as plain text with contact details and ID numbers replaced.'),
      path: `${S}/b8/chat-redacted`,
      draw(r, box) {
        box.append(
          h('p', {}, lt('{a} message(s).', { a: r.result.messages })),
          copyable(r.result.text, `chat-${c.sid}.txt`),
          h(
            'p',
            { class: 'muted small' },
            lt('Fingerprint of the original: {a}', { a: String(r.result.sha256).slice(0, 16) }),
          ),
        );
      },
    });

  const qc = () =>
    panel(c, {
      title: lt('Caption mistakes'),
      why: lt('Lines that are too long, too fast to read or empty.'),
      path: `${S}/b4/caption-qc`,
      draw(r, box) {
        box.append(
          verdict(r.issues.length ? 'warn' : 'info', r.summary),
          rowsTable(r.issues, [
            { label: lt('Time'), get: x => clock(x.ts) || x.at },
            { label: lt('Problem'), get: x => x.problem || x.issue },
            { label: lt('Line'), get: x => x.text },
          ]),
        );
      },
    });

  const gaps = () =>
    panel(c, {
      title: lt('Parts of the class with no captions'),
      why: lt('Stretches where someone was speaking but no caption line was made.'),
      path: `${S}/b4/caption-gaps`,
      draw(r, box) {
        box.append(
          verdict(r.lines ? (r.coveragePct >= 90 ? 'ok' : 'warn') : 'info', r.summary),
          r.lines
            ? bar(lt('Time covered by captions'), r.coveragePct, {
                tone: r.coveragePct >= 90 ? 'ok' : 'warn',
              })
            : null,
          rowsTable(r.gaps, [
            { label: lt('From'), get: x => clock(x.from ?? x.start) },
            { label: lt('To'), get: x => clock(x.to ?? x.end) },
            { label: lt('Seconds'), get: x => x.seconds ?? x.sec, align: 'end' },
          ]),
        );
      },
    });

  const words = () => stack(transcript(), chat(), qc(), gaps());

  // ---- Recordings
  const recordingList = () => c.api.get(`${S}/recordings`).then(r => r.recordings || []);

  const alerts = () =>
    panel(c, {
      title: lt('Recordings that failed'),
      why: lt('When a recording stops or fails, staff are told. Confirm that you have seen it.'),
      path: `${S}/b12/recording-alerts`,
      every: 30,
      draw(r, box, reload) {
        box.append(
          rowsTable(
            r.alerts,
            [
              { label: lt('First seen'), get: a => dayTime(a.firstAt) },
              { label: lt('Reason'), get: a => TYPE(a.reason) },
              {
                label: lt('State'),
                get: a =>
                  a.ackAt
                    ? chip(lt('Seen'), 'covered', 'check')
                    : chip(lt('Needs attention'), 'problem', 'alert'),
              },
              {
                label: '',
                get: a =>
                  a.ackAt
                    ? ''
                    : actionButton(
                        lt('I have seen this'),
                        async () => {
                          await c.api.post(`${S}/b12/recording-alerts/${a.recordingId}/ack`, {});
                          toast(lt('Confirmed.'));
                          reload();
                        },
                        { small: true },
                      ),
              },
            ],
            { emptyText: lt('No recording has failed.') },
          ),
        );
      },
    });

  const forRecording = (build, { onlyReady = true } = {}) => {
    const body = h('div', { class: 'stack' });
    const top = h('div', { class: 'stack' });
    let inner = null;
    const mount = rec => {
      inner?.stop?.();
      clear(body);
      inner = build(rec);
      body.append(inner.el);
    };
    recordingList()
      .then(list => {
        const usable = onlyReady ? list.filter(x => x.state === 'complete') : list;
        if (!usable.length)
          return void top.append(
            verdict(
              'info',
              lt('There is no finished recording for this class.'),
              lt('Recordings appear here once a recording has finished.'),
            ),
          );
        const pick = selectField(
          lt('Recording'),
          usable.map(x => ({
            value: x.id,
            label: `${dayTime(x.startedAt)} (${STATE[x.state] || x.state}${x.durationMs ? ', ' + secs(x.durationMs / 1000) : ''})`,
          })),
          { value: usable[0].id, onchange: v => mount(usable.find(x => x.id === v)) },
        );
        top.append(pick.el);
        mount(usable[0]);
      })
      .catch(e => top.append(h('p', { class: 'error', role: 'alert' }, plain(e))));
    return { el: h('div', { class: 'stack' }, top, body), stop: () => inner?.stop?.() };
  };

  const recordingFacts = rec =>
    card(
      lt('This recording'),
      figures([
        { label: lt('State'), value: STATE[rec.state] || rec.state },
        { label: lt('Length'), value: rec.durationMs ? secs(rec.durationMs / 1000) : '—' },
        { label: lt('Size'), value: bytes(rec.bytes) },
        {
          label: lt('Parts missing'),
          value: rec.missing?.length || 0,
          tone: rec.missing?.length ? 'warn' : undefined,
        },
      ]),
      { headingLevel: 'h3' },
    );

  const heat = rec =>
    panel(c, {
      title: lt('Which minutes were watched'),
      why: lt(
        'How many students watched each minute of the replay. Tall bars are the parts people came back to.',
      ),
      path: `${S}/b7/recordings/${rec.id}/heat`,
      draw(r, box) {
        const slots = r.slots || r.rows || [];
        const top = Math.max(...slots.map(s => s.viewers), 1);
        box.append(
          slots.length ? null : h('p', { class: 'muted' }, lt('Nobody has watched yet.')),
          ...slots.map(s =>
            bar(lt('Minute {a}', { a: s.minute }), s.viewers, {
              max: top,
              text: lt('{a} viewer(s)', { a: s.viewers }),
            }),
          ),
        );
      },
    });

  const chapters = rec =>
    panel(c, {
      title: lt('Chapters'),
      why: lt('Jump points built from the agenda and from moments in the class such as polls and quizzes.'),
      path: `${S}/recordings/${rec.id}/chapters`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.chapters || [],
            [
              { label: lt('At'), get: x => clipTime(x.atSec ?? x.at ?? 0), align: 'end' },
              { label: lt('Chapter'), get: x => x.title || x.label },
            ],
            { emptyText: lt('No chapters.') },
          ),
        );
      },
    });

  const inspect = rec =>
    panel(c, {
      title: lt('Is the file sound?'),
      why: lt('Reads the start of the file to check that it is a valid recording and says what it contains.'),
      path: `${S}/b7/recordings/${rec.id}/inspect`,
      missing: lt('The file is not finished yet.'),
      draw(r, box) {
        box.append(
          figures(
            Object.entries(r)
              .filter(([, v]) => v != null && typeof v !== 'object')
              .slice(0, 6)
              .map(([k, v]) => ({
                label: TYPE(k),
                value: typeof v === 'boolean' ? (v ? lt('Yes') : lt('No')) : String(v),
              })),
          ),
        );
      },
    });

  const watched = () =>
    forRecording(rec => stack(recordingFacts(rec), heat(rec), chapters(rec), inspect(rec)));

  // ---- Clips
  const clips = () => {
    const body = h('div', { class: 'stack' });
    const list = panel(c, {
      title: lt('Clips already made'),
      why: lt('Short pieces cut from a recording, for example to share one explanation.'),
      path: `${S}/b7/clips`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.clips,
            [
              { label: lt('Title'), get: x => x.title },
              { label: lt('Length'), get: x => secs(x.seconds), align: 'end' },
              { label: lt('Size'), get: x => bytes(x.bytes), align: 'end' },
              { label: lt('Made'), get: x => dayTime(x.createdAt) },
              {
                label: '',
                get: x =>
                  downloadButton(
                    lt('Download'),
                    'GET',
                    `${S}/b7/clips/${x.id}/file`,
                    `${(x.title || 'clip').replace(/\W+/g, '-')}.webm`,
                    { small: true },
                  ),
              },
            ],
            { emptyText: lt('No clip has been cut yet.') },
          ),
        );
      },
    });
    const maker = forRecording(rec => {
      const title = textField(lt('Name of the clip'), { value: lt('Clip') });
      const ranges = textArea(lt('Parts to keep, one per line'), {
        rows: 3,
        hint: lt('Write start and end in seconds, like 120-185. Up to 10 parts.'),
        placeholder: '120-185',
      });
      return {
        el: card(
          lt('Cut a clip'),
          h(
            'div',
            { class: 'stack' },
            title.el,
            ranges.el,
            actionButton(
              lt('Cut the clip'),
              async () => {
                const parts = ranges
                  .value()
                  .split(/\n+/)
                  .map(x => x.trim())
                  .filter(Boolean);
                if (!parts.length)
                  return toast(lt('Write at least one part, like 120-185.'), { tone: 'error' });
                try {
                  await c.api.post(`${S}/b7/clips`, { rid: rec.id, ranges: parts, title: title.value() });
                  toast(lt('Clip made.'));
                  list.reload();
                } catch (e) {
                  toast(
                    e.status === 400
                      ? lt('Each part must look like 120-185, with the end after the start.')
                      : plain(e),
                    { tone: 'error' },
                  );
                }
              },
              { kind: 'primary' },
            ),
          ),
        ),
      };
    });
    return { el: h('div', { class: 'stack' }, maker.el, list.el), stop: () => (maker.stop(), list.stop()) };
  };

  // ---- Hide a sensitive part, publish captions
  const redact = () =>
    forRecording(rec => {
      const reason = textField(lt('Why is this part being hidden?'), {
        hint: lt('At least 5 characters. It is kept in the class log.'),
      });
      const how = selectField(
        lt('How to hide them'),
        [
          { value: 'blur', label: lt('Blur the picture') },
          { value: 'mute', label: lt('Silence the sound') },
          { value: 'cut', label: lt('Cut the part out') },
        ],
        { value: 'blur' },
      );
      const segs = textArea(lt('Parts to hide, one per line'), {
        rows: 3,
        hint: lt('Start and end in seconds, like 300-340.'),
        placeholder: '300-340',
      });
      return {
        el: card(
          lt('Hide a sensitive part of the recording'),
          h(
            'div',
            { class: 'stack' },
            verdict(
              'warn',
              lt('This makes a new edited copy with those parts hidden the way you choose.'),
              lt('The original is kept. Students see only the edited copy once it is ready.'),
            ),
            reason.el,
            how.el,
            segs.el,
            actionButton(
              lt('Make the edited copy'),
              async () => {
                const parts = segs
                  .value()
                  .split(/\n+/)
                  .map(x => /^\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*$/.exec(x))
                  .filter(Boolean)
                  .map(m => ({ mode: how.value(), fromSec: +m[1], toSec: +m[2] }));
                if (!parts.length || reason.value().length < 5)
                  return toast(lt('Give a reason and at least one part like 300-340.'), { tone: 'error' });
                const ok = await confirmDialog({
                  title: lt('Hide {a} part(s)?', { a: parts.length }),
                  text: lt('A new edited copy is made. This cannot be undone, but the original stays.'),
                  confirmLabel: lt('Hide them'),
                  danger: true,
                });
                if (!ok) return;
                try {
                  await c.api.post(`${S}/recordings/${rec.id}/b10/redact`, {
                    reason: reason.value(),
                    segments: parts,
                  });
                  toast(lt('The edited copy is being made.'));
                } catch (e) {
                  toast(plain(e), { tone: 'error' });
                }
              },
              { kind: 'danger' },
            ),
          ),
        ),
      };
    });

  const captionsPublish = () =>
    forRecording(rec => {
      const lang = selectField(
        lt('Language'),
        [
          { value: 'en', label: 'English' },
          { value: 'sw', label: 'Kiswahili' },
        ],
        { value: 'en' },
      );
      return {
        el: card(
          lt('Attach captions to the recording'),
          h(
            'div',
            { class: 'stack' },
            h(
              'p',
              { class: 'muted' },
              lt('Turns the live caption lines into a caption file that plays with the recording.'),
            ),
            lang.el,
            actionButton(
              lt('Attach captions'),
              async () => {
                try {
                  await c.api.post(`${S}/b3/captions/compile`, { recordingId: rec.id, lang: lang.value() });
                  toast(lt('Captions attached.'));
                } catch (e) {
                  toast(
                    e.status === 409
                      ? lt('There are no caption lines in that language for this class.')
                      : plain(e),
                    { tone: 'error' },
                  );
                }
              },
              { kind: 'primary' },
            ),
          ),
        ),
      };
    });

  const editing = () => stack(redact(), captionsPublish());

  const recordingsScreen = () => stack(alerts(), watched());

  // ---- Offline use and sign-offs
  const offline = () =>
    panel(c, {
      title: lt('Work done while offline'),
      why: lt(
        'Students’ phones keep answers when the connection drops and send them later. This shows how much was sent and how much was refused.',
      ),
      path: `${S}/b8/offline-usage`,
      draw(r, box) {
        const x = r.result;
        box.append(
          figures([
            { label: lt('Times sent later'), value: x.flushes },
            { label: lt('Students'), value: x.students },
            { label: lt('Items accepted'), value: x.replayed, tone: 'ok' },
            { label: lt('Items refused'), value: x.refused, tone: x.refused ? 'warn' : undefined },
            { label: lt('Longest time offline'), value: secs(x.longestOfflineSec) },
          ]),
        );
      },
    });

  const revoked = () =>
    panel(c, {
      title: lt('Access taken away during the class'),
      why: lt('Students whose access was removed while the class ran, and by whom.'),
      path: `${S}/b6/revocations`,
      draw(r, box) {
        box.append(
          rowsTable(
            r.rows,
            [
              { label: lt('Time'), get: x => clock(x.ts ?? x.at) },
              { label: lt('Student'), get: x => x.name },
              { label: lt('By'), get: x => x.by || x.actor },
              { label: lt('Reason'), get: x => x.reason },
            ],
            { emptyText: lt('Nobody’s access was removed.') },
          ),
        );
      },
    });

  const misc = () => stack(offline(), revoked());

  return group(
    [
      { id: 'evidence', label: lt('Evidence'), build: evidence },
      { id: 'words', label: lt('Transcript and chat'), build: words },
      { id: 'recordings', label: lt('Recordings'), build: recordingsScreen },
      { id: 'clips', label: lt('Clips'), build: clips },
      { id: 'editing', label: lt('Hide parts and captions'), build: editing },
      { id: 'misc', label: lt('Offline and access'), build: misc },
    ],
    { label: lt('Records'), prefix: 'desk-records' },
  );
}
