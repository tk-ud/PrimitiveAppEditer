exec(open('lib.py', encoding='utf-8').read())
print(page.evaluate("() => [...document.querySelectorAll('.part.auxiliarybar [data-pae-marker=\"inspector.property.control\"]')].map(e=>e.title+' disabled='+e.disabled).join('\\n')")); print('save disabled:', page.locator('.part.auxiliarybar [data-pae-marker="inspector.action.save"]').first.is_disabled()); shot('16-raw-data-required-readonly')
view('Registry'); select_node('Employees'); time.sleep(1); print(page.locator('.monaco-dialog-box').count() and page.locator('.monaco-dialog-box').inner_text()); shot('dbg'); print(aux()[:300])
