// B11-001/002/007 browser module: microphone, camera and speaker pickers that switch the live tracks without leaving the class. The choice rules live in /js/shared/devices.js and on the server.
import { h, clear, toast } from '/js/ui.js';
import { api } from '/js/api.js';
import {
  inventory,
  deviceChange,
  audioConstraints,
  negotiateAudio,
  auditApplied,
  videoConstraints,
} from '/js/shared/devices.js';
export default async function (c) {
  const el = h('div', { class: 'card', 'aria-label': 'Devices' }),
    note = h('p', { class: 'mut', role: 'status' });
  const sel = (id, label) => h('select', { id, 'aria-label': label });
  const mic = sel('b11-mic', 'Microphone'),
    cam = sel('b11-cam', 'Camera'),
    spk = sel('b11-spk', 'Speaker');
  let known = [],
    inv = null;
  const media = () => c.shared?.media;
  const fill = (s, list, cur) => {
    clear(s).append(...list.map(d => h('option', { value: d.id, selected: d.id === cur }, d.label)));
    if (!list.length) s.append(h('option', { value: '' }, 'None found'));
  };
  async function refresh() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      note.textContent = 'This browser cannot list devices.';
      return;
    }
    const list = await navigator.mediaDevices.enumerateDevices();
    const ch = deviceChange(
      known,
      inventory(list).microphone.concat(inventory(list).camera, inventory(list).speaker),
      mic.value || cam.value,
    );
    inv = inventory(list);
    known = [...inv.microphone, ...inv.camera, ...inv.speaker];
    const [m, k, s] = await Promise.all(
      ['microphone', 'camera', 'speaker'].map(async kind => {
        try {
          return (
            await api.post(`/api/v1/b11/devices/${kind}/resolve`, {
              devices: list.map(d => ({
                kind: d.kind,
                deviceId: d.deviceId,
                label: d.label,
                groupId: d.groupId,
              })),
              canSetSink: typeof HTMLMediaElement.prototype.setSinkId === 'function',
            })
          ).result;
        } catch {
          return {};
        }
      }),
    );
    fill(mic, inv.microphone, m.deviceId);
    fill(cam, inv.camera, k.deviceId);
    fill(spk, inv.speaker, s.deviceId);
    spk.disabled = s.reason === 'browser_uses_system_output';
    note.textContent =
      [m.notice, s.notice, inv.labelsHidden ? 'Allow camera and microphone access to see device names.' : '']
        .filter(Boolean)
        .join(' ') ||
      (ch.changed && ch.removed.length
        ? 'A device was unplugged. The page switched to the best remaining one.'
        : '');
  }
  async function useMic() {
    const M = media();
    const sup = navigator.mediaDevices.getSupportedConstraints?.() || {};
    const { constraints } = negotiateAudio(sup, audioConstraints({ deviceId: mic.value }));
    const st = await navigator.mediaDevices.getUserMedia({ audio: constraints });
    const tr = st.getAudioTracks()[0];
    await M?.replaceTrack('audio', tr);
    const bad = auditApplied(tr.getSettings?.() || {}, constraints).filter(x => x.ok === false);
    if (bad.length) toast('The browser did not apply: ' + bad.map(x => x.key).join(', '));
    await api.put('/api/v1/b11/devices/microphone', {
      id: mic.value,
      label: mic.selectedOptions[0]?.textContent || '',
    });
  }
  async function useCam() {
    const M = media();
    if (M?.isAudioOnly()) return;
    const st = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints({ deviceId: cam.value }),
    });
    await M?.replaceTrack('video', st.getVideoTracks()[0]);
    await api.put('/api/v1/b11/devices/camera', {
      id: cam.value,
      label: cam.selectedOptions[0]?.textContent || '',
    });
  }
  async function useSpk() {
    if (typeof HTMLMediaElement.prototype.setSinkId !== 'function') return;
    for (const v of document.querySelectorAll('video')) await v.setSinkId(spk.value).catch(() => {});
    await api.put('/api/v1/b11/devices/speaker', {
      id: spk.value,
      label: spk.selectedOptions[0]?.textContent || '',
    });
  }
  const guarded = fn => async () => {
    try {
      await fn();
    } catch (e) {
      toast('Could not switch: ' + (e.name || e.message), true);
    }
  };
  mic.addEventListener('change', guarded(useMic));
  cam.addEventListener('change', guarded(useCam));
  spk.addEventListener('change', guarded(useSpk));
  el.append(
    h('h4', {}, 'Devices'),
    h('label', {}, 'Microphone ', mic),
    h('label', {}, ' Camera ', cam),
    h('label', {}, ' Speaker ', spk),
    note,
  );
  const onchange = () => refresh().catch(() => {});
  return {
    el,
    async start() {
      await refresh().catch(() => {});
      navigator.mediaDevices?.addEventListener?.('devicechange', onchange);
    },
    stop() {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onchange);
    },
  };
}
