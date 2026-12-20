// Connection test: measures response time, download and upload against the college server, checks what kind of
// connection the browser can make for the live room, and says in plain words what to do about it.
// A result can be applied to the data-saver setting, copied to send to a trainer, and is kept for a trend.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { pageHead, card } from '../../ui/misc.js';
import { banner } from '../../ui/banner.js';
import { button } from '../../ui/button.js';
import { loading, empty } from '../../ui/empty.js';
import { toast } from '../../ui/toast.js';
import { sparkline } from '../../ui/charts.js';
import { lt } from '../../learn/i18n.js';
import { metric, toneChip, loadLimits } from '../../learn/common.js';
import { setLearnerPrefs } from '../../learn/prefs-sync.js';
import { readConnection } from '../../learn/lib/data-saver.js';
import {
  summarizeRtt,
  bestKbps,
  classify,
  candidateKinds,
  relayOnly,
  stunBlocked,
  meshPeers,
  trend,
  shareText,
} from '../../learn/lib/net-quality.js';

const GRADE_TONE = { good: 'covered', fair: 'waiting', poor: 'waiting', bad: 'problem' };
const GRADE_WORD = { good: 'Good', fair: 'Fair', poor: 'Poor', bad: 'Very poor' };
const MODE_WORD = { full: 'Full video', saver: 'Data saver', audio: 'Sound only' };

const now = () => performance.now();

async function timeIt(fn) {
  const t0 = now();
  await fn();
  return now() - t0;
}

async function measurePing(onStep) {
  const samples = [];
  for (let i = 0; i < 8; i++) {
    try {
      samples.push(await timeIt(() => api.get('/api/v1/learner/net/ping')));
    } catch {
      samples.push(NaN);
    }
    onStep(i + 1, 8);
  }
  return summarizeRtt(samples);
}

async function measureDown(onStep) {
  const sizes = [32, 128, 512];
  const transfers = [];
  for (const [i, kb] of sizes.entries()) {
    try {
      const ms = await timeIt(() => api.get(`/api/v1/learner/net/download?kb=${kb}`));
      transfers.push({ bytes: kb * 1024, ms });
    } catch {
      /* a failed transfer is simply not counted */
    }
    onStep(i + 1, sizes.length);
  }
  return bestKbps(transfers);
}

async function measureUp(onStep) {
  const sizes = [32, 96, 192];
  const transfers = [];
  for (const [i, kb] of sizes.entries()) {
    try {
      const pad = 'u'.repeat(kb * 1024);
      const ms = await timeIt(() => api.post('/api/v1/learner/net/upload', { pad }));
      transfers.push({ bytes: kb * 1024, ms });
    } catch {
      /* not counted */
    }
    onStep(i + 1, sizes.length);
  }
  return bestKbps(transfers);
}

// Gathers the kinds of network address the browser can use for a call. Stops after a few seconds.
async function gatherCandidates(iceServers, ms = 4000) {
  if (typeof RTCPeerConnection === 'undefined')
    return { supported: false, kinds: { host: false, srflx: false, relay: false } };
  const pc = new RTCPeerConnection({ iceServers });
  const found = [];
  pc.createDataChannel('probe');
  const done = new Promise(resolve => {
    const stop = setTimeout(resolve, ms);
    pc.onicecandidate = e => {
      if (!e.candidate) {
        clearTimeout(stop);
        resolve();
      } else found.push(e.candidate.candidate);
    };
  });
  try {
    await pc.setLocalDescription(await pc.createOffer());
    await done;
  } catch {
    /* some privacy modes block this: reported as no candidates */
  }
  pc.close();
  return { supported: true, kinds: candidateKinds(found) };
}

async function readBattery() {
  try {
    const b = await navigator.getBattery?.();
    return b ? { level: Math.round(b.level * 100), charging: b.charging } : null;
  } catch {
    return null;
  }
}

