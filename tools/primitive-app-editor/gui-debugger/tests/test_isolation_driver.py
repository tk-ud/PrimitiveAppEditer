"""PlaywrightDriver dirty-editor isolation against a stand-in Workbench page (NOT the real Code OSS Workbench).

The stand-in imitates the Code OSS Editor tabs DOM (`.tabs-container > .tab[.dirty]` with an IconLabel whose aria-label is the
editor's long title) and the Command Palette Quick Input DOM. 'View: Revert and Close Editor' closes the active tab without saving;
'File: Save' would record a save. Checkpoint間の未保存Editorの分離 (GUI Debug Tool.md §17).
"""

import os
import signal
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

from gui_debugger.driver import REVERT_AND_CLOSE_COMMAND, editor_label_path
from gui_debugger.runner import DriverError
from tests.test_playwright_driver import CHROMIUM, HAVE_PLAYWRIGHT, free_port

PAGE = """<!doctype html><html><head><title>stand-in</title><style>.quick-input-widget{display:none}</style></head><body>
<div class="part editor"><div class="editor-group-container active"><div class="title"><div class="tabs-container"></div></div></div></div>
<div class="quick-input-widget"><div class="quick-input-box"><input></div><div class="quick-input-list"></div></div>
<script>
 const cfg = { userDataDir: '/default/udd', homeDir: '/home/tester', workspace: { id: 'x', uri: { $mid: 1, scheme: 'file', path: '/fx/cp.a/empty-project' } } };
 globalThis.vscode = { context: { configuration: () => cfg } };
 const tabs = document.querySelector('.tabs-container');
 window.standInSaved = [];
 window.standInRan = [];
 window.addTab = (label, dirty) => {
   const t = document.createElement('div');
   t.className = 'tab' + (dirty ? ' dirty' : '');
   t.innerHTML = '<div class="monaco-icon-label"><div class="monaco-icon-label-container"><span class="monaco-icon-name-container"></span></div></div>';
   t.querySelector('.monaco-icon-label').setAttribute('aria-label', label);
   t.querySelector('.monaco-icon-name-container').textContent = label.split('/').pop();
   t.addEventListener('click', () => { tabs.querySelectorAll('.tab').forEach(x => x.classList.remove('active')); t.classList.add('active'); });
   tabs.appendChild(t);
 };
 // Revert and Close is listed after File: Save and View: Close Editor, so running the first entry would be wrong.
 const COMMANDS = ['File: Save', 'View: Close Editor', 'View: Revert and Close Editor', 'File: Revert File'];
 const w = document.querySelector('.quick-input-widget'), quick = w.querySelector('input'), list = w.querySelector('.quick-input-list');
 const render = () => {
   list.textContent = '';
   const words = quick.value.replace(/^>/, '').toLowerCase().split(/\\s+/).filter(Boolean);
   COMMANDS.filter(c => words.some(x => c.toLowerCase().includes(x))).forEach(c => {
     const row = document.createElement('div');
     row.className = 'monaco-list-row';
     row.innerHTML = '<div class="quick-input-list-row"><div class="monaco-icon-label"><span class="monaco-icon-name-container"></span></div></div>';
     row.querySelector('.monaco-icon-name-container').textContent = c;
     row.addEventListener('click', () => {
       window.standInRan.push(c);
       w.style.display = 'none';
       const active = tabs.querySelector('.tab.active');
       if (!active) { return; }
       const label = active.querySelector('.monaco-icon-label').getAttribute('aria-label');
       if (c === 'File: Save') { window.standInSaved.push(label); active.classList.remove('dirty'); }
       if (c === 'View: Revert and Close Editor' || c === 'View: Close Editor') { active.remove(); }
     });
     list.appendChild(row);
   });
 };
 quick.addEventListener('input', () => setTimeout(render, 50));
 document.addEventListener('keydown', e => {
   if (e.key === 'F1') { e.preventDefault(); w.style.display = 'block'; quick.value = '>'; quick.focus(); render(); }
   if (e.key === 'Escape') { w.style.display = 'none'; list.textContent = ''; }
 });
</script></body></html>"""


