import crypto from 'node:crypto';

export const signPortalBody = (key, timestamp, body) =>
  crypto.createHmac('sha256', key).update(timestamp + '.' + body).digest('hex');

export async function sendPortalWriteback({ base, key, path, eventId, payload }) {
  if (!base) throw new Error('portal_not_configured');
  if (!key || key.length < 24) throw new Error('portal_key_not_configured');
  if (!path.startsWith('/') || !eventId) throw new Error('invalid_portal_writeback');

  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const response = await fetch(base.replace(/\/+$/, '') + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-portal-key': key,
      'x-timestamp': timestamp,
      'x-signature': signPortalBody(key, timestamp, body),
      'x-change-id': eventId,
    },
    body,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('portal_' + response.status);
  return response.json();
}
