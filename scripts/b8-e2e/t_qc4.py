import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER"); visit(pg,"/admin/quality-compliance-desk"); pg.get_by_role("tab",name="Quality objectives").click(); pg.wait_for_timeout(900)
    pg.locator("main").get_by_role("button",name="Set an objective").first.click(); pg.wait_for_timeout(2000)
    autofill(pg,over={"Title":"B8 raise first-time pass rate","Starting figure":"62","Target":"75","Unit":"percent","Ends":(date.today()+timedelta(days=150)).isoformat()}); blind_fill(pg)
    for el in pg.locator("main select:visible").all():
        if "Go up" in el.inner_text(): el.select_option(label="Go up")
    rep("QMS-002 save",act(pg,"Save objective",fill=False,over={"Title":"B8 raise first-time pass rate","Starting figure":"62","Target":"75","Should it":"Go up","Unit":"percent"},tick=False,wait=3000))
    print("  list:",[l for l in pg.locator("main").inner_text().split("\n") if "B8" in l or re.search("PROPOSED|DRAFT|ON TRACK|AWAITING",l)][:4])
    print("  btns:",[b.inner_text()[:24] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][-6:])
    rep("QMS-002 approve",act(pg,"Approve",fill=False,tick=False,wait=2500))
    print("  after:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("ACTIVE|APPROVED|ON TRACK|Add a reading",l)][:3])
