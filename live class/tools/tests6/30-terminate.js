export default async function (t, W) {
  const { ctx, ok } = t;
  const { live } = W;
  const sid = live.session.id;
  // B6-047: a dependency that stays down past the limit ends live classes in order; recovery cancels it
  const g = ctx.criticalGate;
  const realState = g.state;
  const run = () => ctx.kit.automations.get('graceful-termination').run(true);
  g.state = () => ({ at: Date.now(), rows: [{ dependency: 'Ledger file writable', ok: false }] });
  ctx.b6down.since = null;
  let r = await run();
  ok(r.waitingMin === 0 || r.waitingMin < 1, 'B6-047 starts the clock, does not end yet');
  ok(ctx.db.t('sessions').get(sid).status === 'live', 'B6-047 class still live before the limit');
  ctx.b6down.since = Date.now() - 4 * 60000;
  await run();
  ok(
    ctx.db.t('alerts').count?.(a => a.kind === 'platform.critical_down') >= 1 || ctx.b6down.warned,
    'B6-047 staff warned after warn limit',
  );
  g.state = realState;
  r = await run();
  ok(r.healthy === true && ctx.b6down.since === null, 'B6-047 recovery cancels the sequence');
  ok(ctx.db.t('sessions').get(sid).status === 'live', 'B6-047 class untouched after recovery');
  g.state = () => ({ at: Date.now(), rows: [{ dependency: 'Secrets file', ok: false }] });
  ctx.b6down.since = Date.now() - 11 * 60000;
  r = await run();
  ok(
    r.ended >= 1 && ctx.db.t('sessions').get(sid).status === 'ended',
    'B6-047 ends the live class after the end limit ' + JSON.stringify(r),
  );
  ok(
    ctx.audit
      .read()
      .some(e => e.type === 'session.ended' && e.payload?.reason === 'service_dependency_failure') &&
      ctx.audit.read().some(e => e.type === 'b6.sessions.terminated'),
    'B6-047 reason and termination recorded in the ledger',
  );
  g.state = realState;
}
