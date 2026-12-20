// B3-125: one-time-per-class device report from each student's browser (browser family, OS family, number of cameras/microphones, permission state, mobile or desktop), summarised for staff so support can plan for what people actually use.
export default {
  id: 'device-census',
  order: 190.1,
  group: 'media',
  codes: {
    'B3-125': [
      'B',
      'Device census: browser/OS family, camera/mic counts, permission state, per class and per cohort',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Device census',
    summary:
      "Each student's browser reports once when they enter the class: browser and OS family (from the user-agent), number of cameras and microphones, and whether camera/microphone permission is granted, denied or not asked. No device names, labels or IDs are collected.",
    liveGlobal: null,
    live: 'live/b3-125-device-report.js',
    actions: [
      {
        id: 'run',
        label: 'Summary',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/devices',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'groups',
          cols: [
            { key: 'dimension', label: 'Dimension' },
            { key: 'value', label: 'Value' },
            { key: 'count', label: 'Students' },
            { key: 'pct', label: '%' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('b3_device_reports');
    const fam = ua => {
      const u = String(ua || '');
      const b = /Edg\//.test(u)
        ? 'Edge'
        : /OPR\/|Opera/.test(u)
          ? 'Opera'
          : /Firefox\//.test(u)
            ? 'Firefox'
            : /Chrome\//.test(u)
              ? 'Chrome'
              : /Safari\//.test(u)
                ? 'Safari'
                : 'Other';
      const o = /Android/.test(u)
        ? 'Android'
        : /iPhone|iPad|iPod/.test(u)
          ? 'iOS'
          : /Windows/.test(u)
            ? 'Windows'
            : /Mac OS X/.test(u)
              ? 'macOS'
              : /CrOS/.test(u)
                ? 'ChromeOS'
                : /Linux/.test(u)
                  ? 'Linux'
                  : 'Other';
      return { browser: b, os: o, mobile: /Mobi|Android|iPhone/.test(u) };
    };
    ctx.b3.devices = { fam, reportsOf: sid => T().where(x => x.sessionId === sid) };
    ctx.route('POST', '/api/v1/sessions/:sid/b3/device-report', { need: 'member' }, r => {
      const b = ctx.validate(r.body, {
        cameras: 'int:0..20',
        mics: 'int:0..20',
        camPerm: 'enum:granted|denied|prompt|unknown',
        micPerm: 'enum:granted|denied|prompt|unknown',
        gumError: 'str:0..40?',
      });
      if (r.user.role !== 'student') return { ignored: true };
      const old = T().find(x => x.sessionId === r.session.id && x.userId === r.user.id);
      const row = {
        sessionId: r.session.id,
        userId: r.user.id,
        ...fam(r.headers['user-agent']),
        cameras: b.cameras,
        mics: b.mics,
        camPerm: b.camPerm,
        micPerm: b.micPerm,
        gumErrors: [...(old?.gumErrors || []), ...(b.gumError ? [b.gumError] : [])].slice(-10),
        ts: Date.now(),
      };
      old ? T().update(old.id, row) : T().insert(row);
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b3/devices', { need: 'teaching' }, r => {
      const rows = T().where(x => x.sessionId === r.session.id);
      const n = rows.length;
      const groups = [];
      const dim = (name, f) => {
        const m = new Map();
        for (const x of rows) m.set(f(x), (m.get(f(x)) || 0) + 1);
        for (const [value, count] of [...m].sort((a, c) => c[1] - a[1]))
          groups.push({ dimension: name, value, count, pct: ctx.kit.stats.round((100 * count) / n, 0) });
      };
      if (n) {
        dim('Browser', x => x.browser);
        dim('OS', x => x.os);
        dim('Device', x => (x.mobile ? 'mobile' : 'desktop/laptop'));
        dim('Camera', x => (x.cameras ? 'has camera' : 'no camera'));
        dim('Microphone', x => (x.mics ? 'has microphone' : 'no microphone'));
        dim('Camera permission', x => x.camPerm);
        dim('Mic permission', x => x.micPerm);
      }
      return { reports: n, groups };
    });
  },
};
