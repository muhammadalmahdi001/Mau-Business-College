// Replay player used by the Replays page and by the Recording tab in the room.
// Wires: link, marks (chapters, bookmarks, notes), transcript with search and corrections, caption track,
// watch-time reporting in media seconds, playback speed, download (staff only).
import { h, mount, clear, scope, debounce } from '../core/dom.js';
import { api, qstr } from '../core/api.js';
import { fmtDuration } from '../core/format.js';
import { icon } from '../core/icons.js';
import { button, actionButton } from '../ui/button.js';
import { textField } from '../ui/field.js';
import { formDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { selectField } from '../ui/field.js';
import { PLAYBACK_RATES, mediaSeconds } from '../shared/room.js';
import { chip } from '../ui/chip.js';

import { lt } from '../learn/i18n.js';
export async function replayPlayer({ sid, rec, staff }) {
  const S = `/api/v1/sessions/${sid}/recordings/${rec.id}`;
  const life = scope();
  const link = await api.post(`${S}/link`);
  const video = h('video', {
    src: link.url,
    controls: true,
    preload: 'metadata',
    'data-recording-id': rec.id,
    'aria-label': lt('Class recording'),
  });
  const events = [];
  const log = type => events.push({ t: Date.now(), pos: video.currentTime, rate: video.playbackRate, type });
  for (const ev of ['play', 'pause', 'seeked', 'ended'])
    video.addEventListener(ev, () => log(ev === 'seeked' ? 'seek' : ev === 'ended' ? 'end' : ev));
  life.interval(() => {
    if (!video.paused) log('tick');
  }, 5000);
  // Watched ranges are in media seconds, so playing at 2x does not double the credit.
  let rangeStart = null,
    sentFrom = 0;
  const ranges = [];
  const closeRange = () => {
    if (rangeStart !== null && video.currentTime > rangeStart + 0.5)
      ranges.push([Math.floor(rangeStart), Math.ceil(video.currentTime)]);
    rangeStart = null;
  };
  video.addEventListener('play', () => {
    rangeStart = video.currentTime;
  });
  video.addEventListener('pause', closeRange);
  video.addEventListener('seeking', closeRange);
  video.addEventListener('seeked', () => {
    if (!video.paused) rangeStart = video.currentTime;
  });
  video.addEventListener('ended', closeRange);
  async function report() {
    if (rangeStart !== null) {
      const pos = video.currentTime;
      closeRange();
      rangeStart = pos;
    }
    if (ranges.length) {
      const send = ranges.splice(0, 200);
      await api.post(`${S}/b7/watched`, { ranges: send }).catch(() => ranges.unshift(...send));
    }
    if (events.length - sentFrom > 0) {
      const send = events.slice(sentFrom, sentFrom + 200);
      sentFrom += send.length;
      await api.post(`${S}/b11/progress`, { events: send }).catch(() => {
        sentFrom -= send.length;
      });
    }
  }
  life.interval(report, 20000);
  video.addEventListener('pause', report);

  // Resume where the person stopped.
  api
    .get(`${S}/b11/progress`)
    .then(p => {
      const pos = p.result?.resumeAt;
      if (pos > 5)
        video.addEventListener(
          'loadedmetadata',
          () => {
            video.currentTime = pos;
          },
          { once: true },
        );
    })
    .catch(() => {});

  const speed = selectField(
    lt('Speed'),
    PLAYBACK_RATES.map(r => ({ value: r, label: r + '×' })),
    {
      value: 1,
      onchange: v => {
        video.playbackRate = Number(v);
      },
    },
  );
  speed.el.style.margin = '0';
  const marksBox = h('div');
  async function loadMarks() {
    const r = await api.get(`${S}/marks`).catch(() => ({ marks: [] }));
    mount(
      marksBox,
      r.marks.length
        ? h(
            'ul',
            { class: 'rows' },
            r.marks.map(k =>
              h(
                'li',
                {},
                button(fmtDuration(k.t * 1000), {
                  kind: 'tertiary',
                  small: true,
                  onclick: () => {
                    video.currentTime = k.t;
                    video.play();
                  },
                }),
                h('div', { class: 'grow' }, h('span', { class: 'sub' }, k.kind + ' · '), k.text),
              ),
            ),
          )
        : h('p', { class: 'muted' }, lt('No chapters or bookmarks yet.')),
    );
  }
  const addMark = kind => async () => {
    const v = await formDialog({
      title:
        kind === 'bookmark'
          ? lt('Bookmark this moment')
          : kind === 'chapter'
            ? lt('Add a chapter')
            : lt('Add a note'),
      fields: [{ name: 'text', label: lt('Text'), required: true }],
      submitLabel: 'Save',
    });
    if (!v) return;
    await api.post(`${S}/marks`, { kind, t: Math.round(video.currentTime), text: v.text });
    toast(lt('Saved.'), { tone: 'success' });
    loadMarks();
  };

  // Transcript
  const q = textField(lt('Search the transcript'), { placeholder: lt('A word or phrase') });
  q.el.style.margin = '0';
  const cues = h('div', { class: 'cue-list', role: 'log', 'aria-label': lt('Transcript') });
  async function loadCues() {
    try {
      const t = await api.get(`${S}/transcript${qstr({ q: q.value() })}`);
      if (!t.available) {
        mount(
          cues,
          h(
            'p',
            { class: 'muted', style: { padding: '8px' } },
            lt('There are no captions for this recording yet.'),
          ),
        );
        return;
      }
      mount(
        cues,
        t.cues.map(k =>
          h(
            'div',
            { class: 'cue' },
            h(
              'button',
              {
                type: 'button',
                onclick: () => {
                  video.currentTime = k.start;
                  video.play();
                },
              },
              fmtDuration(k.start * 1000),
            ),
            h('span', {}, k.text),
            staff
              ? h(
                  'button',
                  {
                    type: 'button',
                    title: lt('Correct this line'),
                    'aria-label': lt('Correct this caption line'),
                    onclick: async () => {
                      const v = await formDialog({
                        title: lt('Correct this caption'),
                        fields: [{ name: 'text', label: lt('Caption'), value: k.text, required: true }],
                      });
                      if (v) {
                        await api.patch(`${S}/captions/cues/${k.i}`, { text: v.text });
                        loadCues();
                      }
                    },
                  },
                  icon('pencil', { size: 16 }),
                )
              : null,
          ),
        ),
      );
      if (!q.value() && !video.querySelector('track')) {
        const blob = await api.blob(`${S}/captions`);
        video.append(
          h('track', {
            kind: 'captions',
            srclang: 'en',
            label: lt('English'),
            src: URL.createObjectURL(blob),
            default: true,
          }),
        );
      }
    } catch {
      mount(
        cues,
        h('p', { class: 'muted', style: { padding: '8px' } }, lt('The transcript could not be loaded.')),
      );
    }
  }
  q.input.addEventListener('input', debounce(loadCues, 300));

  const staffBar = staff
    ? h(
        'div',
        { class: 'row' },
        button(lt('Upload captions (.vtt)'), {
          icon: 'upload',
          onclick: () => {
            const i = h('input', { type: 'file', accept: '.vtt' });
            i.onchange = async () => {
              try {
                await api.upload(`${S}/captions`, i.files[0], { 'x-lang': 'en' }, 'PUT');
                toast(lt('Captions uploaded.'), { tone: 'success' });
                loadCues();
              } catch (e) {
                toast(e.plain, { tone: 'error' });
              }
            };
            i.click();
          },
        }),
        actionButton(
          'Mark captions as checked',
          async () => {
            await api.post(`${S}/captions/review`);
            toast(lt('Marked as checked.'), { tone: 'success' });
          },
          { icon: 'check' },
        ),
        actionButton(
          'Make captions automatically',
          async () => {
            await api.post(`${S}/b10/captions/generate`);
            toast(lt('Captions are being made.'), { tone: 'success' });
            loadCues();
          },
          { icon: 'caption' },
        ),
        actionButton(
          'Check recording is unchanged',
          async () => {
            const v = await api.post(`${S}/verify`);
            toast(
              v.ok
                ? lt('The recording matches its fingerprint.')
                : lt('The recording does not match. Tell an administrator.'),
              { tone: v.ok ? 'success' : 'error' },
            );
          },
          { icon: 'shield' },
        ),
        rec.downloadable !== false
          ? h(
              'a',
              { class: 'btn btn-secondary', href: link.url + (link.url.includes('?') ? '&' : '?') + 'dl=1' },
              icon('download'),
              lt('Download'),
            )
          : null,
      )
    : null;

  const el = h(
    'div',
    { class: 'stack player' },
    video,
    h(
      'div',
      { class: 'row' },
      speed.el,
      button(lt('Bookmark here'), { icon: 'star', onclick: addMark('bookmark') }),
      staff ? button(lt('Add chapter'), { icon: 'flag', onclick: addMark('chapter') }) : null,
      staff ? button(lt('Add note'), { icon: 'pencil', onclick: addMark('annotation') }) : null,
    ),
    staffBar,
    h(
      'div',
      { class: 'split' },
      h('div', {}, h('h3', { style: { marginBottom: '8px' } }, lt('Chapters and bookmarks')), marksBox),
      h('div', {}, h('h3', { style: { marginBottom: '8px' } }, lt('Transcript')), q.el, cues),
    ),
  );
  loadMarks();
  loadCues();
  return {
    el,
    stop() {
      report();
      life.dispose();
      video.pause();
      video.removeAttribute('src');
      video.load();
    },
  };
}
