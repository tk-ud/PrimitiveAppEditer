exec(open('lib.py', encoding='utf-8').read())
print(markers('.editor-group-container.active'))
print(markers('.part.auxiliarybar'))
# add 2 values
add = page.locator('.editor-group-container.active [data-pae-marker]').all()
for a in add:
    print(a.get_attribute('data-pae-marker'), a.get_attribute('aria-label'), a.get_attribute('title'))
