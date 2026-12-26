exec(open('bind.py', encoding='utf-8').read())
exec(open('s36.py', encoding='utf-8').read().split("shot('25-build-valid')")[0].rsplit('\n',1)[0].replace("ed = page.locator", "view('Build'); page.locator('.part.sidebar').get_by_text('Build / Export Configuration', exact=True).last.click(); time.sleep(1.5); ed = page.locator", 1))
x = editor_text(); i = x.rfind('Validation'); print('BUILD VALIDATION', x[i:i+1500]); page.locator('.editor-group-container.active').get_by_text('Validation', exact=True).first.scroll_into_view_if_needed(); shot('20-build-validation-names')
