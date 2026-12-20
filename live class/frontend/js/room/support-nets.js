// Connection tests for support (L3-004): when a learner's video keeps failing, the trainer can see the latest
// connection test that learner chose to share, with a plain reading and a first step. Learners who have not turned
// sharing on are only counted, never listed.
import { h, mount } from '../core/dom.js';
import { card } from '../ui/misc.js';
import { chip } from '../ui/chip.js';
import { loading, errorBox } from '../ui/empty.js';
import { button } from '../ui/button.js';
import { lt } from '../learn/i18n.js';

const TONE = { problem: 'waiting', watch: 'info', ok: 'covered', none: 'neutral' };
const LABEL = () => ({
  problem: lt('Needs help'),
  watch: lt('May stutter'),
  ok: lt('Looks fine'),
  none: lt('No test yet'),
});

export default function supportNets(c) {
  if (!c.isStaff) return null;
  const box = h('div', { class: 'stack' }, loading());
  async function load() {
    try {
      const r = await c.api.get(`/api/v1/sessions/${c.sid}/l3/net-tests`);
      const labels = LABEL();
      mount(
        box,
        h('p', { class: 'hint' }, lt('Only learners who chose to share their connection tests appear here.')),
        r.learners.length
          ? h(
              'ul',
              { class: 'rows' },
              r.learners.map(x =>
                h(
                  'li',
                  {},
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', {}, h('strong', {}, x.name), ' ', chip(labels[x.level], TONE[x.level])),
                    x.report
                      ? h(
                          'div',
                          { class: 'small muted' },
                          lt('Delay {rtt} ms · down {down} kbps · up {up} kbps', {
                            rtt: x.report.rttMs ?? '–',
                            down: x.report.downKbps ?? '–',
                            up: x.report.upKbps ?? '–',
                          }),
                        )
                      : null,
                    h('div', { class: 'small' }, lt(x.hint)),
                    x.at ? h('div', { class: 'small muted' }, new Date(x.at).toLocaleString()) : null,
                  ),
                ),
              ),
            )
          : h('p', { class: 'muted' }, lt('Nobody has shared a connection test yet.')),
        r.notSharing
          ? h('p', { class: 'small muted' }, lt('{n} learners have not shared theirs.', { n: r.notSharing }))
          : null,
        button(lt('Refresh'), { small: true, onclick: load }),
      );
    } catch (e) {
      mount(box, errorBox(e, load));
    }
  }
  return { id: 'support-nets', title: lt('Connections'), el: box, start: load, shown: load };
}
