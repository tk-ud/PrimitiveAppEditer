# Enum value rejection on the produced Project: 'Active' of Items Status is used by the seed rows
exec(open('cfg.py', encoding='utf-8').read())
def st(): return page.evaluate(r"""() => { const e = document.querySelector('.editor-group-container.active'); const m = e.querySelector('[data-pae-marker="editor.registry.enum-values.message"]'), v = e.querySelector('[data-pae-marker="editor.registry.enum-values"]'); return {message: m && m.innerText, shown: !!m && m.offsetHeight > 0, state: m && m.getAttribute('data-pae-state'), invalid: v && v.getAttribute('aria-invalid'), values: [...e.querySelectorAll('[data-pae-marker="editor.registry.enum-value.label"]')].map(x => x.innerText), gap: m && v && Math.round(m.getBoundingClientRect().top - v.getBoundingClientRect().bottom)}; }""")
print(page.title()); view('Registry'); page.locator('.part.sidebar').get_by_text('Items Status', exact=True).last.click(); time.sleep(1.2)
print('before', st()); page.locator('.editor-group-container.active [aria-label="Remove Active"]').first.click(); time.sleep(2)
print('after remove', st()); print('notifications', repr(notifications())); shot('66-enum-value-rejected')
