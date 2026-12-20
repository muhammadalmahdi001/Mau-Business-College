import { h, clear, toast, announce } from '../ui.js';
import { api } from '../api.js';
import { lt } from '../learn/i18n.js';
import { createVoiceCleaner, MIC_CONSTRAINTS } from '../shared/voice-clean.js';
import * as Q from '../shared/video-quality.js';

// The room stage: every video tile, the screen share, and the connections that carry them.
//
// How video reaches everyone without anyone needing a fat connection:
//   * With the media server (SFU) each person uploads ONE camera stream (small, medium, large layers).
//     The server sends each viewer the layer that viewer chose and can carry.
//   * Without it (direct connections), each person splits a small upload budget between the viewers who
//     matter most (screen share, pinned, speaking) and sends audio only to the rest.
//   * Every person picks a receive quality (Auto or 144p … 2160p) and a send quality in the quality menu.
// The planning maths lives in /js/shared/video-quality.js and is unit-tested.

const store = {
  get: (k, d) => {
    try {
      const v = localStorage.getItem('lc.' + k);
      return v === null ? d : v;
    } catch {
      return d;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem('lc.' + k, String(v));
    } catch {}
  },
};
const asChoice = v => (v === 'auto' || v == null ? 'auto' : Q.normalizeHeight(v) || 'auto');
const SCREEN = '~screen';

