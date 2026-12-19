// LC-599 audit-chain verification: every kind of tampering is found, an untouched ledger passes, and the chain survives a restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { withServer, tokenFor } from './_h.js';
const canon = v =>
  v === null || typeof v !== 'object'
    ? JSON.stringify(v)
    : Array.isArray(v)
      ? '[' + v.map(canon).join(',') + ']'
      : '{' +
        Object.keys(v)
          .filter(k => v[k] !== undefined)
          .sort()
          .map(k => JSON.stringify(k) + ':' + canon(v[k]))
          .join(',') +
        '}';
const h = o => crypto.createHash('sha256').update(canon(o)).digest('hex');
const lines = ctx => fs.readFileSync(ctx.audit.file, 'utf8').split('\n').filter(Boolean);
const write = (ctx, ls) => fs.writeFileSync(ctx.audit.file, ls.join('\n') + '\n');
const kinds = ctx => ctx.auditVerify().findings.map(f => f.kind);
const seed = ctx => {
  for (let i = 0; i < 12; i++) ctx.audit.append({ type: 'unit.event', payload: { i } });
  return lines(ctx);
};
test('an untouched ledger verifies', () =>
  withServer(ctx => {
    seed(ctx);
    const r = ctx.auditVerify();
    assert.equal(r.ok, true);
    assert.ok(r.events >= 12);
  }));
test('an altered payload is found as altered_hash at that sequence number', () =>
  withServer(ctx => {
    const ls = seed(ctx);
    const i = ls.length - 5;
    const e = JSON.parse(ls[i]);
    e.payload = { i: 999 };
    ls[i] = JSON.stringify(e);
    write(ctx, ls);
    const f = ctx.auditVerify().findings;
    assert.ok(
      f.some(x => x.kind === 'altered_hash' && x.seq === e.seq),
      JSON.stringify(f),
    );
  }));
test('a deleted event is found as a sequence gap and a broken chain', () =>
  withServer(ctx => {
    const ls = seed(ctx);
    ls.splice(ls.length - 6, 1);
    write(ctx, ls);
    const k = kinds(ctx);
    assert.ok(k.includes('sequence_gap') && k.includes('broken_chain'), k.join());
  }));
test('swapped events are found', () =>
  withServer(ctx => {
    const ls = seed(ctx);
    const n = ls.length;
    [ls[n - 4], ls[n - 3]] = [ls[n - 3], ls[n - 4]];
    write(ctx, ls);
    const k = kinds(ctx);
    assert.ok(k.includes('sequence_gap') && k.includes('broken_chain'));
  }));
test('a duplicated line is found', () =>
  withServer(ctx => {
    const ls = seed(ctx);
    ls.splice(ls.length - 2, 0, ls[ls.length - 3]);
    write(ctx, ls);
    assert.equal(ctx.auditVerify().ok, false);
  }));
test('a forged event with a correct hash but the wrong previous hash is found', () =>
  withServer(ctx => {
    const ls = seed(ctx);
    const last = JSON.parse(ls.at(-1));
    const forged = {
      seq: last.seq + 1,
      ts: Date.now(),
      type: 'forged',
      prevHash: 'f'.repeat(64),
      payload: {},
    };
    forged.hash = h(forged);
    ls.push(JSON.stringify(forged));
    write(ctx, ls);
    const k = kinds(ctx);
    assert.ok(k.includes('broken_chain') && !k.includes('altered_hash'), k.join());
  }));
test('an event whose own hash was recomputed after editing is still caught by the chain', () =>
  withServer(ctx => {
    const ls = seed(ctx);
    const i = ls.length - 6;
    const e = JSON.parse(ls[i]);
    e.payload = { i: 'edited' };
    const { hash, ...rest } = e;
    e.hash = h(rest);
    ls[i] = JSON.stringify(e);
    write(ctx, ls);
    const k = kinds(ctx);
    assert.ok(k.includes('broken_chain'), k.join());
  }));
test('the verify route is for auditors only and records its own run', () =>
  withServer(async (ctx, api) => {
    seed(ctx);
    assert.equal((await api(tokenFor(ctx, 'ST001'), 'GET', '/api/v1/audit/verify')).s, 403);
    const a = await api(tokenFor(ctx, 'AUD001'), 'GET', '/api/v1/audit/verify');
    assert.equal(a.s, 200);
    assert.equal(a.j.ok, true);
    assert.ok(ctx.audit.read().some(e => e.type === 'audit.verify'));
  }));
test('a failed verification is preserved in findings.jsonl', () =>
  withServer(async (ctx, api) => {
    const ls = seed(ctx);
    const e = JSON.parse(ls.at(-3));
    e.payload = { x: 1 };
    ls[ls.length - 3] = JSON.stringify(e);
    write(ctx, ls);
    const a = await api(tokenFor(ctx, 'AUD001'), 'GET', '/api/v1/audit/verify');
    assert.equal(a.j.ok, false);
    assert.ok(fs.readFileSync(path.join(ctx.audit.dir, 'findings.jsonl'), 'utf8').includes('altered_hash'));
  }));
test('after a restart the chain continues from the last hash with no gap', async () => {
  let dir, tip;
  await withServer(async (ctx, api, d) => {
    dir = d;
    seed(ctx);
    ctx.db.flush();
    tip = ctx.audit.tip();
  });
  await withServer(
    async ctx => {
      assert.equal(ctx.audit.tip().seq >= tip.seq, true);
      ctx.audit.append({ type: 'unit.after_restart', payload: {} });
      const r = ctx.auditVerify();
      assert.equal(r.ok, true, JSON.stringify(r.findings));
      const seqs = lines(ctx).map(l => JSON.parse(l).seq);
      assert.ok(seqs.every((s, i) => s === i + 1));
    },
    { dir },
  );
});
