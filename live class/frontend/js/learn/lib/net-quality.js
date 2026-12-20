// Turns raw measurements (round-trip times, bytes and milliseconds, candidate types) into a plain verdict
// with advice a learner can act on. No DOM and no network: the screen measures, this decides.
import { clamp, round1 } from './time.js';

const median = a => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Round-trip samples in ms. The first sample is often slow (connection set-up), so it is dropped when there are enough.
export function summarizeRtt(samples) {
  const s = samples.filter(Number.isFinite);
  const use = s.length > 4 ? s.slice(1) : s;
  if (!use.length) return { n: 0, min: null, median: null, jitter: null, max: null };
  let diff = 0;
  for (let i = 1; i < use.length; i++) diff += Math.abs(use[i] - use[i - 1]);
  return {
    n: use.length,
    min: Math.min(...use),
    median: round1(median(use)),
    max: Math.max(...use),
    jitter: use.length > 1 ? round1(diff / (use.length - 1)) : 0,
  };
}

// bytes moved in `ms` milliseconds, as kilobits per second. Returns null for a non-measurement.
export const kbps = (bytes, ms) =>
  bytes > 0 && ms > 0 ? Math.round(((bytes * 8) / 1000 / ms) * 1000) : null;

// The best of several transfers is closer to the line's capability than the average, which includes slow starts.
export const bestKbps = transfers => {
  const v = transfers.map(t => kbps(t.bytes, t.ms)).filter(Boolean);
  return v.length ? Math.max(...v) : null;
};

export const NEEDS = { audioKbps: 40, videoKbps: 500, shareKbps: 600 };

export function classify({ rttMs, jitterMs = 0, downKbps = null, upKbps = null, relayOnly = false } = {}) {
  const issues = [];
  let score = 100;
  if (rttMs === null || rttMs === undefined)
    return {
      grade: 'bad',
      score: 0,
      issues: [{ code: 'no-data', text: 'We could not reach the server.' }],
      advice: ['Check that you are online, then run the test again.'],
      mode: 'audio',
      canSendVideo: false,
      canReceiveVideo: false,
      maxVideoTiles: 0,
    };
  if (rttMs > 600) {
    score -= 40;
    issues.push({ code: 'rtt-high', text: `Very slow response (${Math.round(rttMs)} ms).` });
  } else if (rttMs > 300) {
    score -= 25;
    issues.push({ code: 'rtt-slow', text: `Slow response (${Math.round(rttMs)} ms).` });
  } else if (rttMs > 150) {
    score -= 10;
    issues.push({ code: 'rtt-ok', text: `Response is a little slow (${Math.round(rttMs)} ms).` });
  }
  if (jitterMs > 120) {
    score -= 25;
    issues.push({ code: 'jitter-high', text: 'Your connection is very uneven, so sound may break up.' });
  } else if (jitterMs > 50) {
    score -= 12;
    issues.push({ code: 'jitter', text: 'Your connection is a little uneven.' });
  }
  if (downKbps !== null) {
    if (downKbps < NEEDS.audioKbps * 3) {
      score -= 40;
      issues.push({ code: 'down-very-low', text: `Download speed is very low (${downKbps} kbit/s).` });
    } else if (downKbps < 1000) {
      score -= 22;
      issues.push({ code: 'down-low', text: `Download speed is low (${downKbps} kbit/s).` });
    } else if (downKbps < 2500) score -= 8;
  }
  if (upKbps !== null) {
    if (upKbps < NEEDS.audioKbps * 2) {
      score -= 30;
      issues.push({
        code: 'up-very-low',
        text: `Upload speed is very low (${upKbps} kbit/s): your voice may not get through.`,
      });
    } else if (upKbps < NEEDS.videoKbps) {
      score -= 14;
      issues.push({
        code: 'up-low',
        text: `Upload speed is too low to send video comfortably (${upKbps} kbit/s).`,
      });
    }
  }
  if (relayOnly) {
    score -= 10;
    issues.push({
      code: 'relay-only',
      text: 'Your network blocks direct connections, so media has to go the long way round.',
    });
  }
  score = clamp(score, 0, 100);
  const grade = score >= 80 ? 'good' : score >= 60 ? 'fair' : score >= 35 ? 'poor' : 'bad';
  const audioOnly = grade === 'bad' || (downKbps !== null && downKbps < NEEDS.audioKbps * 4) || rttMs > 600;
  const saver =
    !audioOnly && (grade === 'poor' || grade === 'fair' || (upKbps !== null && upKbps < NEEDS.videoKbps));
  const mode = audioOnly ? 'audio' : saver ? 'saver' : 'full';
  const canSendVideo = mode === 'full' && (upKbps === null || upKbps >= NEEDS.videoKbps);
  const advice = [];
  if (mode === 'audio')
    advice.push(
      'Use sound only. Keep your camera off and watch the shared notes for what the trainer shows.',
    );
  if (mode === 'saver') advice.push('Switch on data saver so you receive fewer videos.');
  if (!canSendVideo && mode !== 'audio') advice.push('Keep your camera off unless your trainer asks for it.');
  if (jitterMs > 50)
    advice.push(
      'Move closer to your router or stand where signal is stronger, and close other apps that use data.',
    );
  if (relayOnly) advice.push("If you are on a college or office network, try your phone's data instead.");
  if (grade === 'good') advice.push('Your connection is fine for a live class.');
  return {
    grade,
    score,
    issues,
    advice,
    mode,
    canSendVideo,
    canReceiveVideo: mode !== 'audio',
    maxVideoTiles: mode === 'full' ? 8 : mode === 'saver' ? 2 : 0,
  };
}

