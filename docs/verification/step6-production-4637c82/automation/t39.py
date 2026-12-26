exec(open('lib.py', encoding='utf-8').read())
view('Build'); page.locator('.part.sidebar').get_by_text('Build / Export Configuration', exact=True).last.click(); time.sleep(1.5); x = editor_text(); i = x.rfind('Validation'); print(x[i:i+200], status()); page.locator('.editor-group-container.active').get_by_text('Validation', exact=True).first.scroll_into_view_if_needed(); shot('25-build-valid')
