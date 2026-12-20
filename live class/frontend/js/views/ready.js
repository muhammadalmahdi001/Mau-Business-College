// "Get ready": a learner checks browser, camera, microphone, speaker and connection before the first class,
// sees the next class, and gets a plain checklist of what to have at hand.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { icon } from '../core/icons.js';
import { classifyBrowser, mediaSupport } from '../shared/devices.js';
import { runDeviceTest } from '../room/device-test.js';
import { pageHead, card, bubble } from '../ui/misc.js';
import { banner } from '../ui/banner.js';
import { chip } from '../ui/chip.js';
import { relative, fmtDateTime } from '../core/format.js';
import { linkButton } from '../ui/button.js';
import { checkField } from '../ui/field.js';

import { lt } from '../learn/i18n.js';
const CHECKS_KEY = 'lc_ready_checks';

export default async function ready({ root, me, scope }) {
  const caps = {
    secure: window.isSecureContext,
    getUserMedia: !!navigator.mediaDevices?.getUserMedia,
    RTCPeerConnection: !!window.RTCPeerConnection,
    getDisplayMedia: !!navigator.mediaDevices?.getDisplayMedia,
    MediaRecorder: !!window.MediaRecorder,
  };
  const support = mediaSupport(caps);
  const browser = classifyBrowser(navigator.userAgent);
  const dash = await api.get('/api/v1/dashboard/student').catch(() => ({ upcoming: [] }));
  const next = dash.upcoming[0];
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(CHECKS_KEY) || '{}');
    } catch {
      return {};
    }
  })();
  const items = [
    ['charger', lt('My phone or laptop is charged or plugged in')],
    ['quiet', lt('I have a quiet place, or headphones')],
    ['notebook', lt('I have a notebook and pen for the class')],
    ['data', lt('I have enough data for an hour of video, or I will use audio only')],
  ].map(([id, label]) =>
    checkField(label, {
      checked: !!saved[id],
      onchange: v => {
        saved[id] = v;
        try {
          localStorage.setItem(CHECKS_KEY, JSON.stringify(saved));
        } catch {
          /* private mode */
        }
      },
    }),
  );
  const test = runDeviceTest({ scope });

  root.append(
    pageHead({
      title: lt('Get ready for class'),
      lede: lt('Five minutes now saves five minutes of trouble when the class starts.'),
    }),
    next
      ? banner(
          'info',
          lt('Your next class: {a}', { a: next.title }),
          `${fmtDateTime(next.plannedStart)} (${relative(next.plannedStart)})`,
          linkButton(lt('Class details'), `#/classes/${next.id}`, { small: true }),
        )
      : banner(
          'covered',
          lt('No class is booked yet'),
          lt('You can still check your set-up so you are ready.'),
        ),
    support.level === 'full'
      ? banner(
          'covered',
          lt('This browser can join a live class'),
          `${browser.family} ${browser.version ?? ''}`,
        )
      : banner('waiting', support.message, null),
    card(lt('1. Test your camera, microphone and speaker'), test.el),
    h('div', { style: { height: '16px' } }),
    card(lt('2. Before you join'), h('div', {}, ...items.map(i => i.el))),
    h('div', { style: { height: '16px' } }),
    card(
      lt('3. What happens when you join'),
      h(
        'ul',
        { class: 'rows' },
        [
          ['users', lt('Open the class from your schedule. The room opens a few minutes early.')],
          [
            'video',
            lt('You see yourself before you are seen. Choose audio only if your connection is weak.'),
          ],
          ['hand', lt('Raise your hand to ask something. The trainer calls on you.')],
          [
            'check-circle',
            lt('Your attendance is counted automatically. Your trainer approves it after class.'),
          ],
        ].map(([ic, text]) => h('li', {}, bubble(ic), h('div', { class: 'grow' }, text))),
      ),
    ),
  );
}
