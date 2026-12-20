// Batch-10 helper (NOT a feature): LiveKit-compatible SFU access tokens, server API (Twirp over HTTPS) calls and webhook verification. No third-party packages.
import crypto from 'node:crypto';
const b64u = b => Buffer.from(b).toString('base64url');
export const jwt = (secret, claims) => {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
    b = b64u(JSON.stringify(claims));
  return (
    h +
    '.' +
    b +
    '.' +
    b64u(
      crypto
        .createHmac('sha256', secret)
        .update(h + '.' + b)
        .digest(),
    )
  );
};
export const jwtVerify = (secret, token) => {
  const [h, b, s] = String(token || '').split('.');
  if (!s) return null;
  const exp = crypto
    .createHmac('sha256', secret)
    .update(h + '.' + b)
    .digest();
  const got = Buffer.from(s, 'base64url');
  if (got.length !== exp.length || !crypto.timingSafeEqual(got, exp)) return null;
  try {
    const c = JSON.parse(Buffer.from(b, 'base64url'));
    if (c.exp && c.exp < Date.now() / 1000) return null;
    return c;
  } catch {
    return null;
  }
};
export const sfuEnv = (settings = {}) => ({
  url: process.env.LC_SFU_URL || settings.sfuUrl || '',
  key: process.env.LC_SFU_KEY || '',
  secret: process.env.LC_SFU_SECRET || '',
});
export const httpBase = u => String(u).replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/$/, '');
export const wsUrl = u =>
  String(u)
    .replace(/^https:/, 'wss:')
    .replace(/^http:/, 'ws:');
export const accessToken = ({
  key,
  secret,
  identity,
  name,
  metadata,
  grants,
  ttlSec = 3600,
  now = Math.floor(Date.now() / 1000),
}) =>
  jwt(secret, { iss: key, sub: identity, name, metadata, nbf: now - 5, exp: now + ttlSec, video: grants });
export const twirp = async (
  env,
  service,
  method,
  body,
  grants = { roomCreate: true, roomList: true, roomAdmin: true, room: body?.room },
) => {
  const tok = accessToken({
    key: env.key,
    secret: env.secret,
    identity: 'measur-server',
    grants,
    ttlSec: 60,
  });
  const res = await fetch(`${httpBase(env.url)}/twirp/livekit.${service}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (!res.ok)
    throw Object.assign(
      new Error(`livekit_${service}.${method}_${res.status}: ${(json?.msg || text).slice(0, 160)}`),
      { status: res.status },
    );
  return json;
};
export const verifyWebhook = (secret, authHeader, rawBody) => {
  const c = jwtVerify(secret, String(authHeader || '').replace(/^Bearer /, ''));
  if (!c) return null;
  const want = crypto.createHash('sha256').update(rawBody).digest('base64');
  return c.sha256 === want ? c : null;
};
