// B11-025/026/027 browser module: wraps screen sharing with the surface policy, reports the prompt outcome, and sends the heartbeat that keeps the “sharing” banner honest.
import { h, toast } from '/js/ui.js';
import { api } from '/js/api.js';
export default async function (c) {
  const S = `/api/v1/sessions/${c.sid}`;
  let beat = null,
    pol = null;
  const orig = navigator.mediaDevices?.getDisplayMedia?.bind(navigator.mediaDevices);
  if (!orig) {
    await api.post(S + '/b11/share/outcome', { outcome: 'no_support' }).catch(() => {});
    return { el: h('span') };
  }
  const stopBeat = () => {
    clearInterval(beat);
    beat = null;
  };
  navigator.mediaDevices.getDisplayMedia = async opts => {
    try {
      pol = pol || (await api.get(S + '/b11/share/policy')).result;
    } catch {}
    let ds;
    try {
      ds = await orig({ ...(pol?.options || {}), ...(opts || {}) });
    } catch (e) {
      await api
        .post(S + '/b11/share/outcome', {
          outcome:
            e.name === 'NotAllowedError' ? 'cancelled' : e.name === 'NotFoundError' ? 'denied' : 'error',
          error: e.name,
        })
        .catch(() => {});
      throw e;
    }
    const tr = ds.getVideoTracks()[0];
    const surface = tr?.getSettings?.().displaySurface || 'unknown';
    const chk = (await api.post(S + '/b11/share/surface', { displaySurface: surface })).result;
    if (!chk.allowed) {
      ds.getTracks().forEach(t => t.stop());
      toast(chk.message, true);
      await api
        .post(S + '/b11/share/outcome', { outcome: 'denied', error: 'surface_not_allowed' })
        .catch(() => {});
      throw Object.assign(new Error('surface_not_allowed'), { name: 'NotAllowedError' });
    }
    await api.post(S + '/b11/share/outcome', { outcome: 'granted' }).catch(() => {});
    stopBeat();
    const ping = () => api.post(S + '/b11/share/heartbeat', {}).catch(() => {});
    ping();
    beat = setInterval(ping, 5000);
    tr?.addEventListener('ended', stopBeat);
    return ds;
  };
  return {
    el: h('span'),
    stop() {
      stopBeat();
      navigator.mediaDevices.getDisplayMedia = orig;
    },
  };
}
