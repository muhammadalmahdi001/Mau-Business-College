// "My notes" tab for learners in a live class: private notes saved as you type to the same note the learner
// can open later in the notes library. Works offline (the latest draft waits in the outbox), warns on a clash
// with another device, and can stamp the moment so the line can be found in the replay.
import { h, mount, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { lt } from '../learn/i18n.js';
import { outbox, flushOutbox } from '../learn/common.js';
import { wordCount } from '../learn/lib/markdown.js';
import { fmtStamp } from '../learn/lib/time.js';

export default function learnerNotes(c) {
  if (c.isStaff) return null;
  const S = `/api/v1/learner/notes/${c.sid}`;
  const key = `note:${c.sid}`;
  const area = h('textarea', {
    class: 'textarea',
    rows: 12,
    'aria-label': lt('My private notes'),
    placeholder: lt('Only you can see these notes.'),
  });
  const state = h('span', { class: 'save-state', role: 'status', 'aria-live': 'polite' });
  const counts = h('span', { class: 'small muted' });
  const warn = h('div');
  let version = 0;
  let saved = '';
  let tags = [];
  let marks = [];

  const setState = (word, cls = '') => {
    state.className = 'save-state ' + cls;
    state.textContent = word;
  };
  const paintCounts = () => {
    counts.textContent = lt('{n} words', { n: wordCount(area.value) });
  };

  async function save() {
    if (area.value === saved) return;
    const body = { text: area.value, version, tags, marks };
    setState(lt('Saving…'));
    try {
      const r = await c.api.put(S, body);
      version = r.version;
      saved = r.text;
      outbox.discard(key);
      setState(lt('Saved'), 'is-ok');
    } catch (e) {
      if (e.status === 409) {
        mount(
          warn,
          banner(
            'waiting',
            lt('Changed on another device'),
            lt('Your latest words are not saved yet.'),
            h(
              'div',
              { class: 'row' },
              button(lt('Keep mine'), {
                small: true,
                kind: 'primary',
                onclick: () => {
                  version = e.data?.current ?? version;
                  mount(warn);
                  save();
                },
              }),
              button(lt('Use theirs'), {
                small: true,
                onclick: () => {
                  area.value = e.data?.text ?? '';
                  version = e.data?.current ?? version;
                  saved = area.value;
                  mount(warn);
                  paintCounts();
                  setState(lt('Loaded'), 'is-ok');
                },
              }),
            ),
          ),
        );
        return setState(lt('Not saved'), 'is-bad');
      }
      if (!e.status) {
        outbox.enqueue({ key, method: 'PUT', path: S, body, label: c.cls.title });
        return setState(lt('Kept on this device'), 'is-wait');
      }
      setState(e.plain || lt('Could not save'), 'is-bad');
    }
  }
  const later = debounce(save, 1200);
  area.addEventListener('input', () => {
    setState(lt('Unsaved'));
    paintCounts();
    later();
  });

  function stamp() {
    const start = c.session.actualStart || Date.now();
    const t = Math.max(0, Math.floor((Date.now() - start) / 1000));
    const at = area.selectionStart ?? area.value.length;
    const atLineStart = at === 0 || area.value[at - 1] === '\n';
    const insert = `${atLineStart ? '' : '\n'}@${fmtStamp(t)} `;
    area.setRangeText(insert, at, at, 'end');
    area.focus();
    area.dispatchEvent(new Event('input'));
  }

  const el = h(
    'div',
    { class: 'stack' },
    warn,
    area,
    h('div', { class: 'row wrap between' }, counts, state),
    h(
      'div',
      { class: 'row wrap' },
      button(lt('Mark this moment'), { small: true, icon: 'bookmark', onclick: stamp }),
      h(
        'a',
        { class: 'btn btn-tertiary btn-small', href: `#/notes/${c.sid}`, target: '_blank', rel: 'noopener' },
        icon('external', { size: 16 }),
        h('span', {}, lt('Open full editor')),
      ),
    ),
  );

  const online = () => flushOutbox().then(r => r.sent.includes(key) && setState(lt('Saved'), 'is-ok'));
  return {
    id: 'mynotes',
    title: lt('My notes'),
    el,
    async start() {
      try {
        const n = await c.api.get(S);
        version = n.version;
        saved = n.text;
        tags = n.tags;
        marks = n.marks;
        area.value = n.text;
      } catch {
        /* offline: start with an empty page, a later save reports the conflict if there is one */
      }
      paintCounts();
      window.addEventListener('online', online);
    },
    stop() {
      later.cancel();
      window.removeEventListener('online', online);
      if (area.value !== saved) save();
    },
  };
}
