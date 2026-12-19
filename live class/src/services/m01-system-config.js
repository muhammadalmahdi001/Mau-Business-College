export default {
  id: 'system-config',
  order: 0.8,
  codes: {
    'LC-489': ['B', 'System configuration dashboard API'],
    'LC-498': [
      'P',
      'Environment-specific settings via env vars + stored config',
      'No per-environment profiles',
    ],
    'LC-491': ['B', 'Global recording policy switch'],
    'LC-495': ['B', 'Allowed file types and upload limits configurable'],
    'LC-506': ['B', 'Every privileged config change recorded with before/after'],
    'LC-507': ['B', 'Feature flags'],
  },
  init(ctx) {
    const defaults = {
      maxParticipants: 21,
      recordingEnabled: true,
      maxUploadMb: 15,
      allowedTypes: ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'pptx', 'docx', 'xlsx', 'txt', 'csv'],
      reminderMin: [60, 10],
      libraryDomains: ['library.measur.ac.ke'],
      mfaRequiredRoles: ['admin', 'auditor'],
      flags: { whiteboard: true, polls: true, breakouts: true, screenshare: true },
    };
    const row = ctx.db.t('kv').get('sysconf') || ctx.db.t('kv').insert({ id: 'sysconf', v: defaults });
    ctx.sysconf = { ...defaults, ...row.v };
    ctx.flag = n => ctx.sysconf.flags?.[n] !== false;
    ctx.route('GET', '/api/v1/admin/config', { need: 'admin' }, () => ({
      config: ctx.sysconf,
      hardLimit: ctx.cfg.hardLimit,
      env: ctx.cfg.env,
      portalAdapter: ctx.portal?.kind,
    }));
    ctx.route('PUT', '/api/v1/admin/config', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        maxParticipants: 'int:1..21?',
        recordingEnabled: 'bool?',
        maxUploadMb: 'int:1..100?',
        allowedTypes: 'arr:..30?',
        reminderMin: 'arr:..5?',
        flags: 'obj?',
        libraryDomains: 'arr:..20?',
        mfaRequiredRoles: 'arr:..5?',
      });
      const before = JSON.parse(JSON.stringify(ctx.sysconf));
      if (Number(r.body.maxParticipants) > ctx.cfg.hardLimit)
        throw new ctx.HttpError(400, 'cannot_exceed_hard_limit_21');
      Object.assign(ctx.sysconf, b);
      ctx.db.t('kv').update('sysconf', { v: ctx.sysconf });
      ctx.log.audit(r, 'config.changed', { before, after: ctx.sysconf });
      return { config: ctx.sysconf };
    });
  },
};
