# Portal SDK (embedding the live class in the college portal)

1. Set `LC_ORIGINS=https://portal.example.ac.ke` on the live-class server (enables framing for exactly that origin) and keep `LC_INTEGRATION_KEY` secret on the portal server.
2. Portal server: `mintEmbedToken(baseUrl, key, externalId)` from `server-token.ts`. Admin and auditor roles are refused (they must sign in directly because of MFA).
3. Portal browser: `mountMeasurLive(el, { baseUrl, sessionId, getToken })` (`measur-live.js`), or `<MeasurLive/>` from `MeasurLive.tsx` / `MeasurLive.jsx`, or the `<measur-live-class>` element.
4. The frame announces `measur.ready`; the SDK answers with `measur.auth` (token). The live class only accepts it from origins in `LC_ORIGINS`.

Status: Partial. JS and TS were syntax-checked in Node; the TSX/JSX wrappers and the whole flow have not been run inside the real portal.
