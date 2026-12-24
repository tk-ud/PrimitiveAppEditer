exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
print(page.title(), status())
view('Registry'); select_node('Users'); select_node('Employees'); time.sleep(.8);
add_column('text'); print(configure_column('department', 'Department')); print(props()); shot('32-column-added')
view('Build'); page.locator('.part.sidebar').get_by_text('Build / Export Configuration', exact=True).last.click(); time.sleep(1.5)
x = page.locator('.editor-group-container.active .editor-container').inner_text(); i = x.index('Schema Migration Plan'); print(x[i:i+900]); shot('33-migration-plan')
