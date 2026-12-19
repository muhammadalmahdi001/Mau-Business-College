export default {
  id: 'incidents',
  order: 54,
  codes: {
    'LC-455': ['B', 'Unresolved incidents displayed to trainers'],
    'LC-484': ['B', 'Students report technical issues'],
    'LC-485': ['B', 'Students report inappropriate behaviour'],
    'LC-404': [
      'P',
      'Personal-data-breach record with 72h notification deadline',
      'Workflow is a register + deadline only; regulator notification is manual',
    ],
  },
  init(ctx) {
    const I = () => ctx.db.t('incidents');
    ctx.route('POST', '/api/v1/sessions/:sid/incidents', { need: 'access' }, r => {
      const b = ctx.validate(r.body, {
        kind: 'enum:technical|behaviour',
        text: 'str:5..1000',
        severity: 'enum:low|medium|high?',
      });
      const i = I().insert({
        sessionId: r.session.id,
        reporter: r.user.id,
        kind: b.kind,
        text: b.text,
        severity: b.severity || 'low',
        status: 'open',
        notes: [],
      });
      ctx.log.audit(r, 'incident.reported', { kind: b.kind, severity: i.severity }, i.id);
      ctx.notify([r.session.substituteLeadId || r.cls.leadId, ...r.cls.coIds], {
        type: 'incident.reported',
        title: 'Incident reported',
        body: `${b.kind} issue reported in ${r.cls.title}`,
        sessionId: r.session.id,
        dedupeKey: 'inc:' + i.id,
      });
      ctx.rt.publish(r.session.id, 'incident.new', { id: i.id }, { staffOnly: true });
      return { incident: { id: i.id, status: i.status } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/incidents', { need: 'staff' }, r => ({
      incidents: I()
        .where(i => i.sessionId === r.session.id)
        .map(i => ({ ...i, reporterName: ctx.db.t('users').get(i.reporter)?.name })),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/incidents/:iid/resolve', { need: 'staff' }, r => {
      const i = I().get(r.params.iid);
      if (!i || i.sessionId !== r.session.id) throw new ctx.HttpError(404, 'incident_not_found');
      const b = ctx.validate(r.body, { note: 'str:3..500' });
      I().update(i.id, {
        status: 'resolved',
        resolvedBy: r.user.id,
        resolvedAt: Date.now(),
        notes: [...i.notes, { by: r.user.id, text: b.note, at: Date.now() }],
      });
      ctx.log.audit(r, 'incident.resolved', {}, i.id);
      return { ok: true };
    });
    ctx.route('POST', '/api/v1/admin/privacy-incidents', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        text: 'str:10..2000',
        affected: 'int:0..100000',
        discoveredAt: 'str:1..40?',
      });
      const t = b.discoveredAt ? ctx.timeRules.parse(b.discoveredAt) : Date.now();
      const i = I().insert({
        sessionId: null,
        reporter: r.user.id,
        kind: 'privacy_breach',
        text: b.text,
        affected: b.affected,
        severity: 'high',
        status: 'open',
        notes: [],
        notifyBy: t + 72 * 3600000,
      });
      ctx.log.audit(r, 'privacy_incident.recorded', { affected: b.affected, notifyBy: i.notifyBy }, i.id);
      return { incident: i };
    });
  },
};
