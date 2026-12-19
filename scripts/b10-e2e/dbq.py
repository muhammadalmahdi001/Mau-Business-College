import subprocess, os
def q(sql, db=None):
    db = db or ('mau%s' % os.environ.get('SLOT', '0'))
    r = subprocess.run(['su', 'postgres', '-c', f"psql -p 5439 -d {db} -At -F '|' -c \"{sql.replace(chr(34), chr(92)+chr(34))}\""], capture_output=True, text=True)
    return [l for l in r.stdout.strip().split('\n') if l] if r.stdout.strip() else []
def one(sql, db=None):
    r = q(sql, db); return r[0] if r else None
