// B7-060 client: remembers the time of the last event seen; when the network returns (online event or tab visible again) it fetches the events missed and replays them to the same listeners.
export default async function (c) {
  let last = Date.now();
  const seen = new Set();
  const offs = [];
  const track = [
    'chat',
    'poll',
    'poll.open',
    'poll.closed',
    'hand',
    'session.state',
    'announcement',
    'break',
    'agenda',
  ].forEach?.(() => {});
  const mark = e => {
    if (e && e.ts) last = Math.max(last, e.ts);
    else last = Date.now();
  };
  if (c.onAny) offs.push(c.onAny(mark));
  else document.addEventListener('lc:event', e => mark(e.detail));
  const fetchMissed = async () => {
    try {
      const r = await c.api.get(`/api/v1/sessions/${c.sid}/b7/missed?since=${last}`);
      for (const e of r.events || []) {
        if (seen.has(e.n)) continue;
        seen.add(e.n);
        if (c.dispatch) c.dispatch(e.type, e.data);
        else document.dispatchEvent(new CustomEvent('lc:event', { detail: { type: e.type, ...e.data } }));
      }
      last = r.now || Date.now();
      if (r.complete === false)
        c.toast?.('Connection was lost for a while; reloading the room state'), c.reload?.();
    } catch {}
  };
  const on = () => {
    if (document.visibilityState !== 'hidden') fetchMissed();
  };
  window.addEventListener('online', on);
  document.addEventListener('visibilitychange', on);
  return {
    stop() {
      window.removeEventListener('online', on);
      document.removeEventListener('visibilitychange', on);
      offs.forEach(o => o?.());
    },
  };
}
