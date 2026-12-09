exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
set_prop('Name', 'admin'); set_prop('Index', '1'); set_prop('Role', 'Admin')
page.keyboard.press('Tab'); time.sleep(0.3)
save()
print(props2()); print(inline_messages())
print(editor_text())
# workaround: make pass_hash writable
view('Registry'); select_node('Users', group='Table'); select_column('Password hash')
print(configure_column('pass_hash', 'Password hash', False, False, True, False))
