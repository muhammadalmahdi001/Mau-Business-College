import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("DEPARTMENT_HEAD"); visit(pg,"/admin/programme-resource-requests")
    pg.get_by_role("tab",name="New request").click(); pg.wait_for_timeout(1500)
    rep("HOD-012 send",act(pg,"Send to Finance",over={"Title":"B8 welding bay consumables","Item 1":"Welding rods 3.2mm","Quantity":"20","Cost each":"1500","Students affected":"40"},tick=False,wait=3000))
    pg.get_by_role("tab",name="My requests").click(); pg.wait_for_timeout(1200); print("  mine:",pg.locator("main").inner_text()[160:520].replace("\n"," | "))
    fo=s.ctx("FINANCE_OFFICER"); visit(fo,"/admin/programme-resource-requests"); fo.get_by_role("tab",name="Needs my action").click(); fo.wait_for_timeout(1200)
    print("finance sees:",fo.locator("main").inner_text()[160:600].replace("\n"," | ")); print("  btns:",[b.inner_text()[:24] for b in fo.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-6:])
