exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
view('Registry'); new_def('Relation')
print('QP:', quick_pick())
print(props2())
print(editor_text())
for a in page.locator('.editor-group-container.active [data-pae-marker]').all():
    print(a.get_attribute('data-pae-marker'), '|', a.get_attribute('aria-label'))
shot('14-relation-new')
