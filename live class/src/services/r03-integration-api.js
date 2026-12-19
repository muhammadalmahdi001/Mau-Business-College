import crypto from 'node:crypto';
export default {
  id: 'integration-api',
  order: 7.5,
  codes: {
    'LC-512': [
      'P',
      'Versioned class/session API (/api/v1) plus machine-readable integration contract',
      'Contract is a hand-written list, not generated OpenAPI',
    ],
    'LC-530': [
      'P',
      'Stable integration contracts served at /api/v1/integration/contract',
      'Migration documentation not written',
    ],
    'LC-517': ['B', 'Replay authorisation adapter for the portal (service-key protected)'],
    'LC-518': ['B', 'Attendance-result export adapter (approved records only, no grades)'],
    'LC-520': ['B', 'Integration health monitoring'],
    'LC-524': ['B', 'Timetable sync conflict detection (never silently overwrites)'],
  },
  init(ctx) {
    const key =
      process.env.LC_INTEGRATION_KEY ||
      crypto.createHmac('sha256', ctx.cfg.secrets.tokenSecret).update('integration-key').digest('hex');
    ctx.integrationKey = key;
    const need = r => {
      const k = String(r.headers['x-integration-key'] || '');
      if (k.length !== key.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(key))) {
        ctx.bus.emit('auth.failed', { ip: r.ip, path: r.path });
        throw new ctx.HttpError(401, 'integration_key_invalid');
      }
    };
    ctx.route('GET', '/api/v1/admin/integration/key', { need: 'admin' }, r => {
      ctx.log.audit(r, 'integration.key.viewed', {});
      return { header: 'X-Integration-Key', key };
    });
    ctx.route('GET', '/api/v1/integration/contract', { public: true }, r => {
      need(r);
      return {
        version: 'v1',
        endpoints: [
          { m: 'POST', p: '/api/v1/integration/replay-authz', body: '{externalId, sessionId}' },
          { m: 'GET', p: '/api/v1/integration/attendance/:sessionId' },
          {
            m: 'POST',
            p: '/api/v1/integration/timetable',
            body: '{ref, cohortId, title, startAt, endAt, leadExternalId, apply?}',
          },
          { m: 'GET', p: '/api/v1/integration/health' },
        ],
        events: ['session.state', 'attendance.approved', 'notification.created'],
        eventHeaders: ['X-Event-Id (idempotency)', 'X-Signature (HMAC-SHA256 of body with integration key)'],
      };
    });
    ctx.route('POST', '/api/v1/integration/replay-authz', { public: true }, r => {
      need(r);
      const b = ctx.validate(r.body, { externalId: 'str:1..64', sessionId: 'str:1..64' });
      const u = ctx.db.t('users').find(x => x.externalId === b.externalId);
      const s = ctx.db.t('sessions').get(b.sessionId);
      if (!u || !u.active || !s) return { allowed: false, reason: 'unknown_user_or_session' };
      const cls = ctx.db.t('classes').get(s.classId);
      const a = ctx.authz.resolve(u, s, cls);
      const d = ctx.replay.allowed(s, cls, u, a);
      return { allowed: d.ok, reason: d.reason || null, until: d.until || null };
    });
    ctx.route('GET', '/api/v1/integration/attendance/:sessionId', { public: true }, r => {
      need(r);
      const rows = ctx.db
        .t('attendance')
        .where(a => a.sessionId === r.params.sessionId && a.state === 'final');
      return {
        sessionId: r.params.sessionId,
        kind: 'attendance-result',
        note: 'Institutionally approved attendance only. Contains no grades.',
        results: rows.map(a => ({
          externalId: ctx.db.t('users').get(a.userId)?.externalId,
          status: a.officialStatus,
          attendedMin: Math.round(a.computed.attendedMs / 60000),
        })),
      };
    });
    ctx.route('POST', '/api/v1/integration/timetable', { public: true }, r => {
      need(r);
      const b = ctx.validate(r.body, {
        ref: 'str:1..60',
        cohortId: 'str:1..40',
        title: 'str:3..120',
        startAt: 'str:1..40',
        endAt: 'str:1..40',
        leadExternalId: 'str:1..64',
        apply: 'bool?',
      });
      const start = ctx.timeRules.parse(b.startAt),
        end = ctx.timeRules.parse(b.endAt);
      const cls = ctx.db.t('classes').find(c => c.timetableRef === b.ref);
      const lead = ctx.identity.ensure(b.leadExternalId);
      if (!lead) throw new ctx.HttpError(400, 'unknown_lead');
      if (!cls) {
        const out = ctx.classes.create(
          { ...lead, role: 'admin' },
          {
            title: b.title,
            cohortId: b.cohortId,
            startAt: start,
            endAt: end,
            leadId: lead.id,
            timetableRef: b.ref,
          },
        );
        ctx.audit.append({
          type: 'timetable.imported',
          sessionId: out.session.id,
          actorId: 'portal',
          actorRole: 'integration',
          payload: { ref: b.ref },
        });
        return { action: 'created', sessionId: out.session.id };
      }
      const s = ctx.db.t('sessions').find(x => x.classId === cls.id && x.seq === 1);
      if (s.plannedStart === start && s.plannedEnd === end) return { action: 'unchanged', sessionId: s.id };
      if (!b.apply || !['scheduled', 'open'].includes(s.status)) {
        const c = ctx.db.t('sync_conflicts').insert({
          sessionId: s.id,
          ref: b.ref,
          local: { start: s.plannedStart, end: s.plannedEnd, status: s.status },
          portal: { start, end },
          status: 'open',
        });
        ctx.audit.append({
          type: 'timetable.conflict',
          sessionId: s.id,
          actorId: 'portal',
          actorRole: 'integration',
          targetId: c.id,
          payload: { ref: b.ref },
        });
        return { action: 'conflict', conflictId: c.id, local: c.local, portal: c.portal };
      }
      ctx.db.t('schedule_history').insert({
        sessionId: s.id,
        fromStart: s.plannedStart,
        fromEnd: s.plannedEnd,
        toStart: start,
        toEnd: end,
        reason: 'portal timetable sync',
        actor: 'portal',
        ts: Date.now(),
      });
      ctx.db.t('sessions').update(s.id, { plannedStart: start, plannedEnd: end });
      ctx.bus.emit('session.rescheduled', { session: ctx.db.t('sessions').get(s.id) });
      return { action: 'rescheduled', sessionId: s.id };
    });
    ctx.route('GET', '/api/v1/admin/integration/conflicts', { need: 'admin' }, () => ({
      conflicts: ctx.db.t('sync_conflicts').all(),
    }));
    ctx.route('GET', '/api/v1/integration/health', { public: true }, r => {
      need(r);
      return ctx.portalHealth();
    });
  },
};
