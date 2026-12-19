// B11-028/029/030/031 browser module: replay speed, watch accounting, caption track and resume position for the replay player.
import { h } from '/js/ui.js';
import { api } from '/js/api.js';
import { nextRate } from '/js/shared/room.js';
export default async function (c) {
  const el = h('div', { class: 'card' });
  let timers = [],
    vid = null,
    buf = [],
    sid = c?.sid,
    rid = null;
  const flush = async () => {
    if (!buf.length || !rid) return;
    const events = buf.splice(0, 200);
    await api
      .post(`/api/v1/sessions/${sid}/recordings/${rid}/b11/progress`, { events })
      .catch(() => buf.unshift(...events));
  };
  const log = type => vid && buf.push({ t: Date.now(), pos: vid.currentTime, rate: vid.playbackRate, type });
  function attach(video, recordingId, sessionId) {
    vid = video;
    rid = recordingId;
    sid = sessionId || sid;
    vid.preservesPitch = true;
    api
      .get('/api/v1/b11/replay/speed')
      .then(r => {
        vid.playbackRate = r.result.rate;
      })
      .catch(() => {});
    api
      .get(`/api/v1/sessions/${sid}/recordings/${rid}/b11/progress`)
      .then(r => {
        if (r.result.resumeAt > 5) vid.currentTime = r.result.resumeAt;
      })
      .catch(() => {});
    for (const ev of ['play', 'pause', 'seeking', 'ended'])
      vid.addEventListener(ev, () => log(ev === 'seeking' ? 'seek' : ev === 'ended' ? 'end' : ev));
    vid.addEventListener('ratechange', () => {
      log('tick');
      api.put('/api/v1/b11/replay/speed', { rate: vid.playbackRate }).catch(() => {});
    });
    timers.push(
      setInterval(() => {
        if (!vid.paused) log('tick');
        flush();
      }, 10000),
    );
    addEventListener('pagehide', flush);
    api
      .get(`/api/v1/sessions/${sid}/recordings/${rid}/b11/caption-languages`)
      .then(r => {
        for (const l of r.result.languages) {
          const t = document.createElement('track');
          t.kind = 'captions';
          t.srclang = l.lang;
          t.label = l.lang;
          t.src = `/api/v1/sessions/${sid}/recordings/${rid}/captions?lang=${l.lang}`;
          vid.append(t);
        }
      })
      .catch(() => {});
    el.append(
      h(
        'button',
        {
          'aria-label': 'Slower',
          onclick: () => {
            vid.playbackRate = nextRate(vid.playbackRate, -1);
          },
        },
        '−',
      ),
      h('span', { 'aria-live': 'polite' }, ' speed '),
      h(
        'button',
        {
          'aria-label': 'Faster',
          onclick: () => {
            vid.playbackRate = nextRate(vid.playbackRate, 1);
          },
        },
        '+',
      ),
    );
  }
  window.__lcB11 = Object.assign(window.__lcB11 || {}, { replay: { attach } });
  return {
    el,
    stop() {
      timers.forEach(clearInterval);
      flush();
    },
  };
}
