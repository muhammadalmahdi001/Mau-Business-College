// Microphone clean-up for live classes (works in every modern browser, no downloads).
//
// Layer 1: the browser's own echo cancellation, noise suppression and auto gain (asked for in getUserMedia).
// Layer 2 (this file): a speech-shaped filter chain and an adaptive noise gate that follows the room:
//   high-pass 90 Hz (fan rumble, desk knocks) -> low-pass 7.5 kHz (hiss) -> gentle compressor
//   -> gate that learns the background level and closes between words, with soft attack and release.
// The gate never cuts speech: it opens as soon as the level rises clearly above the learned noise floor
// and holds for 250 ms after the last word so word endings are kept.
//
// Echo note: this module only cleans what the microphone hears. Hearing yourself is prevented in the
// room by never playing your own stream back (see stage.js: your own tile is muted).

export const MIC_CONSTRAINTS = deviceId => ({
  echoCancellation: { ideal: true },
  noiseSuppression: { ideal: true },
  autoGainControl: { ideal: true },
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
  // Chrome-only extras; other browsers ignore unknown advanced keys
  advanced: [
    { googEchoCancellation: true },
    { googNoiseSuppression: true },
    { googHighpassFilter: true },
    { googAutoGainControl: true },
  ],
  ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
});

// Pure gate maths, exported so it can be tested without audio hardware.
export function gateStep(state, levelDb, now, opt = {}) {
  const {
    marginDb = 9,
    floorMinDb = -75,
    floorMaxDb = -38,
    holdMs = 250,
    riseTau = 6000,
    fallTau = 400,
  } = opt;
  const s = {
    floor: state?.floor ?? -60,
    open: !!state?.open,
    lastVoice: state?.lastVoice ?? 0,
    t: state?.t ?? now,
  };
  const dt = Math.max(1, now - s.t);
  s.t = now;
  // The noise floor falls quickly to quiet moments and rises very slowly, so speech does not raise it.
  const tau = levelDb < s.floor ? fallTau : riseTau;
  s.floor += (levelDb - s.floor) * Math.min(1, dt / tau);
  s.floor = Math.max(floorMinDb, Math.min(floorMaxDb, s.floor));
  const openAt = s.floor + marginDb,
    closeAt = s.floor + marginDb - 3;
  if (levelDb > (s.open ? closeAt : openAt)) {
    s.open = true;
    s.lastVoice = now;
  } else if (s.open && now - s.lastVoice > holdMs) s.open = false;
  return s;
}

export function createVoiceCleaner(rawTrack, { enabled = true, strength = 'normal' } = {}) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx || !rawTrack)
    return {
      track: rawTrack,
      stop() {},
      setEnabled() {},
      supported: false,
      isEnabled: () => false,
      level: () => -90,
    };
  const ac = new Ctx({ latencyHint: 'interactive' });
  const src = ac.createMediaStreamSource(new MediaStream([rawTrack]));
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 90;
  hp.Q.value = 0.7;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 7500;
  lp.Q.value = 0.7;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -28;
  comp.knee.value = 24;
  comp.ratio.value = 3;
  comp.attack.value = 0.005;
  comp.release.value = 0.2;
  const gate = ac.createGain();
  gate.gain.value = 1;
  const an = ac.createAnalyser();
  an.fftSize = 1024;
  const dest = ac.createMediaStreamDestination();
  const bypass = ac.createGain();
  bypass.gain.value = 0;
  src.connect(hp);
  hp.connect(lp);
  lp.connect(comp);
  comp.connect(gate);
  gate.connect(dest);
  lp.connect(an); // measure before the gate so the gate can see the room
  src.connect(bypass);
  bypass.connect(dest);
  let on = !!enabled,
    st = null,
    lastDb = -90;
  const margin = strength === 'strong' ? 12 : strength === 'light' ? 6 : 9;
  const buf = new Float32Array(an.fftSize);
  const timer = setInterval(() => {
    an.getFloatTimeDomainData(buf);
    let s = 0;
    for (const v of buf) s += v * v;
    lastDb = 20 * Math.log10(Math.max(1e-6, Math.sqrt(s / buf.length)));
    if (!on) return;
    st = gateStep(st, lastDb, performance.now(), { marginDb: margin });
    // closed gate = -18 dB (quiet, not a hard cut, so it never sounds like the call dropped)
    gate.gain.setTargetAtTime(st.open ? 1 : 0.126, ac.currentTime, st.open ? 0.012 : 0.09);
  }, 20);
  const apply = () => {
    bypass.gain.value = on ? 0 : 1;
    gate.gain.value = on ? 1 : 0;
    hp.frequency.value = on ? 90 : 10;
    lp.frequency.value = on ? 7500 : 20000;
  };
  apply();
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  const track = dest.stream.getAudioTracks()[0];
  track.contentHint = 'speech';
  return {
    track,
    supported: true,
    raw: rawTrack,
    isEnabled: () => on,
    level: () => lastDb,
    setEnabled(v) {
      on = !!v;
      st = null;
      apply();
    },
    resume: () => ac.resume().catch(() => {}),
    stop() {
      clearInterval(timer);
      try {
        rawTrack.stop();
      } catch {}
      try {
        track.stop();
      } catch {}
      ac.close().catch(() => {});
    },
  };
}
