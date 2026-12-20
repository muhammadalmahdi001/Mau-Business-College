import sys, time
from playwright.sync_api import sync_playwright
sid = open('/tmp/sid').read().strip()
errs = []; steps = []
def attach(pg, tag):
    pg.on('pageerror', lambda e: errs.append((tag,'pageerror', str(e)[:300])))
    pg.on('response', lambda r: errs.append((tag, r.status, r.request.method, r.url.split('/api/v1')[-1][:80], (r.request.post_data or '')[:140])) if r.status >= 400 and '/api/' in r.url and 'reconnect' not in r.url else None)
def login(pg, uid):
    pg.goto('http://localhost:4300/'); pg.wait_for_selector('input[type=password]')
    pg.fill('input[autocomplete=username]', uid); pg.fill('input[type=password]', 'demo123'); pg.keyboard.press('Enter'); pg.wait_for_selector('.app-shell', timeout=8000)
def enter(pg):
    pg.goto(f'http://localhost:4300/#/class/{sid}'); pg.wait_for_timeout(2000)
    if pg.locator('button:has-text("Join the class")').count():
        pg.click('button:has-text("Join the class")'); pg.wait_for_timeout(1200)
        if pg.locator('.notice-box input[type=checkbox]').count(): pg.check('.notice-box input[type=checkbox]'); pg.click('button:has-text("Join the class")')
        pg.wait_for_timeout(2500)
