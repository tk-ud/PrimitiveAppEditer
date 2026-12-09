exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
print([a.get_attribute('data-pae-marker')+'|'+str(a.get_attribute('aria-label')) for a in page.locator('.part.auxiliarybar [data-pae-marker^="inspector.action"]').all()])
open_raw('Trade unique item'); open_raw('Stock config')
print(editor_text())
open_raw('Trade unique item')
editor_click('editor.grid.add-row')
for l in ['Status','Buying date']:
    c = prop(l); print(l, c.evaluate('e => e.tagName + ":" + e.type + " " + [...(e.options||[])].map(o=>o.text).join(",")'))
print(page.evaluate("() => (document.querySelector('.part.auxiliarybar [data-pae-marker=\"inspector.property.timezone\"]')||{}).innerText"))
