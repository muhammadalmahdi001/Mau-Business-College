// Device test: pick camera, microphone and speaker, see yourself, watch the microphone level, hear a tone,
// and get a plain verdict (using the same rules the server uses, from shared/devices.js).
import { h, mount, scope as makeScope } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { button } from '../ui/button.js';
import { selectField, checkField } from '../ui/field.js';
import { meter } from '../ui/progress.js';
import { chip } from '../ui/chip.js';
import { banner } from '../ui/banner.js';
import {
  inventory,
  pickDevice,
  audioConstraints,
  videoConstraints,
  levelStats,
  micVerdict,
  lumaStats,
  cameraVerdict,
  prejoinVerdict,
  renderTone,
  permissionAdvice,
  classifyBrowser,
  mediaSupport,
  listenOnlyDecision,
} from '../shared/devices.js';

import { lt } from '../learn/i18n.js';
const SAVE_KEY = 'lc_devices_v2';
const loadSaved = () => {
  try {
    return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
  } catch {
    return {};
  }
};
const saveChoice = o => {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...loadSaved(), ...o }));
  } catch {
    /* ignore */
  }
};

export function runDeviceTest({ scope: parentScope, allowAudioOnly = true, onChange } = {}) {
  const life = makeScope();
  parentScope?.add(() => life.dispose());
  const saved = loadSaved();
  let stream = null,
    ac = null,
    raf = 0,
    inv = { microphone: [], camera: [], speaker: [] };
  const readings = [];
  let lastLuma = null;
  let heard = null;
  let netTier = null;
  const out = {
    micId: saved.micId?.id,
    camId: saved.camId?.id,
    spkId: saved.spkId?.id,
    audioOnly: false,
    verdict: null,
    perms: { microphone: 'prompt', camera: 'prompt' },
  };

  const video = h('video', {
    autoplay: true,
    muted: true,
    playsinline: true,
    'aria-label': lt('Your camera preview'),
  });
  const placeholder = h(
    'div',
    { style: { textAlign: 'center', padding: '16px' } },
    icon('video', { size: 32 }),
    h('p', {}, lt('Press “Test camera and microphone” to see yourself.')),
  );
  const preview = h('div', { class: 'preview' }, placeholder);
  const lvl = meter(0);
  const verdictBox = h('div', { 'aria-live': 'polite' });
  const cam = selectField(lt('Camera'), [{ value: '', label: lt('Not tested yet') }], {});
  const mic = selectField(lt('Microphone'), [{ value: '', label: lt('Not tested yet') }], {});
  const spk = selectField(lt('Speaker'), [{ value: '', label: lt('System default') }], {});
  const audioOnly = checkField(lt('Join with audio only'), {
    hint: lt('Saves data on a weak connection. Others will not see you.'),
    onchange: v => {
      out.audioOnly = v;
      onChange?.(out);
    },
  });
  const browser = classifyBrowser(navigator.userAgent);

  function fill(sel, list, savedId) {
    const pick = pickDevice(list, { id: savedId }).device;
    sel.input.replaceChildren(
      ...(list.length ? list : [{ id: '', label: lt('None found') }]).map(d =>
        h('option', { value: d.id, selected: pick && d.id === pick.id }, d.label),
      ),
    );
    return pick?.id || '';
  }
  async function refreshDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    inv = inventory(await navigator.mediaDevices.enumerateDevices());
    out.micId = fill(mic, inv.microphone, out.micId);
    out.camId = fill(cam, inv.camera, out.camId);
    out.spkId = fill(spk, inv.speaker, out.spkId);
  }

  function stopStream() {
    cancelAnimationFrame(raf);
    ac?.close().catch(() => {});
    ac = null;
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
  }

  async function test() {
    stopStream();
    readings.length = 0;
    lastLuma = null;
    if (!navigator.mediaDevices?.getUserMedia) {
      mount(
        verdictBox,
        banner(
          'problem',
          lt('This browser cannot reach your camera or microphone'),
          mediaSupport({ secure: window.isSecureContext }).message,
        ),
      );
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints({ deviceId: mic.value() || undefined }),
        video: out.audioOnly ? false : videoConstraints({ deviceId: cam.value() || undefined, tier: 'med' }),
      });
      out.perms = { microphone: 'granted', camera: out.audioOnly ? out.perms.camera : 'granted' };
    } catch (e) {
      const denied = e.name === 'NotAllowedError';
      out.perms = { microphone: denied ? 'denied' : 'prompt', camera: denied ? 'denied' : 'prompt' };
      const adv = permissionAdvice(denied ? 'denied' : 'prompt', 'microphone', browser);
      mount(
        verdictBox,
        banner(
          denied ? 'problem' : 'waiting',
          e.name === 'NotFoundError' ? lt('No camera or microphone was found') : adv.title,
          h(
            'ul',
            {},
            (e.name === 'NotFoundError'
              ? [
                  'Plug in a microphone or headset, then test again.',
                  'You can still join to watch and listen.',
                ]
              : adv.steps
            ).map(s => h('li', {}, s)),
          ),
        ),
      );
      out.verdict = prejoinVerdict({
        support: mediaSupport({
          secure: window.isSecureContext,
          getUserMedia: true,
          RTCPeerConnection: !!window.RTCPeerConnection,
        }),
      });
      onChange?.(out);
      return;
    }
    await refreshDevices();
    mount(preview, video);
    video.srcObject = stream;
    // microphone level
    ac = new AudioContext();
    const an = ac.createAnalyser();
    an.fftSize = 1024;
    ac.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    let frame = 0;
    const loop = () => {
      an.getFloatTimeDomainData(buf);
      const st = levelStats(buf);
      lvl.set(Math.min(1, st.rms * 6));
      if (frame % 6 === 0) readings.push(st);
      if (readings.length > 40) readings.shift();
      if (frame % 45 === 0 && stream.getVideoTracks().length && video.videoWidth) {
        const c = document.createElement('canvas');
        c.width = 16;
        c.height = 9;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(video, 0, 0, 16, 9);
        const d = g.getImageData(0, 0, 16, 9).data,
          grid = [];
        for (let i = 0; i < d.length; i += 4)
          grid.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
        const ls = lumaStats(grid);
        out.camera = cameraVerdict(ls, lastLuma);
        lastLuma = ls;
      }
      if (frame % 20 === 0) verdict();
      frame++;
      raf = requestAnimationFrame(loop);
    };
    loop();
    saveChoice({
      micId: inv.microphone.find(d => d.id === out.micId),
      camId: inv.camera.find(d => d.id === out.camId),
      spkId: inv.speaker.find(d => d.id === out.spkId),
    });
    onChange?.(out);
  }

  function verdict() {
    out.mic = readings.length > 8 ? micVerdict(readings) : null;
    const v = prejoinVerdict({
      support: mediaSupport({
        secure: window.isSecureContext,
        getUserMedia: true,
        RTCPeerConnection: !!window.RTCPeerConnection,
        getDisplayMedia: !!navigator.mediaDevices?.getDisplayMedia,
        MediaRecorder: !!window.MediaRecorder,
        setSinkId: !!HTMLMediaElement.prototype.setSinkId,
      }),
      mic: out.mic,
      camera: out.camera,
      speaker: heard === null ? undefined : { heard },
      network: netTier ? { tier: netTier } : undefined,
    });
    out.verdict = v;
    mount(
      verdictBox,
      h(
        'ul',
        { class: 'check-list' },
        h(
          'li',
          {},
          icon(out.mic ? (out.mic.ok ? 'check-circle' : 'alert') : 'clock', { size: 20 }),
          h('span', {}, out.mic ? out.mic.message : lt('Say a few words to test your microphone.')),
        ),
        stream?.getVideoTracks().length
          ? h(
              'li',
              {},
              icon(out.camera ? (out.camera.ok ? 'check-circle' : 'alert') : 'clock', { size: 20 }),
              h('span', {}, out.camera ? out.camera.message : lt('Checking your camera…')),
            )
          : null,
        heard !== null
          ? h(
              'li',
              {},
              icon(heard ? 'check-circle' : 'alert', { size: 20 }),
              h(
                'span',
                {},
                heard
                  ? lt('You heard the test sound.')
                  : lt('You did not hear the test sound. Check the volume and output device.'),
              ),
            )
          : null,
        netTier
          ? h(
              'li',
              {},
              icon(netTier === 'good' || netTier === 'fair' ? 'check-circle' : 'alert', { size: 20 }),
              h('span', {}, lt('Connection to the class server: {a}.', { a: netTier })),
            )
          : null,
      ),
      v.recommendAudioOnly
        ? banner(
            'waiting',
            lt('Audio only is recommended'),
            lt('Your connection or camera looks weak. You can still speak and hear everyone.'),
          )
        : null,
    );
    onChange?.(out);
  }

  async function playTone() {
    const ctx = new AudioContext();
    const samples = renderTone({ hz: 523, ms: 900, gain: 0.2 }, ctx.sampleRate);
    const b = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    b.copyToChannel(samples, 0);
    const src = ctx.createBufferSource();
    src.buffer = b;
    if (spk.value() && ctx.setSinkId) await ctx.setSinkId(spk.value()).catch(() => {});
    src.connect(ctx.destination);
    src.start();
    src.onended = () => {
      ctx.close();
      mount(
        askHeard,
        h('span', {}, lt('Did you hear it? ')),
        button(lt('Yes, I heard it'), {
          small: true,
          onclick: () => {
            heard = true;
            verdict();
            mount(askHeard);
          },
        }),
        button(lt('No'), {
          small: true,
          onclick: () => {
            heard = false;
            verdict();
            mount(askHeard);
          },
        }),
      );
    };
  }
  const askHeard = h('div', { class: 'row', 'aria-live': 'polite' });

  async function pingNetwork() {
    const rtts = [];
    for (let i = 0; i < 4; i++) {
      const t = performance.now();
      try {
        await fetch('/api/v1/healthz', { cache: 'no-store' });
        rtts.push(performance.now() - t);
      } catch {
        rtts.push(9999);
      }
    }
    const med = rtts.sort((a, b) => a - b)[2];
    netTier = med < 150 ? 'good' : med < 400 ? 'fair' : 'poor';
    verdict();
  }

  mic.input.addEventListener('change', () => {
    out.micId = mic.value();
    if (stream) test();
  });
  cam.input.addEventListener('change', () => {
    out.camId = cam.value();
    if (stream) test();
  });
  spk.input.addEventListener('change', () => {
    out.spkId = spk.value();
  });
  if (navigator.mediaDevices?.addEventListener) {
    const f = () => refreshDevices().catch(() => {});
    navigator.mediaDevices.addEventListener('devicechange', f);
    life.add(() => navigator.mediaDevices.removeEventListener('devicechange', f));
  }
  life.add(stopStream);
  refreshDevices().catch(() => {});

  const el = h(
    'div',
    { class: 'prejoin' },
    h(
      'div',
      { class: 'stack' },
      preview,
      h('div', { class: 'field' }, h('div', { class: 'label' }, lt('Microphone level')), lvl),
    ),
    h(
      'div',
      {},
      cam.el,
      mic.el,
      spk.el,
      allowAudioOnly ? audioOnly.el : null,
      h(
        'div',
        { class: 'row' },
        button(lt('Test camera and microphone'), { kind: 'primary', icon: 'video', onclick: test }),
        button(lt('Play a test sound'), { icon: 'play', onclick: playTone }),
        button(lt('Check my connection'), { icon: 'wifi', onclick: pingNetwork }),
      ),
      askHeard,
      h('div', { style: { height: '12px' } }),
      verdictBox,
    ),
  );
  return {
    el,
    state: () => out,
    stream: () => stream,
    stop: () => {
      life.dispose();
    },
    release: stopStream,
  };
}
