exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
pick('int')
print(quick_pick())
print(editor_text())
print(props())
# select the column row in the editor
for a in page.locator('.editor-group-container.active [data-pae-marker]').all():
    print(a.get_attribute('data-pae-marker'), '|', a.get_attribute('aria-label'), '|', (a.inner_text() or '')[:40].replace(NL,' '))
