import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { canonical, uid } from '../core/util.js';
export default {
  id: 'audit-checkpoint',
  order: 2,
  codes: {
    'LC-299': [
      'P',
      'Periodic ledger checkpoints written to a separate anchor directory',
      'Anchor dir is on the same host; point LC_ANCHOR_DIR at separately controlled storage',
    ],
    'LC-300': ['P', 'Ed25519-signed checkpoints', 'Keys are local files, not a managed KMS/HSM'],
    'LC-310': [
      'P',
      'Key rotation and checkpoint verification recorded in ledger',
      'Rotation is manual via API',
    ],
  },
  init(ctx) {
    const kd = path.join(ctx.cfg.dataDir, 'keys');
    fs.mkdirSync(kd, { recursive: true, mode: 0o700 });
    const ad = process.env.LC_ANCHOR_DIR || path.join(ctx.cfg.dataDir, 'anchor');
    fs.mkdirSync(ad, { recursive: true });
    const regFile = path.join(kd, 'registry.json');
    const cpFile = path.join(ad, 'checkpoints.jsonl');
    const reg = fs.existsSync(regFile) ? JSON.parse(fs.readFileSync(regFile, 'utf8')) : { keys: [] };
    const newKey = () => {
      const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
      const id = uid('key');
      fs.writeFileSync(path.join(kd, id + '.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), {
        mode: 0o600,
      });
      reg.keys.forEach(k => {
        if (!k.retiredAt) k.retiredAt = Date.now();
      });
      reg.keys.push({
        id,
        publicPem: publicKey.export({ type: 'spki', format: 'pem' }),
        createdAt: Date.now(),
        retiredAt: null,
      });
      fs.writeFileSync(regFile, JSON.stringify(reg));
      return id;
    };
    if (!reg.keys.length) newKey();
    let lastCp = 0;
    const checkpoint = (reason = 'periodic') => {
      const tip = ctx.audit.tip();
      if (!tip.seq || tip.seq === lastCp) return null;
      const k = reg.keys.find(x => !x.retiredAt);
      const body = { seq: tip.seq, hash: tip.hash, ts: Date.now(), keyId: k.id, reason };
      const sig = crypto.sign(
        null,
        Buffer.from(canonical(body)),
        crypto.createPrivateKey(fs.readFileSync(path.join(kd, k.id + '.pem'))),
      );
      const cp = { ...body, sig: sig.toString('base64') };
      fs.appendFileSync(cpFile, JSON.stringify(cp) + '\n');
      lastCp = tip.seq;
      ctx.audit.append({ type: 'audit.checkpoint', payload: { seq: cp.seq, keyId: k.id, reason } });
      lastCp = ctx.audit.tip().seq;
      return cp;
    };
    ctx.checkpoints = {
      file: cpFile,
      registry: () => reg,
      rotate: () => newKey(),
      checkpoint,
      read: () =>
        fs.existsSync(cpFile)
          ? fs
              .readFileSync(cpFile, 'utf8')
              .split('\n')
              .filter(Boolean)
              .map(l => JSON.parse(l))
          : [],
    };
    ctx.bus.on('audit', ev => {
      if (ev.type !== 'audit.checkpoint' && ev.seq - lastCp >= 25) checkpoint('count');
    });
    const t = setInterval(() => checkpoint('interval'), 300000);
    t.unref();
    ctx.timers.push(t);
    ctx.route('POST', '/api/v1/audit/checkpoint', { need: 'auditor' }, r => ({
      checkpoint: checkpoint('manual'),
    }));
    ctx.route('POST', '/api/v1/audit/keys/rotate', { need: 'auditor' }, r => {
      const id = newKey();
      ctx.log.audit(r, 'audit.key.rotated', { keyId: id });
      checkpoint('rotation');
      return { keyId: id };
    });
  },
};
