import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pa=s.ctx("PRINCIPAL"); visit(pa,"/admin/retention-desk")
    pa.get_by_role("tab",name="Counselling proposals").click(); pa.wait_for_timeout(1200)
    print("principal sees:",pa.locator("main").inner_text()[200:700].replace("\n"," | "))
    print("  btns:",[b.inner_text()[:26] for b in pa.locator("main").get_by_role("button").all() if b.is_visible()][:8])
    print("  labels:",[l.inner_text()[:30] for l in pa.locator("main label").all() if l.is_visible()])
