// B7-090 client: while a replay <video data-recording-id> plays, report the watched ranges (seconds) every 15 s and when it pauses or ends.
export default async function (c) {
  const state = new WeakMap();
  const send = async v => {
    const s = state.get(v);
    if (!s || !s.pending.length) return;
    const ranges = s.pending.splice(0);
    const rid = v.dataset.recordingId,
      sid = v.dataset.sessionId || c.sid;
    if (!rid || !sid) return;
    c.api.post(`/api/v1/sessions/${sid}/recordings/${rid}/b7/watched`, { ranges }).catch(() => {});
  };
  const tick = () => {
    for (const v of document.querySelectorAll('video[data-recording-id]')) {
      let s = state.get(v);
      if (!s) {
        s = { last: null, pending: [] };
        state.set(v, s);
        v.addEventListener('pause', () => {
          s.last = null;
          send(v);
        });
        v.addEventListener('ended', () => {
          s.last = null;
          send(v);
        });
        v.addEventListener('seeking', () => {
          s.last = null;
        });
      }
      if (!v.paused && !v.seeking) {
        const t = v.currentTime;
        if (s.last !== null && t > s.last && t - s.last < 5) {
          const open = s.pending[s.pending.length - 1];
          if (open && Math.abs(open[1] - s.last) < 1) open[1] = t;
          else s.pending.push([s.last, t]);
        }
        s.last = t;
      }
    }
  };
  const t1 = setInterval(tick, 1000),
    t2 = setInterval(() => document.querySelectorAll('video[data-recording-id]').forEach(send), 15000);
  return {
    stop() {
      clearInterval(t1);
      clearInterval(t2);
    },
  };
}
