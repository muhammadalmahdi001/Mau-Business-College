import openpyxl, json, sys, subprocess
P='/home/claude/w/b6/docs/portal-expansion/PORTAL_EXTENSION_REGISTER.xlsx'
def flip(done, part=None, batch_tag=None):
    wb=openpyxl.load_workbook(P); ws=wb['Features']; n=0; seen=set()
    for row in ws.iter_rows(min_row=2):
        c=row[1].value
        if c in done:
            if row[7].value!="Partial": print("skip (not Partial):",c,row[7].value); continue
            row[7].value="Done"; row[9].value=None
            row[10].value="Browser test (Chromium) against live API and PostgreSQL, B8 session. "+done[c]
            if batch_tag and batch_tag.get(c):
                row[8].value=(row[8].value or "")+" || B8: "+batch_tag[c]
                row[12].value=(row[12].value or "")+", B8"
            n+=1; seen.add(c)
        elif part and c in part:
            row[9].value=part[c]; row[10].value="Browser test (Chromium) against live API and PostgreSQL, B8 session (partly verified)."
    miss=set(done)-seen
    wb.save(P)
    r=subprocess.run(["python3","scripts/recalc.py",P,"120"],cwd="/mnt/skills/public/xlsx",capture_output=True,text=True).stdout
    print("flipped",n,"missing",miss, json.loads(r).get("status"), json.loads(r).get("total_errors"))
