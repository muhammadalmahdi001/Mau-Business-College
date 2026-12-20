from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    # mobile + dark + swahili
    c=b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, is_mobile=True)
    pg=c.new_page(); pg.set_default_timeout(6000)
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.goto('http://localhost:4300/'); pg.wait_for_selector('input[type=password]')
    pg.screenshot(path='/tmp/shots/m_login.png')
    pg.fill('input[autocomplete=username]','ST002'); pg.fill('input[type=password]','demo123'); pg.keyboard.press('Enter'); pg.wait_for_selector('.app-shell')
    pg.wait_for_timeout(800); pg.screenshot(path='/tmp/shots/m_home.png')
    pg.click('button[aria-label="Open menu"]'); pg.wait_for_timeout(400); pg.screenshot(path='/tmp/shots/m_menu.png')
    pg.keyboard.press('Escape')
    pg.evaluate("localStorage.setItem('lc_prefs_v2', JSON.stringify({theme:'dark', lang:'sw', text:'normal'}))")
    pg.goto('http://localhost:4300/#/ready'); pg.reload(); pg.wait_for_timeout(1500); pg.screenshot(path='/tmp/shots/m_dark_sw_ready.png')
    print('lang', pg.evaluate("document.documentElement.lang"), '| nav sample:', pg.evaluate("document.querySelector('.nav a span')?.textContent"))
    print('ERR', errs)
    b.close()
