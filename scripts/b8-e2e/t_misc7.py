import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN"); visit(pg,"/admin/command-injection-review"); pg.wait_for_timeout(2500)
    m=pg.locator("main").inner_text(); i=m.find("NEEDS REVIEW"); print(m[i:i+260].replace("\n"," | "))
    print("filter options:",pg.get_by_label("Show").locator("option").all_inner_texts())
    for lab in ("Fix required","Accepted as safe"):
        pg.get_by_label("Show").select_option(label=lab); pg.wait_for_timeout(1500); m=pg.locator("main").inner_text(); j=m.find("Where"); print(lab,"->",m[j:j+240].replace("\n"," | "))
