import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab,opener=None):
    visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(900)
    if opener: pg.locator("main").get_by_role("button",name=opener).first.click(); pg.wait_for_timeout(500)
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN")
    go(pg,"Domains and certificates","Add a domain"); rep("ICT-012 add",act(pg,"Add",over={"Domain":"example.com","Name":"example.com"},tick=False))
    go(pg,"Domains and certificates"); rep("ICT-012 check all",act(pg,"Check every domain now",fill=False,tick=False,wait=6000))
    print("   dom:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("example|expires|unreachable|could not|days|OK|FAIL",l,re.I)][:4])
    go(pg,"Patches","Track a patch"); rep("ICT-017 track",act(pg,"Save",tick=False)) if pg.locator("main").get_by_role("button",name=re.compile("^(Save|Add|Track)")).count() else print("patch btns",[b.inner_text() for b in pg.locator("main").get_by_role("button").all() if b.is_visible()])
    go(pg,"Patches"); rep("ICT-017 remind",act(pg,"Remind owners",fill=False,tick=False))
    go(pg,"Secret rotation","List a secret"); rep("ICT-021 list",act(pg,"Save",tick=False))
    go(pg,"Secret rotation"); rep("ICT-021 remind",act(pg,"Send reminders",fill=False,tick=False))
    go(pg,"Secret rotation"); rep("ICT-021 rotated",act(pg,"I changed it",fill=False,tick=False))
