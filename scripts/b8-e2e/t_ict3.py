import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab,opener=None):
    visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(900)
    if opener: pg.locator("main").get_by_role("button",name=opener).first.click(); pg.wait_for_timeout(500)
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN")
    go(pg,"Domains and certificates","Add a domain"); rep("ICT-012 add",act(pg,"Add",over={"Port":"8443","Domain":"b8tls.example.ac.ke","Name":"b8tls.example.ac.ke"},tick=False))
    go(pg,"Domains and certificates"); card=pg.locator("main div").filter(has_text="b8tls.example.ac.ke:8443").filter(has=pg.get_by_role("button",name="Check now")).last
    calls=[]; pg.on("response",lambda r: calls.append(f"{r.status} {r.url.split('/api')[-1][:44]}") if r.request.method=="POST" and "/api/" in r.url else None)
    card.get_by_role("button",name="Check now").click(); pg.wait_for_timeout(5000); print("check calls:",calls)
    m=pg.locator("main").inner_text(); i=m.find("b8tls.example.ac.ke:8443"); print("   cert:",m[i:i+420].replace("\n"," | "))
    go(pg,"Patches","Track a patch"); rep("ICT-017 track",act(pg,"Track",over={"Component":"b8-lib","Installed version":"1.0.0","Fixed in":"1.0.1","Advisory":"GHSA-b8-test"},tick=False))
    go(pg,"Secret rotation","List a secret"); rep("ICT-021 list",act(pg,"List it",over={"Name":"B8 SMTP password","Where it is kept":"Vault"},tick=False))
