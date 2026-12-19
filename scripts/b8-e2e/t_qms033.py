import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
open('/tmp/ev_b8.txt','w').write("B8 browser evidence file "+str(time.time()))
res={}
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER")
    visit(pg,"/admin/quality-assurance-desk")
    pg.get_by_role("tab",name="Evidence register").click(); pg.wait_for_timeout(1200)
    pg.get_by_role("button",name="Add evidence").first.click(); pg.wait_for_timeout(600)
    pg.get_by_label(re.compile("^Title")).fill("Browser test evidence B8")
    pg.get_by_label(re.compile("Where it comes from")).select_option(index=1)
    pg.locator("input[type=file]").first.set_input_files("/tmp/ev_b8.txt")
    pg.get_by_label("TVETS 05:2023").last.check()
    dis=pg.get_by_role("button",name="Save draft").is_disabled(); print("save disabled?",dis)
    pg.get_by_role("button",name="Save draft").click(); pg.wait_for_timeout(2500)
    b=pg.inner_text("main"); res["QMS-033 saved & listed"]="Browser test evidence B8" in b
    print("bad:",pg.bad,"errs:",pg.errs)
    # submit for approval
    card=pg.locator("div",has_text="Browser test evidence B8").last
    btns=[x.inner_text() for x in pg.get_by_role("button").all() if x.is_visible()]; print([x for x in btns if x not in('','🌙') and '\\n' not in x][-10:])
    sb=pg.get_by_role("button",name=re.compile("Send for approval|Submit")); print("submit btn:",sb.count())
    if sb.count(): sb.first.click(); pg.wait_for_timeout(2000); res["QMS-033 submit msg"]="Sent for approval" in pg.inner_text("body")
    print(res, pg.bad)
    pg.screenshot(path="/home/claude/shots/qms033.png")
