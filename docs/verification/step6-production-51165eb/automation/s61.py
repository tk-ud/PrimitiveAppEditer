exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
items = page.locator('.editor-group-container.active [data-pae-marker="build.export.raw-data.item"]')
for i in range(items.count()):
    it = items.nth(i); t = it.inner_text()
    if 'Stocks verification' in t or 'Trade unique item' in t:
        it.locator('[data-pae-marker="build.export.raw-data.toggle"]').first.click(); time.sleep(0.8)
h = page.locator('.editor-group-container.active [data-pae-marker="build.export.host"]').first
print(h.evaluate('e => e.tagName + " " + e.innerHTML.slice(0,300)'))
