// Study player: a replay with a searchable transcript (from the class's captions), the trainer's chapter marks,
// the learner's own marks and notes beside the video, speed and resume, and keyboard control.
// Watching is reported through the same endpoints as the basic player, so attendance credit is unchanged.
import { h, mount, debounce, download } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { pageHead, card } from '../../ui/misc.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { button } from '../../ui/button.js';
import { segmented, textField } from '../../ui/field.js';
import { toast } from '../../ui/toast.js';
import { formDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';
import { backLink, safeStorage } from '../../learn/common.js';
import { fmtStamp } from '../../learn/lib/time.js';
import {
  cuesFromLines,
  searchCues,
  highlightParts,
  activeCue,
  groupCues,
  transcriptToText,
} from '../../learn/lib/transcript.js';

const RATES = [0.75, 1, 1.25, 1.5, 2];
const resumeKey = rid => `lc_resume_${rid}`;

export default async function watchView({ root, params, scope }) {
  const { sid, rid } = params;
  const S = `/api/v1/sessions/${sid}/recordings/${rid}`;
  const body = h('div', { class: 'stack' }, loading());
  root.append(body);
  const store = safeStorage();

  let link, marks, tr, note, session;
  try {
    [link, marks, tr, note] = await Promise.all([
      api.post(`${S}/link`),
      api.get(`${S}/marks`).catch(() => ({ marks: [] })),
      api
        .get(`/api/v1/learner/sessions/${sid}/transcript`)
        .catch(() => ({ lines: [], recordings: [], count: 0 })),
      api
        .get(`/api/v1/learner/notes/${sid}`)
        .catch(() => ({ marks: [], text: '', version: 0, tags: [], pinned: false })),
    ]);
    session = await api.get(`/api/v1/learner/sessions/${sid}/study`);
  } catch (e) {
    return mount(
      body,
      backLink('#/replays', lt('Replays')),
      errorBox(e, () => location.reload()),
    );
  }

  const offset = tr.recordings.find(r => r.id === rid)?.offsetSec || 0;
  const cues = cuesFromLines(tr.lines, { offsetSec: offset });
  let mine = note.marks.filter(m => !m.recId || m.recId === rid);
  let noteVersion = note.version;

  const video = h('video', {
    src: link.url,
    controls: true,
    preload: 'metadata',
    playsinline: true,
    'aria-label': lt('Class recording'),
    class: 'wp-video',
  });
  const status = h('div', { class: 'small muted', role: 'status', 'aria-live': 'polite' });
  const list = h('div', { class: 'wp-cues', tabindex: 0, 'aria-label': lt('Transcript') });
  const search = textField(lt('Search the transcript'), {
    type: 'search',
    placeholder: lt('A word the trainer said'),
  });
  const markBox = h('ul', { class: 'wp-marks' });
  let query = '';
  let follow = true;

  const seek = t => {
    video.currentTime = Math.max(0, t);
    video.play().catch(() => {});
  };

  function paintCues() {
    if (!cues.length) {
      return mount(
        list,
        empty({
          icon: 'caption',
          title: lt('No transcript for this class'),
          text: lt('A transcript exists when captions were switched on during the class.'),
        }),
      );
    }
    if (query.trim()) {
      const hits = searchCues(cues, query);
      return mount(
        list,
        hits.length
          ? hits.slice(0, 80).map(hit =>
              h(
                'button',
                { type: 'button', class: 'cue', onclick: () => seek(hit.start) },
                h('span', { class: 'cue-time' }, fmtStamp(hit.start)),
                h(
                  'span',
                  {},
                  highlightParts(hit.text, hit.ranges).map(p => (p.hit ? h('mark', {}, p.text) : p.text)),
                ),
              ),
            )
          : h('p', { class: 'muted' }, lt('No matches.')),
      );
    }
    mount(
      list,
      groupCues(cues).map(p =>
        h(
          'p',
          { class: 'cue-para', dataset: { from: p.start, to: p.end } },
          h('button', { type: 'button', class: 'cue-time', onclick: () => seek(p.start) }, p.label),
          ' ',
          p.text,
        ),
      ),
    );
  }

  function paintMarks() {
    const trainer = marks.marks.map(m => ({
      t: m.t ?? m.at ?? 0,
      text: m.label || m.text || lt('Mark'),
      who: 'trainer',
    }));
    const all = [...trainer, ...mine.map(m => ({ t: m.t, text: m.text, who: 'me' }))].sort(
      (a, b) => a.t - b.t,
    );
    mount(
      markBox,
      all.length
        ? all.map(m =>
            h(
              'li',
              {},
              h(
                'button',
                { type: 'button', class: ['wp-mark', m.who === 'me' && 'is-mine'], onclick: () => seek(m.t) },
                h('span', { class: 'cue-time' }, fmtStamp(m.t)),
                h('span', { class: 'grow' }, m.text),
                h('span', { class: 'chip chip-neutral' }, m.who === 'me' ? lt('Mine') : lt('Trainer')),
              ),
            ),
          )
        : h('li', { class: 'muted' }, lt('No marks yet. Press M while watching to add one.')),
    );
  }

  const saveMarks = debounce(async () => {
    try {
      const r = await api.put(`/api/v1/learner/notes/${sid}`, {
        text: note.text,
        version: noteVersion,
        marks: mine.map(m => ({ ...m, recId: rid })),
      });
      noteVersion = r.version;
      note.text = r.text;
    } catch (e) {
      status.textContent =
        e.status === 409
          ? lt('Your note changed on another device. Open it to choose a version.')
          : lt('Could not save the mark.');
    }
  }, 800);

  async function addMark() {
    const t = Math.floor(video.currentTime);
    video.pause();
    const v = await formDialog({
      title: lt('Mark {t}', { t: fmtStamp(t) }),
      text: lt('Say what happens at this moment so you can find it again.'),
      fields: [{ name: 'text', label: lt('What happens here'), required: true }],
      submitLabel: lt('Add mark'),
    });
    if (!v) return;
    mine = [...mine, { t, text: v.text.slice(0, 300), recId: rid }];
    paintMarks();
    saveMarks();
    toast(lt('Mark added at {t}', { t: fmtStamp(t) }), { tone: 'success' });
  }

  const onTime = () => {
    if (cues.length && !query.trim()) {
      const i = activeCue(cues, video.currentTime);
      const paras = [...list.querySelectorAll('.cue-para')];
      let cur = null;
      for (const p of paras) {
        const on = video.currentTime >= +p.dataset.from && video.currentTime < +p.dataset.to + 0.4;
        p.classList.toggle('is-now', on);
        if (on) cur = p;
      }
      if (follow && cur && i >= 0) cur.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    if (store && Math.floor(video.currentTime) % 5 === 0) {
      store.setItem(resumeKey(rid), String(Math.floor(video.currentTime)));
      try {
        const seen = JSON.parse(store.getItem('lc_replay_seen_v1') || '{}');
        seen[rid] = Date.now();
        store.setItem('lc_replay_seen_v1', JSON.stringify(seen));
      } catch {
        /* storage full: the position is still saved */
      }
    }
  };
  video.addEventListener('timeupdate', onTime);
  video.addEventListener('ended', () => {
    store?.setItem(resumeKey(rid), String(Math.floor(video.duration)));
  });
  video.addEventListener('loadedmetadata', () => {
    const at = +(store?.getItem(resumeKey(rid)) || 0);
    if (at > 10 && at < video.duration - 15) {
      video.currentTime = at;
      status.textContent = lt('Resumed from {t}', { t: fmtStamp(at) });
    }
  });

  const rate = segmented(
    RATES.map(r => ({ value: String(r), label: r + '×' })),
    {
      value: '1',
      label: lt('Speed'),
      onchange: v => {
        video.playbackRate = +v;
      },
    },
  );
  const onKey = e => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'j' || e.key === 'ArrowLeft') seek(video.currentTime - 10);
    else if (k === 'l' || e.key === 'ArrowRight') seek(video.currentTime + 10);
    else if (k === 'k' || e.key === ' ') {
      e.preventDefault();
      video.paused ? video.play() : video.pause();
    } else if (k === 'm') addMark();
    else if (k === 'f') video.requestFullscreen?.();
  };
  document.addEventListener('keydown', onKey);
  scope.add(() => {
    document.removeEventListener('keydown', onKey);
    saveMarks.cancel();
    video.pause();
  });

  search.input.addEventListener(
    'input',
    debounce(() => {
      query = search.input.value;
      paintCues();
    }, 200),
  );
  list.addEventListener(
    'wheel',
    () => {
      follow = false;
    },
    { passive: true },
  );

  mount(
    body,
    backLink('#/replays', lt('Replays')),
    pageHead({
      title: session.session.title,
      lede: lt('Recorded {when}', { when: fmtDateTime(session.session.plannedStart) }),
    }),
    link.expiresInSec && link.expiresInSec < 1200
      ? banner(
          'info',
          lt('This link is private to you'),
          lt('It stops working after {m} minutes. Reload the page if the video stops.', {
            m: Math.round(link.expiresInSec / 60),
          }),
        )
      : null,
    h(
      'div',
      { class: 'wp-layout' },
      h(
        'div',
        { class: 'stack' },
        video,
        h(
          'div',
          { class: 'row wrap between' },
          rate.el,
          h(
            'div',
            { class: 'row' },
            button('', {
              kind: 'icon',
              icon: 'rewind',
              ariaLabel: lt('Back 10 seconds'),
              onclick: () => seek(video.currentTime - 10),
            }),
            button(lt('Add mark'), { icon: 'bookmark', small: true, onclick: addMark }),
            button('', {
              kind: 'icon',
              icon: 'forward',
              ariaLabel: lt('Forward 10 seconds'),
              onclick: () => seek(video.currentTime + 10),
            }),
          ),
        ),
        status,
        h(
          'p',
          { class: 'hint' },
          lt('Keys: J and L jump 10 seconds, K plays or pauses, M adds a mark, F full screen.'),
        ),
      ),
      h(
        'div',
        { class: 'stack' },
        card(lt('Transcript'), h('div', { class: 'stack-sm' }, cues.length ? search.el : null, list), {
          actions: cues.length
            ? button(lt('Download'), {
                kind: 'tertiary',
                small: true,
                icon: 'download',
                onclick: () => download('transcript.txt', transcriptToText(cues), 'text/plain'),
              })
            : null,
        }),
        card(lt('Marks'), markBox, { actions: h('a', { href: `#/notes/${sid}` }, lt('Open my note')) }),
      ),
    ),
  );
  paintCues();
  paintMarks();
}
