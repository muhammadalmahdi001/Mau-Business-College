export default {
  id: 'class-instant',
  order: 21,
  codes: { 'LC-028': ['B', 'One-off unscheduled teaching session opens immediately'] },
  init(ctx) {
    ctx.route('POST', '/api/v1/classes/instant', { need: 'trainer', status: 201 }, r =>
      ctx.classes.create(r.user, r.body, { instant: true }),
    );
  },
};
