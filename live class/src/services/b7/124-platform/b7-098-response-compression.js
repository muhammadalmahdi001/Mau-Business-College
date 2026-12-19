// B7-098: text answers and pages are compressed with gzip when the browser accepts it, which matters on slow mobile data.
import zlib from 'node:zlib';
import { svc, get, kv, responsePipeline } from '../../../lib/b7.js';
const TYPES = /^(text\/|application\/(json|javascript|xml)|image\/svg)/i;
export default svc({
  id: 'response-compression',
  code: 'B7-098',
  group: 'platform7',
  order: 980,
  who: ['admin'],
  name: 'Response compression: gzip for pages, scripts, styles and JSON answers over 1 KB',
  summary:
    'Every finished (not streamed) response whose type is text, JSON, JavaScript or SVG and larger than 1 KB is compressed when the request says Accept-Encoding: gzip. The reply carries Content-Encoding and Vary headers and the new length. Event streams, downloads such as ZIP or video, and already-compressed replies are left alone. Bytes saved are counted.',
  actions: [get('Savings', '/api/v1/b7/platform/compression', kv(), { auto: true })],
  init(ctx) {
    const st = { compressed: 0, bytesIn: 0, bytesOut: 0, skipped: 0 };
    const pipe = responsePipeline(ctx);
    pipe.use(20, (req, res, o) => {
      const ae = String(req.headers['accept-encoding'] || '');
      const ct = String(o.headers['content-type'] || '');
      if (
        !/\bgzip\b/.test(ae) ||
        o.headers['content-encoding'] ||
        o.status < 200 ||
        o.status === 204 ||
        o.status === 304 ||
        o.body.length < 1024 ||
        !TYPES.test(ct)
      ) {
        st.skipped++;
        return o;
      }
      const z = zlib.gzipSync(o.body, { level: 6 });
      if (z.length >= o.body.length) {
        st.skipped++;
        return o;
      }
      st.compressed++;
      st.bytesIn += o.body.length;
      st.bytesOut += z.length;
      return {
        ...o,
        body: z,
        headers: {
          ...o.headers,
          'content-encoding': 'gzip',
          vary: o.headers.vary ? o.headers.vary + ', Accept-Encoding' : 'Accept-Encoding',
        },
      };
    });
    ctx.route('GET', '/api/v1/b7/platform/compression', { need: 'admin' }, () => ({
      ...st,
      savedPct: st.bytesIn ? Math.round(100 * (1 - st.bytesOut / st.bytesIn)) : null,
    }));
  },
});
