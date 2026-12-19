import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN"); visit(pg,"/admin/command-injection-review"); pg.wait_for_timeout(3000)
    pg.locator("main button.underline").first.click(); pg.wait_for_timeout(1000)
    rep("SCR-010 needs fix",act(pg,"Needs a fix",over={"Reason":"B8 browser test: the argument is built from a file name that a user can influence; it must be checked first."},tick=False,wait=2500))
    pg.locator("main button.underline").first.click(); pg.wait_for_timeout(800)
    rep("SCR-010 accept (not super admin)",act(pg,"Accept as safe",over={"Reason":"B8 browser test: constant arguments only, nothing from outside reaches the command."},tick=False,wait=2500))
    m=pg.locator("main").inner_text(); i=m.find("NEEDS REVIEW"); print(m[i:i+200].replace("\n"," | "))
