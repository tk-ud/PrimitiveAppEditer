NL = chr(10)


def new_def(kind):
	btn = page.locator(f'.part.sidebar button[aria-label="New {kind}"]').first
	grp = btn.locator('xpath=ancestor::li[1]')
	grp.hover(position={'x': 40, 'y': 8}); time.sleep(0.5)
	btn.click(); time.sleep(1.5)


def aux():
	return page.evaluate("() => { const a = document.querySelector('.part.auxiliarybar'); return a ? a.innerText : 'none'; }")


def prop(label, nth=0):
	rows = page.locator('.part.auxiliarybar [data-pae-marker="inspector.property"]')
	seen = 0
	for i in range(rows.count()):
		r = rows.nth(i)
		name = r.inner_text().split(NL)[0].strip()
		if name == label:
			if seen == nth:
				return r.locator('[data-pae-marker="inspector.property.control"]').first
			seen += 1
	raise RuntimeError('property not found: ' + label + ' in ' + aux()[:600])


def set_prop(label, value):
	c = prop(label)
	tag = c.evaluate('e => e.tagName + ":" + (e.type || "")')
	if tag.startswith('SELECT'):
		c.select_option(label=value)
	elif tag == 'INPUT:checkbox':
		if c.is_checked() != bool(value):
			c.click()
	else:
		c.fill(str(value))
	time.sleep(0.25)


def save(marker='inspector.action.save'):
	b = page.locator(f'.part.auxiliarybar [data-pae-marker="{marker}"]').first
	if b.is_disabled():
		raise RuntimeError('save disabled: ' + aux()[:900])
	b.click(); time.sleep(1.0)


def editor_click(marker, nth=0):
	page.locator(f'.editor-group-container.active [data-pae-marker="{marker}"]').nth(nth).click(); time.sleep(1.0)


def props():
	return page.evaluate(r"""() => [...document.querySelectorAll('.part.auxiliarybar [data-pae-marker="inspector.property"]')].map(r => r.innerText.split('\n')[0].trim() + ' = ' + ((r.querySelector('[data-pae-marker="inspector.property.control"]') || {}).value ?? '') + ' [' + r.getAttribute('data-pae-state') + ']').join('\n')""")


def quick_pick():
	return page.evaluate(r"""() => { const w = document.querySelector('.quick-input-widget'); if (!w || w.style.display === 'none') return null; return w.innerText; }""")


def pick(text):
	"""Selects a Quick Pick entry by its exact label."""
	time.sleep(0.6)
	inp = page.locator('.quick-input-widget input.input').first
	inp.fill(text); time.sleep(0.5)
	rows = page.locator('.quick-input-widget .monaco-list-row')
	for i in range(rows.count()):
		lab = rows.nth(i).get_attribute('aria-label') or rows.nth(i).inner_text()
		first = lab.split(',')[0].split(NL)[0].strip()
		if first == text or first.startswith(text + ' ('):
			rows.nth(i).click(); time.sleep(1.0)
			return
	raise RuntimeError('quick pick entry not found: ' + text + ' in ' + str(quick_pick()))


def select_node(label, group=None):
	"""Clicks a Side Bar tree node by its visible text (optionally inside a group)."""
	scope = page.locator('.part.sidebar')
	if group:
		scope = scope.locator('li.pae-group', has_text=group).first
	node = scope.locator('[role=treeitem]', has_text=label)
	for i in range(node.count()):
		n = node.nth(i)
		if n.inner_text().split(NL)[0].strip() == label:
			n.click(); time.sleep(1.2)
			return
	raise RuntimeError('node not found: ' + label)


def set_binding_input(name, value):
	defs = page.locator('.part.auxiliarybar .pae-binding-definition')
	for i in range(defs.count()):
		d = defs.nth(i)
		if d.inner_text().split(NL)[0].strip() == name:
			ctl = d.locator('select, input').first
			if ctl.evaluate('e => e.tagName') == 'SELECT':
				ctl.select_option(label=value)
			else:
				ctl.fill(value)
			time.sleep(0.3)
			return
	raise RuntimeError('binding input not found: ' + name)
