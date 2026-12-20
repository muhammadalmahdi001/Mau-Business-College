// Class settings for trainers: media preset, who may use microphone, camera and screen, session safety.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, actionButton } from '../ui/button.js';
import { choiceGrid, checkField } from '../ui/field.js';
import { card } from '../ui/misc.js';
import { toast } from '../ui/toast.js';
import { chip } from '../ui/chip.js';
import { formDialog } from '../ui/modal.js';
import { kvList } from '../ui/table.js';

import { lt } from '../learn/i18n.js';
const PRESETS = [
  {
    value: 'lecture',
    label: lt('Lecture'),
    hint: lt('Trainer on camera. Learners are muted until called on.'),
  },
  { value: 'discussion', label: lt('Discussion'), hint: lt('Everyone can speak and use their camera.') },
  { value: 'save-data', label: lt('Save data'), hint: lt('Low video quality for weak connections.') },
  { value: 'exam', label: lt('Exam conditions'), hint: lt('Cameras on, chat and reactions off.') },
];

export default function settings(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const box = h('div', { class: 'stack' });
  let perms = null;
  const preset = choiceGrid(PRESETS, {
    label: lt('Media preset'),
    onchange: async v => {
      try {
        await c.api.put(`${S}/media/policy`, { preset: v });
        toast(lt('Preset applied to everyone.'), { tone: 'success' });
        load();
      } catch (e) {
        toast(e.plain, { tone: 'error' });
      }
    },
  });

  async function load() {
    perms = await c.api.get(`${S}/media/permissions`).catch(() => null);
    mount(
      box,
      card(
        lt('How the class is set up'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('A preset changes microphones, cameras and video quality for everyone at once.'),
          ),
          preset.el,
          perms
            ? h(
                'div',
                { class: 'row' },
                chip('Microphones: ' + perms.micPolicy, 'neutral', 'mic'),
                chip('Cameras: ' + perms.camPolicy, 'neutral', 'video'),
              )
            : null,
        ),
      ),
      card(
        lt('Everyone at once'),
        h(
          'div',
          { class: 'row' },
          actionButton(
            'Mute everyone',
            async () => {
              await c.api.post(`${S}/media/mute-all`);
              toast(lt('Everyone is muted.'), { tone: 'success' });
            },
            { icon: 'mic-off' },
          ),
          actionButton(
            'Let all learners share screens',
            async () => {
              const r = (await c.api.get(`${S}/roster`)).roster.filter(m => m.role === 'student');
              for (const m of r)
                await c.api.put(`${S}/media/permissions/${m.userId}`, { screen: true }).catch(() => {});
              toast(lt('Screen sharing allowed for learners.'), { tone: 'success' });
            },
            { icon: 'screen' },
          ),
          actionButton(
            'Stop learners sharing screens',
            async () => {
              const r = (await c.api.get(`${S}/roster`)).roster.filter(m => m.role === 'student');
              for (const m of r)
                await c.api.put(`${S}/media/permissions/${m.userId}`, { screen: false }).catch(() => {});
              toast(lt('Learners can no longer share.'), { tone: 'success' });
            },
            { icon: 'lock' },
          ),
          actionButton(
            'Show nobody on stage',
            async () => {
              await c.api.put(`${S}/media/featured`, {});
            },
            { icon: 'star' },
          ),
        ),
      ),
      card(
        lt('Keep a copy of the board and room'),
        h(
          'div',
          { class: 'row' },
          actionButton(
            'Save room state',
            async () => {
              const r = await c.api.post(`${S}/state/snapshot`);
              toast(lt('Saved {a} parts.', { a: r.parts.length }), { tone: 'success' });
            },
            { icon: 'camera' },
          ),
          actionButton(
            'Restore the last saved state',
            async () => {
              await c.api.post(`${S}/state/restore`, {});
              toast(lt('Restored.'), { tone: 'success' });
            },
            { icon: 'refresh' },
          ),
        ),
      ),
      card(
        lt('Rules for this class'),
        kvList([
          ['Waiting room', c.cls.policy.waitingRoom],
          ['Recording', c.cls.policy.recording],
          ['Late joining', c.cls.policy.lateJoin],
          ['Second device', c.cls.policy.devicePolicy],
          ['Seats', c.cls.policy.maxParticipants],
        ]),
      ),
    );
  }
  return { id: 'settings', title: lt('Settings'), el: box, start: load, shown: load };
}
