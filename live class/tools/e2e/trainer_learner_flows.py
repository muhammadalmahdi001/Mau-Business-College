import time, datetime
from playwright.sync_api import sync_playwright
sid = open('/tmp/sid').read().strip()
errs=[]; steps=[]
def attach(pg, tag):
    pg.on('pageerror', lambda e: errs.append((tag,'pageerror',str(e)[:250])))
    pg.on('response', lambda r: errs.append((tag, r.status, r.request.method, r.url.split('/api/v1')[-1][:70], (r.request.post_data or '')[:120])) if r.status>=400 and '/api/' in r.url else None)
def login(pg, uid):
    pg.goto('http://localhost:4300/'); pg.wait_for_selector('input[type=password]')
    pg.fill('input[autocomplete=username]', uid); pg.fill('input[type=password]','demo123'); pg.keyboard.press('Enter'); pg.wait_for_selector('.app-shell')
def step(name, fn):
    try: fn(); steps.append(('ok',name))
    except Exception as e:
        steps.append(('FAIL',name,str(e).split('\n')[0][:150]))
        try: tr.keyboard.press('Escape')
        except Exception: pass
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'])
    c1=b.new_context(viewport={'width':1360,'height':1000}); tr=c1.new_page(); tr.set_default_timeout(6000); attach(tr,'TR'); login(tr,'TR001')
    # wizard
    def wizard():
        tr.goto('http://localhost:4300/#/class/new'); tr.wait_for_selector('h1:has-text("Create a class")')
        tr.fill('input[placeholder^="For example: Measure"]','Tape and square basics'); tr.click('button:has-text("Continue")')
        t=(datetime.datetime.now()+datetime.timedelta(days=6)).replace(hour=14,minute=0).strftime('%Y-%m-%dT%H:%M')
        tr.fill('input[type=datetime-local]', t); tr.click('button:has-text("Every week")'); tr.click('button:has-text("Continue")'); tr.click('button:has-text("Continue")')
        tr.wait_for_selector('text=Check before you create it'); tr.click('button:has-text("Create the class")'); tr.wait_for_url('**/classes/**', timeout=8000)
    step('wizard create weekly class', wizard)
    step('class detail shows title', lambda: tr.wait_for_selector('h1:has-text("Tape and square basics")'))
    def resched():
        tr.click('button:has-text("Reschedule class")'); t=(datetime.datetime.now()+datetime.timedelta(days=3)).replace(hour=10,minute=0).strftime('%Y-%m-%dT%H:%M')
        tr.fill('.dialog input[type=datetime-local]', t); tr.fill('.dialog input >> nth=2','Workshop is booked that morning'); tr.click('.dialog button:has-text("Move the class")'); tr.wait_for_selector('text=Schedule changes', timeout=6000)
    step('reschedule with reason', resched)
    def edit():
        tr.click('button:has-text("Edit details")'); tr.fill('.dialog input >> nth=0','Tape and square basics (revised)'); tr.click('.dialog button:has-text("Save details")'); tr.wait_for_selector('h1:has-text("revised")', timeout=6000)
    step('edit details', edit)
    def cancel():
        tr.click('button:has-text("Cancel this class")'); tr.click('.dialog button:has-text("Cancel the class")'); tr.fill('.dialog input >> nth=0','Trainer is unwell'); tr.click('.dialog button:has-text("Send cancellation")'); tr.wait_for_selector('text=This class was cancelled', timeout=6000)
    step('cancel with reason', cancel)
    def sched():
        tr.goto('http://localhost:4300/#/schedule'); tr.wait_for_selector('.week'); tr.click('button:has-text("List")'); tr.wait_for_selector('table.table')
    step('schedule week + list', sched)
    def att():
        tr.goto(f'http://localhost:4300/#/attendance?sid={sid}'); tr.wait_for_selector('table.table', timeout=8000); tr.click('button:has-text("Approve attendance")'); tr.wait_for_selector('text=Approved', timeout=6000)
    step('attendance review + approve', att)
    def corr():
        tr.click('button:has-text("Correct") >> nth=0'); tr.fill('.dialog input >> nth=0','excused'); tr.fill('.dialog textarea','Network failure at the college during the lesson'); tr.click('.dialog button:has-text("Send for approval")'); tr.wait_for_selector('text=Waiting for approval', timeout=6000)
    step('propose correction', corr)
    def summ():
        tr.goto(f'http://localhost:4300/#/classes/{sid}/summary'); tr.wait_for_selector('text=Class numbers'); tr.click('[role=tab]:has-text("Recordings")'); tr.wait_for_selector('text=Watch replay', timeout=6000)
    step('summary + recordings tab', summ)
    def replay():
        tr.goto('http://localhost:4300/#/replays'); tr.wait_for_selector('button:has-text("Watch replay")'); tr.click('button:has-text("Watch replay") >> nth=0'); tr.wait_for_selector('video', timeout=8000); tr.wait_for_timeout(1500)
        ok = tr.evaluate("document.querySelector('video').readyState")
        assert ok >= 1, f'video readyState {ok}'
    step('replay player loads recording', replay)
    def search():
        tr.goto('http://localhost:4300/#/'); tr.fill('input[type=search]','Marking'); tr.wait_for_selector('.search-results a', timeout=6000)
    step('global search finds class', search)
    def palette():
        tr.keyboard.press('Control+k'); tr.wait_for_selector('[role=combobox]'); tr.fill('[role=combobox]','schedule'); tr.keyboard.press('Enter'); tr.wait_for_url('**/schedule')
    step('command palette navigates', palette)
    step('shortcuts dialog (?)', lambda: (tr.goto('http://localhost:4300/#/'), tr.wait_for_selector('.greeting'), tr.keyboard.press('?'), tr.wait_for_selector('text=Keyboard shortcuts'), tr.keyboard.press('Escape')))
    step('go-to shortcut (g then a)', lambda: (tr.keyboard.press('g'), tr.keyboard.press('a'), tr.wait_for_url('**/attendance')))
    # learner
    c2=b.new_context(viewport={'width':1360,'height':1000}); st=c2.new_page(); st.set_default_timeout(6000); attach(st,'ST'); login(st,'ST001')
    def fb():
        st.goto(f'http://localhost:4300/#/classes/{sid}/feedback'); st.wait_for_selector('legend')
        for i in range(3): st.locator('fieldset').nth(i).locator('input[value="4"]').check()
        st.click('button:has-text("Send feedback")'); st.wait_for_url('**/summary', timeout=6000)
    step('learner feedback form', fb)
    def mine():
        st.goto('http://localhost:4300/#/attendance'); st.wait_for_selector('table.table'); st.click('button:has-text("Raise a concern") >> nth=0'); st.fill('.dialog textarea','My connection dropped for two minutes but I came back'); st.click('.dialog button:has-text("Send concern")'); st.wait_for_timeout(800)
    step('learner dispute attendance', mine)
    def priv():
        st.goto('http://localhost:4300/#/account'); st.wait_for_selector('text=Your data'); st.click('button:has-text("Send request")'); st.wait_for_selector('table.table', timeout=6000)
    step('privacy request', priv)
    step('learner results page', lambda: (st.goto('http://localhost:4300/#/results'), st.wait_for_selector('h1:has-text("Feedback and results")')))
    step('notifications page', lambda: (st.goto('http://localhost:4300/#/notifications'), st.wait_for_selector('text=All notifications')))
    for s in steps: print(s)
    print('ERRORS:'); [print(' ',e) for e in errs[:30]]
    b.close()
