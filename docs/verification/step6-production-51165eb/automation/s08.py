exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
view('Registry'); new_def('Table')
print(props())
print(markers('.editor-group-container.active'))
for a in page.locator('.editor-group-container.active [data-pae-marker]').all():
    print(a.get_attribute('data-pae-marker'), '|', a.get_attribute('aria-label'))
c = prop('Schema'); print(c.evaluate('e => e.tagName + " " + [...(e.options||[])].map(o=>o.text).join(",")'))
shot('08-table-new')
