// Learner preferences: language, display, captions, data use, notifications, quiet hours and the weekly digest.
// Display choices apply at once. Everything is saved to the account too, so a second device matches.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { card, pageHead } from '../../ui/misc.js';
import { loading, errorBox } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { button } from '../../ui/button.js';
import { segmented, selectField, checkField } from '../../ui/field.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { currentPrefs, setLearnerPrefs, flushLearnerPrefs } from '../../learn/prefs-sync.js';
import { askNotificationPermission, notificationState } from '../../learn/reminder-runtime.js';
import {
  chooseProfile,
  estimateMbPerHour,
  describeUsage,
  readConnection,
} from '../../learn/lib/data-saver.js';
import { CAPTION_SIZES } from '../../learn/lib/caption-buffer.js';
import { phoneAlertsCard, weekEmailCard, shareTestsCard } from './phone-alerts.js';

const hours = Array.from({ length: 24 }, (_, i) => ({ value: i, label: `${String(i).padStart(2, '0')}:00` }));

function option(label, choices, key, p, extra = {}) {
  return selectField(label, choices, {
    value: p[key],
    hint: extra.hint,
    onchange: v => setLearnerPrefs({ [key]: typeof choices[0].value === 'number' ? +v : v }),
  });
}

function languageCard(p) {
  return card(
    lt('Language'),
    h(
      'div',
      { class: 'stack-sm' },
      segmented(
        [
          { value: 'en', label: 'English' },
          { value: 'sw', label: 'Kiswahili' },
        ],
        {
          value: p.lang,
          label: lt('Language'),
          onchange: async v => {
            setLearnerPrefs({ lang: v });
            await Promise.allSettled([flushLearnerPrefs(), api.put('/api/v1/b3/i18n/me', { lang: v })]);
            location.reload();
          },
        },
      ).el,
      h(
        'p',
        { class: 'hint' },
        lt('Screens you use most are translated. Anything not yet translated shows in English.'),
      ),
    ),
  );
}

function displayCard(p) {
  return card(
    lt('How the app looks'),
    h(
      'div',
      { class: 'stack' },
      option(
        lt('Theme'),
        [
          { value: 'auto', label: lt('Match my device') },
          { value: 'light', label: lt('Light') },
          { value: 'dark', label: lt('Dark') },
        ],
        'theme',
        p,
      ).el,
      option(
        lt('Text size'),
        [
          { value: 'normal', label: lt('Standard') },
          { value: 'large', label: lt('Large') },
        ],
        'text',
        p,
      ).el,
      checkField(lt('High contrast'), {
        checked: p.contrast === 'high',
        hint: lt('Stronger borders and text colours. Helps in bright sunlight and for low vision.'),
        onchange: v => setLearnerPrefs({ contrast: v ? 'high' : 'normal' }),
      }).el,
      checkField(lt('Reduce motion'), {
        checked: p.motion === 'reduced',
        hint: lt('Turns off sliding and fading effects.'),
        onchange: v => setLearnerPrefs({ motion: v ? 'reduced' : 'auto' }),
      }).el,
    ),
  );
}

function captionCard(p) {
  const sample = h(
    'div',
    {
      class: ['caption-sample', 'bg-' + p.captionBg],
      style: { fontSize: `${CAPTION_SIZES[p.captionSize]}rem` },
      'aria-hidden': 'true',
    },
    lt('Today we look at the trial balance.'),
  );
  const paint = () => {
    const cur = currentPrefs();
    sample.style.fontSize = `${CAPTION_SIZES[cur.captionSize]}rem`;
    sample.className = 'caption-sample bg-' + cur.captionBg;
  };
  return card(
    lt('Live captions'),
    h(
      'div',
      { class: 'stack' },
      checkField(lt('Show captions in live classes'), {
        checked: p.captions,
        hint: lt(
          'Captions appear when your trainer or a captioner turns them on. Automatic captions can be wrong.',
        ),
        onchange: v => setLearnerPrefs({ captions: v }),
      }).el,
      option(
        lt('Caption size'),
        [
          { value: 'small', label: lt('Small') },
          { value: 'medium', label: lt('Medium') },
          { value: 'large', label: lt('Large') },
          { value: 'xlarge', label: lt('Extra large') },
        ],
        'captionSize',
        p,
      ).el,
      option(
        lt('Caption background'),
        [
          { value: 'solid', label: lt('Solid black') },
          { value: 'soft', label: lt('Soft') },
          { value: 'none', label: lt('None') },
        ],
        'captionBg',
        p,
      ).el,
      sample,
      h('div', { class: 'row' }, button(lt('Update preview'), { small: true, onclick: paint })),
    ),
  );
}

