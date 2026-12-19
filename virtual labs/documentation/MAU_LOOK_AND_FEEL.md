# MAU look and feel

The Virtual Practical Platform is meant to feel like one product with the main MAU portal. Every screen uses the portal's colours, fonts, sidebar, header and sign-in layout, with the MAU Business College logo.

## What is shared
Each front end carries the same small package of files, prefixed `mau`:

| File | Purpose |
|---|---|
| `mau.css` | Portal colour tokens (light and dark), fonts, sidebar, header, public header and split sign-in page |
| `mau.js` | Theme handling, logo and menu helpers (`window.MAU`) |
| `mau-logo.png` | The logo. Transparent PNG. Never place it on a white box. In dark mode `mau.css` adds a thin light halo so the navy lettering stays readable |
| `mau-*.woff2` | Inter, Fraunces and IBM Plex Mono, bundled so nothing loads from Google |
| `mau-lab.css`, `mau-console.css`, `mau-learner.css`, `mau-pages.css` | Per-app content styling |

The package lives in: `integration/gateway/public`, `vbl/backend/vbl/static/app`, `integration/vtl-ui`, `vtl/web/learner`, `vtl/web` (trainer pages), `vtl/microservices/netlab/ui` and `vtl/microservices/ailab/ui`. Keep the copies in step when you change one.

## Light and dark mode
Dark mode is the `dark` class on `<html>`. The choice is stored under `kvbdtc_theme`, the same key the main portal uses, so users who share an origin keep their choice when they move between the portal and the platform.

## Links back to the portal
Set `MAU_PORTAL_URL` (for example `https://portal.mau.ac.ke`). The gateway serves it to every page at `/platform/mau-config.js`. It drives "Back to MAU portal" and the public links on the sign-in screens. Default: `/`.

## Single sign-on
Unchanged. The portal still signs assertions with the issuer `kvbdtc-portal` and audience `virtual-business-lab`; the platform accepts exactly that. Change both sides together if the portal's issuer is ever renamed.

## Environment variables and names
The platform's own variables, headers and service names now use `MAU` in place of `MEASUR` (for example `MAU_PUBLIC_URL`, `mau.target`). See `documentation/deployment/ENVIRONMENT_REFERENCE.md`.

## Approved change to original files
The rebrand touches files under `vbl/` and `vtl/`. The preservation manifests in `documentation/feature-inventory/` were regenerated from this tree, so the preservation gate passes from this baseline.
