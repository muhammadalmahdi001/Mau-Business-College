// B9-132 client: feature detection report, sent once per page load.
export const detect = (w = window) => ({
  webrtc: !!w.RTCPeerConnection,
  mediaRecorder: !!w.MediaRecorder,
  eventSource: !!w.EventSource,
  webCrypto: !!(w.crypto && w.crypto.subtle),
  indexedDb: !!w.indexedDB,
  fetchStreams: typeof w.ReadableStream === 'function' && typeof w.Response === 'function',
  esModules: 'noModule' in HTMLScriptElement.prototype,
  screenCapture: !!(w.navigator.mediaDevices && w.navigator.mediaDevices.getDisplayMedia),
  frameCallback: 'requestVideoFrameCallback' in HTMLVideoElement.prototype,
  serviceWorker: 'serviceWorker' in w.navigator,
  broadcastChannel: !!w.BroadcastChannel,
  webAudio: !!(w.AudioContext || w.webkitAudioContext),
  clipboard: !!w.navigator.clipboard,
});
export default async function ({ api }) {
  if (window.__lcB9?.support) return;
  const features = detect();
  try {
    await fetch('/api/v1/b9/cap/browser-matrix', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + api.token, 'content-type': 'application/json' },
      body: JSON.stringify({ ua: navigator.userAgent, features }),
    });
  } catch {}
  window.__lcB9 = Object.assign(window.__lcB9 || {}, { support: { features } });
}
