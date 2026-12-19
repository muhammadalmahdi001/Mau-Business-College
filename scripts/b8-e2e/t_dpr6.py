import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pa=s.ctx("PRINCIPAL"); visit(pa,"/admin/data-protection-desk"); pa.get_by_role("tab",name="Risk assessments").click(); pa.wait_for_timeout(900)
    card=pa.locator("main div").filter(has_text="DPIA-2026-0003").filter(has=pa.get_by_role("button",name="Approve")).last
    print("card buttons:",[b.inner_text() for b in card.get_by_role("button").all()])
    calls=[]; pa.on("response",lambda r: calls.append(f"{r.status} {r.request.method} {r.url.split('/api')[-1][:50]} {r.text()[:100] if r.status>=400 else ''}") if r.request.method!="GET" and "/api/" in r.url else None)
    card.get_by_role("button",name="Approve").first.click(); pa.wait_for_timeout(1200)
    print("after click btns:",[b.inner_text()[:30] for b in pa.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()])
    print("labels:",[l.inner_text()[:30] for l in pa.locator("main label").all() if l.is_visible()])
    card=pa.locator("main div").filter(has_text="DPIA-2026-0003").filter(has=pa.get_by_role("button",name="Cancel")).last
    for el in card.locator("textarea:visible, input[type=text]:visible").all(): el.fill("Approved for the library pilot; safeguards in place and reviewed in 12 months.")
    print("card btns:",[(b.inner_text(),b.is_disabled()) for b in card.get_by_role("button").all()])
    card.get_by_role("button",name="Approve").last.click(); pa.wait_for_timeout(2500)
    print("calls:",calls); m=pa.locator("main").inner_text(); i=m.find("B8 CCTV"); print(m[i:i+300].replace("\n"," | "))
