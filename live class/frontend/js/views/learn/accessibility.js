// Accessibility statement for the learner screens: what is supported, how to turn it on, what is known not to work
// well yet, and who to tell. It states what the app does today; it does not claim a standard it has not been audited to.
import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { pageHead, card } from '../../ui/misc.js';
import { button } from '../../ui/button.js';
import { lt } from '../../learn/i18n.js';
import { SHORTCUTS, CONTEXT_TITLE, grouped } from '../../learn/lib/shortcuts.js';
import { showShortcuts } from '../../learn/shortcuts-runtime.js';

const SUPPORTED = [
  [
    'Text size and contrast',
    'Switch to large text and high contrast in preferences. Both apply at once on every screen.',
    '#/preferences',
  ],
  [
    'Reduce motion',
    'Turns off sliding, fading and pulsing. It also follows your device setting.',
    '#/preferences',
  ],
  ['Dark and light themes', 'Match your device or choose one yourself.', '#/preferences'],
  [
    'Captions',
    'Live captions appear over the video in the size and background you choose, with a history you can search and download.',
    '#/preferences',
  ],
  [
    'Screen readers',
    'Screens use headings, labelled buttons and live announcements for saving, quiz time left and results.',
    null,
  ],
  [
    'Keyboard use',
    'Buttons and links are real controls, so Tab reaches them. Quiz, replay, search and flashcards also have shortcut keys.',
    null,
  ],
  [
    'Touch',
    'Buttons and options are at least 44 pixels tall, and the live room has a phone layout with a bottom bar.',
    null,
  ],
  [
    'Forced colours',
    'In Windows high contrast mode, calendars, quiz answers and captions use system colours and dashed borders, not colour alone.',
    null,
  ],
  [
    'Printing',
    'Study sheets, notes, quiz reviews and attendance print as plain black and white with the menus removed.',
    null,
  ],
  [
    'Kiswahili',
    'The screens you use most are translated. Anything not yet translated shows in English.',
    '#/preferences',
  ],
];

const KNOWN_GAPS = [
  'Automatic captions can be wrong, especially with accents, names and mixed languages.',
  "The whiteboard and shared screens are pictures. The trainer's shared notes and the study sheet hold the same content as text, but not every board is described.",
  'Some older screens (administration and reports) have not had the same review as the learner screens.',
  'A formal accessibility audit by an outside specialist has not been done yet.',
];

export default async function accessibilityView({ root }) {
  root.append(
    pageHead({
      title: lt('Accessibility'),
      lede: lt('What the app does today to work for everyone, and where it still falls short.'),
      actions: button(lt('Show keyboard shortcuts'), { icon: 'sliders', onclick: showShortcuts }),
    }),
    h(
      'div',
      { class: 'stack' },
      card(
        lt('What is supported'),
        h(
          'ul',
          { class: 'rows' },
          SUPPORTED.map(([title, text, href]) =>
            h(
              'li',
              {},
              h('span', { class: 'icon-bubble' }, icon('check-circle')),
              h(
                'div',
                { class: 'grow' },
                h('div', { class: 'title' }, lt(title)),
                h('div', { class: 'sub' }, lt(text)),
              ),
              href ? h('a', { class: 'btn btn-tertiary btn-small', href }, lt('Open settings')) : null,
            ),
          ),
        ),
      ),
      card(
        lt('Keyboard shortcuts'),
        h(
          'div',
          { class: 'stack' },
          grouped(SHORTCUTS).map(g =>
            h(
              'section',
              {},
              h('h3', {}, lt(CONTEXT_TITLE[g.context])),
              h(
                'dl',
                { class: 'sc-list' },
                g.items.map(s => [
                  h(
                    'dt',
                    {},
                    s.keys.map((k, i) => [i ? ' ' : '', h('kbd', {}, k)]),
                  ),
                  h('dd', {}, lt(s.does)),
                ]),
              ),
            ),
          ),
        ),
      ),
      card(
        lt('Known gaps'),
        h(
          'ul',
          { class: 'check-list' },
          KNOWN_GAPS.map(g => h('li', {}, icon('alert', { size: 18 }), h('span', {}, lt(g)))),
        ),
      ),
      card(
        lt('Tell us'),
        h(
          'p',
          {},
          lt(
            'If something does not work for you, tell your trainer or the college office and say what you were trying to do and what device and browser you use. We will fix what we can and tell you what we cannot.',
          ),
        ),
      ),
    ),
  );
}
