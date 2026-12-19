export default {
  id: 'recording-notice',
  order: 46,
  codes: {
    'LC-236': ['B', 'Recording notice acknowledgement required before joining recorded classes'],
    'LC-486': ['B', 'Recording and privacy notice shown before joining'],
    'LC-397': ['B', 'Clear recording/data-processing notice text served by API'],
    'LC-408': ['B', 'Notice states who can access recordings'],
    'LC-398': [
      'P',
      'Acknowledgement captured (not consent)',
      'Legal basis assessment (LC-399) must decide whether consent is needed',
    ],
  },
  init(ctx) {
    const NOTICE = {
      version: '2026.1',
      text: 'This class may be recorded (audio, video, shared screen, chat). Recordings are used for teaching, revision and assessment evidence by MAU Business College. Access: your trainers, college administrators and enrolled students of this class, for a limited period. Retention follows college policy.',
    };
    ctx.route('GET', '/api/v1/sessions/:sid/recording/notice', { need: 'access' }, r => ({
      ...NOTICE,
      recordingPolicy: r.cls.policy.recording,
      whoCanView: [
        'Lead and co-trainers',
        'College administrators',
        'Students enrolled in this class cohort (time-limited)',
      ],
    }));
    ctx.joinChecks.push((r, b) => {
      if (r.cls.policy.recording === 'off') return;
      if (
        ctx.db
          .t('consents')
          .find(
            c => c.sessionId === r.session.id && c.userId === r.user.id && c.noticeVersion === NOTICE.version,
          )
      )
        return;
      if (!b.ackRecording) throw new ctx.HttpError(428, 'recording_notice_ack_required', { notice: NOTICE });
      ctx.db.t('consents').insert({
        sessionId: r.session.id,
        userId: r.user.id,
        noticeVersion: NOTICE.version,
        kind: 'acknowledgement',
        ts: Date.now(),
      });
      ctx.audit.append({
        type: 'recording.notice.acknowledged',
        sessionId: r.session.id,
        actorId: r.user.id,
        actorRole: r.access.relation,
        payload: { version: NOTICE.version },
      });
    });
  },
};
