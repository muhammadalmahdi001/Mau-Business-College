import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab):
    visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(1000)
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN"); go(pg,"Unused accounts")
    rep("IAM-030 run",act(pg,"Run the sweep",fill=False,tick=False,wait=3500))
    for c in ("Yes","Confirm"):
        if pg.locator("main").get_by_role("button",name=re.compile("^"+c)).count(): rep("   confirm",act(pg,re.compile("^"+c),fill=False,tick=False,wait=3500)); break
    m=pg.locator("main").inner_text(); i=m.find("SWP-2026-0002"); print("  sweep:",m[i:i+250].replace("\n"," | "))
    go(pg,"Stolen accounts")
    for k in range(5):
        card=pg.locator("main div").filter(has_text="ACC-2026-0002").filter(has=pg.get_by_role("button",name=re.compile("Do it now|Mark done"))).last
        b=card.get_by_role("button",name=re.compile("Do it now|Mark done")).first
        if not b.count(): break
        for t in card.locator("textarea:visible, input[type=text]:visible").all(): t.fill("B8 browser test: checked and recorded.")
        calls=[]; h=lambda r: calls.append(f"{r.status} {r.url.split('/api')[-1][-26:]} {r.text()[:70] if r.status>=400 else ''}") if r.request.method=="POST" and "/api/" in r.url else None
        pg.on("response",h); b.click(); pg.wait_for_timeout(1800)
        if pg.locator("main").get_by_role("button",name=re.compile("^(Yes|Confirm)")).count(): pg.locator("main").get_by_role("button",name=re.compile("^(Yes|Confirm)")).first.click(); pg.wait_for_timeout(1800)
        pg.remove_listener("response",h); print("  step",k+3,calls[-1:])
    m=pg.locator("main").inner_text(); i=m.find("ACC-2026-0002"); print("  case:",m[i+120:i+420].replace("\n"," | "))
