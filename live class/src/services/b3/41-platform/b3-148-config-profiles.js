// B3-148: named configuration profiles (for example development, staging, production) stored in the system; the profile matching LC_ENV is applied automatically at boot, with a before/after preview and ledger record.
export default {
  id: 'config-profiles',
  order: 201.4,
  group: 'platform',
  codes: {
    'B3-148': [
      'P',
      'Config profiles: per-environment overlays applied at boot with preview and ledger entry',
      'overlays only the keys the existing config API accepts (limits, flags, upload types); secrets and environment variables are not managed here',
    ],
  },
  closes: {
    'LC-498': [
      'P',
      'Environment-specific settings via env vars + stored config + named profiles applied by LC_ENV',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Config profiles',
    summary:
      'A profile is a partial settings object (maxParticipants ≤ 21, recordingEnabled, maxUploadMb, allowedTypes, reminderMin, flags). At boot the profile named like LC_ENV is merged over the current settings. "Preview" shows the changes without applying.',
    actions: [
      {
        id: 'list',
        label: 'Profiles',
        method: 'GET',
        path: '/api/v1/b3/config-profiles',
        fields: [],
        auto: true,
        render: { type: 'json' },
      },
      {
        id: 'save',
        label: 'Save profile',
        method: 'PUT',
        path: '/api/v1/b3/config-profiles/:name',
        fields: [
          { name: 'name', label: 'Name (e.g. production)' },
          { name: 'settings', label: 'Settings (JSON)', type: 'json' },
        ],
        render: { type: 'kv' },
      },
      {
        id: 'preview',
        label: 'Preview / apply',
        method: 'POST',
        path: '/api/v1/b3/config-profiles/:name/apply',
        fields: [
          { name: 'name', label: 'Profile name' },
          { name: 'apply', label: 'Apply now', type: 'checkbox', default: false },
        ],
        render: { type: 'json' },
      },
    ],
  },
  init(ctx) {
    const KV = () => ctx.db.t('kv');
    const all = () => KV().get('b3profiles')?.v || {};
    const save = v =>
      KV().get('b3profiles') ? KV().update('b3profiles', { v }) : KV().insert({ id: 'b3profiles', v });
    const ALLOWED = [
      'maxParticipants',
      'recordingEnabled',
      'maxUploadMb',
      'allowedTypes',
      'reminderMin',
      'flags',
      'libraryDomains',
      'mfaRequiredRoles',
    ];
    const diff = p =>
      Object.entries(p)
        .filter(([k, v]) => JSON.stringify(ctx.sysconf[k]) !== JSON.stringify(v))
        .map(([k, v]) => ({ key: k, from: ctx.sysconf[k], to: v }));
    const apply = (name, by) => {
      const p = all()[name];
      if (!p) return null;
      const d = diff(p);
      if (Number(p.maxParticipants) > ctx.cfg.hardLimit)
        throw new ctx.HttpError(400, 'cannot_exceed_hard_limit');
      Object.assign(ctx.sysconf, p);
      KV().update('sysconf', { v: ctx.sysconf });
      ctx.audit.append({
        type: 'config.profile_applied',
        actorId: by,
        payload: { profile: name, changes: d },
      });
      return d;
    };
    ctx.route('GET', '/api/v1/b3/config-profiles', { need: 'any', roles: ['admin'] }, () => ({
      environment: ctx.cfg.env,
      profiles: all(),
      allowedKeys: ALLOWED,
    }));
    ctx.route('PUT', '/api/v1/b3/config-profiles/:name', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.body, { settings: 'obj' });
      if (!/^[a-z0-9_-]{2,30}$/i.test(r.params.name)) throw new ctx.HttpError(400, 'bad_profile_name');
      const bad = Object.keys(b.settings).filter(k => !ALLOWED.includes(k));
      if (bad.length) throw new ctx.HttpError(400, 'unsupported_keys', { keys: bad });
      if (Number(b.settings.maxParticipants) > ctx.cfg.hardLimit)
        throw new ctx.HttpError(400, 'cannot_exceed_hard_limit');
      save({ ...all(), [r.params.name]: b.settings });
      ctx.kit.audit(
        'config.profile_saved',
        { profile: r.params.name },
        { actorId: r.user.id, actorRole: 'admin' },
      );
      return { saved: r.params.name, keys: Object.keys(b.settings).join(', ') };
    });
    ctx.route('POST', '/api/v1/b3/config-profiles/:name/apply', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.body, { apply: 'bool?' });
      const p = all()[r.params.name];
      if (!p) throw new ctx.HttpError(404, 'profile_not_found');
      if (!b.apply) return { applied: false, changes: diff(p) };
      return { applied: true, changes: apply(r.params.name, r.user.id) };
    });
    if (all()[ctx.cfg.env]) {
      try {
        apply(ctx.cfg.env, 'system');
      } catch {}
    }
  },
};
