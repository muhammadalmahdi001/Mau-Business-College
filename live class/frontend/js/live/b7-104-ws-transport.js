// B7-104 client: replaces api.stream with a WebSocket version that falls back to the original event stream.
import { api } from '../api.js';
export default async function () {
  if (api.__wsInstalled || !('WebSocket' in window)) return {};
  api.__wsInstalled = true;
  const orig = api.stream.bind(api);
  const report = (kind, fellBack) =>
    api.post('/api/v1/b7/client/transport', { kind, fellBack }).catch(() => {});
  api.stream = (sid, on, state) => {
    let stopped = false,
      ws = null,
      fb = null,
      tries = 0,
      ping = null;
    const fallback = () => {
      if (fb || stopped) return;
      report('sse', true);
      fb = orig(sid, on, state);
    };
    const connect = async () => {
      if (stopped) return;
      try {
        const t = await api.post(`/api/v1/sessions/${sid}/b3/ws-ticket`);
        ws = new WebSocket(
          `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/sessions/${sid}/ws?ticket=${encodeURIComponent(t.ticket)}`,
        );
        let opened = false;
        ws.onopen = () => {
          opened = true;
          tries = 0;
          state('connected');
          if (!connect.reported) {
            connect.reported = true;
            report('ws', false);
          }
          ping = setInterval(() => {
            try {
              ws.send(JSON.stringify({ event: 'ping' }));
            } catch {}
          }, 25000);
        };
        ws.onmessage = m => {
          try {
            const { event, data } = JSON.parse(m.data);
            if (event === 'pong') return;
            if (event === 'kicked') {
              stopped = true;
              on('kicked', data);
              ws.close();
              return;
            }
            on(event, data);
          } catch {}
        };
        ws.onclose = () => {
          clearInterval(ping);
          if (stopped) return;
          if (!opened && tries === 0) return fallback();
          state('reconnecting');
          setTimeout(connect, Math.min(1000 * 2 ** tries++, 10000));
        };
        ws.onerror = () => {};
      } catch {
        fallback();
      }
    };
    connect();
    return () => {
      stopped = true;
      clearInterval(ping);
      try {
        ws?.close();
      } catch {}
      fb?.();
    };
  };
  return {
    stop() {
      api.stream = orig;
      api.__wsInstalled = false;
    },
  };
}
