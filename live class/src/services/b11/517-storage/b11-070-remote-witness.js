// B11-070: ledger checkpoints are sent to an independent witness on another machine, which signs a receipt; the receipt and the remote chain are checked against the local ledger (LC-299, LC-301, LC-315).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget, act, b11t } from '../../../lib/b11.js';
export function verifyReceipt(receipt, pubPem) {
  const { signature, ...entry } = receipt;
  try {
    return crypto.verify(
      null,
      Buffer.from(
        JSON.stringify({ seq: entry.seq, ts: entry.ts, content: entry.content, chain: entry.chain }),
      ),
      pubPem,
      Buffer.from(signature, 'base64'),
    );
  } catch {
    return false;
  }
}
export const sha = s => crypto.createHash('sha256').update(s).digest('hex');
export function verifyChain(entries, pubPem) {
  let prev = '0'.repeat(64),
    prevSeq = 0;
  for (const e of entries) {
    if (e.seq !== prevSeq + 1) return { ok: false, at: e.seq, why: 'sequence_gap' };
    if (sha(prev + ':' + e.seq + ':' + e.content + ':' + e.ts) !== e.chain)
      return { ok: false, at: e.seq, why: 'chain_broken' };
    if (e.checkpoint !== undefined && sha(e.checkpoint) !== e.content)
      return { ok: false, at: e.seq, why: 'content_mismatch' };
    if (!verifyReceipt(e, pubPem)) return { ok: false, at: e.seq, why: 'bad_signature' };
    prev = e.chain;
    prevSeq = e.seq;
  }
  return { ok: true, entries: entries.length };
}
export default multi({
  id: 'remote-witness',
  code: 'B11-070',
  group: 'storage11',
  order: 4170,
  who: ['admin', 'auditor'],
  st: 'K',
  limit:
    'NEEDS A SECOND MACHINE: run tools/witness-server.js on a host controlled by a different person (WITNESS_TOKEN=…), set LC_REMOTE_WITNESS_URL, LC_REMOTE_WITNESS_TOKEN and LC_REMOTE_WITNESS_PUBKEY (from /pubkey), wait ten minutes, then press “Verify against witness”. The protocol is tested against a local witness process.',
  closes: {
    'LC-299': [
      'K',
      'Checkpoints are also sent to an independent witness service (tools/witness-server.js) that can run on separately controlled hardware; verified against a local witness, not a second machine',
    ],
    'LC-301': [
      'K',
      'The witness copy lives on a different service with its own key and chain, signed receipts are pinned and verified; verified locally, not across hosts',
    ],
    'LC-315': [
      'K',
      'A rewrite of the whole local ledger and its local witness is detectable because the remote witness holds a signed, chained copy of every checkpoint; verified locally',
    ],
  },
  name: 'Remote ledger witness with signed receipts and chain verification',
  summary:
    'Every ten minutes the newest ledger checkpoint is sent to an independent witness program run on another machine. It chains it with all earlier ones and returns a receipt signed with its own key, which the platform checks against the pinned public key. Verification downloads the witness’s chain, checks every link and signature, and confirms each local checkpoint is in it.',
  actions: [
    sget(
      'Witness status',
      '/api/v1/b11/ledger/remote-witness',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin', 'auditor'] },
    ),
    act(
      'verify',
      'Verify against witness',
      'POST',
      '/api/v1/b11/ledger/remote-witness/verify',
      { type: 'kv', path: 'result' },
      { who: ['admin', 'auditor'] },
    ),
    act(
      'send',
      'Send newest checkpoint now',
      'POST',
      '/api/v1/b11/ledger/remote-witness/send',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    const cfg = () => ({
      url: (process.env.LC_REMOTE_WITNESS_URL || '').replace(/\/$/, ''),
      token: process.env.LC_REMOTE_WITNESS_TOKEN || '',
      pub: (process.env.LC_REMOTE_WITNESS_PUBKEY || '').replace(/\\n/g, '\n'),
    });
    const cpFile = () =>
      path.join(process.env.LC_ANCHOR_DIR || path.join(ctx.cfg.dataDir, 'anchor'), 'checkpoints.jsonl');
    const localCps = () =>
      fs.existsSync(cpFile()) ? fs.readFileSync(cpFile(), 'utf8').split('\n').filter(Boolean) : [];
    const send = async () => {
      const c = cfg();
      if (!c.url) return { skipped: 'LC_REMOTE_WITNESS_URL not set' };
      const all = localCps();
      const sent = T('witness_sent').all().length;
      if (all.length <= sent) return { skipped: 'nothing new' };
      const line = all[sent];
      const res = await fetch(c.url + '/submit', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + c.token, 'content-type': 'application/json' },
        body: JSON.stringify({ checkpoint: line }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error('witness_' + res.status);
      const { receipt } = await res.json();
      if (!c.pub || !verifyReceipt(receipt, c.pub)) throw new Error('receipt_signature_invalid');
      if (receipt.content !== sha(line)) throw new Error('receipt_content_mismatch');
      T('witness_sent').insert({ idx: sent, seq: receipt.seq, chain: receipt.chain, ts: receipt.ts });
      return { sent: 1, seq: receipt.seq };
    };
    ctx.kit.every(
      'b11-remote-witness',
      600000,
      async () => {
        let n = 0;
        for (let i = 0; i < 20; i++) {
          const r = await send();
          if (!r.sent) return r;
          n++;
        }
        return { sent: n };
      },
      { title: 'Remote ledger witness' },
    );
    ctx.b11 = ctx.b11 || {};
    ctx.b11.witnessSend = send;
    ctx.route(
      'GET',
      '/api/v1/b11/ledger/remote-witness',
      { need: 'any', roles: ['admin', 'auditor'] },
      () => {
        const c = cfg();
        const sent = T('witness_sent').all();
        return {
          result: {
            configured: !!c.url,
            pinnedKey: !!c.pub,
            localCheckpoints: localCps().length,
            sentToWitness: sent.length,
            lastSeq: sent.at(-1)?.seq ?? null,
            lastAt: sent.at(-1)?.ts ?? null,
          },
        };
      },
    );
    ctx.route('POST', '/api/v1/b11/ledger/remote-witness/send', { need: 'admin' }, async r => {
      try {
        const out = await send();
        ctx.log.audit(r, 'ledger.witness_send', out);
        return { result: out };
      } catch (e) {
        throw new ctx.HttpError(502, 'witness_failed', { message: e.message });
      }
    });
    ctx.route(
      'POST',
      '/api/v1/b11/ledger/remote-witness/verify',
      { need: 'any', roles: ['admin', 'auditor'] },
      async r => {
        const c = cfg();
        if (!c.url || !c.pub) throw new ctx.HttpError(400, 'witness_not_configured');
        const res = await fetch(c.url + '/chain', {
          headers: { authorization: 'Bearer ' + c.token },
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw new ctx.HttpError(502, 'witness_unreachable');
        const { entries } = await res.json();
        const chain = verifyChain(entries, c.pub);
        const local = localCps();
        const remoteContent = new Set(entries.map(e => e.content));
        const missing = local
          .map((l, i) => ({ i, h: sha(l) }))
          .filter(
            x =>
              !remoteContent.has(x.h) &&
              T('witness_sent')
                .all()
                .some(s => s.idx === x.i),
          )
          .map(x => x.i);
        const out = {
          chainOk: chain.ok,
          chain,
          remoteEntries: entries.length,
          localCheckpoints: local.length,
          localCheckpointsMissingFromWitness: missing,
          verdict: chain.ok && !missing.length ? 'consistent' : 'MISMATCH',
        };
        if (out.verdict !== 'consistent')
          ctx.kit.alert({
            kind: 'ledger.witness_mismatch',
            key: 'witness',
            severity: 'critical',
            text: 'The remote witness and the local ledger disagree',
            ttlMs: 86400000,
          });
        ctx.log.audit(r, 'ledger.witness_verify', { verdict: out.verdict });
        return { result: out };
      },
    );
  },
});
