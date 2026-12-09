exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
page.locator('.tab', has_text='Build / Export Configuration').first.click(); time.sleep(2)
items = page.locator('.editor-group-container.active [data-pae-marker="build.export.raw-data.item"]')
for i in range(items.count()):
    it = items.nth(i); t = it.inner_text()
    if ('Stocks verification' in t or 'Trade unique item' in t) and 'Included' in t:
        it.locator('[data-pae-marker="build.export.raw-data.toggle"]').first.click(); time.sleep(0.8)
for i in range(items.count()):
    print(repr(items.nth(i).inner_text()))
print('dirty', page.locator('.tab.dirty', has_text='Build / Export Configuration').count())
shot('46-exclusions-set-again')
