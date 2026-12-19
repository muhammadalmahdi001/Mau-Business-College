import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab,opener=None):
    visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(1000)
    if opener: pg.locator("main").get_by_role("button",name=opener).first.click(); pg.wait_for_timeout(500)
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN")
    go(pg,"Unused accounts"); print("unused:",pg.locator("main").inner_text()[200:700].replace("\n"," | ")); print("  btns:",[b.inner_text()[:28] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][-8:])
    go(pg,"Stolen accounts","Open a case"); print("case form labels:",[l.inner_text()[:28] for l in pg.locator("main label").all() if l.is_visible()],[b.inner_text()[:24] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][-6:])
