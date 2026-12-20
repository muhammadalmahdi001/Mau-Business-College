// B7-026: an administrator sets the college colours once; they are checked for readable contrast and served as CSS variables that the embedded classroom loads.
import { svc, get, act, kv, b7t } from '../../../lib/b7.js';
const lum = h => {
  const [r, g, b] = [1, 3, 5]
    .map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const HEX = /^#[0-9a-fA-F]{6}$/;
const DEF = { primary: '#1b3a4b', background: '#f7f5ef', text: '#14181b', radiusPx: 2 }; // MAU Business College portal colours
export default svc({
  id: 'embed-theme-tokens',
  code: 'B7-026',
  group: 'portal7',
  order: 833,
  who: ['admin'],
  st: 'B',
  name: 'Embed theme tokens: college colours checked for contrast and served as CSS variables to the embedded classroom',
  summary:
    'Primary, background and text colours must be 6-digit hex. Text on background and white button text on the primary colour must reach the WCAG AA ratio of 4.5; otherwise the save is refused with the measured ratios. Until an administrator saves a theme the stylesheet is empty and the app keeps its own look. Once saved it defines --lc-primary, --lc-bg, --lc-text, --lc-radius and sets the app’s accent colour (--acc) to the primary colour; background and text colours are only exposed as variables, because the classroom itself is a dark theme.',
  actions: [
    get('Current theme', '/api/v1/b7/embed-theme', kv('theme'), { auto: true }),
    act('set', 'Save theme', 'PUT', '/api/v1/b7/embed-theme', kv('theme'), {
      who: ['admin'],
      fields: [
        { name: 'primary', label: 'Primary (#rrggbb)', type: 'text', default: DEF.primary },
        { name: 'background', label: 'Background', type: 'text', default: DEF.background },
        { name: 'text', label: 'Text', type: 'text', default: DEF.text },
        { name: 'radiusPx', label: 'Corner radius (px)', type: 'number', default: DEF.radiusPx },
      ],
    }),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('embed-theme', DEF);
    const css = () => {
      const t = cfg.get();
      if (!ctx.db.t('kv').get('b3cfg:embed-theme')) return ':root{}\n';
      return `:root{--lc-primary:${t.primary};--lc-bg:${t.background};--lc-text:${t.text};--lc-radius:${t.radiusPx}px;--acc:${t.primary}}\n`;
    };
    ctx.route('GET', '/api/v1/b7/embed-theme', { need: 'any' }, () => ({
      theme: {
        ...cfg.get(),
        textOnBackground: +contrast(cfg.get().text, cfg.get().background).toFixed(2),
        whiteOnPrimary: +contrast('#ffffff', cfg.get().primary).toFixed(2),
      },
    }));
    ctx.route('GET', '/api/v1/b7/embed-theme.css', { public: true }, () => ({
      __raw: {
        status: 200,
        body: css(),
        headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=300' },
      },
    }));
    ctx.route('PUT', '/api/v1/b7/embed-theme', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        primary: 'str:7..7',
        background: 'str:7..7',
        text: 'str:7..7',
        radiusPx: 'int:0..24',
      });
      for (const k of ['primary', 'background', 'text'])
        if (!HEX.test(b[k])) throw new ctx.HttpError(400, 'colour_must_be_hex', { field: k });
      const a = contrast(b.text, b.background),
        c = contrast('#ffffff', b.primary);
      if (a < 4.5 || c < 4.5)
        throw new ctx.HttpError(422, 'contrast_too_low', {
          textOnBackground: +a.toFixed(2),
          whiteOnPrimary: +c.toFixed(2),
          required: 4.5,
        });
      const v = cfg.set(b);
      ctx.log.audit(r, 'b7.theme.changed', v);
      return { theme: { ...v, textOnBackground: +a.toFixed(2), whiteOnPrimary: +c.toFixed(2) } };
    });
  },
});
