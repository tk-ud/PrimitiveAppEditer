exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
page.locator('.monaco-menu .action-label', has_text='App Editor').first.click(); time.sleep(1.5)
print(page.evaluate("() => document.querySelector('.part.panel').innerText.slice(0,4000)"))
shot('17b-app-editor-panel')
