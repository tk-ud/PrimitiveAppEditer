exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
page.locator('.tab', has_text='Build / Export Configuration').first.click(); time.sleep(1)
t = editor_text(); print(t[:t.find('Raw Data tables')]); print(t[t.find('Output Path'):t.find('Validation')])
for m in ['build.export.host','build.export.template']:
    print(m, page.locator(f'.editor-group-container.active [data-pae-marker="{m}"]').first.evaluate('e => e.value'))
