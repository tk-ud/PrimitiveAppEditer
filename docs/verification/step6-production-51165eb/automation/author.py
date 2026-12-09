exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
import os
BASE = r'E:\User\AppEditer\pae-step6-r2\app-src\functions'
PROJ = r'E:\User\AppEditer\pae-step6-r2\projects\business-management-app\functions'
files = [l.strip() for l in open(r'E:\User\AppEditer\pae-step6-r2\automation\author-list.txt', encoding='utf-8') if l.strip()]
for rel in files:
    src = open(os.path.join(BASE, rel), encoding='utf-8').read()
    if os.path.exists(os.path.join(PROJ, rel)):
        open_quick(rel.split('/')[-1] if '/' not in rel else rel)
        ok = write_active(src)
        how = 'edit'
    else:
        ok = create_file(rel, src)
        how = 'new'
    same = open(os.path.join(PROJ, rel), encoding='utf-8', newline='').read() == src if os.path.exists(os.path.join(PROJ, rel)) else False
    print(how, rel, 'saved' if ok else 'NOT SAVED', 'IDENTICAL' if same else 'DIFFERENT')
