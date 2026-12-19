# Batch 54 wiring audit: browser calls vs the 804 routes

Run: `cd backend`, then trace the suites with `VBL_API_TRACE=trace.jsonl PYTHONPATH=tools/api_trace:. python3 tests/<suite>.py`, then `python3 tools/wiring_diff.py --trace trace.jsonl`.

## Result (final run)
| Measure | Value |
|---|---|
| Routes in the table | 804 |
| API calls made by a real browser (suites + screen crawler) | 8,227 |
| Browser calls to a path with no route | **0** |
| Browser calls answered 5xx | **0** |
| Frontend call sites found statically / pointing at no route / wrong method | 843 / **0** / **0** (29 sites are built from computed parts and cannot be resolved statically) |
| Routes the browser actually exercised | 445 |
| Routes with a frontend call site that no test clicks | 221 |
| Routes seen only as a path string in the frontend | 39 |
| Routes with no frontend reference found | 90 (listed in unreferenced.txt; some are false hits of the scanner on table-driven screens) |
| Screens visited by the crawler (180 screens x 4 roles) | 627 visits, 482 opened, 118 refused for the role (correct), 27 screens skipped (the demo has no sample record to open) |

## Fixed in this batch
1. Error and refusal screens had no `<h1>` and no focus target (the app's own rule: one h1 per screen, focus moves to it). `errorView` now renders the title as the page heading when it is the whole screen.
2. 404 answers showed as a bare noun ("record", "payroll run") in forms. They now read "We couldn't find that record. Check the id, and that it belongs to this company."
3. 20 routes had no screen at all. New screens: **More actions** (`/c/:cid/more-actions`: supplier debit notes, emergency PO ratification, duplicate PO scan, credit-limit request and decision, invoice from price lists, CRM follow-ups due, auto-assign, BANT scoring, daily cash, stock placement, HR inputs into payroll, position fit, documentation check, five record actions) and **Ask the tutor** (`/assist/socratic`).
4. Two racy waits in existing browser tests (batch 46 key list, batch 53 tax form) made them fail one run in three.
New tests: `tests/test_batch54_actions.py` (23 checks). Tools: `tools/api_trace/sitecustomize.py`, `tools/wiring_diff.py`, `tests/crawl_screens.py`.

## Not done / not proven
- Not production-certified. This audit proves the browser never calls a missing route. It does not prove each of the 221 unclicked call sites sends a body the server accepts.
- `place-stock`, `from-prices`, `position-fit`, `submit-evidence` were only checked to the point of the server answering in words; no success path was driven.
- `README.md` points at `sh backend/run_tests.sh`, which is not in the zip. Only 115 unittest cases were discoverable; earlier batches' tests are absent.
- `api/app.py` (FastAPI adapter, said to be a subset) was not checked.
- Role-denied 4xx on admin screens opened by the wrong role are expected; GET `opening-balances` 404 and `treasury/position` 422 are empty-state answers the screens handle.
