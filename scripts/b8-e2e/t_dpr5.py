import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def btns(pg): return [b.inner_text().split("\n")[0][:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR"); visit(pg,"/admin/data-protection-desk")
    pg.get_by_role("tab",name="Risk assessments").click(); pg.wait_for_timeout(900)
    rep("DPR-036 mark in place",act(pg,"Mark in place",fill=False,tick=False))
    m=pg.locator("main").inner_text(); i=m.find("B8 CCTV"); print("  now:",m[i:i+330].replace("\n"," | "))
    print("  btns:",btns(pg))
    for who in ("PRINCIPAL","DEPUTY_PRINCIPAL"):
        pa=s.ctx(who); visit(pa,"/admin/data-protection-desk"); pa.get_by_role("tab",name="Risk assessments").click(); pa.wait_for_timeout(900)
        m=pa.locator("main").inner_text(); i=m.find("B8 CCTV"); print(who,"sees:",m[i:i+300].replace("\n"," | ")); print("   btns:",btns(pa)); break
