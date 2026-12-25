exec(open('lib.py', encoding='utf-8').read())
page.locator('.part.auxiliarybar input[data-pae-item="frontend"]').first.click(); time.sleep(.5); save(); print(aux()[60:200])
view('Build'); page.locator('.part.sidebar').get_by_text('Build / Export Configuration', exact=True).last.click(); time.sleep(1.5); x = editor_text(); i = x.index('Schema Migration Plan'); print(x[i:i+500]); print(status()); print([s.evaluate('e => e.value') for s in page.locator('.editor-group-container.active select').all()])
page.locator('.editor-group-container.active').get_by_text('Validation', exact=True).first.scroll_into_view_if_needed(); shot('25-build-valid')