export default function (c) {
  const el = h('div', { class: 'stage' });
  const banner = h('div'),
    grid = h('div', { class: 'vgrid' }),
    ctl = h('div', { class: 'row', style: 'margin-top:.5rem' }),
    note = h('p', { class: 'mut stage-note', role: 'status' });
  const S = `/api/v1/sessions/${c.sid}`;
  const peers = new Map(),
    tiles = new Map();
  let local = null,
    rawMic = null,
    cleaner = null,
    perms = { mic: true, cam: true, screen: false },
    ice = [],
    pinned = null,
    featured = null,
    active = null,
    layout = 'gallery',
    micOn = true,
    camOn = true,
    sharing = null,
    screenBy = null,
    audioOnly = !!c.devices.audioOnly,
    autoPaused = false,
    speaking = false,
    names = {};
  // quality choices (kept on this device)
  const pref = {
    recv: asChoice(store.get('recvQuality', 'auto')),
    send: asChoice(store.get('sendQuality', 'auto')),
    noise: store.get('noiseCancel', 'normal'), // off | light | normal | strong
  };
  const net = { upKbps: 800, downKbps: 1500, lossPct: 0, rttMs: 0, samples: 0, tier: 'fair' };
  let lastRecvPlan = {};
  const sig = (to, kind, data) => api.post(`${S}/signal`, { to, kind, data }).catch(() => {});
  const baseId = key => String(key).split(SCREEN)[0];
  const isScreenKey = key => String(key).endsWith(SCREEN);

  // ---------------------------------------------------------------- tiles
  function tile(key, name) {
    let t = tiles.get(key);
    if (t) return t;
    const uid = baseId(key),
      screen = isScreenKey(key),
      mine = uid === c.me.id;
    const video = h('video', { class: screen ? 'screen-video' : '' });
    // IMPORTANT: these must be set as properties. The "muted" HTML attribute set after creation does nothing,
    // which is what made people hear their own voice through their own tile.
    video.autoplay = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.muted = mine || screen;
    video.defaultMuted = video.muted;
    if (mine) video.volume = 0;
    const cap = h('div', { class: 'cap' }, name || uid);
    const off = h('div', { class: 'tile-off', 'aria-hidden': 'true' }, initials(name || names[uid] || uid));
    const tap = h(
      'button',
      {
        class: 'tile-tap',
        type: 'button',
        hidden: true,
        onclick: e => {
          e.stopPropagation();
          unlockAll();
        },
      },
      lt('Tap to start sound and video'),
    );
    const div = h(
      'div',
      {
        class: 'tile' + (screen ? ' screen' : ''),
        tabindex: 0,
        'aria-label': screen
          ? lt('Shared screen from {a}', { a: name || uid })
          : lt('Video tile {a}. Press Enter to pin.', { a: name || uid }),
        onclick: () => !screen && pin(uid),
        onkeydown: e => e.key === 'Enter' && !screen && pin(uid),
      },
      video,
      off,
      cap,
      tap,
    );
    t = { div, video, cap, off, tap, name, screen, uid };
    tiles.set(key, t);
    grid.append(div);
    video.addEventListener('loadedmetadata', () => play(t));
    arrange();
    return t;
  }
  const initials = n =>
    String(n || '?')
      .split(/\s+/)
      .slice(0, 2)
      .map(x => x[0]?.toUpperCase())
      .join('') || '?';
  function play(t) {
    const p = t.video.play?.();
    if (p?.catch)
      p.then(() => (t.tap.hidden = true)).catch(() => {
        t.tap.hidden = false;
      });
  }
  function unlockAll() {
    for (const t of tiles.values()) play(t);
  }
  document.addEventListener('pointerdown', unlockAll, { passive: true });
  function setStream(key, stream, name) {
    const t = tile(key, name);
    if (t.video.srcObject !== stream) t.video.srcObject = stream;
    play(t);
    return t;
  }
  function dropTile(key) {
    const t = tiles.get(key);
    if (t && key !== c.me.id) {
      t.video.srcObject = null;
      t.div.remove();
      tiles.delete(key);
    }
    arrange();
  }
  function label(key) {
    const t = tiles.get(key);
    if (!t) return;
    const uid = baseId(key);
    if (t.screen) {
      t.cap.textContent = lt('{a} · screen', { a: names[uid] || uid });
      return;
    }
    t.cap.textContent =
      (names[uid] || uid) +
      (uid === c.me.id ? ' (you)' : '') +
      (uid === active ? ' · speaking' : '') +
      (uid === pinned ? ' · pinned' : '') +
      (uid === featured ? ' · featured' : '');
    t.div.classList.toggle('speaking', uid === active);
    t.div.classList.toggle('pinned', uid === pinned || uid === featured);
  }
  const screenKeys = () => [...tiles.keys()].filter(isScreenKey);
  const mainId = () => pinned || featured || active;
  function arrange() {
    const sk = screenKeys();
    grid.className =
      'vgrid ' +
      (layout === 'speaker' ? 'speaker' : layout === 'tiles' ? 'tiles' : '') +
      (sk.length ? ' has-screen' : '');
    const main = mainId();
    for (const [k, t] of tiles) {
      const isScreen = isScreenKey(k);
      t.div.style.order = isScreen ? -2 : baseId(k) === main ? -1 : 0;
      t.div.style.display =
        layout === 'speaker' && !sk.length && main && k !== main && !isScreen ? 'none' : '';
      label(k);
    }
    planReceive();
  }
  const pin = async uid => {
    pinned = pinned === uid ? null : uid;
    arrange();
    api.put(`${S}/layout/me`, { mode: layout, ...(pinned ? { pinned } : {}) }).catch(() => {});
  };

  // ---------------------------------------------------------------- what this viewer asks for
  // Called whenever tiles, layout or the measured download change. Tells every sender how big a picture we want.
  function receiveKinds() {
    const main = mainId(),
      many = tiles.size > 5;
    const out = [];
    for (const [k, t] of tiles) {
      if (baseId(k) === c.me.id && !isScreenKey(k)) continue;
      if (isScreenKey(k)) out.push({ id: k, kind: 'screen' });
      else if (t.div.style.display === 'none') out.push({ id: k, kind: 'hidden' });
      else if (k === main) out.push({ id: k, kind: 'main' });
      else out.push({ id: k, kind: many ? 'thumb' : 'strip' });
    }
    return out;
  }
  function planReceive() {
    const plan = Q.receivePlan({ downlinkKbps: net.downKbps, tiles: receiveKinds(), choice: pref.recv });
    lastRecvPlan = plan.heights;
    for (const [k, t] of tiles) {
      if (k === c.me.id) continue;
      const hgt = plan.heights[k];
      t.div.classList.toggle('video-off', hgt === 0 && !t.screen);
      t.cap.dataset.q = hgt ? hgt + 'p' : '';
    }
    // mesh: tell the sender what we want. SFU: ask the server for that layer.
    const perPeer = new Map();
    for (const [k, hgt] of Object.entries(plan.heights)) {
      const uid = baseId(k);
      const cur = perPeer.get(uid) || { height: 0, screen: 0 };
      if (isScreenKey(k)) cur.screen = hgt;
      else cur.height = hgt;
      perPeer.set(uid, cur);
    }
    for (const [uid, want] of perPeer) {
      const p = peers.get(uid);
      if (p && (p.lastAsked?.height !== want.height || p.lastAsked?.screen !== want.screen)) {
        p.lastAsked = want;
        sig(uid, 'qos', want);
      }
      sfuSess?.setReceive?.(uid, want);
    }
    c.emit('media.quality', info());
  }
  const info = () => ({
    recv: pref.recv,
    send: pref.send,
    noise: pref.noise,
    noiseSupported: !!cleaner?.supported,
    upKbps: Math.round(net.upKbps),
    downKbps: Math.round(net.downKbps),
    tier: net.tier,
    viewing: lastRecvPlan,
    mode: sfuSess ? 'server' : 'direct',
    uploadKbps: uploadNow(),
  });
  const uploadNow = () => {
    let k = 0;
    for (const p of peers.values()) k += p.sentKbps || 0;
    return Math.round(k);
  };

  // ---------------------------------------------------------------- what this sender sends (direct mode)
  async function applySenders() {
    if (sfuSess) return;
    const viewers = [...peers].map(([uid, p]) => ({
      id: uid,
      want: Math.min(p.remoteWant?.height ?? 360, pref.send === 'auto' ? 2160 : pref.send),
      priority: uid === pinned ? 3 : uid === active ? 2 : (p.remoteWant?.height ?? 0) >= 360 ? 1 : 0,
    }));
    const camOnNow = camOn && perms.cam && !audioOnly && !autoPaused;
    const plan = Q.meshPlan({
      uplinkKbps: net.upKbps,
      viewers: camOnNow ? viewers : viewers.map(v => ({ ...v, want: 0 })),
    });
    const vt = local?.getVideoTracks()[0];
    const capH = vt?.getSettings?.().height || 360;
    const top = Math.max(0, ...plan.perViewer.map(v => v.height));
    for (const v of plan.perViewer) {
      const p = peers.get(v.id);
      if (!p) continue;
      p.plannedHeight = v.height;
      const sp = Q.senderParams(v.height, capH);
      const snd = p.camSender;
      if (snd && snd.track) {
        const prm = snd.getParameters();
        if (!prm.encodings?.length) prm.encodings = [{}];
        const e = prm.encodings[0];
        e.active = sp.active;
        if (sp.active) {
          e.maxBitrate = sp.maxBitrate;
          e.scaleResolutionDownBy = sp.scaleResolutionDownBy;
          e.maxFramerate = sp.maxFramerate;
        }
        await snd.setParameters(prm).catch(() => {});
      }
      if (p.micSender) {
        const prm = p.micSender.getParameters();
        if (!prm.encodings?.length) prm.encodings = [{}];
        prm.encodings[0].maxBitrate = 24000;
        await p.micSender.setParameters(prm).catch(() => {});
      }
      if (p.screenSender) {
        const want = Math.max(p.remoteWant?.screen ?? 720, 360);
        const sp2 = Q.senderParams(want, sharing?.getVideoTracks()[0]?.getSettings?.().height || 1080, {
          screen: true,
        });
        const prm = p.screenSender.getParameters();
        if (!prm.encodings?.length) prm.encodings = [{}];
        Object.assign(prm.encodings[0], {
          active: true,
          maxBitrate: sp2.maxBitrate,
          scaleResolutionDownBy: sp2.scaleResolutionDownBy,
          maxFramerate: sp2.maxFramerate,
        });
        prm.degradationPreference = 'maintain-resolution';
        await p.screenSender.setParameters(prm).catch(() => {});
      }
    }
    // capture only as large as the largest picture we actually send
    if (vt && top && Math.abs(capH - Q.normalizeHeight(Math.min(top, 720))) > 120)
      vt.applyConstraints({
        height: { ideal: Math.min(Math.max(top, 144), 720) },
        frameRate: { ideal: 24, max: 30 },
      }).catch(() => {});
    if (plan.audioOnlyFor.length && camOnNow && viewers.length > 3)
      note.textContent = lt(
        'To keep the class smooth, video is sent in full only to the people who need it; everyone still hears you.',
      );
  }

  // ---------------------------------------------------------------- direct connections (perfect negotiation)
  function closePeer(uid) {
    const p = peers.get(uid);
    if (p) {
      p.pc.onnegotiationneeded = null;
      p.pc.close();
      peers.delete(uid);
    }
    dropTile(uid);
    dropTile(uid + SCREEN);
  }
  function addLocal(p) {
    p.camSender = p.micSender = null;
    for (const tr of local?.getTracks() || []) {
      const snd = p.pc.addTrack(tr, local);
      if (tr.kind === 'audio') p.micSender = snd;
      else p.camSender = snd;
    }
    if (sharing) addScreen(p);
  }
  function addScreen(p) {
    const tr = sharing?.getVideoTracks()[0];
    if (!tr || p.screenSender) return;
    sig(p.uid, 'meta', { screenStreamId: sharing.id });
    p.screenSender = p.pc.addTrack(tr, sharing);
  }
  function mkPeer(uid) {
    let p = peers.get(uid);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: ice });
    p = {
      uid,
      pc,
      polite: String(c.me.id) > String(uid),
      makingOffer: false,
      ignoreOffer: false,
      pendingIce: [],
      remoteWant: { height: 360, screen: 720 },
      camStreamId: null,
      screenStreamId: null,
    };
    peers.set(uid, p);
    addLocal(p);
    // transceivers for receiving even if we have no camera or microphone (listen-only people still see and hear)
    if (!p.micSender && !pc.getTransceivers().some(t => t.receiver.track.kind === 'audio'))
      pc.addTransceiver('audio', { direction: 'recvonly' });
    if (!p.camSender && !pc.getTransceivers().some(t => t.receiver.track.kind === 'video'))
      pc.addTransceiver('video', { direction: 'recvonly' });
    pc.ontrack = e => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      const isScreenStream =
        stream.id === p.screenStreamId ||
        (screenBy === uid && p.camStreamId && stream.id !== p.camStreamId && e.track.kind === 'video');
      if (isScreenStream) {
        p.screenStreamId = stream.id;
        setStream(uid + SCREEN, stream, names[uid]);
        const gone = () => {
          if (!stream.getVideoTracks().some(t => t.readyState === 'live')) dropTile(uid + SCREEN);
        };
        e.track.addEventListener('ended', gone);
        e.track.addEventListener('mute', () => setTimeout(gone, 3000));
        stream.addEventListener('removetrack', gone);
      } else {
        p.camStreamId = p.camStreamId || stream.id;
        setStream(uid, stream, names[uid]);
        p.stream = stream;
      }
      e.track.addEventListener('unmute', () => unlockAll());
    };
    pc.onicecandidate = e => e.candidate && sig(uid, 'ice', { candidate: e.candidate });
    pc.onnegotiationneeded = async () => {
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        sig(uid, 'offer', { sdp: pc.localDescription.sdp, ...flags() });
      } catch (e) {
        console.warn('negotiate', e.message);
      } finally {
        p.makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (['connected', 'connecting', 'disconnected', 'failed'].includes(s))
        api.post(`${S}/media/state`, { state: s, peerId: uid }).catch(() => {});
      if (s === 'failed') {
        note.textContent = lt('Connection to a participant failed; retrying…');
        closePeer(uid);
        setTimeout(() => connect(uid), 2000 + Math.random() * 2000);
      }
      if (s === 'connected') {
        note.textContent = '';
        applySenders();
        planReceive();
      }
    };
    return p;
  }
  const flags = () => ({
    publishAudio: micOn && perms.mic,
    publishVideo: (camOn && perms.cam && !audioOnly) || !!sharing,
  });
  // Both sides adding tracks starts the offer (onnegotiationneeded). Calling connect() just creates the peer.
  const connect = uid => {
    const p = mkPeer(uid);
    if (!p.pc.getTransceivers().length) p.pc.dispatchEvent(new Event('negotiationneeded'));
    return p;
  };
  c.on('signal', async ({ from, kind, data }) => {
    try {
      if (kind === 'meta') {
        mkPeer(from).screenStreamId = data.screenStreamId || null;
        return;
      }
      if (kind === 'qos') {
        const p = peers.get(from);
        if (p) {
          p.remoteWant = { height: data.height ?? 360, screen: data.screen ?? 720 };
          applySenders();
        }
        return;
      }
      if (kind === 'bye') return closePeer(from);
      const p = mkPeer(from);
      if (kind === 'offer' || kind === 'answer') {
        const collision = kind === 'offer' && (p.makingOffer || p.pc.signalingState !== 'stable');
        p.ignoreOffer = !p.polite && collision;
        if (p.ignoreOffer) return;
        await p.pc.setRemoteDescription({ type: kind, sdp: data.sdp });
        for (const cand of p.pendingIce.splice(0)) await p.pc.addIceCandidate(cand).catch(() => {});
        if (kind === 'offer') {
          await p.pc.setLocalDescription();
          sig(from, 'answer', { sdp: p.pc.localDescription.sdp, ...flags() });
        }
      } else if (kind === 'ice') {
        if (!p.pc.remoteDescription) p.pendingIce.push(data.candidate);
        else
          await p.pc.addIceCandidate(data.candidate).catch(e => {
            if (!p.ignoreOffer) throw e;
          });
      }
    } catch (e) {
      console.warn('signal', e.message);
    }
  });
  c.on('roster.changed', d => {
    if (['left', 'removed'].includes(d.state)) closePeer(d.userId);
  });
  c.on('speaker.active', d => {
    if (d.speaking) active = d.userId;
    else if (active === d.userId) active = null;
    arrange();
    applySenders();
  });
  c.on('speaker.featured', d => {
    featured = d.userId;
    arrange();
  });

  // ---------------------------------------------------------------- microphone, camera
  function setMic(on) {
    micOn = on && perms.mic;
    local?.getAudioTracks().forEach(t => (t.enabled = micOn));
    draw();
  }
  function setCam(on) {
    camOn = on && perms.cam;
    if (!autoPaused) local?.getVideoTracks().forEach(t => (t.enabled = camOn && !audioOnly));
    draw();
    applySenders();
  }
  c.on('media.forceMute', d => {
    if (d.all ? !c.isStaff : d.userId === c.me.id) {
      perms.mic = false;
      setMic(false);
      toast(lt('You were muted by the trainer'));
    }
  });
  c.on('media.permissions', d => {
    if (d.userId === c.me.id) {
      Object.assign(perms, {
        mic: d.mic ?? perms.mic,
        cam: d.cam ?? perms.cam,
        screen: d.screen ?? perms.screen,
      });
      setMic(micOn);
      setCam(camOn);
      if (d.speaking) toast(lt('You may speak now'));
    }
  });
  c.on('media.policy', async () => {
    await loadPerms();
    setMic(micOn);
    setCam(camOn);
  });
  c.on('screenshare.state', d => {
    screenBy = d.active ? d.by : null;
    clear(banner);
    if (d.active)
      banner.append(
        h(
          'div',
          { class: 'banner share', role: 'status' },
          lt('Screen sharing: {a} ', { a: d.name || 'participant' }),
          c.isStaff || d.by === c.me.id
            ? h(
                'button',
                { onclick: () => api.post(`${S}/screenshare/stop`).catch(e => toast(e.message, true)) },
                lt('Stop share'),
              )
            : null,
        ),
      );
    else for (const k of screenKeys()) dropTile(k);
    announce(d.active ? 'Screen sharing started' : 'Screen sharing stopped');
    arrange();
  });
  const loadPerms = async () => {
    const r = await api.get(`${S}/media/permissions`);
    perms = r.me;
  };

  // ---------------------------------------------------------------- screen share
  async function share() {
    if (sharing) return api.post(`${S}/screenshare/stop`).then(stopShare);
    await api.post(`${S}/screenshare/start`);
    try {
      const ds = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 }, width: { max: 1920 }, height: { max: 1080 } },
        audio: false,
      });
      sharing = ds;
      screenBy = c.me.id;
      const tr = ds.getVideoTracks()[0];
      tr.contentHint = 'detail'; // keep text sharp, lower the frame rate if the connection is weak
      tr.onended = () =>
        api
          .post(`${S}/screenshare/stop`)
          .then(stopShare)
          .catch(() => stopShare());
      if (sfuSess) await sfuSess.publishShare(tr);
      else for (const p of peers.values()) addScreen(p); // adds a SECOND video track: the camera keeps running
      showOwnShare(true);
      applySenders();
      draw();
    } catch (e) {
      sharing?.getTracks().forEach(t => t.stop());
      sharing = null;
      await api.post(`${S}/screenshare/stop`).catch(() => {});
      toast(lt('Screen share cancelled or blocked'), true);
    }
  }
  function showOwnShare(on) {
    // Never show your own screen back to yourself (it makes an endless mirror); show a small notice instead.
    const key = c.me.id + SCREEN;
    if (!on) return dropTile(key);
    const t = tile(key, c.me.name);
    t.video.srcObject = null;
    t.off.textContent = lt('You are sharing your screen');
    t.div.classList.add('video-off', 'own-share');
  }
  async function stopShare() {
    if (sfuSess) await sfuSess.unpublishShare().catch(() => {});
    for (const p of peers.values()) {
      if (p.screenSender) {
        try {
          p.pc.removeTrack(p.screenSender);
        } catch {}
        p.screenSender = null;
      }
    }
    sharing?.getTracks().forEach(t => t.stop());
    sharing = null;
    screenBy = null;
    showOwnShare(false);
    draw();
  }

  // ---------------------------------------------------------------- controls bar
  function draw() {
    c.emit('media.ui', { micOn, camOn, audioOnly, sharing: !!sharing, perms: { ...perms }, layout });
    if (c.externalControls) return;
    clear(ctl).append(
      h(
        'button',
        { 'aria-pressed': String(micOn), disabled: !perms.mic, onclick: () => setMic(!micOn) },
        micOn ? lt('Mute') : perms.mic ? lt('Unmute') : lt('Mic locked'),
      ),
      h(
        'button',
        { 'aria-pressed': String(camOn), disabled: !perms.cam || audioOnly, onclick: () => setCam(!camOn) },
        camOn && !audioOnly ? lt('Camera off') : lt('Camera on'),
      ),
      c.cls.policy.audioOnlyAllowed
        ? h(
            'button',
            {
              'aria-pressed': String(audioOnly),
              onclick: () => {
                audioOnly = !audioOnly;
                setCam(camOn);
                draw();
              },
            },
            audioOnly ? lt('Audio-only: on') : lt('Audio-only'),
          )
        : null,
      h(
        'button',
        { disabled: !perms.screen && !sharing, onclick: () => share().catch(e => toast(e.message, true)) },
        sharing ? lt('Stop sharing') : lt('Share screen'),
      ),
      h(
        'label',
        {},
        lt('Layout '),
        h(
          'select',
          {
            'aria-label': lt('Layout'),
            onchange: e => {
              layout = e.target.value;
              arrange();
              api.put(`${S}/layout/me`, { mode: layout, ...(pinned ? { pinned } : {}) }).catch(() => {});
            },
          },
          ['gallery', 'speaker', 'tiles'].map(m => h('option', { value: m, selected: m === layout }, m)),
        ),
      ),
      c.isStaff
        ? h(
            'button',
            { onclick: () => api.post(`${S}/media/mute-all`).catch(e => toast(e.message, true)) },
            lt('Mute all'),
          )
        : null,
    );
  }

  // ---------------------------------------------------------------- measuring the connection
  let lastBytes = null;
  async function measure() {
    const conn = navigator.connection;
    let up = null,
      down = null,
      lost = 0,
      recv = 0,
      rtt = 0,
      inBytes = 0,
      outBytes = 0;
    for (const p of peers.values()) {
      if (p.pc.connectionState !== 'connected') continue;
      const st = await p.pc.getStats().catch(() => null);
      if (!st) continue;
      let sent = 0;
      st.forEach(r => {
        if (r.type === 'candidate-pair' && (r.nominated || r.state === 'succeeded')) {
          if (r.availableOutgoingBitrate) up = Math.max(up ?? 0, r.availableOutgoingBitrate / 1000);
          if (r.availableIncomingBitrate) down = Math.max(down ?? 0, r.availableIncomingBitrate / 1000);
          if (r.currentRoundTripTime) rtt = Math.max(rtt, r.currentRoundTripTime * 1000);
        }
        if (r.type === 'inbound-rtp') {
          lost += r.packetsLost || 0;
          recv += r.packetsReceived || 0;
          inBytes += r.bytesReceived || 0;
        }
        if (r.type === 'outbound-rtp') {
          outBytes += r.bytesSent || 0;
          sent += r.bytesSent || 0;
        }
      });
      p.sentBytes = sent;
    }
    const now = performance.now();
    if (lastBytes) {
      const dt = (now - lastBytes.t) / 1000;
      if (dt > 0.5) {
        net.recvKbps = Math.max(0, ((inBytes - lastBytes.inB) * 8) / 1000 / dt);
        net.sentKbps = Math.max(0, ((outBytes - lastBytes.outB) * 8) / 1000 / dt);
        for (const p of peers.values()) {
          p.sentKbps = Math.max(0, (((p.sentBytes || 0) - (p.prevSent || 0)) * 8) / 1000 / dt);
          p.prevSent = p.sentBytes || 0;
        }
      }
    }
    lastBytes = { t: now, inB: inBytes, outB: outBytes };
    // Browser estimates first; otherwise the network type hint; otherwise what we have seen flowing.
    const hint = conn?.downlink ? conn.downlink * 1000 : null;
    const ema = (cur, v) => (net.samples ? cur * 0.6 + v * 0.4 : v);
    if (up != null) net.upKbps = ema(net.upKbps, up);
    else if (hint) net.upKbps = ema(net.upKbps, hint * 0.4);
    if (down != null) net.downKbps = ema(net.downKbps, down);
    else if (hint) net.downKbps = ema(net.downKbps, hint);
    else if (net.recvKbps) net.downKbps = ema(net.downKbps, Math.max(net.recvKbps * 1.5, 400));
    if (recv + lost > 100) {
      net.lossPct = (100 * lost) / (recv + lost);
      if (net.lossPct > 5) {
        net.upKbps *= 0.7;
        net.downKbps *= 0.8;
      }
    }
    if (conn?.saveData) {
      net.downKbps = Math.min(net.downKbps, 500);
      net.upKbps = Math.min(net.upKbps, 300);
    }
    net.rttMs = rtt;
    net.samples++;
    net.tier = Q.tierFromKbps(Math.min(net.upKbps, net.downKbps));
  }
  async function quality() {
    await measure();
    planReceive();
    applySenders();
    if (!peers.size) return;
    const q = await api.post(`${S}/media/quality`, {
      rttMs: Math.round(net.rttMs),
      lossPct: +net.lossPct.toFixed(2),
      kbps: Math.round(net.sentKbps || 0) % 100000,
    });
    const pr = await api.get(`${S}/media/profile?tier=${q.tier}${audioOnly ? '&audioOnly=1' : ''}`);
    note.textContent =
      q.tier === 'good'
        ? note.textContent.startsWith('To keep') || note.textContent.startsWith('Media server')
          ? note.textContent
          : ''
        : lt('Connection quality: {a}. {b} Tip: move closer to your router or switch to audio-only.', {
            a: q.tier,
            b: pr.advice || 'Video quality reduced.',
          });
    const vt = local?.getVideoTracks()[0];
    if (vt) {
      if (!pr.profile.video && !autoPaused) {
        autoPaused = true;
        vt.enabled = false;
      } else if (pr.profile.video && autoPaused) {
        autoPaused = false;
        vt.enabled = camOn && !audioOnly;
      }
    }
  }
  function speakingLoop() {
    if (!local?.getAudioTracks().length) return;
    const ac = new AudioContext();
    const an = ac.createAnalyser();
    ac.createMediaStreamSource(new MediaStream(local.getAudioTracks())).connect(an); // analysis only; never connected to the speakers
    const buf = new Uint8Array(an.fftSize);
    setInterval(() => {
      an.getByteTimeDomainData(buf);
      let s = 0;
      for (const v of buf) s += (v - 128) ** 2;
      const sp = micOn && Math.sqrt(s / buf.length) > 8;
      if (sp !== speaking) {
        speaking = sp;
        api.post(`${S}/media/speaking`, { speaking: sp }).catch(() => {});
      }
    }, 250);
  }

  // ---------------------------------------------------------------- microphone processing
  function wrapMic(track) {
    cleaner?.stop?.();
    rawMic = track;
    if (pref.noise === 'off' || !track) {
      cleaner = null;
      return track;
    }
    cleaner = createVoiceCleaner(track, { enabled: true, strength: pref.noise });
    return cleaner.supported ? cleaner.track : track;
  }

  // Bridge: lets the b11 live modules (device switching, layouts, speaker election, reconnection, audio-only) act on this room.
  c.shared.media = {
    local: () => local,
    peers: () => [...peers].map(([id, p]) => ({ id, pc: p.pc })),
    tile: uid => tiles.get(uid)?.div || null,
    tileIds: () => [...tiles.keys()].filter(k => !isScreenKey(k)),
    names: () => ({ ...names }),
    async replaceTrack(kind, track) {
      if (!local) local = new MediaStream();
      const old = local.getTracks().find(t => t.kind === kind);
      const wasOn = old ? old.enabled : true;
      if (old) {
        local.removeTrack(old);
        old.stop();
      }
      if (track && kind === 'audio') track = wrapMic(track);
      if (track) {
        track.enabled = kind === 'audio' ? micOn : camOn && !audioOnly && !autoPaused && wasOn;
        local.addTrack(track);
      }
      for (const p of peers.values()) {
        const key = kind === 'audio' ? 'micSender' : 'camSender';
        if (p[key]) await p[key].replaceTrack(track || null);
        else if (track) p[key] = p.pc.addTrack(track, local);
      }
      if (kind === 'video') await sfuSess?.replaceCamera?.(track);
      if (kind === 'audio') await sfuSess?.replaceMic?.(track);
      const t = tiles.get(c.me.id);
      if (t) t.video.srcObject = local;
      return track;
    },
    setLayout(mode, pin) {
      layout = mode;
      pinned = pin ?? null;
      arrange();
    },
    getLayout: () => ({ mode: layout, pinned, featured, active }),
    setActive(uid) {
      const prev = active;
      active = uid;
      if (prev) label(prev);
      if (uid) label(uid);
      arrange();
    },
    rebuildPeer(uid) {
      closePeer(uid);
      return connect(uid);
    },
    restartIce() {
      peers.forEach(p => p.pc.restartIce?.());
    },
    rebuildAll() {
      for (const [u] of [...peers]) {
        closePeer(u);
        connect(u);
      }
    },
    setAudioOnly(on) {
      audioOnly = !!on;
      local?.getVideoTracks().forEach(t => {
        t.enabled = camOn && !audioOnly && !autoPaused;
      });
      draw();
      applySenders();
    },
    isAudioOnly: () => audioOnly,
    micOn: () => micOn,
    camOn: () => camOn,
    setMic,
    setCam,
    status: note,
  };
  Object.assign(c.shared.media, {
    toggleShare: () => share(),
    isSharing: () => !!sharing,
    perms: () => ({ ...perms }),
    toggleAudioOnly() {
      audioOnly = !audioOnly;
      setCam(camOn);
      draw();
      return audioOnly;
    },
    redraw: draw,
    // quality menu
    qualityInfo: info,
    setReceiveQuality(v) {
      pref.recv = asChoice(v);
      store.set('recvQuality', pref.recv);
      planReceive();
      return info();
    },
    setSendQuality(v) {
      pref.send = asChoice(v);
      store.set('sendQuality', pref.send);
      applySenders();
      sfuSess?.setSendChoice?.(pref.send, net.upKbps);
      return info();
    },
    async setNoiseCancel(level) {
      pref.noise = ['off', 'light', 'normal', 'strong'].includes(level) ? level : 'normal';
      store.set('noiseCancel', pref.noise);
      if (rawMic && local) {
        const old = local.getAudioTracks()[0];
        const raw = rawMic.readyState === 'live' ? rawMic : null;
        if (!raw) return info();
        cleaner?.stop?.(); // stops the old chain (and the raw track), so reopen the microphone below
        const fresh = await navigator.mediaDevices
          .getUserMedia({ audio: MIC_CONSTRAINTS(c.devices.micId) })
          .catch(() => null);
        if (fresh) {
          const nt = fresh.getAudioTracks()[0];
          if (old) local.removeTrack(old);
          await c.shared.media.replaceTrack('audio', nt);
        }
      }
      draw();
      return info();
    },
    netNow: () => ({ ...net }),
  });
  c.shared.streams = () => [local, ...[...peers.values()].map(p => p.stream)].filter(Boolean);
  c.shared.stopMedia = () => {
    sfuSess?.leave();
    cleaner?.stop?.();
    local?.getTracks().forEach(t => t.stop());
    sharing?.getTracks().forEach(t => t.stop());
    peers.forEach((_, u) => closePeer(u));
  };
  let sfuSess = null;
  let plan = null; // how this class is carried (interactive, large, or streamed)
  const largeClass = () => plan?.tier === 'large';
  async function tryJoinSfu() {
    try {
      const eff = (await api.get('/api/v1/b10/media/effective')).result;
      if (eff.effective !== 'sfu') {
        if (largeClass())
          note.textContent = lt(
            'The media server is not available. This class cannot use direct connections; wait a moment and reload.',
          );
        return null;
      }
      const m = await import('/js/live/b10-021-sfu-client.js');
      return await m.joinSfu({
        sid: c.sid,
        api,
        local,
        tile,
        setStream,
        names,
        uplinkKbps: net.upKbps,
        sendChoice: pref.send,
        recvChoice: () => pref.recv,
        screenKey: uid => uid + SCREEN,
        closePeer: uid => {
          dropTile(uid);
          dropTile(uid + SCREEN);
        },
        dropTile,
        onNote: t => {
          note.textContent = t;
        },
        onFallback: () => {
          sfuSess = null;
          if (largeClass()) {
            note.textContent = lt(
              'The media server was lost. This class cannot use direct connections; it will reconnect when the server returns.',
            );
            return;
          }
          note.textContent = lt('Media server lost: switching to direct connections…');
          api
            .get(`${S}/roster`)
            .then(rr =>
              rr.roster.forEach(mm => {
                if (mm.userId !== c.me.id) connect(mm.userId);
              }),
            )
            .catch(() => {});
        },
      });
    } catch (e) {
      note.textContent = largeClass()
        ? lt('The media server is not available. This class cannot use direct connections.')
        : lt(
            'Media server unavailable: using direct connections. Video is shared with a few people at a time.',
          );
      return null;
    }
  }
  // A streamed class: everyone watches the YouTube stream; there are no tiles and no camera.
  function startBroadcast() {
    ctl.hidden = true;
    const frame = document.createElement('iframe');
    frame.src = plan.stream.embed;
    frame.title = lt('Live class stream');
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    frame.className = 'stream-frame';
    frame.style.cssText = 'width:100%;aspect-ratio:16/9;border:0;border-radius:8px;background:#000';
    grid.replaceChildren(frame);
    note.textContent = lt(
      'This class is streamed. Use chat, questions and polls to take part. The video is played by YouTube.',
    );
    const ping = () => {
      if (!c.isStaff) api.post(`${S}/l3/stream/watching`, { playing: !document.hidden }).catch(() => {});
    };
    ping();
    setInterval(ping, 30000);
    document.addEventListener('visibilitychange', ping);
  }
  async function start() {
    draw();
    plan = await api.get(`${S}/l3/media-plan`).catch(() => null);
    if (plan?.tier === 'broadcast' && plan.stream) return startBroadcast();
    if (largeClass() && !c.isStaff) audioOnly = true; // 70 cameras cannot be carried; staff keep theirs
    try {
      ice = (await api.get(`${S}/ice-config`)).iceServers;
      await loadPerms();
      const lay = await api.get(`${S}/layout/me`);
      layout = lay.layout.mode;
      pinned = lay.layout.pinned;
      featured = lay.featured;
      screenBy = (await api.get(`${S}/screenshare`).catch(() => ({}))).by || null;
    } catch {}
    // First guess of the connection, before any call is up.
    const conn = navigator.connection;
    if (conn?.downlink) {
      net.downKbps = conn.downlink * 1000;
      net.upKbps = Math.max(150, conn.downlink * 400);
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw Object.assign(new Error('unsupported'), { name: 'NotSupportedError' });
      const cap = Q.publishPlan({ uplinkKbps: net.upKbps, choice: pref.send });
      const capH = Math.min(720, cap.topHeight || 360);
      const want = exact => ({
        audio: MIC_CONSTRAINTS(exact ? c.devices.micId : null),
        video: audioOnly
          ? false
          : {
              deviceId: exact && c.devices.camId ? { exact: c.devices.camId } : undefined,
              width: { ideal: Math.round((capH * 16) / 9) },
              height: { ideal: capH },
              frameRate: { ideal: 24, max: 30 },
            },
      });
      // a saved device that was unplugged must not leave the person in listen-only mode
      const raw = await navigator.mediaDevices
        .getUserMedia(want(true))
        .catch(e =>
          ['OverconstrainedError', 'NotFoundError'].includes(e.name)
            ? navigator.mediaDevices.getUserMedia(want(false))
            : Promise.reject(e),
        );
      const a = raw.getAudioTracks()[0];
      local = new MediaStream([...(a ? [wrapMic(a)] : []), ...raw.getVideoTracks()]);
    } catch (e) {
      note.textContent =
        e.name === 'NotAllowedError'
          ? lt(
              'Camera/microphone blocked: you are in listen-only mode. Allow access in your browser to talk.',
            )
          : 'Cannot use camera/microphone here (' + e.name + '): you are in listen-only mode.';
    }
    const r = await api.get(`${S}/roster`);
    r.roster.forEach(m => (names[m.userId] = m.displayName));
    names[c.me.id] = names[c.me.id] || c.me.name;
    const mine = tile(c.me.id, c.me.name);
    if (local) {
      mine.video.srcObject = local; // shown, never heard: the tile is muted
      mine.video.muted = true;
      setMic(perms.mic);
      setCam(perms.cam);
      speakingLoop();
    }
    sfuSess = await tryJoinSfu();
    if (!sfuSess && !largeClass()) for (const m of r.roster) if (m.userId !== c.me.id) connect(m.userId);
    c.on('roster.changed', async () => {
      const rr = await api.get(`${S}/roster`).catch(() => null);
      rr?.roster.forEach(m => {
        names[m.userId] = m.displayName;
        if (
          !sfuSess &&
          !largeClass() &&
          m.userId !== c.me.id &&
          ['active', 'joined', 'rejoined'].includes(m.state) &&
          !peers.has(m.userId)
        )
          connect(m.userId);
      });
      arrange();
    });
    c.on('stream.connected', () => {
      for (const [u, p] of peers)
        if (['failed', 'disconnected', 'closed'].includes(p.pc.connectionState)) {
          closePeer(u);
          connect(u);
        }
    });
    setInterval(() => quality().catch(() => {}), 5000);
    window.addEventListener('online', () => peers.forEach(p => p.pc.restartIce?.()));
    navigator.connection?.addEventListener?.('change', () => quality().catch(() => {}));
    draw();
    planReceive();
  }
  el.append(banner, grid, ctl, note);
  return { el, start };
}
