exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
for l in ('Individual Tracking', 'Audit Archive'):
    print(l, 'indeterminate', prop(l).evaluate('e => e.indeterminate')); prop(l).click(); time.sleep(.3); print([p for p in props2().split(NL) if l in p]); prop(l).click(); time.sleep(.3); print([p for p in props2().split(NL) if l in p])
save(); print(props2()); print(editor_text()[:500]); print(status()); shot('16c-stock-config-saved')
print(aux()[-600:]); print(markers('.part.auxiliarybar')[-700:])
