export default {
  id: 'security-headers',
  order: 0.5,
  codes: {
    'LC-372': [
      'P',
      'CSP + nosniff + frame-deny; UI renders user text via textContent',
      'No automated XSS test yet',
    ],
    'LC-378': ['P', 'HSTS header set; TLS terminates at reverse proxy', 'TLS termination not shipped'],
  },
  init(ctx) {
    Object.assign(ctx.secHeaders, {
      'content-security-policy':
        "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-src 'self' blob:; object-src 'self' blob:; style-src 'self' 'unsafe-inline'",
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'SAMEORIGIN',
      'referrer-policy': 'no-referrer',
      'strict-transport-security': 'max-age=31536000',
      'permissions-policy': 'camera=(self), microphone=(self), display-capture=(self)',
    });
  },
};
