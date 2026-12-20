// Captions for learners (FE-140): lines appear over the stage in the size and background the learner chose,
// recent lines are kept in a "Captions" tab to scroll back through, search and download. Lines come from the
// class event stream ('caption.line'); the last few are loaded on joining so a late arrival is not blank.
import { h, mount, download } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button } from '../ui/button.js';
import { checkField, textField } from '../ui/field.js';
import { empty } from '../ui/empty.js';
import { lt } from '../learn/i18n.js';
import { learnPrefs, setLearnerPrefs } from '../learn/prefs-sync.js';
import { createCaptionBuffer, seedFromRecent, CAPTION_SIZES } from '../learn/lib/caption-buffer.js';

export default function captions(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const buffer = createCaptionBuffer({ maxLines: 3, width: 46, ttlMs: 7000 });
  const overlay = h('div', {
    class: 'cc-overlay',
    role: 'log',
    'aria-live': 'off',
    'aria-label': lt('Live captions'),
    hidden: true,
  });
  const historyBox = h('div', { class: 'cc-history', tabindex: 0, 'aria-label': lt('Caption history') });
  const q = textField(lt('Search captions'), { type: 'search' });
  let timer = null;

  const style = () => {
    const p = learnPrefs.get();
    overlay.style.fontSize = `${CAPTION_SIZES[p.captionSize] * 1.1}rem`;
    overlay.className = `cc-overlay bg-${p.captionBg}`;
  };
  const paintOverlay = () => {
    const p = learnPrefs.get();
    const lines = buffer.visible();
    overlay.hidden = !p.captions || !lines.length;
    mount(
      overlay,
      lines.map(l => h('div', { class: 'cc-line' }, l)),
    );
  };
  const paintHistory = () => {
    const hist = q.input.value.trim() ? buffer.searchHistory(q.input.value) : buffer.history();
    mount(
      historyBox,
      hist.length
        ? hist.slice(-200).map(l => h('p', { class: 'cc-hist-line' }, l.text))
        : empty({
            icon: 'caption',
            title: lt('No captions yet'),
            text: lt('Captions appear when your trainer or a captioner turns them on.'),
          }),
    );
    historyBox.scrollTop = historyBox.scrollHeight;
  };

  const sourceNote = h('p', { class: 'small muted', role: 'status', 'aria-live': 'polite' });
  const paintSource = d => {
    sourceNote.textContent = !d?.active
      ? ''
      : d.source === 'typist'
        ? lt('Captions are being typed live by {name}.', { name: d.by || '' })
        : lt('Captions are made automatically from speech and can be wrong.');
  };
  c.on('caption.status', paintSource);
  c.on('caption.fix', d => {
    if (buffer.fix(d.id, d.text)) paintHistory();
  });
  c.on('caption.line', d => {
    if (buffer.push(d)) {
      paintOverlay();
      paintHistory();
    }
  });

  const toggle = checkField(lt('Show captions over the video'), {
    checked: learnPrefs.get().captions,
    onchange: v => {
      setLearnerPrefs({ captions: v });
      paintOverlay();
    },
  });
  const el = h(
    'div',
    { class: 'stack' },
    toggle.el,
    h(
      'div',
      { class: 'row wrap' },
      button(lt('Larger'), { small: true, icon: 'plus', onclick: () => step(1) }),
      button(lt('Smaller'), { small: true, icon: 'minus', onclick: () => step(-1) }),
      button(lt('Download'), {
        small: true,
        kind: 'tertiary',
        icon: 'download',
        onclick: () => download('captions.txt', buffer.toText() || '', 'text/plain'),
      }),
    ),
    sourceNote,
    q.el,
    historyBox,
    h(
      'p',
      { class: 'hint' },
      lt('Automatic captions can be wrong, especially with accents or mixed languages.'),
    ),
  );
  const sizes = Object.keys(CAPTION_SIZES);
  function step(dir) {
    const i = Math.max(0, Math.min(sizes.length - 1, sizes.indexOf(learnPrefs.get().captionSize) + dir));
    setLearnerPrefs({ captionSize: sizes[i] });
  }
  q.input.addEventListener('input', paintHistory);

  const unsub = learnPrefs.subscribe(() => {
    style();
    paintOverlay();
    toggle.set(learnPrefs.get().captions);
  });

  return {
    id: 'captions',
    title: lt('Captions'),
    el,
    async start() {
      style();
      c.stageMod?.el?.append(overlay);
      try {
        const r = await c.api.get(`${S}/b3/captions/recent`);
        seedFromRecent(buffer, r.lines);
      } catch {
        /* no captions yet */
      }
      try {
        paintSource(await c.api.get(`${S}/l3/captions/status`));
      } catch {
        /* nobody is captioning yet */
      }
      paintHistory();
      timer = setInterval(paintOverlay, 1000);
    },
    stop() {
      clearInterval(timer);
      unsub();
      overlay.remove();
    },
    shown: paintHistory,
  };
}
