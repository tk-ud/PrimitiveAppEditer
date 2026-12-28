print(status()); shot('02-empty-project-open')
print(page.evaluate("() => [...document.querySelectorAll('.activitybar .action-label')].map(e => e.getAttribute('aria-label')).join(' | ')"))
view('Registry'); print(tree()); print(buttons()); shot('03-registry-empty')
