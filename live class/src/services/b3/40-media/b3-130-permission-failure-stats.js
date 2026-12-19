// B3-130: counts how many students could not use their camera or microphone and why (denied, no device, device busy), from the device report and getUserMedia error names, with the fix to suggest for each.
export default {
  id: 'permission-failure-stats',
  order: 190.6,
  group: 'media',
  codes: {
    'B3-130': ['B', 'Permission-failure stats: denied / no device / busy counts with the fix for each'],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Camera/mic problems',
    summary:
      "Reasons come from the browser's own error names: NotAllowedError (permission denied), NotFoundError (no device), NotReadableError (device in use by another app), OverconstrainedError (settings not supported). Each comes with the usual fix.",
    actions: [
      {
        id: 'run',
        label: 'Summary',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/permission-failures',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'reasons',
          cols: [
            { key: 'reason', label: 'Reason' },
            { key: 'students', label: 'Students' },
            { key: 'fix', label: 'Suggested fix' },
            { key: 'names', label: 'Who' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const FIX = {
      NotAllowedError: 'Click the padlock in the address bar and allow camera/microphone, then reload.',
      NotFoundError: 'No camera/microphone detected: plug one in or join audio-only from a phone.',
      NotReadableError: 'Another app (Zoom, Teams, camera app) is using the device: close it and retry.',
      OverconstrainedError:
        'The chosen device cannot meet the request: pick another device in the pre-join screen.',
      denied: 'Permission is blocked in the browser settings for this site.',
      none: 'No device of this type is present.',
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b3/permission-failures', { need: 'teaching' }, r => {
      const rows = ctx.b3.devices.reportsOf(r.session.id);
      const by = new Map();
      const add = (k, uid) => (by.get(k) || by.set(k, new Set()).get(k)).add(uid);
      for (const x of rows) {
        if (x.camPerm === 'denied' || x.micPerm === 'denied') add('denied', x.userId);
        if (x.cameras === 0 || x.mics === 0) add('none', x.userId);
        for (const e of x.gumErrors || []) add(e, x.userId);
      }
      return {
        reports: rows.length,
        reasons: [...by.entries()]
          .map(([k, s]) => ({
            reason: k,
            students: s.size,
            fix: FIX[k] || 'See browser console / support guide.',
            names: [...s]
              .slice(0, 6)
              .map(u => ctx.kit.userName(u))
              .join(', '),
          }))
          .sort((a, c) => c.students - a.students),
      };
    });
  },
};