def tab(pg, name): pg.locator('[role=tab]', has_text=name).first.click(); pg.wait_for_timeout(500)
def step(name, fn):
    try: fn(); steps.append(('ok', name))
    except Exception as e: steps.append(('FAIL', name, str(e).split('\n')[0][:160]))
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'])
    c1 = b.new_context(viewport={'width':1360,'height':1000}, permissions=['microphone','camera']); tr = c1.new_page(); tr.set_default_timeout(5000); attach(tr,'TR'); login(tr,'TR001'); enter(tr)
    c2 = b.new_context(viewport={'width':1360,'height':1000}, permissions=['microphone','camera']); st = c2.new_page(); st.set_default_timeout(5000); attach(st,'ST'); login(st,'ST001'); enter(st)
    step('trainer in room', lambda: tr.wait_for_selector('.controls'))
    step('student in room', lambda: st.wait_for_selector('.controls'))
    # chat
    def chat():
        tab(tr,'Chat'); tr.fill('.composer input.input','Welcome everyone'); tr.keyboard.press('Enter'); tr.wait_for_timeout(600)
        tab(st,'Chat'); st.wait_for_selector('.bubble:has-text("Welcome everyone")', timeout=4000)
        st.fill('.composer input.input','Hello trainer'); st.keyboard.press('Enter'); tr.wait_for_selector('.bubble:has-text("Hello trainer")', timeout=4000)
    step('chat both ways', chat)
    # hand + react
    def hand():
        st.click('button:has-text("Raise hand")'); tab(tr,'Ask and react'); tr.wait_for_selector('text=Raised hands (1)', timeout=4000)
        st.click('button:has-text("Send a reaction")'); st.click('[role=menuitem]:has-text("Applause")')
    step('hand and reaction', hand)
    def question():
        tab(st,'Ask and react'); st.fill('input[aria-label="Your question"]','What is a datum?'); st.click('.composer button[type=submit]'); tab(tr,'Ask and react'); tr.wait_for_selector('text=What is a datum?', timeout=4000)
    step('question', question)
    # poll
    def poll():
        tab(tr,'Polls'); tr.click('button:has-text("New poll")'); tr.fill('.dialog input >> nth=0','Is the line straight?'); tr.fill('.dialog textarea >> nth=0','Yes\nNo'); tr.fill('.dialog input[placeholder="For example 1 or 1,3"]','1'); tr.click('.dialog button:has-text("Create poll")'); tr.wait_for_timeout(700)
        tr.click('button:has-text("Open for answers")'); tr.wait_for_timeout(800)
        tab(st,'Polls'); st.wait_for_selector('.option', timeout=4000); st.click('.option >> nth=0'); st.click('button:has-text("Send my answer")'); st.wait_for_selector('text=Answer sent', timeout=4000)
        tr.wait_for_timeout(800); tr.click('button:has-text("Close the poll")'); tr.wait_for_timeout(600); tr.click('button:has-text("Share results")'); tr.wait_for_timeout(600)
    step('poll create/open/answer/close/release', poll)
    # quiz
    def quiz():
        tab(tr,'Quiz'); tr.click('button:has-text("New quiz")'); tr.fill('.dialog input >> nth=0','Safety check'); 
        tr.fill('.dialog fieldset input >> nth=0','Which tool measures length?'); tr.fill('.dialog fieldset textarea','Tape\nSaw'); tr.fill('.dialog fieldset input[placeholder*="1 or 1,3"]','1'); tr.click('.dialog button:has-text("Save quiz")'); tr.wait_for_timeout(800)
        tr.click('button:has-text("Open the quiz")'); tr.wait_for_timeout(800)
        tab(st,'Quiz'); st.click('button:has-text("Start the quiz")'); st.wait_for_selector('.option', timeout=4000); st.click('.option >> nth=0'); st.wait_for_timeout(1200); st.click('button:has-text("Send my answers")'); st.wait_for_selector('text=Your answers were sent', timeout=4000)
        tr.click('button:has-text("See results")'); tr.wait_for_selector('text=Safety check: results', timeout=4000); tr.click('.dialog button:has-text("Close")')
    step('quiz build/open/take/results', quiz)
    # board
    def board():
        tab(tr,'Whiteboard'); box = tr.locator('canvas.wb').bounding_box(); tr.mouse.move(box['x']+100, box['y']+100); tr.mouse.down(); tr.mouse.move(box['x']+250, box['y']+160, steps=6); tr.mouse.up(); tr.wait_for_timeout(800)
        tab(st,'Whiteboard'); st.wait_for_timeout(800)
        tr.click('button:has-text("Let learners draw")'); tr.wait_for_timeout(600)
    step('whiteboard draw + permission', board)
    # plan
    def plan():
        tab(tr,'Plan'); tr.click('button:has-text("Edit agenda")'); tr.fill('.dialog textarea','Safety briefing | 10\nMarking out | 20'); tr.click('.dialog button:has-text("Save agenda")'); tr.wait_for_timeout(800)
        tr.click('button:has-text("Start") >> nth=0'); tr.click('button:has-text("5 min")'); tr.wait_for_timeout(600)
        st.locator('[role=tab]', has_text='Plan').first.click(); st.wait_for_selector('text=Safety briefing', timeout=4000)
    step('agenda + timer', plan)
    # files
    def files():
        tab(tr,'Files'); 
        with tr.expect_file_chooser() as fc: tr.click('button:has-text("Add a file")')
        fc.value.set_files('/tmp/notes.txt'); tr.wait_for_selector('.rows >> text=notes', timeout=5000)
        tab(st,'Files'); st.wait_for_selector('text=notes', timeout=5000)
    step('file upload + learner sees it', files)
    # recording
    def rec():
        tab(tr,'Recording'); tr.click('button:has-text("Start recording")'); tr.wait_for_selector('text=You are recording this class', timeout=5000); tr.wait_for_timeout(6500)
        tr.click('button:has-text("Stop recording")'); tr.click('.dialog button:has-text("Stop recording")'); tr.wait_for_selector('text=Recording saved', timeout=15000)
    step('recording start/upload/stop/finalize', rec)
    step('people tab roster', lambda: (tab(tr,'People'), tr.wait_for_selector('text=Student 1')))
    step('insights tab', lambda: (tab(tr,'Insights'), tr.wait_for_selector('text=Talk time', timeout=5000)))
    step('settings preset', lambda: (tab(tr,'Settings'), tr.click('.choice:has-text("Discussion")'), tr.wait_for_timeout(600)))
    step('help report', lambda: (tab(st,'Help'), st.click('button:has-text("Report a problem")'), st.fill('.dialog textarea','My microphone crackles'), st.click('.dialog button:has-text("Send report")'), st.wait_for_timeout(800)))
    tr.screenshot(path='/tmp/shots/act_trainer.png'); st.screenshot(path='/tmp/shots/act_student.png')
    # end class
    step('end class + redirect', lambda: (tr.click('button:has-text("End the class")'), tr.click('.dialog button:has-text("End the class")'), st.wait_for_url('**/summary', timeout=8000)))
    for s in steps: print(s)
    print('HTTP/JS ERRORS:'); [print(' ', e) for e in errs[:40]]
    b.close()
