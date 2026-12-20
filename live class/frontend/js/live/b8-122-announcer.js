// B8-122 client: batch chat arrivals into one polite announcement.
export const sentence = n => `${n} new chat message${n === 1 ? '' : 's'}`;
export default async function (c) {
  let p = { on: true, intervalSec: 10 };
  try {
    p = (await c.api.get('/api/v1/b8/browser/announcer')).result;
  } catch {}
  if (!p.on) return {};
  let n = 0;
  const say = m => {
    const l = document.getElementById('live');
    if (l) l.textContent = m;
  };
  c.on('chat.message', d => {
    if (d && d.userId === c.me?.id) return;
    n++;
  });
  const t = setInterval(() => {
    if (n > 0) {
      say(sentence(n));
      n = 0;
    }
  }, p.intervalSec * 1000);
  return {
    stop() {
      clearInterval(t);
    },
  };
}
