// Decide how much video to receive. Many learners are on mobile data that is paid for by the megabyte, so the
// room adapts: the learner's own choice wins, then the browser's data-saver flag, then the measured connection.

const SLOW = new Set(['slow-2g', '2g']);

export function chooseProfile({
  pref = 'auto',
  effectiveType = '4g',
  downlinkMbps = null,
  saveData = false,
  rttMs = null,
  batteryLow = false,
  hiddenTab = false,
} = {}) {
  if (pref === 'on') return profile('saver', 'You chose data saver.');
  if (pref === 'off')
    return hiddenTab
      ? profile('audio', 'The tab is in the background.')
      : profile('full', 'Data saver is off.');
  if (hiddenTab) return profile('audio', 'The tab is in the background, so video is paused.');
  if (SLOW.has(effectiveType) || (downlinkMbps !== null && downlinkMbps < 0.4))
    return profile('audio', 'Your connection is very slow, so only sound is used.');
  if (saveData) return profile('saver', 'Your browser has data saver switched on.');
  if (
    effectiveType === '3g' ||
    (downlinkMbps !== null && downlinkMbps < 1.5) ||
    (rttMs !== null && rttMs > 600)
  )
    return profile('saver', 'Your connection is slow, so fewer videos are shown.');
  if (batteryLow) return profile('saver', 'Your battery is low, so fewer videos are shown.');
  return profile('full', 'Your connection is good.');
}

function profile(mode, reason) {
  const table = {
    full: { receiveVideo: true, maxVideoTiles: 8, sendVideoAllowed: true, thumbnailOnly: false },
    saver: { receiveVideo: true, maxVideoTiles: 2, sendVideoAllowed: false, thumbnailOnly: true },
    audio: { receiveVideo: false, maxVideoTiles: 0, sendVideoAllowed: false, thumbnailOnly: true },
  };
  return { mode, reason, ...table[mode] };
}

// Rough megabytes used per hour for the person's own downloads. Audio 24 kbit/s per speaker (Opus voice),
// video tiles about 350 kbit/s each at the platform's saver size and 900 kbit/s at full size.
export function estimateMbPerHour(p, { speakers = 1, screenShare = false } = {}) {
  const audioKbps = 24 * Math.max(1, speakers);
  const tileKbps = p.mode === 'full' ? 900 : p.mode === 'saver' ? 350 : 0;
  const videoKbps = tileKbps * p.maxVideoTiles;
  const shareKbps = screenShare && p.receiveVideo ? 600 : 0;
  const kbps = audioKbps + videoKbps + shareKbps;
  return Math.round(((kbps * 3600) / 8 / 1000) * 10) / 10;
}

export function describeUsage(mb) {
  if (mb < 20) return 'Very light: about the same as a few web pages.';
  if (mb < 100) return 'Light: roughly the size of a few photos.';
  if (mb < 400) return 'Moderate: about a short video clip.';
  return 'Heavy: use Wi-Fi if you can.';
}

// Reads the browser's connection hints where they exist (not available in every browser).
export function readConnection(nav = typeof navigator === 'undefined' ? {} : navigator) {
  const c = nav.connection || nav.mozConnection || nav.webkitConnection || {};
  return {
    effectiveType: c.effectiveType || '4g',
    downlinkMbps: typeof c.downlink === 'number' ? c.downlink : null,
    rttMs: typeof c.rtt === 'number' ? c.rtt : null,
    saveData: !!c.saveData,
  };
}
