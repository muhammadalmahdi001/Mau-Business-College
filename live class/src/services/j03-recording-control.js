export default {
  id: 'recording-control',
  order: 47,
  codes: {
    'LC-235': [
      'P',
      'Authorised recording of class: trainer browser composites tiles+mixed audio via MediaRecorder',
      'Client-side recording; no server-side recording worker/SFU egress',
    ],
    'LC-238': ['B', 'Initiator and authorisation basis recorded'],
    'LC-239': ['B', 'Trainer-initiated recording'],
    'LC-240': ['B', 'Administrator recording policy (global switch + class policy)'],
    'LC-242': ['B', 'Recording disabled for classes marked off'],
    'LC-243': ['B', 'Recording start/stop events'],
    'LC-129': ['B', 'Recording state broadcast to every participant'],
    'LC-237': ['B', 'Clear recording indicator state for all participants'],
    'LC-130': [
      'P',
      'Server rejects chunks without an announced active recording',
      'A modified client can still capture locally',
    ],
    'LC-241': [
      'P',
      'Classes with policy "required" prompt trainer client to auto-start',
      'Not enforced server-side',
    ],
  },
  init(ctx) {
    const R = () => ctx.db.t('recordings');
    ctx.recordings = { active: sid => R().find(x => x.sessionId === sid && x.state === 'recording') };
    ctx.route('POST', '/api/v1/sessions/:sid/recording/start', { need: 'staff' }, r => {
      if (ctx.sysconf.recordingEnabled === false || r.cls.policy.recording === 'off')
        throw new ctx.HttpError(403, 'recording_disabled_by_policy');
      if (!['live', 'paused'].includes(r.session.status)) throw new ctx.HttpError(409, 'class_not_live');
      if (ctx.recordings.active(r.session.id)) throw new ctx.HttpError(409, 'already_recording');
      const rec = R().insert({
        sessionId: r.session.id,
        startedBy: r.user.id,
        authorization: `${r.access.relation}:class_policy=${r.cls.policy.recording}:global=${ctx.sysconf.recordingEnabled !== false}`,
        state: 'recording',
        startedAt: Date.now(),
        chunks: [],
        lastChunkAt: Date.now(),
      });
      ctx.log.audit(r, 'recording.started', { authorization: rec.authorization }, rec.id);
      ctx.rt.publish(r.session.id, 'recording.state', {
        recording: true,
        by: r.member?.displayName || r.user.name,
        id: rec.id,
      });
      ctx.bus.emit('recording.state', { recording: rec, state: 'recording' });
      return { recording: { id: rec.id } };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/recording/stop', { need: 'staff' }, r => {
      const rec = ctx.recordings.active(r.session.id);
      if (!rec) throw new ctx.HttpError(409, 'not_recording');
      R().update(rec.id, { state: 'finalizing', stoppedAt: Date.now() });
      ctx.log.audit(r, 'recording.stopped', {}, rec.id);
      ctx.rt.publish(r.session.id, 'recording.state', { recording: false });
      return { id: rec.id, next: 'finalize' };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/recording/state', { need: 'access' }, r => {
      const a = ctx.recordings.active(r.session.id);
      return { recording: !!a, policy: r.cls.policy.recording, id: ctx.rbac.isStaff(r) ? a?.id : undefined };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/recording/mine-active', { need: 'staff' }, r => ({
      id: ctx.recordings.active(r.session.id)?.id || null,
    }));
  },
};