function stepList(steps) {
  const items = steps.map(s =>
    h(
      'li',
      { class: 'cx-step', dataset: { id: s.id } },
      h('span', { class: 'cx-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'grow' }, s.label),
      h('span', { class: 'cx-state small muted' }, lt('Waiting')),
    ),
  );
  const el = h('ol', { class: 'cx-steps', 'aria-live': 'polite' }, items);
  const set = (id, state, extra = '') => {
    const li = el.querySelector(`[data-id="${id}"]`);
    li.className = 'cx-step is-' + state;
    li.querySelector('.cx-state').textContent =
      extra || (state === 'run' ? lt('Testing…') : state === 'done' ? lt('Done') : lt('Waiting'));
  };
  return { el, set };
}

function resultCard(res, mode, onApply) {
  const verdict = res.verdict;
  const apply = button(
    mode === 'full' ? lt('Keep full video on') : lt('Use {mode} in classes', { mode: lt(MODE_WORD[mode]) }),
    {
      kind: 'primary',
      icon: 'check',
      onclick: () => {
        onApply();
      },
    },
  );
  return card(
    lt('Your result'),
    h(
      'div',
      { class: 'stack' },
      h(
        'div',
        { class: 'cx-verdict' },
        h(
          'span',
          { class: ['chip', 'chip-lg', toneChip(GRADE_TONE[verdict.grade])] },
          icon(verdict.grade === 'good' ? 'check-circle' : 'alert', { size: 18 }),
          lt(GRADE_WORD[verdict.grade]),
        ),
        h('span', { class: 'small muted' }, lt('Score {n} of 100', { n: verdict.score })),
      ),
      h(
        'div',
        { class: 'metrics' },
        metric(lt('Response time'), res.rttMs === null ? '—' : `${Math.round(res.rttMs)} ms`, {
          iconName: 'clock',
          hint: res.jitterMs === null ? '' : lt('Unevenness {n} ms', { n: Math.round(res.jitterMs) }),
        }),
        metric(lt('Download'), res.downKbps === null ? '—' : `${(res.downKbps / 1000).toFixed(1)} Mbit/s`, {
          iconName: 'download',
        }),
        metric(lt('Upload'), res.upKbps === null ? '—' : `${(res.upKbps / 1000).toFixed(1)} Mbit/s`, {
          iconName: 'upload',
        }),
        metric(lt('Best mode'), lt(MODE_WORD[mode]), {
          iconName: 'signal',
          hint: verdict.canSendVideo ? lt('You can send video') : lt('Keep your camera off'),
        }),
      ),
      verdict.issues.length
        ? h(
            'ul',
            { class: 'cx-issues' },
            verdict.issues.map(i => h('li', {}, icon('alert', { size: 16 }), ' ', i.text)),
          )
        : null,
      h(
        'div',
        {},
        h('h3', {}, lt('What to do')),
        h(
          'ul',
          { class: 'cx-advice' },
          verdict.advice.map(a => h('li', {}, a)),
        ),
      ),
      res.mesh !== null
        ? h(
            'p',
            { class: 'small muted' },
            lt(
              'Your upload can carry video to about {n} people at once. Class calls use direct connections between participants, so keeping your camera off helps everyone.',
              { n: res.mesh },
            ),
          )
        : null,
      h(
        'div',
        { class: 'row wrap' },
        apply,
        button(lt('Copy a note for my trainer'), {
          icon: 'message',
          onclick: async () => {
            const text = shareText({ ...res, grade: verdict.grade, mode });
            try {
              await navigator.clipboard.writeText(text);
              toast(lt('Copied. Paste it into a message to your trainer.'), { tone: 'success' });
            } catch {
              toast(text, { ms: 15000 });
            }
          },
        }),
      ),
    ),
  );
}

function historyCard(items) {
  if (!items.length)
    return card(
      lt('Earlier tests'),
      empty({
        icon: 'signal',
        title: lt('No earlier tests'),
        text: lt(
          'Run the test from different places, like home and college, to see where your connection is best.',
        ),
      }),
    );
  const t = trend(items);
  const downs = [...items].reverse().map(i => (i.downKbps ?? 0) / 1000);
  return card(
    lt('Earlier tests'),
    h(
      'div',
      { class: 'stack' },
      h(
        'div',
        { class: 'row wrap between' },
        h('span', {}, lt(t.word)),
        downs.length > 1 ? sparkline(downs, { width: 200, height: 40 }) : null,
      ),
      h(
        'div',
        { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Table, scrolls sideways' },
        h(
          'table',
          { class: 'table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              [lt('When'), lt('Response'), lt('Download'), lt('Upload'), lt('Result')].map(x =>
                h('th', { scope: 'col' }, x),
              ),
            ),
          ),
          h(
            'tbody',
            {},
            items
              .slice(0, 8)
              .map(i =>
                h(
                  'tr',
                  {},
                  h('td', { class: 'nowrap' }, fmtDateTime(i.at)),
                  h('td', {}, i.rttMs === null ? '—' : `${Math.round(i.rttMs)} ms`),
                  h('td', {}, i.downKbps === null ? '—' : `${(i.downKbps / 1000).toFixed(1)} Mbit/s`),
                  h('td', {}, i.upKbps === null ? '—' : `${(i.upKbps / 1000).toFixed(1)} Mbit/s`),
                  h('td', {}, i.verdict ? lt(GRADE_WORD[i.verdict]) : '—'),
                ),
              ),
          ),
        ),
      ),
    ),
  );
}

export default async function connectionView({ root }) {
  const body = h('div', { class: 'stack' });
  root.append(
    pageHead({
      title: lt('Connection test'),
      lede: lt(
        'Find out before class whether your connection is good enough, and what to change if it is not.',
      ),
    }),
    body,
  );
  const out = h('div', { class: 'stack' });
  const hist = h('div', {});
  const runBtn = button(lt('Start the test'), { kind: 'primary', icon: 'play', onclick: () => run() });
  const hint = readConnection();
  mount(
    body,
    card(
      lt('Run the test'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          {},
          lt('It takes about 20 seconds and uses under 2 MB of data. Stay on this page while it runs.'),
        ),
        hint.saveData
          ? banner(
              'info',
              lt('Data saver is on in your browser'),
              lt('Results may look lower than your real speed.'),
            )
          : null,
        runBtn,
      ),
    ),
    out,
    hist,
  );

  const loadHistory = async () => {
    try {
      const r = await api.get('/api/v1/learner/net/history');
      mount(hist, historyCard(r.results));
    } catch {
      mount(hist);
    }
  };

  async function run() {
    runBtn.disabled = true;
    const steps = stepList([
      { id: 'ping', label: lt('Response time') },
      { id: 'down', label: lt('Download speed') },
      { id: 'up', label: lt('Upload speed') },
      { id: 'rtc', label: lt('Live room connection') },
    ]);
    mount(out, card(lt('Testing'), steps.el));
    try {
      steps.set('ping', 'run');
      const rtt = await measurePing((i, n) => steps.set('ping', 'run', `${i}/${n}`));
      steps.set('ping', 'done', rtt.median === null ? lt('No answer') : `${Math.round(rtt.median)} ms`);
      steps.set('down', 'run');
      const down = await measureDown((i, n) => steps.set('down', 'run', `${i}/${n}`));
      steps.set('down', 'done', down ? `${(down / 1000).toFixed(1)} Mbit/s` : lt('Failed'));
      steps.set('up', 'run');
      const up = await measureUp((i, n) => steps.set('up', 'run', `${i}/${n}`));
      steps.set('up', 'done', up ? `${(up / 1000).toFixed(1)} Mbit/s` : lt('Failed'));
      steps.set('rtc', 'run');
      let ice = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], relayConfigured: false };
      try {
        ice = await api.get('/api/v1/learner/net/ice');
      } catch {
        /* the default is used */
      }
      const rtc = await gatherCandidates(ice.iceServers);
      steps.set(
        'rtc',
        'done',
        !rtc.supported
          ? lt('Not supported')
          : rtc.kinds.srflx
            ? lt('Direct connection possible')
            : relayOnly(rtc.kinds)
              ? lt('Relay only')
              : stunBlocked(rtc.kinds)
                ? lt('Blocked')
                : lt('Limited'),
      );
      const conn = readConnection();
      const verdict = classify({
        rttMs: rtt.median,
        jitterMs: rtt.jitter ?? 0,
        downKbps: down,
        upKbps: up,
        relayOnly: relayOnly(rtc.kinds),
      });
      const limits = await loadLimits();
      const res = {
        rttMs: rtt.median,
        jitterMs: rtt.jitter,
        downKbps: down,
        upKbps: up,
        verdict,
        mesh: up ? Math.min(meshPeers(up), Math.max(0, limits.maxParticipants - 1)) : null,
      };
      const battery = await readBattery();
      mount(
        out,
        resultCard(res, verdict.mode, () => {
          setLearnerPrefs({ dataSaver: verdict.mode === 'full' ? 'off' : 'on' });
          toast(
            verdict.mode === 'full'
              ? lt('Full video stays on when your connection allows it.')
              : lt('Data saver is on for your classes.'),
            { tone: 'success' },
          );
        }),
        stunBlocked(rtc.kinds)
          ? banner(
              'waiting',
              lt('Your network may block live calls'),
              lt(
                'Your browser found no public address. If audio fails in class, try mobile data or another network.',
              ),
            )
          : null,
        battery && battery.level < 20 && !battery.charging
          ? banner(
              'info',
              lt('Your battery is low'),
              lt('Plug in before a long class, or use sound only to save power.'),
            )
          : null,
      );
      await api
        .post('/api/v1/learner/net/report', {
          rttMs: rtt.median,
          jitterMs: rtt.jitter,
          downKbps: down,
          upKbps: up,
          verdict: verdict.grade,
          effectiveType: conn.effectiveType,
          candidates: rtc.kinds,
        })
        .catch(() => {});
      await loadHistory();
    } catch (e) {
      mount(
        out,
        banner(
          'problem',
          lt('The test could not finish'),
          e.plain || lt('Check that you are online, then try again.'),
        ),
      );
    }
    runBtn.disabled = false;
    runBtn.querySelector('span').textContent = lt('Run it again');
  }

  mount(hist, loading());
  await loadHistory();
}
