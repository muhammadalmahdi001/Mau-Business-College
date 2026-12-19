// Handwriting to typed text, using the browser's own Handwriting Recognition API (available in Chrome on ChromeOS and some other
// Chromium builds). Where the browser has no such recogniser nothing is faked: the teacher is told, and offered speaking or typing.
import { newId, boundsOfMany } from './lib/scene.js';

export const handwritingSupported = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.createHandwritingRecognizer === 'function' &&
  typeof window.HandwritingStroke === 'function';

export async function handwritingToText(ctl) {
  const strokes = ctl.selectedObjects().filter(o => o.k === 'stroke' && !o.hl);
  if (!strokes.length) return ctl.toast('Select the handwriting first (lasso around it).', 'info');
  if (!handwritingSupported())
    return ctl.toast(
      'This browser cannot read handwriting. Use the microphone button to speak onto the board, or the Text tool to type.',
      'info',
    );
  const lang = ctl.prefs.voiceLang === 'sw' ? 'sw' : 'en';
  try {
    const sup = await navigator.queryHandwritingRecognizerSupport({ languages: [lang] });
    if (!sup.languages)
      return ctl.toast(
        `This browser has no ${lang === 'sw' ? 'Kiswahili' : 'English'} handwriting recogniser.`,
        'info',
      );
    const rec = await navigator.createHandwritingRecognizer({ languages: [lang] });
    const drawing = rec.startDrawing({ recognitionType: 'text', inputType: 'pen', alternatives: 1 });
    // strokes in the order they were written
    let t = 0;
    for (const o of strokes) {
      const s = new window.HandwritingStroke();
      for (const p of o.pts) {
        s.addPoint({ x: p[0], y: p[1], t });
        t += 12;
      }
      t += 200;
      drawing.addStroke(s);
    }
    const out = await drawing.getPrediction();
    drawing.clear();
    rec.finish();
    const text = out?.[0]?.text?.trim();
    if (!text)
      return ctl.toast("I couldn't read that. Write a little larger and more apart, then try again.", 'info');
    const b = boundsOfMany(strokes);
    const first = strokes.reduce((a, s) => (s.color ? s.color : a), '#14201c');
    const size = Math.max(14, Math.min(60, Math.round(Math.max(b.h * 0.8, ctl.style.fontSize * 0.8))));
    const o = {
      id: newId('o'),
      k: 'text',
      x: Math.round(b.x),
      y: Math.round(b.y + size),
      text,
      size,
      color: first,
    };
    ctl.store.commit(
      [
        { t: 'del', ids: strokes.map(s => s.id) },
        { t: 'add', o },
      ],
      { label: 'handwriting to text' },
    );
    ctl.setSelection([o.id]);
    ctl.toast(`Wrote: “${text.slice(0, 60)}”`, 'success');
  } catch (e) {
    ctl.toast('Handwriting recognition failed: ' + (e.message || 'unknown error'), 'error');
  }
}
