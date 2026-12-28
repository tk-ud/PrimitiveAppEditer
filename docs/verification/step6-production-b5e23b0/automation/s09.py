exec(open('lib.py', encoding='utf-8').read())
editor_click('editor.debug.preview.step'); editor_click('editor.debug.preview.step'); print(status()); print(editor_text()[:600]); print(notifications()); shot('13-preview-step-no-data')
view('Build'); page.locator('.part.sidebar').get_by_text('Build / Export Configuration', exact=True).last.click(); time.sleep(2); print(page.evaluate("() => document.querySelector('.editor-group-container.active .editor-container').innerText")[:5000]); print(markers('.editor-group-container.active')[:1500]); shot('14-build-config')
