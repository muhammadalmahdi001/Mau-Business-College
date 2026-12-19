// B10-021 client: joins the media server (LiveKit-compatible) instead of the browser mesh.
//  - Every person uploads ONE camera stream in up to three sizes (simulcast), planned from their own uplink and choice.
//  - Every viewer asks the server for the size it wants per tile (Auto, or a ceiling from 144p to 2160p), so a student on 1 Mbps
//    can watch the whole class while a student on fibre watches the trainer in 1080p, at the same time.
//  - A screen share is its own source and its own tile; it is protected before camera tiles when the download is tight.
//  - If the server is lost the room falls back to direct connections.
import { publishPlan, normalizeHeight, LADDER } from '/js/shared/video-quality.js';

export async function joinSfu({
  sid,
  api,
  local,
  tile,
  setStream,
  dropTile,
  screenKey,
  closePeer,
  names = {},
  uplinkKbps = 800,
  sendChoice = 'auto',
  recvChoice = () => 'auto',
  onNote = () => {},
  onFallback = () => {},
}) {
  const cfg = (await api.get('/api/v1/b10/media/client-config')).result;
  if (!cfg.vendorPresent) throw new Error('sfu_client_library_missing');
  const LK = await import(cfg.vendorUrl);
  const g = await api.post(`/api/v1/sessions/${sid}/b10/sfu-grant`);
  const preset = r => new LK.VideoPreset(r.w, r.h, r.kbps * 1000, r.fps);
  let plan = publishPlan({ uplinkKbps, choice: sendChoice });
  const room = new LK.Room({
    adaptiveStream: true, // the element size already steers the layer; we also cap it per the viewer's choice below
    dynacast: true, // layers nobody is watching are not uploaded at all
    stopLocalTrackOnUnpublish: false,
    publishDefaults: { simulcast: true, stopMicTrackOnMute: false, dtx: true, red: true },
  });
  const streams = new Map();
  const subs = new Map(); // identity -> { camera, screen } remote publications
  const attach = (id, track, pub) => {
    const screen = track.source === LK.Track.Source.ScreenShare;
    if (screen && track.kind === 'audio') return;
    const key = screen ? screenKey(id) : id;
    let ms = streams.get(key);
    if (!ms) {
      ms = new MediaStream();
      streams.set(key, ms);
    }
    ms.addTrack(track.mediaStreamTrack);
    const t = setStream ? setStream(key, ms, names[id]) : tile(key, names[id]);
    if (!setStream) t.video.srcObject = ms;
    t.video.muted = false;
    const rec = subs.get(id) || {};
    if (track.kind === 'video') rec[screen ? 'screen' : 'camera'] = pub;
    subs.set(id, rec);
  };
  room.on(LK.RoomEvent.TrackSubscribed, (track, pub, p) => attach(p.identity, track, pub));
  room.on(LK.RoomEvent.TrackUnsubscribed, (track, _pub, p) => {
    const screen = track.source === LK.Track.Source.ScreenShare;
    const key = screen ? screenKey(p.identity) : p.identity;
    try {
      streams.get(key)?.removeTrack(track.mediaStreamTrack);
    } catch {}
    if (screen) {
      streams.delete(key);
      dropTile?.(key);
    }
  });
  room.on(LK.RoomEvent.ParticipantDisconnected, p => {
    streams.delete(p.identity);
    streams.delete(screenKey(p.identity));
    subs.delete(p.identity);
    closePeer(p.identity);
  });
  room.on(LK.RoomEvent.Reconnecting, () => onNote('Reconnecting to the media server…'));
  room.on(LK.RoomEvent.Reconnected, () => onNote(''));
  room.on(LK.RoomEvent.ConnectionQualityChanged, (q, p) => {
    if (p.isLocal && (q === 'poor' || q === 'lost'))
      onNote('Your connection to the media server is weak: the server will lower the quality for you.');
    else if (p.isLocal) onNote('');
  });
  let closing = false;
  room.on(LK.RoomEvent.Disconnected, () => {
    if (!closing) onFallback();
  });
  await room.connect(g.url, g.token);
  const allowed = new Set(g.grants.canPublishSources || []);
  let screenPub = null,
    camPub = null,
    micPub = null;

  async function publishCamera(track) {
    if (!allowed.has('camera') || !track) return;
    const layers = plan.layers;
    if (!layers.length) return; // uplink too weak for video: audio only
    const top = layers[layers.length - 1];
    camPub = await room.localParticipant.publishTrack(track, {
      source: LK.Track.Source.Camera,
      simulcast: layers.length > 1,
      videoEncoding: { maxBitrate: top.kbps * 1000, maxFramerate: top.fps },
      videoSimulcastLayers: layers.slice(0, -1).map(preset),
    });
  }
  async function publishMic(track) {
    if (!allowed.has('microphone') || !track) return;
    micPub = await room.localParticipant.publishTrack(track, {
      source: LK.Track.Source.Microphone,
      dtx: true,
      audioPreset: { maxBitrate: 24000 },
    });
  }
  for (const track of local ? local.getTracks() : []) {
    if (track.kind === 'audio') await publishMic(track);
    else await publishCamera(track);
  }

  // What this viewer wants from one person: { height, screen } (0 pauses the picture and keeps the voice).
  function setReceive(identity, want) {
    const rec = subs.get(identity);
    if (!rec) return;
    const apply = (pub, hgt) => {
      if (!pub) return;
      if (!hgt) {
        pub.setEnabled?.(false);
        return;
      }
      pub.setEnabled?.(true);
      const r = LADDER.find(x => x.h === normalizeHeight(hgt)) || LADDER[0];
      pub.setVideoDimensions?.({ width: r.w, height: r.h });
      pub.setVideoFPS?.(r.fps);
    };
    apply(rec.camera, want.height);
    apply(rec.screen, want.screen);
  }
  return {
    room,
    grants: g.grants,
    setReceive,
    async publishShare(tr) {
      if (!allowed.has('screen_share')) throw new Error('screen_share_not_granted');
      tr.contentHint = 'detail';
      screenPub = await room.localParticipant.publishTrack(tr, {
        source: LK.Track.Source.ScreenShare,
        simulcast: false,
        videoEncoding: { maxBitrate: 1_500_000, maxFramerate: 15 },
        degradationPreference: 'maintain-resolution',
      });
    },
    async unpublishShare() {
      if (screenPub) {
        await room.localParticipant.unpublishTrack(screenPub.track || screenPub);
        screenPub = null;
      }
    },
    // The person changed their own "send quality" or their connection changed a lot: publish new layers.
    async setSendChoice(choice, upKbps) {
      const next = publishPlan({ uplinkKbps: upKbps || uplinkKbps, choice });
      const same =
        next.layers.length === plan.layers.length && next.layers.every((l, i) => l.h === plan.layers[i].h);
      plan = next;
      if (same) return;
      const tr = local?.getVideoTracks()[0];
      if (!tr) return;
      if (camPub) await room.localParticipant.unpublishTrack(camPub.track || camPub).catch(() => {});
      camPub = null;
      await publishCamera(tr);
    },
    async replaceCamera(track) {
      if (camPub) await room.localParticipant.unpublishTrack(camPub.track || camPub).catch(() => {});
      camPub = null;
      await publishCamera(track);
    },
    async replaceMic(track) {
      if (micPub) await room.localParticipant.unpublishTrack(micPub.track || micPub).catch(() => {});
      micPub = null;
      await publishMic(track);
    },
    leave() {
      closing = true;
      return room.disconnect();
    },
  };
}
