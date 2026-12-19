import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("CAREER_OFFICER"); visit(pg,"/admin/alumni-desk"); pg.get_by_role("tab",name="Graduate outcomes").click(); pg.wait_for_timeout(2000)
    m=pg.locator("main").inner_text(); i=m.find("Graduate outcomes",200); print(m[i:i+700].replace("\n"," | "), pg.bad)
    pg2=s.ctx("PROGRAMME_COORDINATOR"); visit(pg2,"/admin/alumni-desk"); print("coordinator ->",pg2.url.replace(BASE,""))
