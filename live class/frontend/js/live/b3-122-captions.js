// Caption banner for everyone; staff also get an optional browser speech-recognition toggle that posts recognised phrases as caption lines.
import { h } from '../ui.js';
export default async function (c) {
  const box = h('div', {
    class: 'card',
    role: 'status',
    'aria-live': 'polite',
    hidden: true,
    style: 'font-size:1.15em',
  });
  let timer = null;
  c.on('caption.line', d => {
    box.hidden = false;
    box.textContent = d.text;
    clearTimeout(timer);
    timer = setTimeout(() => {
      box.hidden = true;
    }, 7000);
  });
  let rec = null;
  const el = h('div', {}, box);
  if (c.isStaff) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = h(
      'button',
      {
        onclick: () => {
          if (rec) {
            rec.stop();
            rec = null;
            btn.textContent = 'Start auto-captions (browser)';
            return;
          }
          if (!SR) return alert('This browser has no speech recognition. Type captions instead.');
          rec = new SR();
          rec.continuous = true;
          rec.interimResults = false;
          rec.lang = 'en-KE';
          rec.onresult = e => {
            for (let i = e.resultIndex; i < e.results.length; i++)
              if (e.results[i].isFinal)
                c.api
                  .post(`/api/v1/sessions/${c.sid}/b3/captions/line`, {
                    text: e.results[i][0].transcript.trim().slice(0, 300),
                    lang: 'en',
                  })
                  .catch(() => {});
          };
          rec.onend = () => {
            if (rec)
              try {
                rec.start();
              } catch {}
          };
          rec.start();
          btn.textContent = 'Stop auto-captions';
        },
      },
      'Start auto-captions (browser)',
    );
    el.append(btn);
  }
  return {
    el,
    stop() {
      try {
        rec?.stop();
      } catch {}
      rec = null;
    },
  };
}