// Which kinds of network address the browser found. A browser with no "srflx" cannot reach the STUN server, and one
// with only "relay" candidates can only connect through a relay.
export function candidateKinds(candidates) {
  const kinds = { host: false, srflx: false, relay: false };
  for (const c of candidates) {
    const m = / typ (host|srflx|relay|prflx)/.exec(typeof c === 'string' ? c : c?.candidate || '');
    if (m) kinds[m[1] === 'prflx' ? 'srflx' : m[1]] = true;
  }
  return kinds;
}

export const relayOnly = k => !!k.relay && !k.host && !k.srflx;
export const stunBlocked = k => k.host && !k.srflx && !k.relay;

// How many other people's video this line can send to at once in a mesh call.
export const meshPeers = (upKbps, perStreamKbps = NEEDS.videoKbps) =>
  upKbps ? Math.max(0, Math.floor((upKbps * 0.8) / perStreamKbps)) : 0;

export function trend(history) {
  const scored = history.filter(h => h.rttMs !== null && h.downKbps !== null);
  if (scored.length < 3) return { word: 'Not enough tests yet', direction: 0 };
  const half = Math.floor(scored.length / 2);
  const recent = scored.slice(0, half);
  const older = scored.slice(half);
  const avg = (a, k) => a.reduce((s, x) => s + x[k], 0) / a.length;
  const d = (avg(recent, 'downKbps') - avg(older, 'downKbps')) / Math.max(1, avg(older, 'downKbps'));
  if (d > 0.2) return { word: 'Getting faster', direction: 1 };
  if (d < -0.2) return { word: 'Getting slower', direction: -1 };
  return { word: 'About the same', direction: 0 };
}

export function shareText({ grade, rttMs, downKbps, upKbps, mode }, name = '') {
  const parts = [`${name ? name + ': ' : ''}my connection test says ${grade}.`];
  if (rttMs !== null) parts.push(`Response ${Math.round(rttMs)} ms.`);
  if (downKbps !== null) parts.push(`Download ${downKbps} kbit/s.`);
  if (upKbps !== null) parts.push(`Upload ${upKbps} kbit/s.`);
  parts.push(
    mode === 'audio'
      ? 'I will join with sound only.'
      : mode === 'saver'
        ? 'I will use data saver.'
        : 'I can use full video.',
  );
  return parts.join(' ');
}
