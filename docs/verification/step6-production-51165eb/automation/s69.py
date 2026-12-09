exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
t = page.locator('.tab', has_text='Build / Export Configuration')
print('tab', t.count()); t.first.click(); time.sleep(2)
items = page.locator('.editor-group-container.active [data-pae-marker="build.export.raw-data.item"]')
for i in range(items.count()):
    print(repr(items.nth(i).inner_text()))
shot('43-exclusions-after-authoring')
t = editor_text(); print(t[t.find('Functions'):t.find('Output Path')]); print(t[t.find('Validation'):][:3000])
