import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def btns(pg): return [b.inner_text().split("\n")[0][:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR"); visit(pg,"/admin/data-protection-desk")
    pg.get_by_role("tab",name="Risk assessments").click(); pg.wait_for_timeout(900)
    pg.locator("main").get_by_role("button",name="Check review dates").click(); pg.wait_for_timeout(1800)
    print("DPR-037 review dates:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("review|flagged|due",l,re.I)][:3])
    pg.locator("main").get_by_role("button",name="New risk assessment").click(); pg.wait_for_timeout(500)
    autofill(pg,over={"Title":"B8 CCTV analytics at the library"}); blind_fill(pg)
    for lab in ("Vulnerable people","Systematic monitoring","Number of people"):
        try: pg.get_by_label(lab,exact=True).select_option(index=3)
        except Exception as e: print("sel fail",lab)
    rep("DPR-035 needed?",act(pg,"Is a DPIA needed?",fill=False,tick=False))
    print("  verdict:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("DPIA (is|required|needed)|required|not needed|Why a DPIA",l,re.I)][:3])
    rep("DPR-036 safeguard",act(pg,"Add",fill=False,tick=False))
    rep("DPR-036 save",act(pg,"Save assessment",fill=False,tick=False,wait=3000))
    m=pg.locator("main").inner_text(); i=m.find("B8 CCTV"); print("  saved:",m[i:i+420].replace("\n"," | "))
    print("  btns:",btns(pg)[:14])
