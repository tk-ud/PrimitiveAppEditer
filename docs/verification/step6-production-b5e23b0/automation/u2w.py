# U2 at the default, the narrowest and a wide Inspector: drags the Secondary Side Bar sash, then restores the width
U2 = open('u2.py', encoding='utf-8').read()
def w(): return page.evaluate("() => { const r = document.querySelector('.part.auxiliarybar').getBoundingClientRect(); return [r.left, r.width, r.top + r.height / 2]; }")
def drag(dx):
    x, _, y = w(); x -= 2; page.mouse.move(x, y); time.sleep(.5); page.mouse.down(); page.mouse.move(x + dx, y, steps=12); page.mouse.up(); time.sleep(.8)
def m(n):
    print(n, 'inspector width', round(w()[1]))
    page.locator('.part.auxiliarybar [data-pae-marker="inspector.binding.contexts"]').scroll_into_view_if_needed(); exec(U2); shot('19-u2-' + n)
d = w()[1]; m('default'); drag(60 if d > 230 else 20); m('narrow'); drag(w()[1] - 460); m('wide'); drag(w()[1] - d); print('restored', round(w()[1]))
