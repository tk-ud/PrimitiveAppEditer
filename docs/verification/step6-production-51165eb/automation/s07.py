exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
ENUMS = [
 ('user_status', 'User status', [], []),
 ('employee_status', 'Employee status', ['items - employees'], []),
 ('action', 'Action', ['action group'], [('sign_in','Sign in'),('sign_up','Sign up'),('insert','Insert'),('update','Update'),('delete','Delete')]),
 ('mutation_status', 'Mutation status', ['mutation status group'], []),
 ('auth_status', 'Auth status', ['auth status group'], []),
 ('items_status', 'Items status', ['items status group'], []),
 ('decision', 'Decision', [], [('pending','Pending'),('approve','Approve'),('reject','Reject')]),
 ('trade_status', 'Trade status', [], [('await stock','Await stock'),('buyed','Buyed'),('reserved','Reserved'),('sold','Sold'),('used','Used'),('lost','Lost')]),
]
for n, l, t, v in ENUMS:
    view('Registry'); new_def('Enum')
    print(n, '->', configure_enum(n, l, t, v).replace(NL, '; '))
    m = inline_messages()
    if m: print('  msg:', m)
print(tree())
shot('07-enums-created')
