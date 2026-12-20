// B7-099: pages and scripts carry a content fingerprint; a browser that already has the current copy gets a tiny “not modified” answer.
import crypto from 'node:crypto';
import { svc, get, kv, responsePipeline } from '../../../lib/b7.js';
export default svc({
  id: 'static-etag',
  code: 'B7-099',
  group: 'platform7',
  order: 981,
  who: ['admin'],
  name: 'Static ETag and 304: unchanged pages and scripts answered with a few bytes instead of the whole file',
  summary:
    'Every successful GET of a front-end file (not /api/) gets an ETag made from its content. If the browser sends the same value in If-None-Match the reply is 304 with no body. Files keep Cache-Control: no-cache so the browser always asks, but only downloads when something changed. This works with the compression service, which compresses only what is actually sent.',
  actions: [get('Counters', '/api/v1/b7/platform/etag', kv(), { auto: true })],
  init(ctx) {
    const st = { tagged: 0, notModified: 0, bytesSaved: 0 };
    responsePipeline(ctx).use(10, (req, res, o) => {
      if (
        (req.method !== 'GET' && req.method !== 'HEAD') ||
        o.status !== 200 ||
        req.url.startsWith('/api/') ||
        !o.body.length
      )
        return o;
      const tag = '"' + crypto.createHash('sha1').update(o.body).digest('hex').slice(0, 20) + '"';
      st.tagged++;
      const inm = String(req.headers['if-none-match'] || '');
      if (
        inm
          .split(',')
          .map(x => x.trim().replace(/^W\//, ''))
          .includes(tag)
      ) {
        st.notModified++;
        st.bytesSaved += o.body.length;
        const { 'content-type': _c, ...h } = o.headers;
        return { status: 304, headers: { ...h, etag: tag }, body: Buffer.alloc(0) };
      }
      return { ...o, headers: { ...o.headers, etag: tag } };
    });
    ctx.route('GET', '/api/v1/b7/platform/etag', { need: 'admin' }, () => st);
  },
});
