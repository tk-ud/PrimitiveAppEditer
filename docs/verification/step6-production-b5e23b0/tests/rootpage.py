"""The generated Runtime page (/) of the deployed Application, signed out and signed in; what it requests and shows."""
from h import *
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
	b = pw.chromium.launch(executable_path='C:/Users/<user>/AppData/Local/ms-playwright/chromium-1228/chrome-win64/chrome.exe'); p = b.new_page(); req = []
	p.on('response', lambda r: req.append((r.request.method, r.url.split('/', 3)[3], r.status)) if '/api/' in r.url else None)
	def look(n): p.goto(ORIGIN + '/'); p.wait_for_timeout(3000); print(n, p.url, '|', p.inner_text('body')[:500].replace('\n', ' / ')); print('  ', req[-6:]); req.clear(); p.screenshot(path=f'{ROOT}/evidence/screenshots/app-r2/root-{n}.png')
	look('signed-out'); p.goto(ORIGIN + '/auth'); p.wait_for_timeout(1500); f = p.locator('input'); f.nth(0).fill('admin'); f.nth(1).fill(secret('admin-password')); p.keyboard.press('Enter'); p.wait_for_timeout(2500); print('after sign in', p.url); req.clear(); look('signed-in'); b.close()
