import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("CAREER_OFFICER"); visit(pg,"/admin/communications-desk")
    rep("ALU-006 draft",act(pg,"Save as draft",tab="Write a broadcast"))
    pg.get_by_role("tab",name="Broadcasts").click(); pg.wait_for_timeout(1200); m=pg.locator("main").inner_text(); print("  broadcasts:",m[m.find("Broadcasts")+10:][:380].replace("\n"," | "))
    print("  btns:",[b.inner_text()[:22] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][:10])
    pg.get_by_role("tab",name="Employer conversations").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Start a conversation").first.click(); pg.wait_for_timeout(600)
    rep("EMP-009 start",act(pg,"Send",tick=False))
    print("  convs:",pg.locator("main").inner_text()[-300:].replace("\n"," | "))
