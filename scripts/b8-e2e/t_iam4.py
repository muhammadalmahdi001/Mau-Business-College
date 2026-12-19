import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab):
    visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(1000)
def bt(pg): return [b.inner_text()[:34] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p); sa=s.ctx("SUPER_ADMIN"); go(sa,"Unused accounts"); print("super btns:",bt(sa)[-6:])
    for nm in ("Approve and disable","Approve"):
        if sa.locator("main").get_by_role("button",name=re.compile(nm)).count():
            rep("IAM-030 approve",act(sa,re.compile(nm),fill=False,tick=False,wait=3000))
            for c in ("Yes","Confirm"):
                if sa.locator("main").get_by_role("button",name=re.compile("^"+c)).count(): rep("   confirm",act(sa,re.compile("^"+c),fill=False,tick=False,wait=3000)); break
            break
    m=sa.locator("main").inner_text(); i=m.find("SWP-2026-0002"); print("  sweep:",m[i:i+260].replace("\n"," | "))
    pg=s.ctx("ICT_ADMIN"); go(pg,"Stolen accounts")
    card=pg.locator("main div").filter(has_text="ACC-2026-0002").filter(has=pg.get_by_role("button",name="Do it now")).last
    for k in range(6):
        b=card.get_by_role("button",name=re.compile("Do it now|Mark done")).first
        if not b.count(): break
        calls=[]; pg.on("response",lambda r: calls.append(f"{r.status} {r.url.split('/api')[-1][-30:]}") if r.request.method=="POST" and "/api/" in r.url else None)
        b.click(); pg.wait_for_timeout(1800)
        if pg.locator("main").get_by_role("button",name=re.compile("^(Yes|Confirm)")).count(): pg.locator("main").get_by_role("button",name=re.compile("^(Yes|Confirm)")).first.click(); pg.wait_for_timeout(1800)
        print("  step",k+1,calls[-1:] )
        card=pg.locator("main div").filter(has_text="ACC-2026-0002").filter(has=pg.get_by_role("button",name=re.compile("Do it now|Mark done"))).last
    m=pg.locator("main").inner_text(); i=m.find("ACC-2026-0002"); print("  case:",m[i:i+300].replace("\n"," | "))
