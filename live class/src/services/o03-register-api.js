export default {
  id: 'register-api',
  order: 90,
  codes: {
    'LC-615': [
      'P',
      'Requirements register served from live service declarations (feature -> service file)',
      'Test references not populated; traceability to tests incomplete',
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/register', { public: true }, () => ({
      features: Object.entries(ctx.registry).map(([code, v]) => ({
        code,
        status: v.status === 'B' ? 'built' : 'partial',
        name: v.name,
        note: v.note || null,
        service: v.service,
        group: v.group || null,
      })),
      closes: Object.entries(ctx.closes).map(([lc, v]) => ({
        lc,
        status: v.status === 'B' ? 'built' : 'partial',
        note: v.note,
        by: v.by,
      })),
    }));
  },
};
