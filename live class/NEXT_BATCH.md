# Batch L4: what remains after L3

See `BATCH_L3.md` for what L3 built and its black boxes.

**Needs people, devices or another machine:** real speech recognition, a media server with 60+ phones, a real YouTube live, real push and mail delivery, the outside accessibility audit, and a native Kiswahili review of `locales/learn-sw.js`.

**Not built:**
- Kiswahili for text the server writes (notifications, alerts, most error messages beyond the plain-language list) and for `learn/lib/eligibility.js`.
- A phone layout that turns wide tables (for example attendance) into cards; today they scroll inside their own box.
- Accessibility audit of the administration screens (needs an administrator in the demo seed).
- Interim (word-by-word) captions in the room; only finished lines are sent.
- Trainer view of learner notes stays private by default; nothing here changes that. Study timer data is still on the device.

**Decisions needed from you:** whether the YouTube broadcast mode should be allowed at all (viewing leaves the college's servers); the media-server hosting cost for large classes.

---

# Next batch (13) — handoff

Read only: `BATCH12.md` (result), `registry/features.json` (every row; `batch12.features`), `src/services/b12/**` (22 services, one file each), `tools/unit/*.test.js`.

## Nothing is Partial or Not started any more (514 built, 104 black box)
The remaining work is **running the black boxes**, not writing code:
1. **Browser pass** (Chrome, Edge, Firefox, Safari, iPhone, Android): `live/b12-annotated-page.js` (LC-169), `live/b12-avsync-probe.js` (LC-247) and all `live/b11-*.js` modules, using the lab panel `live/b11-lab.js`.
2. **Another machine**: `node tools/split-run.js` across hosts; `tools/audit-service.js --witness http://host:port/witness` with the ledger mounted read-only (LC-544); `tools/witness-server.js`, `tools/drill-agent.js`, `tools/dr-agent.js`, `deploy/edge-upload.js`.
3. **Real media at scale**: a media server (LiveKit or similar) and a 30-class run (LC-559); put your measured bitrates into `/api/v1/b12/arch/capacity-model`.
4. **Provider accounts**: SMS (Africa's Talking) and WhatsApp Cloud (LC-356); PostgreSQL, KMS, ClamAV, coturn, mail with DKIM, the real portal (see `NEXT` list in `BATCH11.md`).

## Decisions only the college can make (the system now records and enforces them)
- Legal basis per data category (`/api/v1/b12/legal-basis`), cross-border transfers (`/api/v1/b12/transfers`), audit retention period (`/api/v1/b12/retention`), LMS origins (`/api/v1/b12/lms/config`), who the platform administrators are (administrators of the default tenant).

## If you build more
- Second API instance behind a load balancer needs PostgreSQL as the primary store (LC-005/539, black).
- Per-tenant branding and per-tenant settings are not part of LC-382.
- Content from the LMS (not just links) needs an LMS API (LC-344 limit).

## Known
- `tools/smoke.js` crashes (line 31), `smoke3` has one disk-guard 507, `smoke7` has one reports crash — all three also on the untouched batch-11 zip in this sandbox.
- `LC_B12_TEST=<name> node tools/smoke12.js` runs one test file; `LC_B12_ONLY=<folder>` loads only some b12 folders.

## After batch L4 (board studio)
Not built, or needs people or devices:
- Try the board on real tablets and phones with a pen and with fingers (pressure, palm rejection, pinch, layout); tune from what trainers say.
- A real-browser run of `tools/ui` (Playwright with Chromium) in place of jsdom.
- Kiswahili for the remaining long help sentences and shape names in the gallery.
- Sectors, semicircles and freehand curves in "Make accurate"; dimension fields on more solids (frustum, tetrahedron).
- Pressure-sensitive width in the PDF (strokes are exported as filled outlines already).
- Sharing a board page straight into class materials (today: download, or release the PDF to learners).
