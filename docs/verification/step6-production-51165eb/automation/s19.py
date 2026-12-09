exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
pick('Stock config'); time.sleep(1)
print('QP:', quick_pick())
print(props2())
print(editor_text())
for a in page.locator('.editor-group-container.active [data-pae-marker]').all():
    print(a.get_attribute('data-pae-marker'), '|', a.get_attribute('aria-label'))
