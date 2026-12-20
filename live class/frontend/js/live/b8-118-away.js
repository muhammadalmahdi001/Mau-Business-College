// B8-118 client: report tab hidden > N seconds, and the return. Visibility only.
export default async function (c) {
  if (c.isStaff) return {};
  let after = 30;
  try {
    after = (await c.api.get(`/api/v1/sessions/${c.sid}/b8/away-config`)).awayAfterSec;
  } catch {}
  let hiddenAt = null,
    timer = null,
    sent = false;
  const hidden = () => document.visibilityState === 'hidden';
  const on = () => {
    if (hidden()) {
      hiddenAt = Date.now();
      timer = setTimeout(() => {
        sent = true;
        c.api.post(`/api/v1/sessions/${c.sid}/b8/away`, { away: true }).catch(() => {});
      }, after * 1000);
    } else {
      clearTimeout(timer);
      if (sent) {
        c.api
          .post(`/api/v1/sessions/${c.sid}/b8/away`, {
            away: false,
            seconds: Math.round((Date.now() - hiddenAt) / 1000),
          })
          .catch(() => {});
      }
      sent = false;
      hiddenAt = null;
    }
  };
  document.addEventListener('visibilitychange', on);
  return {
    stop() {
      document.removeEventListener('visibilitychange', on);
      clearTimeout(timer);
    },
  };
}
