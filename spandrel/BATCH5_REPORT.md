# SILAS batch 5 - backend (WEB external information + AGT agents and workflows)

Scope: batch 4 shipped ANA only; the catalogue's WEB module (planned for batch 4) was still open, so batch 5 delivers **WEB (25 features) and AGT (25 features)**. INS (planned for batch 5 in the
catalogue) moves to batch 6. Two new microservices: `web` (`/api/v1/web/...`, 52 routes) and `agt` (`/api/v1/agt/...`, 85 routes); migrations 10 and 11; permissions `web.use/admin`, `agt.use/build/approve/admin`.

## Size (measured, not estimated)
| | lines |
|---|---|
| Backend source, non-blank non-comment (silas/ext, silas/agt, 2 route files, register, 2 migrations) | about 8,400 |
| Same files, physical lines incl. blanks and docstrings | about 9,700 |
| New tests and test doubles | about 3,000 |

**This is below the 10,000 real backend lines you asked for.** I did not pad to reach the number. The gap is roughly 1,600 real lines; the next batch can close it with features that are genuinely
missing (listed under "Not done").

## Tests
New: 105 WEB + 108 AGT tests (every WEB/AGT code has at least one test named after it). Full suite after the batch: see the final run in the chat. Four older tests that hard-coded
"9 migrations" and the service list were updated to 11 migrations and the two new services.

## Bugs the tests found and I fixed (worth knowing, they were real)
- agent-level "requires approval for tool X" was read from the wrong config path (the approval never happened);
- template engine mis-parsed `{{ a }} * {{ b }}` as one expression;
- a resumed workflow skipped the step that had failed instead of re-running it;
- the platform's JSON validator rejects `"type": ["string","null"]`, which silently broke model planning;
- unpublished workflows were revealed (409) to users who should get 404; a team's own `max_steps` was overridden by a default.

## Honest status
GREEN 45, YELLOW 5. YELLOW: WEB002 (real search engines untested - needs your provider/key), WEB012 (reliability is an indicator, not a verdict), WEB020 (lexical fact checking misses paraphrase),
AGT005 and AGT006 (loop and planner proven with a scripted model double; real model quality unverified, BLK-HF-AGT). Nothing was run against the internet or a downloaded model.

## Known limits (by design, stated in the register)
- approvals inside delegated/team runs are refused, not queued; AGT025 is defence in depth, not a code sandbox; memory recall is lexical (no embeddings); page extraction does not run JavaScript.
- ANA/DOC/RES/EDU services are not yet exposed as agent tools (only the extension hook exists).

## Not done / next
Frontend for WEB/AGT; agent tools wrapping ANA/DOC/RES/EDU; workflow dry-run; privacy export for agent/web data; INS module (batch 6).
