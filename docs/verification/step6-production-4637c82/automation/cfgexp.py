exec(open('lib.py', encoding='utf-8').read())
view('Build'); page.locator('.part.sidebar').get_by_text('Build / Export Configuration', exact=True).last.click(); time.sleep(1.5)
x = editor_text(); i = x.index('Schema Migration Plan'); print(x[i:i+260])
page.locator('.editor-group-container.active').get_by_text('Build / Export / Scaffold', exact=True).first.click(); time.sleep(6); print(status())
