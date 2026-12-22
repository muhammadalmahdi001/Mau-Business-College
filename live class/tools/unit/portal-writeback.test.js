import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { sendPortalWriteback, signPortalBody } from '../../src/lib/portal-writeback.js';

test('portal write-back signs the exact JSON body and sends its idempotency id', async () => {
  let received;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      received = { headers: req.headers, body: Buffer.concat(chunks).toString('utf8') };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, duplicate: false }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/sync/live/`;
    const key = 'portal-key-that-is-long-enough';
    const payload = { eventId: 'grade:cohort:sum', type: 'grades', items: [] };
    const result = await sendPortalWriteback({
      base,
      key,
      path: '/results',
      eventId: payload.eventId,
      payload,
    });
    assert.deepEqual(result, { ok: true, duplicate: false });
    assert.equal(received.headers['x-portal-key'], key);
    assert.equal(received.headers['x-change-id'], payload.eventId);
    assert.equal(
      received.headers['x-signature'],
      signPortalBody(key, received.headers['x-timestamp'], received.body),
    );
    assert.deepEqual(JSON.parse(received.body), payload);
  } finally {
    await new Promise((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
  }
});

test('portal write-back surfaces unavailable and rejected endpoints', async () => {
  await assert.rejects(
    sendPortalWriteback({ base: '', key: 'k'.repeat(24), path: '/results', eventId: 'e', payload: {} }),
    /portal_not_configured/,
  );
  await assert.rejects(
    sendPortalWriteback({ base: 'http://127.0.0.1:1', key: 'k'.repeat(24), path: '/results', eventId: 'e', payload: {} }),
  );
});
