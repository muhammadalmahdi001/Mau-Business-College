import test from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../../frontend/js/shared/video-quality.js';

test('a 1 Mbps student never needs one stream per viewer', () => {
  const viewers = Array.from({ length: 8 }, (_, i) => ({
    id: 'u' + i,
    want: 360,
    priority: i === 0 ? 3 : 0,
  }));
  const p = Q.meshPlan({ uplinkKbps: 1000, viewers });
  assert.ok(p.usedKbps <= 1000, 'total ' + p.usedKbps);
  assert.ok(p.perViewer.filter(v => v.height).length <= 4);
  assert.equal(p.perViewer.find(v => v.id === 'u0').height, Math.max(...p.perViewer.map(v => v.height)));
  assert.ok(p.audioOnlyFor.length >= 4);
});
test('SFU publish plan: one stream, layers fit the uplink', () => {
  for (const up of [150, 400, 1000, 3000, 20000]) {
    const p = Q.publishPlan({ uplinkKbps: up });
    assert.ok(p.totalKbps <= up * Q.SAFETY, up + ' => ' + p.totalKbps);
  }
  assert.equal(Q.publishPlan({ uplinkKbps: 60 }).audioOnly, true);
  assert.equal(Q.publishPlan({ uplinkKbps: 20000, choice: 720 }).topHeight, 720);
  assert.ok(Q.publishPlan({ uplinkKbps: 20000 }).topHeight >= 1440);
});
test('receiver protects screen share first and pauses thumbnails when poor', () => {
  const tiles = [
    { id: 's', kind: 'screen' },
    { id: 'a', kind: 'strip' },
    { id: 'b', kind: 'thumb' },
    { id: 'c', kind: 'thumb' },
  ];
  const poor = Q.receivePlan({ downlinkKbps: 700, tiles });
  assert.ok(poor.heights.s >= 480);
  const rich = Q.receivePlan({ downlinkKbps: 20000, tiles });
  assert.equal(rich.heights.s, 1080);
  const capped = Q.receivePlan({ downlinkKbps: 20000, tiles, choice: 240 });
  assert.ok(Math.max(...Object.values(capped.heights)) <= 240);
  const tiny = Q.receivePlan({ downlinkKbps: 150, tiles });
  assert.ok(tiny.pausedIds.length >= 2);
});
test('choices normalise and ladder is complete', () => {
  assert.deepEqual(Q.HEIGHTS, [144, 240, 360, 480, 720, 1080, 1440, 2160]);
  assert.equal(Q.normalizeHeight(500), 480);
  assert.equal(Q.ceilingFromChoice('auto', 300), 144 <= 300 ? Q.affordableHeight(300 * Q.SAFETY) : 144);
  const sp = Q.senderParams(240, 720);
  assert.ok(sp.scaleResolutionDownBy === 3 && sp.maxBitrate === 180000);
});

import { gateStep } from '../../frontend/js/shared/voice-clean.js';
test('noise gate stays shut for steady noise and opens for speech', () => {
  let st = null,
    t = 0,
    opened = 0;
  for (let i = 0; i < 300; i++) {
    t += 20;
    st = gateStep(st, -58 + (i % 3), t);
    if (st.open) opened++;
  }
  assert.equal(opened, 0, 'steady fan noise must not open the gate');
  for (let i = 0; i < 20; i++) {
    t += 20;
    st = gateStep(st, -30, t);
  }
  assert.equal(st.open, true, 'speech opens it');
  for (let i = 0; i < 5; i++) {
    t += 20;
    st = gateStep(st, -60, t);
  }
  assert.equal(st.open, true, 'holds briefly so word endings are kept');
  for (let i = 0; i < 40; i++) {
    t += 20;
    st = gateStep(st, -60, t);
  }
  assert.equal(st.open, false, 'closes after the hold');
});
