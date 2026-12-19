import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("AUDITOR"); visit(pg,"/admin/control-testing"); pg.get_by_role("tab",name="Plan a test").click(); pg.wait_for_timeout(1200)
    ar=pg.get_by_label("Area",exact=True); opts=ar.locator("option").all_inner_texts(); print("areas:",opts)
    pg.get_by_label("Period from").fill("2020-01-01"); pg.get_by_label("Period to").fill(date.today().isoformat())
    for i in range(1,len(opts)):
        ar.select_option(index=i); pg.wait_for_timeout(1500)
        t=pg.locator("main").inner_text(); m=re.search(r"The system holds (\d+) items",t); print(opts[i],"->",m.group(0) if m else "no hint")
