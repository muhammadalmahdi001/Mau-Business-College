#!/bin/sh
# Batch 55: one command for everything that can be checked without a browser or network.
#   sh backend/run_tests.sh            unit + HTTP success-path + security/deploy tests, then the route sweep
#   sh backend/run_tests.sh --browser  also drives the new screens in Chromium (needs playwright)
# Exit code is non-zero if anything fails. Test files from batches before 44 are NOT in this copy (see README), so the count here is what is covered.
cd "$(dirname "$0")" || exit 2
export VBL_SECRET="${VBL_SECRET:-test-secret-not-for-production}" VBL_ALLOW_PLAINTEXT_SECRETS=1 VBL_USER_RATE=100000
python3 -m unittest discover -s tests -p "test_*.py" || exit 1
python3 tools/route_sweep.py || exit 1
if [ "$1" = "--browser" ]; then python3 tests/browser_more_tools.py || exit 1; fi
echo "all checks passed"
