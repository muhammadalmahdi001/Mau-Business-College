import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
open('/tmp/ev_b8.txt','w').write("b8 evidence "+str(time.time()))
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("ALUMNUS"); visit(pg,"/alumni/profile")
    rep("ALU-001",act(pg,"Save profile",over={"Short bio":"Electrical technician, B8 browser test bio.","Industry":"Energy","Phone":"0712345678"},tab="My details",tick=False))
    visit(pg,"/alumni/surveys"); pg.get_by_role("button",name="Answer the survey").first.click(); pg.wait_for_timeout(800)
    rep("ALU-004",act(pg,"Send my answers"))
    visit(pg,"/alumni/surveys"); print("  after survey:",pg.locator("main").inner_text()[:260].replace("\n"," | "))
    pg=s.ctx("CAREER_OFFICER"); visit(pg,"/admin/alumni-desk")
    rep("ALU-005 post",act(pg,"Submit opportunity",tab="Post an opportunity",over={"Title":"B8 test opening: electrical apprentice","Where applicants":"jobs@example.com"}))
    pg.get_by_role("tab",name="Opportunities").click(); pg.wait_for_timeout(1500); print("  opps:",pg.locator("main").inner_text()[-300:].replace("\n"," | "))
    print("  btns:",[b.inner_text()[:24] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][:8])
