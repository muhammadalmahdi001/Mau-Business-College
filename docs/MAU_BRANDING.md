# MAU Business College — branding (batch A53)

Public/visible name: **MAU Business College**. Internal identifiers (`measur*`, `kvbdtc*`, `oivdbtc*` storage keys, DB names,
service/format names, env var names, Moodle provisioning names) are deliberately unchanged so nothing breaks.

## Logo files (`frontend/public/`)
| File | Use |
| --- | --- |
| `logo.png` | Default web logo (transparent, 720px wide) — `DEFAULT_LOGO_SRC` in `lib/publicSettings.ts` |
| `logo-hires.png` | Full-resolution transparent master for print/large use |
| `favicon.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | Shield-only icons (favicon, PWA) |

Server-generated documents (letterheads, results slips, certificates) embed a 420px transparent PNG as `LOGO_DATA_URI`
in `backend/src/lib/brand.ts`.

## Rules
- Components must use `<Logo />`, `<LogoOnDark />`, `<DocLetterhead />`, `<PrintLetterhead />` or `useBrand()`; never hard-code the name or file.
- Legacy branding saved in the DB (old name or `/logo.jpg`) is mapped to the current name/logo on read
  (`backend/src/lib/settings.ts` `withCurrentBranding`, `frontend/src/lib/publicSettings.ts` `currentCollegeName`).
- The artwork is dark green: on dark surfaces it sits on a soft cream chip (`LogoOnDark`, `.dark .brand-logo`).
- Email addresses on the `kvbdtc.ac.ke` domain in `Footer.tsx` and `Accreditation.tsx` are left until the new domain is confirmed.
