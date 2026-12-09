exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
page.locator('.part.panel .action-label[aria-label="Additional Views"]').first.click(); time.sleep(1)
print(page.evaluate("() => [...document.querySelectorAll('.context-view .action-label, .monaco-menu .action-label')].map(e=>e.innerText||e.getAttribute('aria-label')).join(' | ')"))
