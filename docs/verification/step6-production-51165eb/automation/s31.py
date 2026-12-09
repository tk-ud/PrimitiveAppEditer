exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
editor_click('editor.grid.add-row')
print(props2())
for l in ['Role','Current status','Created at']:
    c = prop(l); print(l, c.evaluate('e => e.tagName + ":" + e.type + " " + [...(e.options||[])].map(o=>o.text).join(",")'))
print(markers('.part.auxiliarybar'))
shot('20-rawdata-users-addrow')
