exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
def forms(): return page.evaluate(r"""() => [...document.querySelectorAll('.part.auxiliarybar select, .part.auxiliarybar input')].filter(e => (e.getAttribute('data-pae-marker')||'') !== 'inspector.property.control').map(e => { const l = e.id && document.querySelector('.part.auxiliarybar label[for="' + e.id + '"]'); return (l ? l.innerText : '?') + ' <' + e.getAttribute('data-pae-marker') + '> = ' + e.value + (e.options ? ' options: ' + [...e.options].map(o => o.text).join(', ') : ''); }).join('\n')""")
def ctl(label): return page.locator('.part.auxiliarybar').get_by_label(label, exact=True).last
def add_binding(name):
    page.locator('.part.auxiliarybar [data-pae-marker="inspector.binding.add"]').first.click(); time.sleep(.5)
    page.locator('.part.auxiliarybar [data-pae-marker="inspector.binding.candidate"]').first.select_option(label=name); time.sleep(.6)
def row_click(text): page.locator('.editor-group-container.active').get_by_text(text, exact=True).first.click(); time.sleep(.8)
