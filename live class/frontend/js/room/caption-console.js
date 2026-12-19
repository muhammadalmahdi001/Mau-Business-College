// Caption console (staff only): the place where captions are made. A captioner either types lines (Enter sends)
// or turns on the browser's speech recogniser, which listens through the microphone and sends what it hears.
// Lines go to the server in small batches; if the connection drops they wait here and are sent in order afterwards.
// Learners see the lines as the caption overlay and the replay gets a caption track from them (see L3-001).
import { h, mount } from '../core/dom.js';
import { button } from '../ui/button.js';
import { selectField, segmented } from '../ui/field.js';
import { banner } from '../ui/banner.js';
import { chip } from '../ui/chip.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import {
  createFeed,
  createSendQueue,
  RECOGNISER_LANG,
  recogniserProblem,
} from '../learn/lib/caption-feed.js';

const Recognition =
  typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export default function captionConsole(c) {
  if (!c.isStaff) return null;
  const S = `/api/v1/sessions/${c.sid}/l3/captions`;
  const feed = createFeed();
  const queue = createSendQueue();
  let seat = { active: false };
  let mine = false; // do I hold the seat
  let source = Recognition ? 'speech' : 'typist';
  let lang = 'en';
  let rec = null;
  let wantListening = false;
  let sendTimer = null;
  let pingTimer = null;
  let sending = false;
  let phrases = [];

  const statusEl = h('div', { role: 'status', 'aria-live': 'polite', class: 'row wrap' });
  const problemEl = h('div', { role: 'alert' });
  const interimEl = h('p', { class: 'cc-interim muted', 'aria-live': 'off' });
  const typeBox = h('textarea', {
    class: 'textarea',
    rows: 3,
    maxlength: 300,
    'aria-label': lt('Type a caption line'),
    placeholder: lt('Type a line and press Enter to send it. Shift+Enter makes a new line.'),
  });
  const phraseBox = h('div', { class: 'row wrap', 'aria-label': lt('Saved phrases') });
  const recentBox = h('ul', { class: 'rows' });

  const sourceSeg = segmented(
    [
      { value: 'speech', label: lt('Speak') },
      { value: 'typist', label: lt('Type') },
    ],
    {
      value: source,
      label: lt('Caption source'),
      onchange: v => {
        source = v;
        if (mine) restartSeat();
        paint();
      },
    },
  );
  const langSel = selectField(
    lt('Spoken language'),
    [
      { value: 'en', label: lt('English') },
      { value: 'sw', label: lt('Kiswahili') },
    ],
    {
      value: lang,
      onchange: v => {
        lang = v;
        if (mine) restartSeat();
      },
    },
  );
  const startBtn = button(lt('Take the captioner seat'), {
    kind: 'primary',
    icon: 'caption',
    onclick: () => takeSeat(false),
  });
  const stopBtn = button(lt('Stop captioning'), { onclick: () => releaseSeat() });

  const problem = text =>
    mount(problemEl, text ? banner('problem', lt('Captioning problem'), lt(text)) : null);

  function paint() {
    const bits = [];
    if (mine) bits.push(chip(lt('You are captioning'), 'covered', 'check'));
    else if (seat.active)
      bits.push(chip(lt('{name} is captioning', { name: seat.by || '' }), 'info', 'info'));
    else bits.push(chip(lt('Nobody is captioning'), 'neutral', 'info'));
    if (queue.size())
      bits.push(h('span', { class: 'small' }, lt('{n} lines waiting to send', { n: queue.size() })));
    mount(statusEl, ...bits);
    startBtn.hidden = mine;
    stopBtn.hidden = !mine;
    typeBox.disabled = !mine || source !== 'typist';
    typeBox.hidden = source !== 'typist';
    interimEl.hidden = source !== 'speech';
  }

  async function refreshStatus() {
    try {
      seat = await c.api.get(`${S}/status`);
    } catch {
      /* keep what we know */
    }
    paint();
  }

  async function takeSeat(takeover) {
    problem(null);
    try {
      seat = await c.api.post(`${S}/start`, { source, lang, takeover });
      mine = true;
      feed.reset();
      if (source === 'speech') startListening();
      else typeBox.focus();
      paint();
    } catch (e) {
      if (e.body?.error === 'captioner_active' || e.message === 'captioner_active') {
        mount(
          problemEl,
          banner(
            'info',
            lt('Someone else is captioning'),
            lt('Take over only if they have finished.'),
            button(lt('Take over'), { onclick: () => takeSeat(true) }),
          ),
        );
      } else if ((e.message || '').includes('class_not_live'))
        problem('Captions can only be made while the class is live.');
      else problem('The seat could not be taken. Check your connection and try again.');
    }
  }

  async function releaseSeat() {
    stopListening();
    await flushAll();
    mine = false;
    try {
      seat = await c.api.post(`${S}/stop`, {});
    } catch {
      /* the server frees an idle seat after a minute */
    }
    paint();
  }

  function restartSeat() {
    stopListening();
    takeSeat(false);
  }

  // ---- sending
  function enqueue(lines) {
    if (!lines.length) return;
    queue.add(lines);
    paint();
    drain();
  }
  async function drain() {
    if (sending || !queue.size() || !mine) return;
    sending = true;
    let failed = false;
    try {
      const batch = queue.next(20);
      await c.api.post(`${S}/lines`, { lines: batch });
      queue.done(batch);
      problem(null);
      loadRecent();
    } catch (e) {
      if ((e.message || '').includes('no_seat')) {
        mine = false;
        stopListening();
        problem('You no longer hold the captioner seat. Take it again to carry on.');
      }
      failed = true; // otherwise the lines stay queued and are retried
    } finally {
      sending = false;
      paint();
      if (queue.size() && mine) setTimeout(drain, failed ? 1500 : 150);
    }
  }
  async function flushAll() {
    enqueue(feed.flush());
    for (let i = 0; i < 5 && queue.size(); i++) {
      await drain();
      await new Promise(r => setTimeout(r, 200));
    }
  }

  // ---- typing
  typeBox.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    const text = typeBox.value;
    if (!text.trim() || !mine) return;
    enqueue(feed.pushLine(text));
    typeBox.value = '';
  });

  // ---- speech
  function startListening() {
    if (!Recognition) {
      problem('This browser cannot listen for speech. Use Chrome or Edge, or type the captions.');
      return;
    }
    wantListening = true;
    rec = new Recognition();
    rec.lang = RECOGNISER_LANG[lang] || 'en-KE';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = ev => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) enqueue(feed.pushFinal(r[0].transcript));
        else interim += r[0].transcript;
      }
      interimEl.textContent = interim;
    };
    rec.onerror = ev => {
      const words = recogniserProblem(ev.error);
      if (words) problem(words);
      if (
        ['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(ev.error)
      )
        wantListening = false;
    };
    // Browsers stop the recogniser after a while; start it again unless the captioner asked to stop.
    rec.onend = () => {
      interimEl.textContent = '';
      if (wantListening && mine) {
        try {
          rec.start();
        } catch {
          /* already starting */
        }
      }
    };
    try {
      rec.start();
    } catch {
      problem('Speech recognition stopped. Press Start to try again.');
    }
  }
  function stopListening() {
    wantListening = false;
    try {
      rec?.stop();
    } catch {
      /* not running */
    }
    rec = null;
    interimEl.textContent = '';
  }

  // ---- recent lines and corrections
  async function loadRecent() {
    try {
      const r = await c.api.get(`${S}/mine`);
      mount(
        recentBox,
        r.lines
          .slice(0, 8)
          .map(l =>
            h(
              'li',
              {},
              h(
                'div',
                { class: 'grow' },
                h('div', {}, l.text),
                l.edited ? h('div', { class: 'sub' }, lt('Corrected')) : null,
              ),
              button(lt('Correct'), { small: true, onclick: () => correct(l) }),
            ),
          ),
      );
    } catch {
      /* ignore */
    }
  }
  async function correct(l) {
    const text = window.prompt(lt('Correct this caption line'), l.text);
    if (text === null || !text.trim() || text.trim() === l.text) return;
    try {
      await c.api.post(`${S}/fix`, { id: l.id, text });
      toast(lt('Caption corrected.'), { tone: 'success' });
      loadRecent();
    } catch {
      toast(lt('The correction could not be saved.'), { tone: 'problem' });
    }
  }

  // ---- phrases
  async function loadPhrases() {
    try {
      phrases = (await c.api.get('/api/v1/l3/captions/phrases')).phrases;
    } catch {
      phrases = [];
    }
    paintPhrases();
  }
  function paintPhrases() {
    mount(
      phraseBox,
      ...phrases.map(p =>
        button(p.length > 28 ? p.slice(0, 27) + '…' : p, {
          small: true,
          title: p,
          onclick: () => {
            if (mine) enqueue(feed.pushLine(p));
          },
        }),
      ),
      button(lt('Save a phrase'), {
        small: true,
        kind: 'tertiary',
        icon: 'plus',
        onclick: async () => {
          const p = window.prompt(lt('A phrase you say often, to send with one tap'));
          if (!p || !p.trim()) return;
          phrases = [...new Set([...phrases, p.trim().slice(0, 120)])].slice(0, 30);
          try {
            await c.api.put('/api/v1/l3/captions/phrases', { phrases });
          } catch {
            toast(lt('The phrase could not be saved.'), { tone: 'problem' });
          }
          paintPhrases();
        },
      }),
    );
  }

  c.on('caption.status', d => {
    seat = d;
    if (mine && d.active === false) mine = false;
    paint();
  });

  const el = h(
    'div',
    { class: 'stack' },
    h(
      'p',
      { class: 'hint' },
      lt(
        'Captions help learners who are deaf, hard of hearing or in a noisy place. A person typing is more accurate than automatic recognition.',
      ),
    ),
    statusEl,
    problemEl,
    Recognition
      ? null
      : h(
          'p',
          { class: 'hint' },
          lt('This browser cannot listen for speech. Use Chrome or Edge, or type the captions.'),
        ),
    sourceSeg.el,
    langSel.el,
    h('div', { class: 'row wrap' }, startBtn, stopBtn),
    interimEl,
    typeBox,
    phraseBox,
    h('h3', { class: 'small' }, lt('Lines you sent')),
    recentBox,
  );

  return {
    id: 'caption-console',
    title: lt('Make captions'),
    el,
    async start() {
      paint();
      await Promise.all([refreshStatus(), loadPhrases(), loadRecent()]);
      sendTimer = setInterval(drain, 2500);
      pingTimer = setInterval(() => mine && c.api.post(`${S}/ping`, {}).catch(() => {}), 20000);
    },
    stop() {
      clearInterval(sendTimer);
      clearInterval(pingTimer);
      stopListening();
      if (mine) c.api.post(`${S}/stop`, {}).catch(() => {});
    },
    shown: refreshStatus,
  };
}
