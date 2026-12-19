import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab,opener=None):
    visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(1000)
    if opener: pg.locator("main").get_by_role("button",name=opener).first.click(); pg.wait_for_timeout(500)
def bt(pg): return [b.inner_text()[:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN")
    go(pg,"Unused accounts"); pg.get_by_label("Unused for at least").select_option(index=1); pg.wait_for_timeout(1800)
    print("unused:",pg.locator("main").inner_text()[420:900].replace("\n"," | ")); print("  btns:",bt(pg)[-6:])
    go(pg,"Stolen accounts","Open a case"); rep("IAM-032 open",act(pg,"Open",over={"Account email":"alumnus2@b4.test","Why do you think":"B8 browser test: password found in a public paste.","Who noticed":"Registrar"},tick=False,wait=3000))
    print("  after:",pg.locator("main").inner_text()[300:760].replace("\n"," | ")); print("  btns:",bt(pg)[-8:])
