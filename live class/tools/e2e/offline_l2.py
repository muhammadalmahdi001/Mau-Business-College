"""Batch L2: what happens when the network goes away and comes back.
A learner writes a note, loses the connection, keeps writing, and the note must wait on the device and then be saved
when the connection returns. The same for a quiz: answers chosen offline are kept and the offline centre shows them.
Also checks the planner's week/month views and the calendar file it offers.
Start `node tools/e2e/serve-l2-demo.mjs` first, then run this file."""
import json, sys
from playwright.sync_api import sync_playwright

info = json.load(open('/tmp/l2info.json'))
base = f"http://localhost:{info['port']}"
results, errors = [], []

def ok(label, cond, detail=''):
    results.append((label, 'ok' if cond else 'FAIL ' + detail))

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1200, 'height': 900}, accept_downloads=True)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
    pg.goto(base + '/'); pg.wait_for_selector('input[type=password]')
    pg.fill('input[autocomplete=username]', 'ST003'); pg.fill('input[type=password]', 'demo123'); pg.keyboard.press('Enter')
    pg.wait_for_selector('.hub-grid, .metrics', timeout=10000)
    ended, live, quiz = info['endedSid'], info['liveSid'], info['quizId']

    # ---- notes while offline ----
    pg.goto(f"{base}/#/notes/{ended}"); pg.wait_for_selector('.note-area')
    pg.fill('.note-area', 'Online line one'); pg.wait_for_selector('.save-state.is-ok', timeout=6000)
    ok('note saved while online', True)
    ctx.set_offline(True)
    pg.fill('.note-area', 'Online line one\nOffline line two'); pg.wait_for_selector('.save-state.is-wait', timeout=8000)
    ok('offline: the note says it is kept on this device', 'device' in pg.inner_text('.save-state').lower())
    waiting = pg.evaluate("JSON.parse(localStorage.getItem('lc_outbox_v1') || '[]').length")
    ok('offline: the draft waits in the outbox', waiting == 1, str(waiting))
    ctx.set_offline(False)
    pg.evaluate("window.dispatchEvent(new Event('online'))")
    pg.wait_for_function("() => JSON.parse(localStorage.getItem('lc_outbox_v1') || '[]').length === 0", timeout=10000)
    ok('back online: the outbox empties', True)
    pg.reload(); pg.wait_for_selector('.note-area')
    ok('the offline words reached the server', 'Offline line two' in pg.input_value('.note-area'))

    # ---- offline centre reflects a waiting item ----
    ctx.set_offline(True)
    pg.fill('.note-area', 'Written with no connection'); pg.wait_for_selector('.save-state.is-wait', timeout=8000)
    pg.goto(f"{base}/#/offline"); pg.wait_for_selector('.metrics')
    pg.wait_for_selector('text=Waiting to be sent')
    ok('offline centre lists the waiting note', 'Class note' in pg.inner_text('main, #main') or 'Note' in pg.inner_text('#main'))
    ctx.set_offline(False)
    pg.evaluate("window.dispatchEvent(new Event('online'))")
    pg.click('button:has-text("Send everything now")'); pg.wait_for_function("() => JSON.parse(localStorage.getItem('lc_outbox_v1') || '[]').length === 0", timeout=10000)
    ok('"Send everything now" sends it', True)

    # ---- quiz answers survive a dropped connection ----
    pg.goto(f"{base}/#/class/{live}/quiz/{quiz}"); pg.wait_for_selector('.qz-option')
    pg.click('.qz-option >> nth=0'); pg.wait_for_timeout(1600)
    ctx.set_offline(True)
    pg.click('button:has-text("Next")'); pg.click('.qz-option >> nth=1'); pg.wait_for_selector('.save-state', timeout=5000); pg.wait_for_timeout(2200)
    state = pg.inner_text('.save-state')
    ok('quiz offline: answers are kept on the device', 'device' in state.lower(), state)
    ok('quiz offline: the queue has the answers', pg.evaluate("JSON.parse(localStorage.getItem('lc_outbox_v1') || '[]').some(e => e.key.startsWith('quiz:'))"))
    ctx.set_offline(False)
    pg.evaluate("window.dispatchEvent(new Event('online'))")
    pg.wait_for_function("() => !JSON.parse(localStorage.getItem('lc_outbox_v1') || '[]').some(e => e.key.startsWith('quiz:'))", timeout=12000)
    ok('quiz back online: the saved answers were sent', True)

    # ---- planner views and calendar file ----
    pg.goto(f"{base}/#/plan"); pg.wait_for_selector('.pl-toolbar')
    for view, sel in [('Month', '.pl-month'), ('Agenda', '.pl-agenda, .empty'), ('Week', '.pl-week')]:
        pg.click(f'.segmented button:has-text("{view}")'); pg.wait_for_selector(sel, timeout=4000)
        ok(f'planner shows the {view.lower()} view', True)
    with pg.expect_download() as dl:
        pg.click('button:has-text("Add all to my calendar")')
    text = open(dl.value.path()).read()
    ok('the calendar file is a valid iCalendar file', text.startswith('BEGIN:VCALENDAR') and 'END:VCALENDAR' in text and 'TRIGGER:-PT15M' in text)
    b.close()

for r in results: print(r[1].ljust(8), r[0])
print('ERRORS:', json.dumps(errors, indent=1) if errors else 'none')
sys.exit(1 if errors or any(r[1] != 'ok' for r in results) else 0)
