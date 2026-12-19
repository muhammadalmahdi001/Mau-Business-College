// B11-071: signing and data keys are wrapped by a master key held outside the data folder: a passphrase-derived key or the AWS KMS service (LC-300).
import crypto from 'node:crypto';
import { multi, sget, act } from '../../../lib/b11.js';
import { sigv4 } from '../../../lib/b10-net.js';
export const wrapLocal = (master, dek, aad = '') => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', master, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(dek), c.final()]);
  return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), ct]).toString('base64');
};
export const unwrapLocal = (master, blob, aad = '') => {
  const b = Buffer.from(blob, 'base64');
  if (b[0] !== 1) throw new Error('unknown_wrap_version');
  const d = crypto.createDecipheriv('aes-256-gcm', master, b.subarray(1, 13));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(b.subarray(13, 29));
  return Buffer.concat([d.update(b.subarray(29)), d.final()]);
};
export const masterFromPassphrase = (pass, salt) =>
  crypto.scryptSync(pass, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
export async function kmsCall({ region, accessKey, secretKey, endpoint }, target, body) {
  const host = endpoint || `kms.${region}.amazonaws.com`;
  const payload = JSON.stringify(body);
  const { headers: h } = sigv4({
    method: 'POST',
    url: `https://${host}/`,
    body: payload,
    region,
    service: 'kms',
    accessKey,
    secretKey,
    headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': target },
  });
  const res = await fetch(`https://${host}/`, {
    method: 'POST',
    headers: h,
    body: payload,
    signal: AbortSignal.timeout(10000),
  });
  const j = await res.json();
  if (!res.ok) throw new Error('kms_' + (j.__type || res.status));
  return j;
}
export default multi({
  id: 'key-envelope',
  code: 'B11-071',
  group: 'storage11',
  order: 4171,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS A REAL KMS: create a KMS key, set LC_KMS_KEY_ID, LC_KMS_REGION, LC_KMS_ACCESS_KEY, LC_KMS_SECRET_KEY, press “Test key service”; the round trip must pass. The local passphrase provider is tested here; the AWS call follows the published Sign V4 and KMS JSON protocol but has not talked to AWS.',
  closes: {
    'LC-300': [
      'K',
      'Signing and data keys can be wrapped by a master key outside the data folder (passphrase-derived, or AWS KMS GenerateDataKey/Decrypt); the local provider is tested, the AWS call is not',
    ],
  },
  name: 'Key envelope: wrap keys with a master key held outside the data folder',
  summary:
    'Creates a random data key for each use, wraps it with a master key and stores only the wrapped copy. The master key is derived from a passphrase given at start (never stored), or is held by the AWS key service, which then never reveals it. A test action proves the round trip.',
  actions: [
    act(
      'test',
      'Test key service',
      'POST',
      '/api/v1/b11/keys/envelope-test',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const provider = () =>
      process.env.LC_KMS_KEY_ID ? 'aws-kms' : process.env.LC_MASTER_PASSPHRASE ? 'passphrase' : 'none';
    const kms = () => ({
      region: process.env.LC_KMS_REGION,
      accessKey: process.env.LC_KMS_ACCESS_KEY,
      secretKey: process.env.LC_KMS_SECRET_KEY,
      endpoint: process.env.LC_KMS_ENDPOINT,
    });
    const api = {
      provider,
      newDataKey: async aad => {
        if (provider() === 'aws-kms') {
          const j = await kmsCall(kms(), 'TrentService.GenerateDataKey', {
            KeyId: process.env.LC_KMS_KEY_ID,
            KeySpec: 'AES_256',
            EncryptionContext: { aad },
          });
          return { key: Buffer.from(j.Plaintext, 'base64'), wrapped: 'kms:' + j.CiphertextBlob };
        }
        if (provider() === 'passphrase') {
          const dek = crypto.randomBytes(32);
          return {
            key: dek,
            wrapped:
              'local:' +
              wrapLocal(masterFromPassphrase(process.env.LC_MASTER_PASSPHRASE, 'lc-master-v1'), dek, aad),
          };
        }
        throw new Error('no_key_provider');
      },
      unwrap: async (wrapped, aad) => {
        if (wrapped.startsWith('kms:')) {
          const j = await kmsCall(kms(), 'TrentService.Decrypt', {
            CiphertextBlob: wrapped.slice(4),
            EncryptionContext: { aad },
          });
          return Buffer.from(j.Plaintext, 'base64');
        }
        if (wrapped.startsWith('local:'))
          return unwrapLocal(
            masterFromPassphrase(process.env.LC_MASTER_PASSPHRASE, 'lc-master-v1'),
            wrapped.slice(6),
            aad,
          );
        throw new Error('unknown_wrap');
      },
    };
    ctx.b11 = ctx.b11 || {};
    ctx.b11.keys = api;
    ctx.route('POST', '/api/v1/b11/keys/envelope-test', { need: 'admin' }, async r => {
      if (provider() === 'none')
        return { result: { provider: 'none', note: 'Set LC_MASTER_PASSPHRASE or the LC_KMS_* settings.' } };
      try {
        const d = await api.newDataKey('test');
        const back = await api.unwrap(d.wrapped, 'test');
        let wrongContextRefused = false;
        try {
          await api.unwrap(d.wrapped, 'other');
        } catch {
          wrongContextRefused = true;
        }
        ctx.log.audit(r, 'keys.envelope_test', { provider: provider() });
        return {
          result: { provider: provider(), roundTrip: Buffer.compare(d.key, back) === 0, wrongContextRefused },
        };
      } catch (e) {
        return { result: { provider: provider(), roundTrip: false, error: e.message } };
      }
    });
  },
});
