sels = page.locator('.editor-group-container.active select')
for i in range(sels.count()):
    s = sels.nth(i); print(i, s.get_attribute('data-pae-marker'), s.evaluate('e => [...e.options].map(o => o.value + "=" + o.text).join(", ")'))
tpl = page.locator('.editor-group-container.active select[data-pae-marker="build.export.template"]').first
tpl.select_option(index=1); time.sleep(3)
t = editor_text()
print('--- validation ---')
print(t[t.find('Validation'):][:2500])
shot('p02-probe-package-json-validation')
