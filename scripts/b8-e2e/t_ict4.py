import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab,opener=None):
    visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(900)
    if opener: pg.locator("main").get_by_role("button",name=opener).first.click(); pg.wait_for_timeout(500)
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN")
    go(pg,"Patches","Track a patch"); rep("ICT-017 track",act(pg,re.compile("^Track$"),over={"Component":"b8-lib","Installed version":"1.0.0","Fixed in":"1.0.1","Advisory":"GHSA-b8-test"},tick=False))
    print("  list:",[l for l in pg.locator("main").inner_text().split("\n") if "b8-lib" in l][:2])
    go(pg,"Patches"); rep("ICT-017 decision",act(pg,"Record a decision",fill=False,tick=False))
    print("  decision form:",[l.inner_text()[:26] for l in pg.locator("main label").all() if l.is_visible()],[b.inner_text()[:24] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][-6:])
    go(pg,"Secret rotation","List a secret"); rep("ICT-021 list",act(pg,"List it",over={"Name":"B8 SMTP password","Where it is kept":"Vault","Last changed":(date.today()-timedelta(days=20)).isoformat()},tick=False))
    go(pg,"Secret rotation"); pg.locator("main").get_by_role("button",name="I changed it").first.click(); pg.wait_for_timeout(500)
    rep("ICT-021 rotated",act(pg,"Record the change",over={"Changed on":(date.today()-timedelta(days=1)).isoformat()},tick=False))
