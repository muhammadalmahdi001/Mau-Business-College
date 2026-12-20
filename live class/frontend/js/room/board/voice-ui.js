// Speak and it is written. Uses the browser's speech recognition (Chrome, Edge, Safari); the words are turned into board actions by
// lib/voice.js. Everything spoken is also kept as a lesson transcript on the server.
import { createDictation, VOICE_HELP } from './lib/voice.js';
import { newId } from './lib/scene.js';
import { shapeObject } from './draw.js';
import { h } from '../../core/dom.js';
import { textBtn, glyph } from './ui.js';
import { openDiagram } from './diagram.js';
import { confirmDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';

// Looked up when needed, not once at load: a speech engine that appears later is still found.
const getSR = () =>
  typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const voiceSupported = () => !!getSR();

export function createVoice(ctl) {
  const { store } = ctl;
  const S = `/api/v1/sessions/${ctl.c.sid}`;
  let rec = null,
    on = false,
    dict = null,
    restarts = [],
    interimText = '';
  const strip = h('div', {
    class: 'bd-voice',
    role: 'region',
    'aria-label': 'Speaking to the board',
    hidden: true,
  });
  const status = h('span', { class: 'bd-voice-s', role: 'status', 'aria-live': 'polite' });
  const interim = h('div', { class: 'bd-voice-i', 'aria-live': 'off' });
  const langSel = h(
    'select',
    { class: 'bd-in', 'aria-label': 'Language you speak' },
    h('option', { value: 'en' }, 'English'),
    h('option', { value: 'sw' }, 'Kiswahili'),
  );
  const dot = h('span', { class: 'bd-rec', 'aria-hidden': 'true' });
  const helpBox = h('ul', { class: 'bd-voice-help', hidden: true });
  const helpBtn = textBtn('What can I say?', () => {
    helpBox.hidden = !helpBox.hidden;
    helpBox.replaceChildren(...VOICE_HELP[langSel.value].map(t => h('li', {}, t)));
  });
  const placeBtn = textBtn('Start writing here…', () => {
    ctl.hint?.('Click on the board where the writing should start.');
    const prev = ctl.tool;
    ctl.tools.place = {
      cursor: 'crosshair',
      down(e, p) {
        const s = ctl.snap(p, { objects: false });
        dict.setCursor(s.p[0], s.p[1]);
        ctl.hint?.('');
        ctl.setTool(prev);
        showCursor();
      },
    };
    ctl.setTool('place');
  });
  const stopBtn = textBtn('Stop', () => stop(), { kind: 'danger' });
  strip.append(
    h('div', { class: 'bd-voice-r' }, dot, status, langSel, placeBtn, helpBtn, stopBtn),
    interim,
    helpBox,
  );
  ctl.wrap.append(strip);
  langSel.addEventListener('change', () => {
    if (dict) dict.state.lang = langSel.value;
    if (rec) rec.lang = langSel.value === 'sw' ? 'sw-KE' : 'en-KE';
    ctl.savePrefs?.({ voiceLang: langSel.value });
    if (on) {
      try {
        rec.stop();
      } catch {
        /* restarted by onend */
      }
    }
  });

  const showCursor = () => {
    if (!dict) return;
    ctl.preview = [
      {
        t: 'path',
        pts: [
          [dict.state.x - 10, dict.state.y - dict.state.size],
          [dict.state.x - 10, dict.state.y + 6],
        ],
        stroke: '#e0301e',
        w: 3 / ctl.view.z,
      },
    ];
    ctl.requestDraw();
    setTimeout(() => {
      if (ctl.preview?.[0]?.stroke === '#e0301e') {
        ctl.preview = null;
        ctl.requestDraw();
      }
    }, 2500);
  };

  async function log(text, how) {
    ctl.c.api
      .post(`${S}/l4/dictation`, {
        text: text.slice(0, 600),
        lang: dict?.state.lang || 'en',
        how,
        page: store.st.page,
      })
      .catch(() => {});
  }
  function drawAt(shape) {
    const [x, y] = [dict.state.x, dict.state.y];
    const solids = {
      cube: 'cube',
      cuboid: 'cuboid',
      cylinder: 'cylinder',
      cone: 'cone',
      sphere: 'sphere',
      pyramid: 'pyramid',
    };
    if (solids[shape]) return openDiagram(ctl, { kind: 'solid', shape: solids[shape] });
    if (shape === 'graph') {
      const o = { id: newId('o'), k: 'graph', x: x + 220, y: y + 160, fns: ['x^2 - 4'], line: 'roots' };
      store.commit([{ t: 'add', o }], { label: 'graph' });
      return ctl.setSelection([o.id]);
    }
    if (shape === 'table') {
      const o = { id: newId('o'), k: 'table', rows: 4, cols: 3, cells: [], x: x + 190, y: y + 100 };
      store.commit([{ t: 'add', o }], { label: 'table' });
      return ctl.setSelection([o.id]);
    }
    const kindMap = {
      circle: 'circle',
      square: 'rect',
      rect: 'rect',
      triangle: 'triangle',
      line: 'line',
      arrow: 'arrow',
      ellipse: 'ellipse',
      angle: 'rtriangle',
    };
    const a = [x, y],
      sizeBox = shape === 'square' || shape === 'circle' ? [x + 140, y + 140] : [x + 220, y + 140];
    const spec = shapeObject(
      kindMap[shape] || 'rect',
      shape === 'circle' ? [x + 70, y + 70] : a,
      shape === 'circle' ? [x + 140, y + 70] : sizeBox,
      { style: ctl.style },
    );
    if (spec) {
      const o = { ...spec, id: newId('o') };
      store.commit([{ t: 'add', o }], { label: 'shape' });
      dict.setCursor(dict.state.x, y + 170);
    }
  }
  async function apply(actions) {
    const ops = [];
    for (const a of actions) {
      if (a.do === 'put') {
        ops.push({
          t: 'add',
          o: {
            id: newId('o'),
            k: 'text',
            x: Math.round(a.x),
            y: Math.round(a.y),
            text: a.text,
            size: a.size,
            color: a.color,
            ...(a.bold ? { bold: true } : {}),
            ...(a.under ? { under: true } : {}),
            ...(a.bullet ? { bullet: true } : {}),
            bw: Math.round(a.bw),
          },
        });
        log(a.text, 'text');
      } else if (a.do === 'put-formula') {
        if (!a.src) continue;
        ops.push({
          t: 'add',
          o: {
            id: newId('o'),
            k: 'eq',
            src: a.src,
            size: a.size,
            color: a.color,
            x: Math.round(a.x + 120),
            y: Math.round(a.y + 10),
          },
        });
        log(a.src, 'formula');
      } else if (a.do === 'undo') {
        if (ops.length) {
          store.commit(ops.splice(0), { label: 'dictation' });
        }
        store.undo();
      } else if (a.do === 'page') {
        ctl.gotoPage?.(a.dir);
      } else if (a.do === 'draw') drawAt(a.shape);
      else if (a.do === 'tool') ctl.setTool(a.tool);
      else if (a.do === 'colour') ctl.setColor(a.value);
      else if (a.do === 'timer')
        ctl.c.api
          .post(`${S}/l4/timer`, { page: store.st.page, action: 'start', seconds: a.seconds })
          .catch(e => ctl.toast(e.plain, 'error'));
      else if (a.do === 'clear-request') {
        const ok = await confirmDialog({
          title: lt('Clear this page?'),
          text: 'You asked to clear the board by voice. This removes everything on the page (a snapshot is kept).',
          confirmLabel: 'Clear the page',
          danger: true,
        });
        if (ok)
          ctl.c.api
            .post(`${S}/wb/clear`, { page: store.st.page, confirm: store.st.page })
            .catch(e => ctl.toast(e.plain, 'error'));
      } else if (a.do === 'stop') stop();
    }
    if (ops.length) {
      store.commit(ops, { label: 'dictation' });
      // keep the writing in view as it moves down the board
      const vb = ctl.visibleBox();
      if (dict.state.y > vb.y2 - 90 / ctl.view.z)
        ctl.panBy(0, -(dict.state.y - (vb.y + vb.h * 0.55)) * ctl.view.z);
    }
  }

  function start() {
    const SR = getSR();
    if (!SR)
      return ctl.toast(
        'Speaking to the board needs Chrome, Edge or Safari. In this browser you can still type with the Text tool.',
        'info',
      );
    if (on) return;
    const vb = ctl.visibleBox();
    const x0 = Math.max(vb.x + 40, 40),
      y0 = Math.max(vb.y + 70, 70);
    dict = createDictation({
      x: Math.round(x0),
      y: Math.round(y0),
      width: Math.round(Math.min(840, vb.w - 80)),
      size: ctl.style.fontSize,
      color: ctl.style.color,
      lang: ctl.prefs?.voiceLang || 'en',
    });
    langSel.value = dict.state.lang;
    rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.lang = dict.state.lang === 'sw' ? 'sw-KE' : 'en-KE';
    rec.onstart = () => {
      status.textContent = 'Listening. Speak normally.';
      dot.classList.add('live');
    };
    rec.onresult = e => {
      let tmp = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const said = r[0].transcript.trim();
          if (said) apply(dict.feed(said)).catch(err => ctl.toast(err.plain || err.message, 'error'));
        } else tmp += r[0].transcript;
      }
      interimText = tmp;
      interim.textContent = tmp ? `Hearing: ${tmp}` : '';
    };
    rec.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      const why =
        {
          'not-allowed': 'The microphone is blocked. Allow it for this site in the browser, then try again.',
          'service-not-allowed': 'Speech recognition is not allowed in this browser.',
          network: 'Speech recognition needs an internet connection in this browser.',
          'audio-capture': 'No microphone was found.',
          'language-not-supported': 'This browser cannot recognise that language.',
        }[e.error] || `Speech recognition stopped (${e.error}).`;
      ctl.toast(why, 'error');
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(e.error))
        stop();
    };
    rec.onend = () => {
      dot.classList.remove('live');
      if (!on) return;
      // the browser ends a session after silence; start again unless it keeps failing at once
      const now = Date.now();
      restarts = restarts.filter(t => now - t < 10000);
      restarts.push(now);
      if (restarts.length > 6) {
        ctl.toast('Speech recognition keeps stopping. Press the microphone to start again.', 'error');
        return stop();
      }
      setTimeout(() => {
        try {
          if (on) rec.start();
        } catch {
          /* already started */
        }
      }, 250);
    };
    on = true;
    strip.hidden = false;
    ctl.emit('voice');
    showCursor();
    try {
      rec.start();
    } catch (e) {
      ctl.toast(e.message, 'error');
      stop();
    }
  }
  function stop() {
    on = false;
    try {
      rec?.stop();
    } catch {
      /* not running */
    }
    strip.hidden = true;
    interim.textContent = '';
    helpBox.hidden = true;
    ctl.preview = null;
    ctl.requestDraw();
    ctl.emit('voice');
  }
  ctl.on('voice-toggle', () => (on ? stop() : start()));
  return {
    start,
    stop,
    toggle: () => (on ? stop() : start()),
    active: () => on,
    interim: () => interimText,
    destroy: stop,
    glyph,
  };
}
