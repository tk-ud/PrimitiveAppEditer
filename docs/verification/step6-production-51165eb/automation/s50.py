exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
c = page.locator('.part.auxiliarybar [data-pae-marker="inspector.binding.candidate"]').first
print(c.evaluate('e => e.tagName + " " + [...(e.options||[])].map(o=>o.value+"="+o.text).join(",")'))
c.select_option(label='Details set count total'); time.sleep(1)
print(aux())
print(page.evaluate(r"""() => [...document.querySelectorAll('.part.auxiliarybar .pae-binding-definition')].map(d => d.innerText.replace(/\n/g,' / ') + ' :: ' + [...d.querySelectorAll('select')].map(s => [...s.options].map(o=>o.text).join(',')).join(' ;; ')).join('\n')"""))
shot('28-binding-function-form')
