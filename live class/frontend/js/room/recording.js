import { t } from '../core/i18n.js';
// Recording tab. The trainer who starts a recording keeps this tab open: the browser records the mixed stage
// and uploads it in chunks, so a dropped connection loses seconds, not the class. Everyone sees the notice.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtDuration, fmtDateTime } from '../core/format.js';
import { button, actionButton } from '../ui/button.js';
import { chip, statusChip } from '../ui/chip.js';
import { banner } from '../ui/banner.js';
import { card } from '../ui/misc.js';
import { toast } from '../ui/toast.js';
import { confirmDialog } from '../ui/modal.js';
import { replayPlayer } from './replay-player.js';

import { lt } from '../learn/i18n.js';
const CHUNK_MS = 5000;

export default function recording(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const bannerBar = h(
    'div',
    { class: 'banner banner-live', role: 'status', hidden: true },
    h('span', { class: 'rec-dot' }),
    h(
      'div',
      { class: 'banner-body' },
      h('div', { class: 'banner-title' }, lt('This class is being recorded')),
      h('div', {}, lt('Your camera, microphone and screen may appear in the recording.')),
    ),
  );
  const box = h('div', { class: 'stack' }),
    listBox = h('div'),
    playerBox = h('div');
  let state = { recording: false, policy: 'optional' },
    notice = null,
    rec = null,
    active = null;

  async function load() {
    [state, notice] = await Promise.all([
      c.api.get(`${S}/recording/state`),
      c.api.get(`${S}/recording/notice`).catch(() => null),
    ]);
    bannerBar.hidden = !state.recording;
    draw();
    loadList();
  }

  async function loadList() {
    const r = await c.api.get(`${S}/recordings`).catch(() => ({ recordings: [] }));
    const done = r.recordings.filter(x => x.state === 'complete');
    mount(
      listBox,
      card(
        lt('Recordings of this class'),
        r.recordings.length
          ? h(
              'ul',
              { class: 'rows' },
              r.recordings.map(x =>
                h(
                  'li',
                  {},
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, fmtDateTime(x.startedAt)),
                    h(
                      'div',
                      { class: 'sub' },
                      x.durationMs ? fmtDuration(x.durationMs) : lt('Still being prepared'),
                    ),
                  ),
                  statusChip(x.state),
                  x.state === 'complete'
                    ? button(lt('Watch'), { small: true, icon: 'play', onclick: () => watch(x) })
                    : null,
                ),
              ),
            )
          : h('p', { class: 'muted' }, lt('Nothing has been recorded yet.')),
      ),
    );
  }
  async function watch(r) {
    active?.stop();
    try {
      active = await replayPlayer({ sid: c.sid, rec: r, staff: c.isStaff });
      mount(
        playerBox,
        card(lt('Replay'), active.el, {
          actions: button(lt('Close'), {
            kind: 'tertiary',
            onclick: () => {
              active.stop();
              active = null;
              mount(playerBox);
            },
          }),
        }),
      );
    } catch (e) {
      mount(playerBox, banner('problem', lt('This recording cannot be opened'), e.plain));
    }
  }

  // ---------- the recorder itself
  async function start() {
    if (!window.MediaRecorder) {
      toast(lt('This browser cannot record. Use Chrome, Edge or Firefox on a computer.'), { tone: 'error' });
      return;
    }
    const r = await c.api.post(`${S}/recording/start`, { ackRecording: true });
    rec = { id: r.recording.id, n: 0, queue: [], uploading: false, failed: 0, start: Date.now() };
    try {
      const stream = new MediaStream();
      const local = c.shared.media?.local();
      local?.getAudioTracks().forEach(t => stream.addTrack(t));
      // Mix every remote voice into the recording.
      const ac = new AudioContext();
      const dest = ac.createMediaStreamDestination();
      for (const p of c.shared.media?.peers?.() || [])
        p.pc.getReceivers().forEach(rc => {
          if (rc.track?.kind === 'audio')
            ac.createMediaStreamSource(new MediaStream([rc.track])).connect(dest);
        });
      local?.getAudioTracks().forEach(t => ac.createMediaStreamSource(new MediaStream([t])).connect(dest));
      dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
      const vid = document.querySelector('.stage video');
      const cap = vid?.captureStream?.();
      cap?.getVideoTracks().forEach(t => stream.addTrack(t));
      const mime = ['video/webm;codecs=vp8,opus', 'video/webm', 'audio/webm'].find(m =>
        MediaRecorder.isTypeSupported(m),
      );
      rec.ac = ac;
      rec.mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 800000 });
      rec.mr.ondataavailable = e => {
        if (e.data.size) {
          rec.queue.push({ n: rec.n++, blob: e.data });
          pump();
        }
      };
      rec.mr.start(CHUNK_MS);
      toast(lt('Recording started. Keep this tab open.'), { tone: 'success' });
    } catch (e) {
      await c.api
        .post(`${S}/recordings/${rec.id}/failure`, { reason: 'recorder_could_not_start' })
        .catch(() => {});
      rec = null;
      toast('The recorder could not start: ' + e.message, { tone: 'error' });
    }
    load();
  }
  async function pump() {
    if (!rec || rec.uploading) return;
    rec.uploading = true;
    while (rec?.queue.length) {
      const ch = rec.queue[0];
      try {
        await c.api.upload(
          `${S}/recordings/${rec.id}/chunks/${ch.n}`,
          new File([ch.blob], 'chunk.webm', { type: 'video/webm' }),
          {},
          'PUT',
        );
        rec.queue.shift();
        rec.failed = 0;
      } catch (e) {
        rec.failed++;
        if (rec.failed > 6) {
          toast(lt('Uploads keep failing. Check your connection.'), { tone: 'error' });
          break;
        }
        await new Promise(r => setTimeout(r, 1500 * rec.failed));
      }
    }
    if (rec) rec.uploading = false;
  }
  async function stop() {
    if (!rec?.mr) {
      await c.api.post(`${S}/recording/stop`);
      load();
      return;
    }
    const mr = rec.mr;
    const r = rec;
    await new Promise(res => {
      mr.onstop = res;
      mr.stop();
    });
    await c.api.post(`${S}/recording/stop`);
    for (let i = 0; i < 40 && (r.queue.length || r.uploading); i++) {
      r.uploading || pump();
      await new Promise(x => setTimeout(x, 500));
    }
    const out = await c.api
      .post(`${S}/recordings/${r.id}/finalize`, { totalChunks: r.n, durationMs: Date.now() - r.start })
      .catch(e => {
        toast(e.plain, { tone: 'error' });
        return null;
      });
    r.ac?.close();
    rec = null;
    if (out)
      toast(out.state === 'complete' ? lt('Recording saved.') : lt('Recording saved with missing parts.'), {
        tone: out.state === 'complete' ? 'success' : 'info',
      });
    load();
  }

  function draw() {
    const live = state.recording,
      mine = !!rec;
    mount(
      box,
      notice
        ? card(
            lt('Recording notice'),
            h(
              'div',
              { class: 'stack' },
              h('p', {}, notice.text),
              h(
                'ul',
                {},
                (notice.whoCanView || []).map(w => h('li', {}, w)),
              ),
              h(
                'p',
                { class: 'small muted' },
                lt('Policy for this class: {a}', { a: notice.recordingPolicy }),
              ),
            ),
          )
        : null,
      c.isStaff
        ? card(
            lt('Recorder'),
            h(
              'div',
              { class: 'stack' },
              state.policy === 'off'
                ? banner('waiting', lt('Recording is switched off for this class'), null)
                : live
                  ? banner(
                      'live',
                      mine ? lt('You are recording this class') : lt('Another trainer is recording'),
                      mine
                        ? lt('Started {a} ago. Keep this tab open until you stop.', {
                            a: fmtDuration(Date.now() - rec.start),
                          })
                        : null,
                    )
                  : banner('info', lt('Not recording'), lt('Learners are told before recording starts.')),
              h(
                'div',
                { class: 'row' },
                !live && state.policy !== 'off'
                  ? actionButton('Start recording', start, { kind: 'primary', icon: 'record' })
                  : null,
                live && state.policy !== 'required'
                  ? actionButton(
                      'Stop recording',
                      async () => {
                        if (
                          await confirmDialog({
                            title: lt('Stop the recording?'),
                            text: lt('The recording is saved and learners can watch it after the class.'),
                            confirmLabel: 'Stop recording',
                            cancelLabel: 'Keep recording',
                          })
                        )
                          await stop();
                      },
                      { kind: 'danger-outline', icon: 'stop' },
                    )
                  : null,
                live && state.policy === 'required'
                  ? chip(lt('Required: stops when the class ends'), 'info', 'info')
                  : null,
              ),
            ),
          )
        : null,
      playerBox,
      listBox,
    );
  }
  c.on('recording.state', load);
  c.on('session.ended', async () => {
    if (rec) await stop().catch(() => {});
  });
  return {
    id: 'recording',
    title: t('room.tab.recording'),
    el: box,
    banner: bannerBar,
    start: load,
    shown: load,
    stop: () => {
      active?.stop();
      try {
        rec?.mr?.stop();
      } catch {
        /* ignore */
      }
    },
  };
}
