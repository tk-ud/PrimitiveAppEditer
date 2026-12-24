# Authors files through Explorer "New File" / Quick Open and the Code Editor, then compares the bytes. LIST: file with project-relative paths
exec(open('lib.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
SRC, PROJ = 'E:/User/AppEditer/pae-step6-r3/src', 'E:/User/AppEditer/pae-step6-r3/projects/business-management-app'
def read(p): return open(p, encoding='utf-8', newline='').read()
start = time.time()
for rel in [l.strip() for l in open('author-list.txt', encoding='utf-8') if l.strip()]:
    src = read(f'{SRC}/{rel}'); assert '\r' not in src, rel
    dst = f'{PROJ}/{rel}'
    if os.path.exists(dst) and read(dst) == src: continue
    if time.time() - start > 100: print('MORE'); break
    if os.path.exists(dst):
        open_quick(rel); how = 'edit'
    else:
        how = 'new'
        view('Explorer (Ctrl+Shift+E)')
        page.locator('.part.sidebar .pane-header').first.hover(); page.locator('.part.sidebar .action-label[aria-label^="Collapse Folders"]').first.click(); time.sleep(.5)
        page.mouse.click(200, 560); time.sleep(.3)  # empty area: New File then creates below the Project folder
        page.locator('.part.sidebar .action-label[aria-label^="New File"]').first.click(); time.sleep(.6)
        page.keyboard.insert_text(rel); page.keyboard.press('Enter'); time.sleep(1.3)
    tab = page.evaluate("() => document.querySelector('.editor-group-container.active .tab.active')?.getAttribute('data-resource-name')")
    if tab != rel.split('/')[-1]: raise RuntimeError(f'{rel}: active tab is {tab}')
    ok = write_active(src)
    print(how, rel, 'saved' if ok else 'NOT SAVED', 'IDENTICAL' if os.path.exists(dst) and read(dst) == src else 'DIFFERENT')
else: print('ALL DONE')
