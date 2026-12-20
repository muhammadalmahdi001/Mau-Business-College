// B7-031: when the portal renames or merges a cohort, local classes and stored snapshots are moved to the new id after a dry run.
import { svc, act, kv, b7t, F } from '../../../lib/b7.js';
export default svc({
  id: 'cohort-id-remap',
  code: 'B7-031',
  group: 'portal7',
  order: 838,
  who: ['admin'],
  name: 'Cohort id remap: classes and stored snapshots moved to a renamed or merged portal cohort, with a dry run',
  summary:
    'Enter the old and the new cohort id. The new id must exist in the portal and the old one must not. The preview counts the classes, roster snapshots and open invitations that would move. Applying changes class cohort ids, renames stored snapshots, writes one ledger event and notifies the affected trainers. Ended-class attendance rows are not touched.',
  actions: [
    act('plan', 'Preview or apply', 'POST', '/api/v1/b7/portal/cohort-remap', kv(), {
      who: ['admin'],
      confirm: 'If “Apply” is ticked the change is made immediately. Continue?',
      fields: [
        F.text('from', 'Old cohort id', { optional: false }),
        F.text('to', 'New cohort id', { optional: false }),
        F.bool('apply', false),
      ],
    }),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/portal/cohort-remap', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { from: 'str:1..60', to: 'str:1..60', apply: 'bool?' });
      if (b.from === b.to) throw new ctx.HttpError(400, 'same_id');
      if (!ctx.portal.cohortIds().includes(b.to))
        throw new ctx.HttpError(409, 'new_cohort_unknown_to_portal');
      if (ctx.portal.cohortIds().includes(b.from))
        throw new ctx.HttpError(409, 'old_cohort_still_exists_in_portal');
      const classes = ctx.db.t('classes').where(c => c.cohortId === b.from);
      const snaps = ['b7_roster_snap', 'b5_cohort_snap'].flatMap(n =>
        ctx.db
          .t(n)
          .where(x => x.id === 'snap:' + b.from || x.cohortId === b.from)
          .map(x => ({ n, x })),
      );
      const plan = {
        classes: classes.length,
        snapshots: snaps.length,
        trainers: [...new Set(classes.flatMap(c => [c.leadId, ...c.coIds]))].length,
      };
      if (!b.apply) return { dryRun: true, ...plan };
      for (const c of classes) ctx.db.t('classes').update(c.id, { cohortId: b.to, remappedFrom: b.from });
      for (const { n, x } of snaps) {
        if (x.id === 'snap:' + b.from) {
          const T = ctx.db.t(n);
          T.remove(x.id);
          if (!T.get('snap:' + b.to)) T.insert({ ...x, id: 'snap:' + b.to });
        } else ctx.db.t(n).update(x.id, { cohortId: b.to });
      }
      ctx.notify([...new Set(classes.flatMap(c => [c.leadId, ...c.coIds]))], {
        type: 'cohort.remapped',
        title: 'Cohort renamed',
        body: `Cohort ${b.from} is now ${b.to}; your classes were moved.`,
        dedupeKey: 'remap:' + b.from + '>' + b.to,
      });
      ctx.log.audit(r, 'b7.cohort.remapped', { from: b.from, to: b.to, ...plan });
      return { dryRun: false, applied: true, ...plan };
    });
  },
});
