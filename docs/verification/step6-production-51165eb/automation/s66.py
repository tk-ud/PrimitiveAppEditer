exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
t = editor_text(); print(t[t.find('Raw Data tables'):t.find('Assets')])
print(t[t.find('Output Path'):t.find('Validation')])
shot('41-build-config-after-export')
