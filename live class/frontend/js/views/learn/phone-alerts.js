// Preferences cards for batch L3: phone alerts (push), the weekly review by e-mail, and sharing connection tests
// with trainers. Each switch saves at once and says what it does in plain words. Everything here is off until
// the learner turns it on, except the push choices, which only matter once a device is subscribed.
import { h, mount } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { banner } from '../../ui/banner.js';
import { button } from '../../ui/button.js';
import { selectField, checkField } from '../../ui/field.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { pushSupported, pushSubscribed, enablePush, disablePush } from '../../learn/push-client.js';

const saved = () => toast(lt('Saved.'), { tone: 'success' });
const failed = e => toast(e?.plain || lt('Could not save.'), { tone: 'error' });

export async function phoneAlertsCard() {
  const data = await api.get('/api/v1/learner/push').catch(() => null);
  if (!data) return null;
  let prefs = data.prefs;
  const status = h('div', { role: 'status', 'aria-live': 'polite' });
  const choices = h('div', { class: 'stack' });
  const save = async patch => {
    try {
      prefs = (await api.put('/api/v1/learner/push', patch)).prefs;
      saved();
    } catch (e) {
      failed(e);
    }
  };
  const paint = async () => {
    const on = await pushSubscribed();
    if (!pushSupported())
      mount(
        status,
        h(
          'p',
          { class: 'small muted' },
          lt(
            'This browser cannot receive phone alerts. On an iPhone, add the app to your Home Screen first.',
          ),
        ),
      );
    else if (typeof Notification !== 'undefined' && Notification.permission === 'denied')
      mount(
        status,
        banner(
          'waiting',
          lt('Notifications are blocked'),
          lt('Allow them for this site in your browser settings.'),
        ),
      );
    else
      mount(
        status,
        on
          ? h(
              'div',
              { class: 'row wrap' },
              h('p', { class: 'small covered-text' }, lt('Phone alerts are on for this device.')),
              button(lt('Turn off on this device'), {
                small: true,
                onclick: async () => {
                  try {
                    await disablePush();
                  } catch (e) {
                    failed(e);
                  }
                  paint();
                },
              }),
            )
          : button(lt('Turn on phone alerts'), {
              icon: 'bell',
              kind: 'primary',
              onclick: async () => {
                try {
                  const r = await enablePush();
                  if (r === 'denied') toast(lt('Notifications are blocked'), { tone: 'error' });
                } catch (e) {
                  failed(e);
                }
                paint();
              },
            }),
      );
    choices.hidden = !on;
  };
  mount(
    choices,
    checkField(lt('Tell me before a class starts'), {
      checked: prefs.reminders,
      onchange: v => save({ reminders: v }),
    }).el,
    selectField(
      lt('How long before'),
      data.leads.map(m => ({ value: m, label: lt('{n} min', { n: m }) })),
      { value: prefs.leadMin, onchange: v => save({ leadMin: +v }) },
    ).el,
    checkField(lt('Tell me when a class is cancelled, moved or started'), {
      checked: prefs.changes,
      onchange: v => save({ changes: v }),
    }).el,
    checkField(lt('Tell me when my weekly review is ready'), {
      checked: prefs.weekly,
      onchange: v => save({ weekly: v }),
    }).el,
    h('p', { class: 'hint' }, lt('Alerts are not sent during your quiet hours.')),
  );
  await paint();
  return card(
    lt('Phone alerts'),
    h(
      'div',
      { class: 'stack' },
      h('p', { class: 'hint' }, lt('Get a short message on this phone even when the app is closed.')),
      status,
      choices,
    ),
  );
}

export async function weekEmailCard() {
  const d = await api.get('/api/v1/learner/week-email').catch(() => null);
  if (!d) return null;
  const note = h('p', { class: 'hint' });
  const paintNote = on => {
    note.textContent = !d.hasAddress
      ? lt('Your account has no e-mail address, so nothing can be sent.')
      : on
        ? lt('You will get it on Sunday evening.')
        : lt('Nothing is sent until you turn this on.');
  };
  paintNote(d.on);
  return card(
    lt('Weekly review by e-mail'),
    h(
      'div',
      { class: 'stack' },
      checkField(lt('E-mail me my weekly review'), {
        checked: d.on,
        hint: lt(
          'Your classes, minutes and quiz average for the week. It never includes what you wrote in your notes.',
        ),
        onchange: async v => {
          try {
            await api.put('/api/v1/learner/week-email', { on: v });
            paintNote(v);
            saved();
          } catch (e) {
            failed(e);
          }
        },
      }).el,
      note,
    ),
  );
}

export async function shareTestsCard() {
  const d = await api.get('/api/v1/learner/net/share').catch(() => null);
  if (!d) return null;
  return card(
    lt('Help from your trainer'),
    h(
      'div',
      { class: 'stack' },
      checkField(lt('Let my trainers see my connection tests'), {
        checked: d.sharing,
        hint: lt(
          'Off by default. When on, trainers of your classes can see your latest connection test result to help you if video keeps failing. Turn it off any time.',
        ),
        onchange: async v => {
          try {
            await api.put('/api/v1/learner/net/share', { sharing: v });
            saved();
          } catch (e) {
            failed(e);
          }
        },
      }).el,
    ),
  );
}
