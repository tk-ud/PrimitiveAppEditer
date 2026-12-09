exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
page.keyboard.press('Control+j'); time.sleep(1.5)
print(page.evaluate("() => { const p = document.querySelector('.part.panel'); return p ? p.innerText.slice(0,3000) : 'nopanel'; }"))
shot('17b-bottom-panel-after-invalid-join')
