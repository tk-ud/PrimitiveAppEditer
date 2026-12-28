# After a rejected removal, a saved edit of the same Enum clears the message (Project copy only)
exec(open('enumrej.py', encoding='utf-8').read().split("print('before'")[0])
print('before', st()); page.locator('.editor-group-container.active [aria-label="Remove Active"]').first.click(); time.sleep(2); print('rejected', st())
page.locator('.editor-group-container.active [data-pae-marker="editor.registry.add-enum-value"]').first.click(); time.sleep(2); print('after saved add', st()); shot('66b-enum-message-cleared')
