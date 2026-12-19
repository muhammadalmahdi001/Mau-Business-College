// B7-057: if the lead’s connection disappears mid-class and a co-trainer is present, the co-trainer is made acting lead until the lead returns.
import { autoSvc, b7t } from '../../../lib/b7.js';
export default autoSvc({
  id: 'lead-drop-failover',
  code: 'B7-057',
  group: 'trainer7',
  order: 878,
  name: 'Lead-drop failover: a present co-trainer becomes acting lead when the lead’s connection is gone',
  who: ['trainer', 'admin'],
  summary:
    'For each live class every 30 seconds: if the lead has had no open event stream for the grace time and a co-trainer is connected, the class’s substitute lead is set to that co-trainer and everyone present is told. When the original lead reconnects the acting lead is withdrawn. Both changes are ledgered; classes with no co-trainer only raise an alert.',
  def: { graceSec: 90 },
  labels: { graceSec: 'Lead gone for (seconds)' },
  ranges: { graceSec: '20..900' },
  everyMs: 30000,
  rows: 'log',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'title', label: 'Class' },
    { key: 'event', label: 'Event' },
    { key: 'actingLead', label: 'Acting lead' },
  ],
  run(ctx, cfg) {
    const T = b7t(ctx)('failovers');
    const G = new Map();
    let acts = 0;
    for (const s of ctx.db.t('sessions').where(s => s.status === 'live')) {
      const c = ctx.db.t('classes').get(s.classId);
      if (!c) continue;
      const open = T.find(x => x.sessionId === s.id && !x.revertedAt);
      const lead = open ? open.fromId : s.substituteLeadId || c.leadId;
      const here = ctx.rt.connections(s.id, lead).length > 0;
      if (open) {
        if (ctx.rt.connections(s.id, open.fromId).length > 0) {
          ctx.db.t('sessions').update(s.id, { substituteLeadId: open.prevSub || null });
          T.update(open.id, { revertedAt: Date.now() });
          ctx.audit.append({ type: 'b7.failover.reverted', sessionId: s.id, payload: { lead: open.fromId } });
          ctx.rt.publish(s.id, 'lead.returned', { userId: open.fromId });
          T.insert({
            sessionId: s.id,
            event: 'reverted',
            title: c.title,
            at: Date.now(),
            actingLead: '—',
            revertedAt: Date.now(),
            fromId: open.fromId,
          });
          acts++;
        }
        continue;
      }
      const k = s.id;
      if (here) {
        b7t(ctx)('gone').get('g:' + k) && b7t(ctx)('gone').remove('g:' + k);
        continue;
      }
      const g = b7t(ctx)('gone');
      let row = g.get('g:' + k);
      if (!row) {
        g.insert({ id: 'g:' + k, since: Date.now() });
        continue;
      }
      if (Date.now() - row.since < cfg.graceSec * 1000) continue;
      const co = c.coIds.find(u => ctx.rt.connections(s.id, u).length > 0);
      if (!co) {
        ctx.kit.alert({
          kind: 'class.lead_gone',
          severity: 'critical',
          sessionId: s.id,
          key: 'b7gone:' + s.id,
          ttlMs: 600000,
          text: 'The lead trainer has been disconnected and no co-trainer is present.',
          alsoAdmins: true,
        });
        continue;
      }
      const prevSub = s.substituteLeadId || null;
      ctx.db.t('sessions').update(s.id, { substituteLeadId: co });
      T.insert({
        sessionId: s.id,
        fromId: lead,
        toId: co,
        prevSub,
        at: Date.now(),
        event: 'failover',
        title: c.title,
        actingLead: ctx.kit.userName(co),
      });
      ctx.audit.append({ type: 'b7.failover.applied', sessionId: s.id, targetId: co, payload: { lead } });
      ctx.rt.publish(s.id, 'lead.changed', { actingLead: ctx.kit.userName(co) });
      ctx.notify([lead, co], {
        type: 'class.failover',
        sessionId: s.id,
        title: 'Acting lead assigned',
        body: `${ctx.kit.userName(co)} is acting lead because the lead disconnected.`,
        dedupeKey: 'b7fo:' + s.id + ':' + Date.now(),
      });
      g.remove('g:' + k);
      acts++;
    }
    return { actions: acts };
  },
  extra: ctx => ({
    log: b7t(ctx)('failovers')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 50),
  }),
});
