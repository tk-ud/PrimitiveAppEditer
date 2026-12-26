"""CDP driver for the Primitive App Editor window (GUI operation only).

Usage: python pae.py <script.py>  -- runs the script with `page` bound to the workbench page.
The script only clicks / types / reads the GUI; it never touches project.sqlite or files.
"""
import sys, time, os, json
from playwright.sync_api import sync_playwright

EVIDENCE = r"E:\User\AppEditer\pae-step6-r5\evidence\screenshots"
os.makedirs(EVIDENCE, exist_ok=True)


def workbench(browser):
	for ctx in browser.contexts:
		for p in ctx.pages:
			if 'workbench' in p.url and 'webview' not in p.url:
				return p
	raise RuntimeError('workbench page not found: ' + str([p.url for c in browser.contexts for p in c.pages]))


def main():
	with sync_playwright() as pw:
		browser = pw.chromium.connect_over_cdp('http://127.0.0.1:9333')
		page = workbench(browser)
		page.set_default_timeout(6000)

		def shot(name):
			path = os.path.join(EVIDENCE, name + '.png')
			page.screenshot(path=path)
			print('screenshot:', path)

		def status():
			return page.evaluate("() => [...document.querySelectorAll('.statusbar-item')].map(e => e.innerText.trim()).filter(Boolean).join(' | ')")

		def text(selector='body'):
			return page.inner_text(selector)

		def tree(scope='.sidebar'):
			return page.evaluate(r"""(scope) => [...document.querySelectorAll(scope + ' .monaco-list-row')].map(e => (e.getAttribute('aria-label') || e.innerText).replace(/\n/g, ' / ')).join('\n')""", scope)

		def buttons(scope='.sidebar'):
			return page.evaluate(r"""(scope) => [...document.querySelectorAll(scope + ' a.action-label, ' + scope + ' button, ' + scope + ' .monaco-button')].map(e => e.getAttribute('aria-label') || e.title || e.innerText).filter(Boolean).join(' | ')""", scope)

		def markers(scope='body'):
			return page.evaluate(r"""(scope) => [...document.querySelectorAll(scope + ' [data-pae-marker]')].map(e => e.getAttribute('data-pae-marker') + (e.getAttribute('data-pae-state') ? '=' + e.getAttribute('data-pae-state') : '')).join(' ')""", scope)

		def view(name):
			title = page.evaluate("() => { const s = document.querySelector('.part.sidebar'); if (!s || s.offsetWidth === 0) return ''; const t = s.querySelector('.composite.title h2, .title-label h2'); return t ? t.innerText.trim() : ''; }")
			if title.lower() == name.split(' (')[0].lower():
				return
			page.click(f'.activitybar .action-label[aria-label="{name}"]')
			time.sleep(1.2)

		def row(label, scope='.sidebar'):
			return page.locator(f'{scope} .monaco-list-row', has_text=label).first

		def inspector():
			return page.evaluate(r"""() => { const e = document.querySelector('[data-pae-marker="view.inspector"], .pane-body [data-pae-marker^="inspector"]'); return e ? e.innerText : '(no inspector)'; }""")

		def editor_text():
			return page.evaluate(r"""() => { const e = document.querySelector('.editor-group-container.active .editor-container'); return e ? e.innerText : ''; }""")

		def notifications():
			return page.evaluate(r"""() => [...document.querySelectorAll('.notification-toast, .notifications-list-container .monaco-list-row')].map(e => e.innerText.replace(/\n/g, ' ')).join('\n')""")

		env = {"os": os, 'page': page, 'shot': shot, 'status': status, 'text': text, 'time': time, 'json': json, 'tree': tree, 'buttons': buttons,
			'markers': markers, 'view': view, 'row': row, 'inspector': inspector, 'editor_text': editor_text, 'notifications': notifications}
		code = open(sys.argv[1], encoding='utf-8').read()
		exec(compile(code, sys.argv[1], 'exec'), env)


if __name__ == '__main__':
	main()
