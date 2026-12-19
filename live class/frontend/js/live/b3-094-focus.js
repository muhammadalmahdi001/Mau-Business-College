// Reports tab visibility to the server for students while the class page is open (Page Visibility API). Staff are not tracked.
export default async function (c) {
  if (c.isStaff) return {};
  let last = null;
  const send = state => {
    if (state === last) return;
    last = state;
    c.api.post(`/api/v1/sessions/${c.sid}/b3/focus`, { state }).catch(() => {});
  };
  const on = () => send(document.visibilityState === 'hidden' ? 'hidden' : 'visible');
  document.addEventListener('visibilitychange', on);
  window.addEventListener('pagehide', () => send('hidden'));
  return {
    stop() {
      document.removeEventListener('visibilitychange', on);
    },
  };
}
