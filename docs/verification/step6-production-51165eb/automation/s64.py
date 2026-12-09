exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
page.locator('.tab', has_text='Build / Export Configuration').first.click(); time.sleep(2)
t = editor_text(); print(t[t.find('Functions'):t.find('Output Path')]); print(t[t.find('Validation'):])
shot('39-build-valid')
