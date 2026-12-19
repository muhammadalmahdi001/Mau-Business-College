import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN"); visit(pg,"/admin/command-injection-review"); pg.wait_for_timeout(2500)
    pg.locator("main button.underline").first.click(); pg.wait_for_timeout(900)
    pg.get_by_label("Reason").fill("B8 browser test: the argument is built from a file name a user can influence; it must be checked first.")
    rep("SCR-010 needs fix",act(pg,"Needs a fix",fill=False,tick=False,wait=2500))
    pg.get_by_label("Show").select_option(label="Needs review"); pg.wait_for_timeout(1200)
    pg.locator("main button.underline").first.click(); pg.wait_for_timeout(900)
    pg.get_by_label("Reason").fill("B8 browser test: constant arguments only, nothing from outside reaches the command.")
    rep("SCR-010 accept",act(pg,"Accept as safe",fill=False,tick=False,wait=2500))
    m=pg.locator("main").inner_text(); i=m.find("NEEDS REVIEW"); print(m[i:i+150].replace("\n"," | "))
