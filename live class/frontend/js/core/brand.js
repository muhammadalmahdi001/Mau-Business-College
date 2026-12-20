// MAU Business College branding for the Live Class app. Every screen takes the college name and logo from here,
// so a later rename or logo swap is one edit (plus replacing the files in /brand/).
// Internal identifiers (storage keys, package and service names, the portal SDK's element name) still say
// "measur" on purpose: changing them would sign people out and break the portal embed.
import { h } from './dom.js';

export const COLLEGE_NAME = 'MAU Business College';
export const COLLEGE_SHORT = 'MAU';
export const APP_NAME = 'Live Class';
export const PRODUCT_NAME = `${COLLEGE_NAME} ${APP_NAME}`;
export const TAGLINE = 'Skills for a Better Future';

export const LOGO_SRC = '/brand/logo.png'; // transparent, 720px wide
export const LOGO_SMALL_SRC = '/brand/logo-small.png'; // transparent, 240px wide (sidebar, e-mail, print)

/** Page title in the browser tab: "Schedule · MAU Business College Live Class". */
export const pageTitle = part => (part ? `${part} · ${PRODUCT_NAME}` : PRODUCT_NAME);

/** The college logo. On dark surfaces CSS puts it on a cream chip so the artwork stays legible. */
export function brandLogo({ className = 'brand-logo', small = true, alt = `${COLLEGE_NAME} logo` } = {}) {
  return h('img', {
    class: className,
    src: small ? LOGO_SMALL_SRC : LOGO_SRC,
    alt,
    decoding: 'async',
    draggable: 'false',
  });
}
