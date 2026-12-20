# Batch F11: bug pass and real screens

## Findings
1. **Generated forms.** 718 tools exist; 571 were generated from each service's input type (`tools/gen-derived-panels.py`). 249 already had a hand-built task screen. 322 had none, and 285 of those asked a person to type raw JSON.
2. **`npm test` fails on a fresh checkout.** UI tests (`tests/b5/ui.test.ts`) serve `dist/`, which only `npm run build:console` creates, and import `playwright`, which is not in `package.json`. After `build:console` they pass.
3. **POE-UI-008 fails**: the legacy console scrolls sideways by 46 px at 375 px on `/#/POE-STO-006`. Legacy console only; not fixed.
4. F5 tests pinned the feature count to 279; they now compare with the registry.
5. Samples caught several wrong guesses of mine while writing screens (help text that named the wrong CSV columns, required lists I had left optional, a persona that let learners see a decisions screen). All fixed; see the history in each spec.

## Done
Real task screens in `src/backend/bff/f5/specs-e1.ts` to `specs-e11.ts`, 211 in all (no JSON boxes; data read from stored portfolios, evidence, decisions, reviews where it exists):
- E1 mapping and submission (5); E2 progress, folio, quality, reflection, identity, workplace, RPL, results, appeals (34); E3 CDACC (22); E4 NITA (36); E5 evidence capture and verification (22); E6 reports and audit (20, on a new Reports screen); E7 notification previews (15); E8 configuration and security (15); E9 accessibility, storage, operations (18); E10 coverage, folio, tool control, appeals reports (15); E11 annotations, reflections, task dates, missed assessments, AI declarations, identity corrections (9).
- New screens: CDACC, NITA, Reports and dashboards, Configuration and security, Operations and storage.
- Kiswahili titles for every new screen, group and task (first draft; a Kiswahili speaker should review).
- Typecheck clean. F5 (24), F5 UI (12), F6 (4), F7 (5), F8 (114), F9 (60) tests pass.

## Not done
- **111 tools** still only have a generated form (`F11-REMAINING-GENERATED-FORMS.csv`). 10 of those (MAP-014, CONT-004, VER-005, VER-013, WORK-008, WORK-011, WORK-018, RPL-001, SUB-005, SUB-007) are called by hand-built screens elsewhere, so they may already be covered; check before building.
- No browser screenshots or accessibility run of the new screens (they use the same F5 form components that already passed).
- Several summaries for stateful services (annotations, task dates) were checked only against empty demo data.
- `playwright` still missing from `package.json`; `npm test` still needs `build:console` first.
