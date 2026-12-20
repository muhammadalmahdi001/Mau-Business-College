// Help and devices: check this browser, microphone, camera and speaker before class; keyboard shortcuts; who to ask.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { pageHead, card } from '../ui/misc.js';
import { button } from '../ui/button.js';
import { chip } from '../ui/chip.js';
import { kvList } from '../ui/table.js';
import { banner } from '../ui/banner.js';
import { classifyBrowser, mediaSupport, inventory } from '../shared/devices.js';
import { troubleshoot } from '../shared/room.js';
import { runDeviceTest } from '../room/device-test.js';

import { lt } from '../learn/i18n.js';
export default async function help({ root, scope }) {
  const browser = classifyBrowser(navigator.userAgent);
  const caps = {
    secure: window.isSecureContext,
    getUserMedia: !!navigator.mediaDevices?.getUserMedia,
    RTCPeerConnection: !!window.RTCPeerConnection,
    getDisplayMedia: !!navigator.mediaDevices?.getDisplayMedia,
    MediaRecorder: !!window.MediaRecorder,
    setSinkId: !!HTMLMediaElement.prototype.setSinkId,
  };
  const support = mediaSupport(caps);
  const out = h('div');
  const test = runDeviceTest({ scope });

  const steps = troubleshoot({ support, permission: {}, network: {}, devices: {} });
  root.append(
    pageHead({
      title: lt('Help and devices'),
      lede: lt('Check your set-up before class so you can join in a few seconds.'),
    }),
    support.level === 'full'
      ? banner('covered', lt('This browser can join a live class'), support.message)
      : banner(support.level === 'none' ? 'problem' : 'waiting', support.message, null),
    h(
      'div',
      { class: 'help-grid' },
      card(
        lt('This browser'),
        h(
          'div',
          { class: 'stack' },
          kvList([
            ['Browser', `${browser.family} ${browser.version ?? ''}`],
            ['Device', browser.mobile ? 'Phone or tablet' : 'Computer'],
            ['System', browser.os],
            ['Secure page', caps.secure ? 'Yes' : 'No: open the https:// address'],
            ['Camera and microphone', caps.getUserMedia ? 'Available' : 'Not available'],
            ['Screen sharing', caps.getDisplayMedia ? 'Available' : 'Not available'],
            ['Choose speaker', caps.setSinkId ? 'Available' : 'Not available in this browser'],
          ]),
        ),
      ),
      card(
        lt('If something does not work'),
        h(
          'ol',
          {},
          steps.slice(0, 3).map(s =>
            h(
              'li',
              {},
              h('strong', {}, s.title),
              h(
                'ul',
                {},
                s.steps.map(t => h('li', {}, t)),
              ),
            ),
          ),
        ),
      ),
      card(
        lt('Keyboard shortcuts'),
        h(
          'table',
          { class: 'kbd-table' },
          h(
            'tbody',
            {},
            [
              ['/', lt('Search')],
              ['M', lt('Mute or unmute in a class')],
              ['V', lt('Camera on or off in a class')],
              ['H', lt('Raise or lower your hand')],
              ['C', lt('Open chat')],
              ['Esc', lt('Close a dialog or menu')],
            ].map(([k, d]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, d))),
          ),
        ),
      ),
    ),
    h('div', { style: { height: '16px' } }),
    card(lt('Test your devices'), test.el),
  );
}
