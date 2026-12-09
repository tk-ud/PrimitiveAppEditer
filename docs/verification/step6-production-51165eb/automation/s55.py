exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
view('App Debug'); time.sleep(1)
print(page.evaluate("() => document.querySelector('.part.sidebar').innerText"))
print(buttons())
