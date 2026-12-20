# Integrating with the main portal

Two directions: the portal calls PoE (machine key), and PoE tells the portal what happened (webhooks).

## 1. The portal calls PoE
1. Administrator: Platform ▸ Access keys ▸ New access key. Choose the **fewest roles** the portal needs (for example `registrar`), a short expiry, and the portal server's address in the allow-list. Copy the key; it is shown once.
2. The portal server sends `Authorization: Bearer poe_k000001_…` on every call. The key acts as a service account (`svc:<name>`) with exactly those roles. It can never hold `system_admin` or `institution_admin`, and can never approve settings or manage keys.
3. If the portal's **browser** code calls PoE directly, add the portal's origin to `POE_CORS_ORIGINS`. Use the key only from servers, never from browser code; browsers should use a user's own sign-in token.

API shape: `GET/POST /api/poe/v1/...` (JSON). `GET /api/poe/openapi.json` describes the service endpoints. Errors are `{ error, message }` with a normal HTTP status; 429 carries `Retry-After`.

## 2. PoE calls the portal (webhooks)
Platform ▸ Event subscriptions ▸ New. Pick the events (for example `portfolio.submitted`, `decision.recorded`, `settings.activated`). You get a signing secret once.

Each delivery is a `POST` with JSON `{ id, type, at, seq, entity, deliveryId, data }` and headers:
- `X-Poe-Event`, `X-Poe-Delivery` (de-duplicate on this)
- `X-Poe-Signature: t=<unix seconds>,v1=<hex>[,v1=<hex>]` — HMAC-SHA256 of `"<t>.<raw body>"` with the secret. A second `v1` appears during a secret rotation.

Receiver, in Node:
```js
import { createHmac, timingSafeEqual } from 'node:crypto';
export function verify(rawBody, header, secrets, toleranceSeconds = 300) {
  const parts = header.split(',').map((p) => p.trim()); const t = Number(parts.find((p) => p.startsWith('t='))?.slice(2));
  if (!Number.isInteger(t) || Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false;
  const sigs = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  return secrets.some((s) => { const want = createHmac('sha256', s).update(`${t}.${rawBody}`).digest('hex'); return sigs.some((g) => g.length === want.length && timingSafeEqual(Buffer.from(g), Buffer.from(want))); });
}
```
Verify against the **raw** body bytes, before parsing. Answer 2xx quickly and do the work afterwards.

Delivery rules: success is any 2xx. Network errors, timeouts (10 s), 408, 429 and 5xx are retried with growing delays, up to 8 tries spread over one to two hours. Other 4xx are not retried. `410 Gone` pauses the subscription. After 20 failed deliveries in a row the subscription pauses itself and a `webhook.disabled` event is recorded. Missed deliveries can be re-sent from the Deliveries list. Sign-in and password events are never sent.
Webhook addresses must be https and must not resolve to private networks, unless an administrator ticks "private network" for that subscription (for a portal inside your own network).

## 3. Settings you may want the portal to know about
`settings.activated` fires when a rule goes live, with `{ kind, settingId, scope, version }`. Fetch details with `GET /api/poe/v1/settings/<id>` using a key that holds a settings-reading role (`qa_officer`, `programme_coordinator`, `auditor`).

## 4. The client library
`sdk/poe-client.mjs` (with `poe-client.d.ts`) is a dependency-free client for the portal's **server**:
```js
import { PoeClient, verifyWebhook, createWebhookHandler } from './sdk/poe-client.mjs';
const poe = new PoeClient({ baseUrl: 'https://poe.example.ac.ke', apiKey: process.env.POE_API_KEY });
const overview = await poe.get('/settings/overview');          // GET is retried on network errors, 429 and 5xx (Retry-After honoured)
await poe.post('/accommodations/requests/ACR-000001/decide', { approve: true });   // POST is never retried
http.createServer(createWebhookHandler({ secrets: [process.env.POE_WEBHOOK_SECRET], onEvent: async (e) => { /* your work */ } }));
```
Errors are `PoeApiError` with `status`, `code`, `problems` and `requestId` (quote the request id when asking for support). The webhook handler verifies the signature on the raw body, answers 200 only after `onEvent` returns, ignores a delivery it has already processed, and answers 500 when `onEvent` throws so PoE retries. Replace the default in-memory `seen` set with a database-backed one if you run more than one receiver process.
