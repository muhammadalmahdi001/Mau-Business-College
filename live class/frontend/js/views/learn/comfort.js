// Comfort settings: how the screen looks and sounds for me in class — colours, a calmer layout, spoken time warnings in
// quizzes — and the keyboard shortcuts I can use. Staff can also set when quiz time warnings are spoken for everyone.
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card, pageHead } from '../../ui/misc.js';
import { button } from '../../ui/button.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { grid } from '../../tools/kit.js';

const note = t => h('p', { class: 'muted' }, t);
const say = (e, fallback) => toast(e?.plain || e?.message || fallback, { tone: 'error' });

// A group of radio buttons that saves when one is chosen.
function choice(name, label, options, current, onPick) {
  const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  options.forEach(([value, text]) => {
    const id = `${name}-${value}`;
    const input = h('input', { type: 'radio', name, id, value, checked: value === current });
    input.addEventListener('change', () => onPick(value));
    group.append(h('label', { class: 'segment', for: id }, input, h('span', {}, text)));
  });
  return group;
}

const THEMES = [
  ['auto', lt('Same as my phone')],
  ['light', lt('Light')],
  ['dark', lt('Dark')],
];

export default async function comfort({ root, me }) {
  const get = p => api.get(p).catch(() => ({}));
  const [theme, focus, announcer, shortcuts, thresholds] = await Promise.all([
    get('/api/v1/b8/browser/theme'),
    get('/api/v1/b8/browser/focus'),
    get('/api/v1/b8/browser/announcer'),
    get('/api/v1/b8/browser/shortcuts'),
    get('/api/v1/b8/browser/timer-thresholds'),
  ]);

  // --- colours ---
  const themeNow = theme.result?.theme || 'auto';
  const themeCard = card(
    lt('Colours'),
    h(
      'div',
      { class: 'stack' },
      note(lt('Dark is easier on the eyes in a dim room and saves battery on many phones.')),
      choice('theme', lt('Colours'), THEMES, themeNow, async v => {
        try {
          await api.put('/api/v1/b8/browser/theme', { theme: v });
          document.documentElement.dataset.theme = v === 'auto' ? '' : v;
          toast(lt('Colours saved'), { tone: 'success' });
        } catch (e) {
          say(e, lt('Could not save'));
        }
      }),
    ),
  );

  // --- calmer layout ---
  const focusOn = !!focus.result?.on;
  const focusBox = h('input', { type: 'checkbox', id: 'focus-layout', checked: focusOn });
  focusBox.addEventListener('change', async () => {
    try {
      await api.put('/api/v1/b8/browser/focus', { on: focusBox.checked });
      toast(focusBox.checked ? lt('Calm layout is on') : lt('Calm layout is off'), { tone: 'success' });
    } catch (e) {
      focusBox.checked = !focusBox.checked;
      say(e, lt('Could not save'));
    }
  });
  const focusCard = card(
    lt('Calm layout in class'),
    h(
      'div',
      { class: 'stack' },
      note(
        lt(
          'Hides everything except the trainer’s screen and the controls you need. Chat and the list of people open when you ask for them.',
        ),
      ),
      h(
        'label',
        { class: 'check-inline', for: 'focus-layout' },
        focusBox,
        ' ',
        lt('Use the calm layout when I join a class'),
      ),
    ),
  );

  // --- spoken time left ---
  const on = announcer.result?.on ?? true;
  const every = announcer.result?.intervalSec ?? 10;
  const onBox = h('input', { type: 'checkbox', id: 'announce-on', checked: on });
  const secs = h('input', {
    class: 'input',
    type: 'number',
    min: 5,
    max: 300,
    value: every,
    'aria-label': lt('How often to speak (seconds)'),
  });
  const saveAnnouncer = async () => {
    try {
      await api.put('/api/v1/b8/browser/announcer', {
        on: onBox.checked,
        intervalSec: Math.min(300, Math.max(5, Number(secs.value) || 10)),
      });
      toast(lt('Saved'), { tone: 'success' });
    } catch (e) {
      say(e, lt('Could not save'));
    }
  };
  onBox.addEventListener('change', saveAnnouncer);
  secs.addEventListener('change', saveAnnouncer);
  const speakCard = card(
    lt('Spoken time left'),
    h(
      'div',
      { class: 'stack' },
      note(
        lt(
          'For a quiz: a screen reader says how much time is left, so you do not have to look away from the question.',
        ),
      ),
      h('label', { class: 'check-inline', for: 'announce-on' }, onBox, ' ', lt('Say the time left')),
      h(
        'label',
        { class: 'field inline' },
        h('span', { class: 'field-label' }, lt('In the last minute, say it every (seconds)')),
        secs,
      ),
    ),
  );

  // --- shortcuts ---
  const keys = shortcuts.rows || shortcuts.bindings || [];
  const shortcutCard = card(
    lt('Keyboard shortcuts'),
    h(
      'div',
      { class: 'stack' },
      note(lt('Press these keys while you are in a class. They work without a mouse.')),
      grid(
        keys,
        [
          { label: lt('Keys'), get: k => h('kbd', {}, k.keys) },
          { label: lt('What it does'), get: k => k.label },
        ],
        { emptyText: lt('No shortcuts are set up.') },
      ),
    ),
  );

  // --- staff only: when to speak the warnings ---
  let adminCard = null;
  if (me?.role === 'admin') {
    const now = thresholds.seconds || thresholds.result?.seconds || [300, 120, 60, 30, 10];
    const box = h('input', {
      class: 'input',
      type: 'text',
      value: now.join(', '),
      'aria-label': lt('Seconds left when a warning is spoken'),
    });
    adminCard = card(
      lt('Quiz time warnings for everyone'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'The seconds left at which the screen reader speaks. Write up to 8 numbers between 5 and 7200, separated by commas.',
          ),
        ),
        box,
        button(lt('Save warnings'), {
          kind: 'primary',
          onclick: async () => {
            try {
              const r = await api.put('/api/v1/b8/browser/timer-thresholds', { seconds: box.value });
              box.value = (r.result?.seconds || r.seconds || []).join(', ') || box.value;
              toast(lt('Warnings saved'), { tone: 'success' });
            } catch (e) {
              say(e, lt('Write numbers between 5 and 7200, separated by commas.'));
            }
          },
        }),
      ),
    );
  }

  root.append(
    pageHead({ title: lt('Comfort settings'), lede: lt('Make class easier on your eyes, ears and hands.') }),
    h('div', { class: 'stack' }, themeCard, focusCard, speakCard, shortcutCard, adminCard),
  );
}