class LabelPath(unittest.TestCase):
	def test_editor_label_path(self):
		self.assertEqual(editor_label_path("/fx/cp.a/empty-project/notes.txt", None), "/fx/cp.a/empty-project/notes.txt")
		self.assertEqual(editor_label_path("~/fx/notes.txt", "/home/tester"), os.path.join("/home/tester", "fx/notes.txt"))
		self.assertIsNone(editor_label_path("~/fx/notes.txt", None))  # home unknown: not resolvable, never guessed
		self.assertEqual(editor_label_path("/fx/a.txt \u2022 Contains 2 problems", None), "/fx/a.txt")
		self.assertIsNone(editor_label_path("Untitled-1", "/home/tester"))
		self.assertIsNone(editor_label_path("notes.txt", "/home/tester"))
		self.assertEqual(editor_label_path("C:\\fx\\a.txt", None), "C:\\fx\\a.txt")


@unittest.skipUnless(HAVE_PLAYWRIGHT and CHROMIUM, "Python Playwright and a Chromium binary are required")
class StandInDirtyEditors(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
		self.addCleanup(self.tmp.cleanup)
		tmp = Path(self.tmp.name)
		page = tmp / "workbench" / "workbench.html"
		page.parent.mkdir()
		page.write_text(PAGE, encoding="utf-8")
		self.port = free_port()
		self.proc = subprocess.Popen([str(CHROMIUM), "--headless=new", "--no-sandbox", f"--remote-debugging-port={self.port}",
									  f"--user-data-dir={tmp / 'profile'}", page.as_uri()],
									 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
		self.addCleanup(self.stop_browser)
		deadline = time.time() + 20
		while time.time() < deadline:
			try:
				socket.create_connection(("127.0.0.1", self.port), timeout=0.5).close()
				break
			except OSError:
				time.sleep(0.2)
		from gui_debugger.driver import PlaywrightDriver
		self.driver = PlaywrightDriver("127.0.0.1", self.port)
		self.driver.connect("workbench/workbench")
		self.addCleanup(self.driver.disconnect)

	def stop_browser(self):
		try:
			os.killpg(self.proc.pid, signal.SIGKILL)
		except ProcessLookupError:
			pass
		self.proc.wait()
		time.sleep(0.3)

	def tabs(self):
		return self.driver.page.evaluate("() => Array.from(document.querySelectorAll('.tab')).map(t => "
										 "[t.querySelector('.monaco-icon-label').getAttribute('aria-label'), t.classList.contains('dirty')])")

	def test_dirty_tabs_are_read_with_their_resource(self):
		p = self.driver.page
		p.evaluate("() => { addTab('/fx/cp.a/empty-project/clean.txt', false); addTab('~/fx/notes.txt', true); addTab('Untitled-1', true); }")
		self.assertEqual(self.driver.dirty_editors(), [{"label": "~/fx/notes.txt", "path": os.path.join("/home/tester", "fx/notes.txt")},
													   {"label": "Untitled-1", "path": None}])

	def test_revert_and_close_resolves_the_tab_by_resource_and_runs_the_exact_entry(self):
		p = self.driver.page
		p.evaluate("() => { addTab('/fx/cp.a/empty-project/a.txt', true); addTab('/fx/cp.a/empty-project/b.txt', true); }")
		# the first tab is active; the target is the second one (never chosen by position)
		p.evaluate("() => document.querySelector('.tab').classList.add('active')")
		self.driver.revert_and_close_editor("/fx/cp.a/empty-project/b.txt")
		self.assertEqual(p.evaluate("() => window.standInRan"), [REVERT_AND_CLOSE_COMMAND])
		self.assertEqual(p.evaluate("() => window.standInSaved"), [])
		self.assertEqual(self.tabs(), [["/fx/cp.a/empty-project/a.txt", True]])
		self.driver.revert_and_close_editor("/fx/cp.a/empty-project/a.txt")
		self.assertEqual(self.driver.dirty_editors(), [])
		self.assertEqual(p.evaluate("() => window.standInSaved"), [])

	def test_ambiguous_or_missing_tab_runs_nothing(self):
		p = self.driver.page
		p.evaluate("() => { addTab('/fx/cp.a/empty-project/a.txt', true); addTab('/fx/cp.a/empty-project/a.txt', true); }")
		with self.assertRaisesRegex(DriverError, "2 Editor tabs have the resource label"):
			self.driver.revert_and_close_editor("/fx/cp.a/empty-project/a.txt")
		with self.assertRaisesRegex(DriverError, "0 Editor tabs have the resource label"):
			self.driver.revert_and_close_editor("/fx/cp.a/empty-project/missing.txt")
		self.assertEqual(p.evaluate("() => window.standInRan"), [])
		self.assertEqual(len(self.tabs()), 2)


if __name__ == "__main__":
	unittest.main()
