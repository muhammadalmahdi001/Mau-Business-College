import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab,op):
    visit(pg,"/admin/quality-compliance-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(900)
    if op: pg.locator("main").get_by_role("button",name=op).first.click(); pg.wait_for_timeout(2000)
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER")
    go(pg,"Quality objectives","Set an objective"); rep("QMS-002 save",act(pg,"Save objective",over={"Title":"B8 raise first-time pass rate","Starting figure":"62","Target":"75","Unit":"%"},tick=False,wait=3000))
    go(pg,"Quality objectives",None); rep("QMS-002 remind",act(pg,"Remind owners",fill=False,tick=False))
    go(pg,"Regulatory calendar","Add an obligation"); rep("TVC-007 add",act(pg,"Add",exact=True,over={"Owed to":"TVETA","What must be done":"B8 submit annual return","Warn this many days":"30"},tick=False,wait=3000))
    go(pg,"Regulatory calendar",None); rep("TVC-007 warn",act(pg,"Warn owners now",fill=False,tick=False))
    go(pg,"Regulatory calendar",None); pg.locator("main").get_by_role("button",name="Record submission").first.click(); pg.wait_for_timeout(500)
    print("  submission form:",[l.inner_text()[:26] for l in pg.locator("main label").all() if l.is_visible()],[b.inner_text()[:24] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][-5:])
    go(pg,"Online service incidents","Log an incident"); rep("TVC-029 log",act(pg,"Log it",over={"What could people not do":"B8 test: learners could not open the exam portal for 40 minutes.","Learners affected":"120"},tick=False,wait=3000))
    print("  incident list:",pg.locator("main").inner_text()[-300:].replace("\n"," | "))
