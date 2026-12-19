import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab,opener=None):
    visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(900)
    if opener: pg.locator("main").get_by_role("button",name=opener).first.click(); pg.wait_for_timeout(500)
def bt(pg): return [b.inner_text().split("\n")[0][:26] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN")
    go(pg,"Domains and certificates","Add a domain"); rep("ICT-012 add local TLS",act(pg,"Add",over={"Port":"8443","Domain":"localhost","Name":"localhost"},tick=False))
    go(pg,"Domains and certificates"); 
    rep("ICT-012 check",act(pg,"Check now",fill=False,tick=False,wait=5000))
    print("   cert:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("localhost|expires|days|self|issuer|valid|untrusted",l,re.I)][:5])
    go(pg,"Patches","Track a patch"); print("patch labels:",[l.inner_text()[:24] for l in pg.locator("main label").all() if l.is_visible()],bt(pg))
    go(pg,"Secret rotation","List a secret"); print("secret labels:",[l.inner_text()[:24] for l in pg.locator("main label").all() if l.is_visible()],bt(pg))
