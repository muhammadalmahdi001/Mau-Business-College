// B11-015/016/017/018/041-045 browser module: connection quality bars, staged offline warnings, the reconnect plan, ICE restarts, and the audio-only and low-bandwidth ladder, all driven by /js/shared/room.js and the server's answers.
import { h, clear, toast, announce } from '/js/ui.js';
import { api } from '/js/api.js';
import { disconnectStage, bandwidthTarget } from '/js/shared/room.js';
export default async function (c) {
  const S = `/api/v1/sessions/${c.sid}`,
    M = () => c.shared?.media,
    bar = h('div', { class: 'banner', role: 'status', 'aria-live': 'polite', hidden: true });
  let policy = null,
    offlineAt = null,
    attempt = 0,
    timers = [],
    good = 0,
    tier = 'high',
    lastStage = 'none';
  const goOffline = () => {
    offlineAt = offlineAt || Date.now();
    tick();
  };
  const goOnline = async () => {
    if (!offlineAt) return;
    const ms = Date.now() - offlineAt;
    offlineAt = null;
    bar.hidden = true;
    await api
      .post(S + '/b11/reconnect-done', { offlineMs: Math.min(ms, 86400000), attempts: attempt })
      .catch(() => {});
    attempt = 0;
    M()?.rebuildAll();
    announce('Back online');
  };
  function tick() {
    if (!offlineAt) return;
    const st = disconnectStage(Date.now() - offlineAt, policy || undefined);
    bar.hidden = st.stage === 'none';
    bar.textContent = st.message;
    bar.className = 'banner ' + st.level;
    if (st.stage !== lastStage) {
      lastStage = st.stage;
      if (st.stage !== 'none') announce(st.message);
    }
  }
  async function recover() {
    if (!offlineAt && navigator.onLine) {
      const m = M();
      const bad = m?.peers().filter(p => ['failed', 'closed'].includes(p.pc.connectionState));
      if (bad?.length) {
        const plan = (
          await api
            .post(S + '/b11/reconnect-plan', {
              attempt,
              offlineMs: 0,
              signalling: 'up',
              peers: bad.map(p => ({ id: p.id, state: p.pc.connectionState })),
            })
            .catch(() => null)
        )?.result;
        if (plan && !plan.giveUp) {
          attempt++;
          for (const p of bad) m.rebuildPeer(p.id).catch(() => {});
        }
      }
    }
  }
  async function quality() {
    const m = M();
    const peer = m?.peers().find(p => p.pc.connectionState === 'connected');
    if (!peer) return;
    let rtt = 0,
      lost = 0,
      recv = 0,
      jit = 0,
      kbps = 0;
    (await peer.pc.getStats()).forEach(r => {
      if (r.type === 'candidate-pair' && r.state === 'succeeded' && r.currentRoundTripTime)
        rtt = r.currentRoundTripTime * 1000;
      if (r.type === 'inbound-rtp') {
        lost += r.packetsLost || 0;
        recv += r.packetsReceived || 0;
        jit = Math.max(jit, (r.jitter || 0) * 1000);
      }
      if (r.type === 'outbound-rtp' && r.kind === 'video') kbps += (r.bytesSent || 0) / 125;
    });
    const loss = recv + lost ? (100 * lost) / (recv + lost) : 0;
    const q = (
      await api.post(S + '/b11/quality', {
        rttMs: Math.round(rtt),
        lossPct: +loss.toFixed(2),
        jitterMs: Math.round(jit),
        kbps: Math.round(kbps) % 100000,
      })
    ).result;
    good = q.tier === 'good' ? good + 10000 : 0;
    const t = (
      await api
        .post(S + '/b11/bandwidth', {
          kbps: Math.round(kbps) % 100000,
          lossPct: loss,
          rttMs: rtt,
          current: tier,
          audioOnly: m.isAudioOnly(),
          goodForMs: good,
        })
        .catch(() => null)
    )?.result;
    if (t?.change) {
      tier = t.tier;
      const vt = m.local()?.getVideoTracks()[0];
      if (vt) {
        if (!t.video) vt.enabled = false;
        else {
          vt.enabled = m.camOn() && !m.isAudioOnly();
          vt.applyConstraints({ frameRate: t.fps }).catch(() => {});
        }
      }
      if (t.reason === 'step_down') toast('Video quality lowered to keep the class smooth');
    }
  }
  async function iceCheck(networkChanged) {
    const m = M();
    for (const p of m?.peers() || []) {
      const d = (
        await api
          .post(S + '/b11/ice-restart', { iceState: p.pc.iceConnectionState, networkChanged })
          .catch(() => null)
      )?.result;
      if (d?.restart) p.pc.restartIce?.();
    }
  }
  return {
    el: bar,
    async start() {
      try {
        policy = (await api.get(S + '/b11/disconnect-policy')).result;
      } catch {}
      addEventListener('offline', goOffline);
      addEventListener('online', async () => {
        await goOnline();
        iceCheck(true);
      });
      navigator.connection?.addEventListener?.('change', () => iceCheck(true));
      c.on('stream.connected', goOnline);
      timers.push(
        setInterval(tick, 1000),
        setInterval(() => quality().catch(() => {}), 10000),
        setInterval(() => recover().catch(() => {}), 5000),
        setInterval(() => iceCheck(false), 8000),
      );
    },
    stop() {
      timers.forEach(clearInterval);
    },
  };
}
