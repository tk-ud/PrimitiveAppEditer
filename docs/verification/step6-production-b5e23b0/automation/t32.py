exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
def bools(): return page.evaluate(r"""() => [...document.querySelectorAll('.part.auxiliarybar [data-pae-marker="inspector.property"]')].filter(r => r.querySelector('input[type=checkbox]')).map(r => { const c = r.querySelector('input[type=checkbox]'), u = r.querySelector('[data-pae-marker="inspector.property.bool.unset"]'), f = r.querySelector('[data-pae-marker="inspector.property.bool.set-false"]'); return r.innerText.split('\n')[0] + ' state=' + c.getAttribute('data-pae-state') + ' indeterminate=' + c.indeterminate + ' text=' + (u && u.innerText) + ' set-false=' + (f && (f.getAttribute('aria-label') || f.title)); })""")
sv = lambda: page.locator('.part.auxiliarybar [data-pae-marker="inspector.action.save"]').first.is_disabled()
def f(l): return page.locator('.part.auxiliarybar [data-pae-marker="inspector.property"]').filter(has=page.locator('input[type=checkbox]')).filter(has_text=l).locator('[data-pae-marker="inspector.property.bool.set-false"]').first
print('unset', bools(), 'save disabled', sv()); shot('16a-bool-unset')
f('Individual Tracking').click(); time.sleep(.4); print('1 click', bools(), 'save disabled', sv())
f('Audit Archive').click(); time.sleep(.4); print('1 click', bools(), 'save disabled', sv())
save(); print(props2()); print(editor_text()[:300]); shot('16c-stock-config-saved')
