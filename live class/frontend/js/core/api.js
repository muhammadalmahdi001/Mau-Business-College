// API client. Every call carries the bearer token, a one-time nonce and a timestamp; every write carries an
// idempotency key so a retry after a dropped connection cannot create a duplicate.
import { plainError } from './errors.js';

let token = null;
try {
  token = localStorage.getItem('lc_token');
} catch {
  token = null;
}

const listeners = new Set();
export const onAuthLost = fn => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const RETRY_STATUS = new Set([502, 503, 504]);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function mkError(message, status, data) {
  const err = new Error(message);
  err.status = status;
  err.data = data || {};
  err.plain = plainError(err);
  return err;
}

async function send(method, path, body, o = {}) {
  const headers = {
    authorization: 'Bearer ' + token,
    'x-nonce': crypto.randomUUID(),
    'x-ts': String(Date.now()),
    ...(o.headers || {}),
  };
  if (method !== 'GET' && !o.raw) {
    headers['content-type'] = 'application/json';
    headers['idempotency-key'] = o.idem || crypto.randomUUID();
  } else if (method !== 'GET') {
    headers['idempotency-key'] = o.idem || crypto.randomUUID();
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs || 30000);
  if (o.signal) o.signal.addEventListener('abort', () => ctl.abort(), { once: true });
  let res;
  try {
    res = await fetch(path, {
      method,
      headers,
      signal: ctl.signal,
      body: o.raw
        ? body
        : body !== undefined && body !== null && method !== 'GET'
          ? JSON.stringify(body)
          : undefined,
    });
  } catch (e) {
    throw mkError(e.name === 'AbortError' ? 'timeout' : 'network', 0, {});
  } finally {
    clearTimeout(timer);
  }
  if (o.blob) {
    if (!res.ok) throw mkError('download_failed', res.status, {});
    return res.blob();
  }
  if (o.response) return res;
  let json = {};
  try {
    json = await res.json();
  } catch {
    json = {};
  }
  if (!res.ok) {
    const err = mkError(json.error || 'request_failed', res.status, json);
    if (res.status === 401 && token && !o.quiet401) listeners.forEach(fn => fn(err));
    throw err;
  }
  return json;
}

// Reads are retried with a short back-off when the server is briefly unavailable; writes never are (idempotency keys make a manual retry safe).
async function request(method, path, body, o = {}) {
  const attempts = method === 'GET' && !o.noRetry ? 3 : 1;
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      return await send(method, path, body, o);
    } catch (e) {
      last = e;
      const retryable = !e.status || RETRY_STATUS.has(e.status);
      if (!retryable || i === attempts - 1) throw e;
      await sleep(400 * 2 ** i + Math.random() * 200);
    }
  }
  throw last;
}

export const qstr = params => {
  const parts = [];
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }
  return parts.length ? '?' + parts.join('&') : '';
};

export const api = {
  get token() {
    return token;
  },
  setToken(t) {
    token = t;
    try {
      t ? localStorage.setItem('lc_token', t) : localStorage.removeItem('lc_token');
    } catch {
      /* ignore */
    }
  },
  req: request,
  get: (p, o) => api.req('GET', p, null, o),
  post: (p, b = {}, o) => api.req('POST', p, b, o),
  put: (p, b = {}, o) => api.req('PUT', p, b, o),
  patch: (p, b = {}, o) => api.req('PATCH', p, b, o),
  del: (p, o) => api.req('DELETE', p, null, o),
  blob: (p, method = 'GET', body) => api.req(method, p, body, { blob: true }),
  async text(p, method = 'GET', body) {
    return (await request(method, p, body, { blob: true })).text();
  },
  // Raw uploads: the file body goes straight to the server with its name in a header.
  upload(path, file, extra = {}, method = 'POST') {
    return request(method, path, file, {
      raw: true,
      headers: {
        'x-file-name': file.name,
        'content-type': file.type || 'application/octet-stream',
        ...extra,
      },
    });
  },
  device: (() => {
    try {
      return (
        sessionStorage.getItem('lc_dev') ||
        (() => {
          const d = crypto.randomUUID().slice(0, 8);
          sessionStorage.setItem('lc_dev', d);
          return d;
        })()
      );
    } catch {
      return crypto.randomUUID().slice(0, 8);
    }
  })(),

  // Server-sent events for one class. Reconnects with back-off; calls state('connected'|'reconnecting').
  stream(sid, on, state = () => {}) {
    let stop = false,
      ctl;
    const run = async (delay = 1000) => {
      if (stop) return;
      ctl = new AbortController();
      try {
        const r = await fetch(`/api/v1/sessions/${sid}/events?device=${api.device}`, {
          headers: { authorization: 'Bearer ' + token },
          signal: ctl.signal,
        });
        if (!r.ok) throw new Error('stream_' + r.status);
        state('connected');
        delay = 1000;
        const rd = r.body.getReader(),
          dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await rd.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const raw = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const ev = /event: (.+)/.exec(raw)?.[1],
              d = /data: (.+)/.exec(raw)?.[1];
            if (!ev || !d) continue;
            let data;
            try {
              data = JSON.parse(d);
            } catch {
              continue;
            }
            if (ev === 'kicked') {
              stop = true;
              on('kicked', data);
              return;
            }
            on(ev, data);
          }
        }
      } catch {
        if (stop) return;
      }
      state('reconnecting');
      setTimeout(() => run(Math.min(delay * 2, 10000)), delay);
    };
    run();
    return () => {
      stop = true;
      ctl?.abort();
    };
  },
};

export { mkError };