function dataCard(p) {
  const conn = readConnection();
  const out = h('div', { class: 'stack-sm', 'aria-live': 'polite' });
  const paint = () => {
    const cur = currentPrefs();
    const prof = chooseProfile({ pref: cur.dataSaver, ...conn });
    const mb = estimateMbPerHour(prof);
    mount(
      out,
      h(
        'p',
        {},
        h(
          'strong',
          {},
          prof.mode === 'full'
            ? lt('Full video')
            : prof.mode === 'saver'
              ? lt('Data saver')
              : lt('Sound only'),
        ),
        ' — ',
        prof.reason,
      ),
      h('p', { class: 'small muted' }, lt('About {mb} MB per hour. {note}', { mb, note: describeUsage(mb) })),
    );
  };
  const sel = option(
    lt('Data use in live classes'),
    [
      { value: 'auto', label: lt('Automatic') },
      { value: 'on', label: lt('Always save data') },
      { value: 'off', label: lt('Full video when possible') },
    ],
    'dataSaver',
    p,
  );
  sel.input.addEventListener('change', () => setTimeout(paint, 0));
  paint();
  return card(
    lt('Data use'),
    h(
      'div',
      { class: 'stack' },
      sel.el,
      out,
      h(
        'p',
        { class: 'hint' },
        lt('Data saver shows fewer videos and stops your camera from sending. Your microphone still works.'),
      ),
    ),
  );
}

async function notificationCard() {
  const [quiet, digest] = await Promise.all([
    api.get('/api/v1/b3/quiet-hours').catch(() => ({ enabled: false, from: 22, to: 6 })),
    api.get('/api/v1/b3/digest').catch(() => ({ enabled: false })),
  ]);
  let q = { ...quiet };
  const state = h('div', {});
  const paintState = () => {
    const st = notificationState();
    mount(
      state,
      st === 'granted'
        ? h(
            'p',
            { class: 'small covered-text' },
            icon('check', { size: 15 }),
            ' ',
            lt('Notifications are allowed on this device.'),
          )
        : st === 'unsupported'
          ? h('p', { class: 'small muted' }, lt('This browser cannot show notifications.'))
          : st === 'denied'
            ? banner(
                'waiting',
                lt('Notifications are blocked'),
                lt('Allow them for this site in your browser settings.'),
              )
            : button(lt('Allow notifications'), {
                icon: 'bell',
                onclick: async () => {
                  await askNotificationPermission();
                  paintState();
                },
              }),
    );
  };
  paintState();
  const saveQuiet = async () => {
    try {
      await api.put('/api/v1/b3/quiet-hours', q);
      toast(lt('Quiet hours saved.'), { tone: 'success' });
    } catch (e) {
      toast(e.plain || lt('Could not save.'), { tone: 'error' });
    }
  };
  return card(
    lt('Notifications'),
    h(
      'div',
      { class: 'stack' },
      state,
      checkField(lt('Remind me before each class'), {
        checked: currentPrefs().reminders,
        onchange: v => setLearnerPrefs({ reminders: v }),
      }).el,
      option(
        lt('How long before'),
        [5, 10, 15, 30, 60, 120].map(m => ({
          value: m,
          label: m >= 60 ? lt('{n} h', { n: m / 60 }) : lt('{n} min', { n: m }),
        })),
        'reminderLead',
        currentPrefs(),
      ).el,
      checkField(lt('Quiet hours'), {
        checked: q.enabled,
        hint: lt(
          'No email or push messages in this window. Reminders for a class that is about to start still show inside the app.',
        ),
        onchange: v => {
          q.enabled = v;
          saveQuiet();
        },
      }).el,
      h(
        'div',
        { class: 'grid-2' },
        selectField(lt('From'), hours, {
          value: q.from,
          onchange: v => {
            q.from = +v;
            saveQuiet();
          },
        }).el,
        selectField(lt('Until'), hours, {
          value: q.to,
          onchange: v => {
            q.to = +v;
            saveQuiet();
          },
        }).el,
      ),
      checkField(lt('Bundle my emails into a digest'), {
        checked: digest.enabled,
        hint: digest.pendingItems
          ? lt('{n} items are waiting.', { n: digest.pendingItems })
          : lt('One email instead of many.'),
        onchange: async v => {
          await api.put('/api/v1/b3/digest', { enabled: v }).catch(() => {});
        },
      }).el,
    ),
  );
}

export default async function preferencesView({ root }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('Preferences'),
      lede: lt('Make the app comfortable for how you learn. Changes apply straight away.'),
    }),
    body,
  );
  try {
    const p = currentPrefs();
    const notif = await notificationCard();
    const [alerts, weekMail, share] = await Promise.all([
      phoneAlertsCard(),
      weekEmailCard(),
      shareTestsCard(),
    ]);
    mount(
      body,
      h('div', { class: 'grid-2' }, languageCard(p), displayCard(p)),
      captionCard(p),
      dataCard(p),
      notif,
      alerts,
      weekMail,
      share,
    );
  } catch (e) {
    mount(
      body,
      errorBox(e, () => location.reload()),
    );
  }
}
