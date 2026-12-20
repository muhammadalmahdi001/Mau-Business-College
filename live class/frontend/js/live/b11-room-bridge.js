// B11-008/009/010/011/012/013/014/022/023 browser module: connects the room's mute and camera buttons, the speaker election, the layouts, pin and the server-built panels to the media bridge (c.shared.media).
import { h, clear, toast, announce } from '/js/ui.js';
import { api } from '/js/api.js';
export default async function (c) {
  const S = `/api/v1/sessions/${c.sid}`,
    M = () => c.shared?.media,
    el = h('div', { class: 'card', 'aria-label': 'Room tools' }),
    panel = h('div');
  let timers = [],
    ac = null;
  // --- self mute / camera: ask the server first, then act on the track
  const wrap = (fn, m) => {
    const orig = M()?.[fn];
    if (!orig || orig.__b11) return;
    const f = async on => {
      const path = fn === 'setMic' ? '/b11/self-mute' : '/b11/camera';
      const body = fn === 'setMic' ? { muted: !on } : { on };
      try {
        await api.post(S + path, body);
        orig(on);
      } catch (e) {
        toast(e.data?.message || e.data?.reason || e.message, true);
      }
    };
    f.__b11 = true;
    M()[fn] = f;
  };
  // --- speaker levels: only a number leaves the browser
  function levels() {
    const m = M();
    const st = m?.local();
    if (!st?.getAudioTracks().length) return;
    ac = new AudioContext();
    const an = ac.createAnalyser();
    an.fftSize = 1024;
    ac.createMediaStreamSource(st).connect(an);
    const buf = new Float32Array(an.fftSize);
    timers.push(
      setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let s = 0;
        for (const v of buf) s += v * v;
        const rms = Math.sqrt(s / buf.length);
        api.post(S + '/b11/speaker/level', { level: m.micOn() ? Math.min(1, rms * 5) : 0 }).catch(() => {});
      }, 300),
    );
  }
  c.on('speaker.current', d => M()?.setActive(d.userId));
  c.on('layout.pin', async () => applyLayout());
  async function applyLayout() {
    const m = M();
    if (!m) return;
    const mode = m.getLayout().mode;
    try {
      const pin = (await api.get(S + '/b11/pin')).result;
      const r = (await api.get(`${S}/b11/layout/${mode}?w=${innerWidth}&h=${innerHeight}`)).result;
      m.setLayout(mode, pin.pinned);
    } catch {}
  }
  // --- pin on double click of a tile
  document.addEventListener('dblclick', async ev => {
    const tile = ev.target.closest?.('.tile');
    if (!tile) return;
    const uid = M()
      ?.tileIds()
      .find(u => M().tile(u) === tile);
    if (!uid) return;
    const cur = (await api.get(S + '/b11/pin').catch(() => null))?.result?.pinned;
    try {
      await api.put(S + '/b11/pin', { userId: cur === uid ? null : uid });
      announce(cur === uid ? 'Unpinned' : 'Pinned');
      applyLayout();
    } catch (e) {
      toast(e.message, true);
    }
  });
  // --- server-built panels
  async function drawPanel() {
    try {
      const staff = c.isStaff;
      const r = (await api.get(S + (staff ? '/b11/controls' : '/b11/student-panel'))).result;
      clear(panel);
      if (staff)
        for (const g of r.groups)
          panel.append(
            h(
              'fieldset',
              {},
              h('legend', {}, g.title),
              g.controls.map(x =>
                h(
                  'button',
                  {
                    disabled: !x.enabled,
                    title: x.reason || '',
                    onclick: async () => {
                      if (x.confirm && !confirm(x.confirm)) return;
                      try {
                        if (x.method === 'GET') await api.get(x.path);
                        else await api.post(x.path, {});
                        drawPanel();
                      } catch (e) {
                        toast(e.message, true);
                      }
                    },
                  },
                  x.label,
                ),
              ),
            ),
          );
      else {
        panel.append(
          h(
            'ul',
            {},
            Object.values(r.locks).map(t => h('li', {}, t)),
            r.waiting.polls.map(p => h('li', {}, 'Open poll: ' + p.title)),
            r.waiting.quizzes.map(q => h('li', {}, 'Open quiz: ' + q.title)),
            r.recording ? h('li', {}, 'This class is being recorded') : null,
          ),
        );
      }
    } catch {}
  }
  for (const ev of [
    'session.state',
    'media.policy',
    'media.permissions',
    'media.forceMute',
    'screenshare.state',
    'poll.opened',
    'poll.closed',
    'recording.state',
  ])
    c.on(ev, () => drawPanel());
  el.append(panel);
  return {
    el,
    async start() {
      wrap('setMic');
      wrap('setCam');
      levels();
      await applyLayout();
      await drawPanel();
      timers.push(setInterval(drawPanel, 20000));
      addEventListener('resize', applyLayout);
    },
    stop() {
      timers.forEach(clearInterval);
      ac?.close();
      removeEventListener('resize', applyLayout);
    },
  };
}
