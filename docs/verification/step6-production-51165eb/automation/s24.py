exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
print(page.evaluate("() => [...document.querySelectorAll('.part.panel .composite-bar .action-label, .part.panel .action-item a')].map(e=>e.getAttribute('aria-label')||e.innerText).join(' | ')"))
