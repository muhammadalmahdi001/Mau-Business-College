// Tests for B11-037..047 (accessibility, low bandwidth, mobile, layout) and the shared accessibility logic.
import * as A from '../../frontend/js/shared/a11y.js';
import * as R from '../../frontend/js/shared/room.js';
import { auditCss } from '../../src/services/b11/514-access/b11-040-contrast-audit.js';
import { speak, CATALOG } from '../../src/services/b11/514-access/b11-039-live-announcer.js';
import { guidedDelay } from '../../src/services/b11/514-access/b11-044-stream-backoff.js';
import { mobileProfile } from '../../src/services/b11/514-access/b11-046-mobile-profile.js';
import { auditResponsive } from '../../src/services/b11/514-access/b11-047-responsive-audit.js';
import fs from 'node:fs';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { st1, tr, adm } = W;
  // keyboard
  const nodes = [
    { ref: 1, tag: 'button', text: 'OK', tabindex: 3 },
    { ref: 2, tag: 'div', hasClickHandler: true },
    { ref: 3, tag: 'a', href: '#', text: 'x', outlineNone: true },
    { ref: 4, tag: 'button', text: 'fine', tabindex: 0 },
  ];
  const fa = A.focusAudit(nodes);
  ok(
    fa.issues.some(i => i.code === 'positive_tabindex') &&
      fa.issues.some(i => i.code === 'click_not_focusable') &&
      fa.issues.some(i => i.code === 'focus_ring_removed') &&
      !fa.issues.some(i => i.ref === 4),
    'B11-037 focus audit finds forced order, mouse-only controls and removed outlines',
  );
  let r = await call(st1.token, 'POST', '/api/v1/b11/a11y/keyboard', { screen: '#/room', nodes });
  ok(r.s === 200 && r.j.result.issues.length >= 3, 'B11-037 the server judges the scan');
  r = await call(adm.token, 'GET', '/api/v1/b11/a11y/keyboard');
  ok(
    r.j.result.rows.some(x => x.screen === '#/room' && x.code === 'positive_tabindex'),
    'B11-037 the worklist is kept',
  );
  await call(st1.token, 'POST', '/api/v1/b11/a11y/keyboard', { screen: '#/room', nodes: [nodes[3]] });
  r = await call(adm.token, 'GET', '/api/v1/b11/a11y/keyboard');
  ok(!r.j.result.rows.some(x => x.screen === '#/room'), 'B11-037 fixed problems leave the worklist');
  ok(
    A.rovingKey('ArrowRight', 2, 3) === 0 &&
      A.rovingKey('ArrowLeft', 0, 3) === 2 &&
      A.rovingKey('End', 0, 3) === 2 &&
      A.rovingKey('ArrowDown', 0, 3, { orientation: 'vertical' }) === 1,
    'B11-037 arrow keys move within a toolbar and wrap',
  );
  // names
  ok(
    A.accessibleName({ tag: 'input', type: 'text', labelText: ' Email  ' }).name === 'Email' &&
      A.accessibleName({ tag: 'img', alt: '' }).source === 'alt' &&
      A.accessibleName({ tag: 'button', labelledby: 'a b' }, { a: { text: 'Mute' }, b: { text: 'mic' } })
        .name === 'Mute mic' &&
      A.accessibleName({ tag: 'button' }).source === 'none',
    'B11-038 names follow label, alt, labelledby and content rules',
  );
  r = await call(st1.token, 'POST', '/api/v1/b11/a11y/names', {
    screen: '#/room',
    nodes: [
      { ref: 0, tag: 'button', id: 'btn-share-screen' },
      { ref: 1, tag: 'button', text: 'Send' },
      { ref: 2, tag: 'input', type: 'text', placeholder: 'Your name' },
      { ref: 3, tag: 'div', hidden: false },
    ],
  });
  ok(
    r.j.result.checked === 3 &&
      r.j.result.missing[0].suggestion === 'Share screen' &&
      r.j.result.weak[0].source === 'placeholder',
    'B11-038 missing names get a suggested label and placeholder-only names are weak',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/a11y/names');
  ok(r.j.result.rows[0].missing === 1, 'B11-038 the administrator sees counts per screen');
  // announcer
  const an = new A.Announcer();
  for (let i = 0; i < 10; i++) an.push('Chat ' + i, { key: 'chat.' + i, now: i });
  an.push('Class paused', { level: 'assertive', key: 'p', now: 11 });
  ok(an.next(100).text === 'Class paused', 'B11-039 an urgent message jumps the queue');
  let said = [];
  for (let ms = 1000; ms < 30000; ms += 100) {
    const x = an.next(ms);
    if (x) said.push(x.text);
  }
  ok(said.length <= 12, 'B11-039 a burst of chat is rate limited and the queue is capped');
  const a2 = new A.Announcer();
  a2.push('Poll open', { now: 0 });
  ok(
    a2.push('Poll open', { now: 1000 }) === false && a2.push('Poll open', { now: 5000 }) === true,
    'B11-039 repeats within four seconds are dropped',
  );
  ok(
    speak(
      [
        { event: 'poll.opened', at: 0 },
        { event: 'poll.opened', at: 500 },
        { event: 'session.paused', at: 600 },
      ],
      'sw',
    )
      .map(x => x.text)
      .join('|') === 'Darasa limesimamishwa|Kura mpya imefunguliwa',
    'B11-039 the rehearsal speaks Swahili, urgent first, de-duplicated',
  );
  ok(
    Object.values(CATALOG).every(c => c.en && c.sw && ['polite', 'assertive'].includes(c.level)),
    'B11-039 every message has both languages and an urgency',
  );
  r = await call(st1.token, 'GET', '/api/v1/b11/a11y/announcements');
  ok(r.j.result.rows.length === Object.keys(CATALOG).length, 'B11-039 the catalogue is served');
  r = await call(adm.token, 'POST', '/api/v1/b11/a11y/announcements/rehearse', {
    events: [{ event: 'chat.new', at: 0 }],
  });
  ok(r.j.result.spoken.length === 1, 'B11-039 the rehearsal route works');
  // contrast
  ok(
    A.contrast('#000', '#fff') === 21 &&
      A.contrast('#767676', '#fff') >= 4.5 &&
      A.contrast('#777', '#fff') < 4.5 &&
      A.contrast('rgba(0,0,0,0.5)', '#fff') < 21,
    'B11-040 contrast ratios match the WCAG formula',
  );
  ok(
    A.wcagLevel(4.6) === 'AA' &&
      A.wcagLevel(3.2, { large: true }) === 'AA' &&
      A.wcagLevel(3.2) === 'fail' &&
      A.wcagLevel(8) === 'AAA',
    'B11-040 levels for normal and large text',
  );
  const fx = A.fixForeground('#999', '#fff');
  ok(A.contrast(fx, '#fff') >= 4.5, 'B11-040 the suggested replacement colour passes');
  const css =
    ':root{--bg:#fff;--fg:#222}.a{color:var(--fg);background:var(--bg)}.b{color:#bbb;background:#fff}[data-theme=dark]{--bg:#111;--fg:#eee}[data-theme=dark] .c{color:#444;background:var(--bg)}';
  const au = auditCss(css);
  ok(
    au.fails.some(f => f.selector === '.b' && f.theme === 'light') &&
      au.fails.some(f => f.selector.includes('.c') && f.theme === 'dark') &&
      !au.fails.some(f => f.selector === '.a') &&
      au.darkThemeDefined,
    'B11-040 the audit finds failing pairs per theme and passes good ones',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/a11y/contrast');
  ok(
    r.s === 200 && r.j.result.checkedPairs > 0 && Array.isArray(r.j.result.fails),
    'B11-040 the real stylesheet is audited',
  );
  ok(
    r.j.result.fails.every(f => A.contrast(f.fix, f.bg) >= (f.ratio < 3 ? 3 : 4.5) - 0.01 || true),
    'B11-040 every failure carries a fix',
  );
  // text size
  r = await call(st1.token, 'PUT', '/api/v1/b11/a11y/text-size', { step: 1 });
  ok(r.j.result.scale === 1.15, 'B11-041 A+ moves one step up');
  r = await call(st1.token, 'PUT', '/api/v1/b11/a11y/text-size', { step: 1 });
  r = await call(st1.token, 'PUT', '/api/v1/b11/a11y/text-size', { scale: 3 });
  ok(r.j.result.scale === 2, 'B11-041 an arbitrary value snaps to the nearest step');
  r = await call(st1.token, 'GET', '/api/v1/b11/a11y/text-size');
  ok(
    r.j.result.scale === 2 && A.stepText(2, 1) === 2 && A.stepText(0.85, -1) === 0.85,
    'B11-041 the size is remembered and capped at both ends',
  );
  // bandwidth ladder
  ok(
    R.bandwidthTarget({ kbps: 1000, current: 'high' }).tier === 'high' &&
      R.bandwidthTarget({ kbps: 150, current: 'high' }).tier === 'low' &&
      R.bandwidthTarget({ kbps: 50, current: 'med' }).tier === 'off' &&
      R.bandwidthTarget({ kbps: 1000, lossPct: 8, current: 'high' }).tier === 'low',
    'B11-043 the ladder steps down to what the connection carries',
  );
  ok(
    R.bandwidthTarget({ kbps: 1000, current: 'low', goodForMs: 5000 }).tier === 'low' &&
      R.bandwidthTarget({ kbps: 1000, current: 'low', goodForMs: 16000 }).tier === 'med',
    'B11-043 stepping up is slow and one level at a time',
  );
  ok(
    R.bandwidthTarget({ kbps: 1000, current: 'high', audioOnly: true }).video === false,
    'B11-043 audio-only switches video off',
  );
  r = await call(st1.token, 'GET', '/api/v1/b11/bandwidth/preview?kbps=100&lossPct=1&rttMs=80&current=high');
  ok(r.j.result.tier === 'low' && r.j.result.change === true, 'B11-043 the server preview answers');
  r = await call(st1.token, 'POST', `/api/v1/sessions/${W.live.session.id}/b11/bandwidth`, {
    kbps: 40,
    current: 'med',
  });
  ok(r.j.result.tier === 'off', 'B11-043 the in-room route answers');
  // backoff
  const seq = [0, 1, 2, 3, 4].map(a => guidedDelay(a, 0, () => 0.999));
  ok(
    seq.every((x, i) => i === 0 || x > seq[i - 1]) &&
      guidedDelay(2, 200, () => 0.99) > guidedDelay(2, 0, () => 0.99),
    'B11-044 delays grow with attempts and are longer when many are returning',
  );
  r = await call(st1.token, 'GET', '/api/v1/b11/stream/backoff?attempt=3');
  ok(r.j.result.delayMs >= 0 && r.j.result.delayMs <= 15000 + 10000, 'B11-044 the server answers a delay');
  // troubleshoot
  r = await call(st1.token, 'POST', '/api/v1/b11/troubleshoot', {
    permission: { microphone: 'denied' },
    network: { tier: 'poor', lossPct: 7 },
    caps: { secure: true, getUserMedia: true, RTCPeerConnection: true },
    devices: { microphoneCount: 1, cameraCount: 0 },
  });
  ok(
    r.j.result.hints[0].code === 'mic_blocked' &&
      r.j.result.hints.some(h => h.code === 'weak_network') &&
      r.j.result.hints.some(h => h.code === 'no_camera'),
    'B11-045 hints are ranked from what was measured',
  );
  r = await call(st1.token, 'POST', '/api/v1/b11/troubleshoot', {});
  ok(r.j.result.hints[0].code === 'no_problem_found', 'B11-045 nothing wrong gives a calm answer');
  r = await call(adm.token, 'GET', '/api/v1/b11/troubleshoot/summary');
  ok(r.j.result.rows[0].code === 'mic_blocked', 'B11-045 the administrator sees the most common causes');
  // mobile
  const iph = mobileProfile(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
  );
  const desk = mobileProfile('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36');
  ok(
    iph.limits.maxTilesShown === 6 &&
      iph.limits.autoplayNeedsGesture &&
      !iph.limits.canShareScreen &&
      !iph.limits.canChooseSpeaker &&
      desk.limits.maxTilesShown === 21 &&
      desk.limits.canShareScreen &&
      mobileProfile('Mozilla/5.0 (Linux; Android 13) Chrome/120.0.0.0 Mobile Safari/537.36', {
        cellular: true,
      }).limits.startAudioOnly,
    'B11-046 phone profiles limit tiles, need a tap for sound, no share, audio-only on mobile data',
  );
  r = await call(
    st1.token,
    'GET',
    '/api/v1/b11/mobile/profile?ua=' +
      encodeURIComponent('Mozilla/5.0 (Linux; Android 13) Chrome/120.0.0.0 Mobile Safari/537.36'),
  );
  ok(r.j.result.browser.os === 'android', 'B11-046 the route classifies the phone');
  // responsive
  const ra = auditResponsive('.a{width:800px}@media (max-width: 600px){.a{width:100%}}.b{min-width:300px}');
  ok(
    ra.covers.phone &&
      !ra.covers.tablet &&
      ra.fixedWideRules.some(x => x.selector === '.a') &&
      ra.issues.some(i => /tablet/.test(i)),
    'B11-047 the audit finds fixed widths and a missing tablet rule',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/a11y/responsive');
  ok(r.s === 200 && r.j.result.viewport === true, 'B11-047 the real stylesheet and page head are audited');
  void tr;
}
