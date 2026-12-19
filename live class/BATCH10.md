# Batch 10

Scope: finish the partial live-class features, add the missing services behind them, and mark anything that needs a device or an outside service as a **black box** (fully written and wired, not tested here). Every item is a service with its own code; nothing is a create/read/update/delete screen. No developer coding is needed for the black boxes, only settings.

## Result

- 25 new services: **19 built and passing their own test** (green), **6 black boxes** (B10-007, 008, 019, 020, 021, 024).
- 43 live-class register entries moved: 18 to built, 13 to partial (the part that is real is built; the rest is named in the entry), 12 to black box.
- Tests: `npm run smoke10` (147 checks, includes real Chromium, ffmpeg, LibreOffice, an AWS-signature known-answer test and a stand-in identity provider). Older suites `smoke6`–`smoke9` still pass except two clock-dependent checks that fail when run late at night (B9-069 and B6-062, they also failed with Batch 10 switched off).
- Rebuild the register with `node tools/register.js` (`REGISTER.html`, `registry/features.json`).

## Black boxes: what the operator does (settings only)

- **B10-007 TLS termination**: None
- **B10-008 Off-site backup copy with locked retention (S3-compatible object storage)**: None
- **B10-019 Media-server adapter**: None
- **B10-020 Server-side recording**: None
- **B10-021 Media-server browser client**: None
- **B10-024 Automatic captions**: None

## Where the black boxes meet real systems

- Media server (B10-018..021): `deploy/fetch-vendor.sh` downloads the pinned browser client file; set `LC_SFU_URL`, `LC_SFU_KEY`, `LC_SFU_SECRET` (and the `LC_SFU_EGRESS_S3_*` settings for recording). Point the media server's webhook at `/api/v1/b10/media/sfu-webhook`.
- Single sign-on (B10-025, green against a stand-in provider): set `LC_OIDC_ISSUER`, `LC_OIDC_CLIENT_ID`, `LC_OIDC_CLIENT_SECRET`, `LC_OIDC_REDIRECT_URI`; the login page then shows “Sign in with your college account”.

## Honestly still open

- Primary store on PostgreSQL (the JSON file store is single-instance; this is what blocks running two app servers behind a balancer, LC-005 / LC-087 / LC-559)
- Multi-tenant separation of several colleges in one deployment (LC-382)
- A real SFU, TURN server, S3 bucket, speech-recognition server and identity provider have not been run against the code (black boxes B10-007, 008, 019, 020, 021, 024 and the OIDC provider side of B10-025)
- Physical-device and assistive-technology testing (screen readers, real phones on mobile networks)
- Role-capability matrix editor (LC-004), unit-rule test framework (LC-591 / 599 / 600), template preview and approval (LC-496)
- Served OpenAPI contract with generated clients (LC-512 / 530), KMS envelope-encryption adapter (LC-300 / 380), breach-notification package (LC-404)
- Browser verification of the caption and replay screens (LC-257 / 415 / 478)
- The 16 live-class slots that are still unbuilt, and the B3-B9 items that are still yellow or black (see the register)
