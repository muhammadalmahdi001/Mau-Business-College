// B7-101 client: sends uncaught errors and unhandled rejections (at most 5 per minute) to the server.
export default async function (c) {
  let sent = [];
  const send = (message, source, line, stack) => {
    const now = Date.now();
    sent = sent.filter(t => now - t < 60000);
    if (sent.length >= 5) return;
    sent.push(now);
    c.api
      .post('/api/v1/b7/client/errors', {
        message: String(message || 'error').slice(0, 300),
        source: String(source || '').slice(0, 200),
        line: Number.isFinite(+line) ? +line : 0,
        stack: String(stack || '').slice(0, 1500),
        page: location.pathname + location.hash,
      })
      .catch(() => {});
  };
  const onErr = e => send(e.message, e.filename, e.lineno, e.error?.stack);
  const onRej = e => send(e.reason?.message || String(e.reason), '', 0, e.reason?.stack);
  window.addEventListener('error', onErr);
  window.addEventListener('unhandledrejection', onRej);
  return {
    stop() {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    },
  };
}
