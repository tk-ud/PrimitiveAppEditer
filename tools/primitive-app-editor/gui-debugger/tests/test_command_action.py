"""GUI Map action command (GUI Debug Tool.md §9 Action command の候補選択 / Command Palette 確認,
tooling.gui-debugger-command-exact / tooling.gui-debugger-command-focus).

command opens the Command Palette, enters value and runs the one entry whose whitespace-normalized label equals value,
never the first / focused entry by position. 0 matches (timeout) or 2+ matches are the step's operation_error with the
palette closed and nothing run. The stand-in page imitates the Code OSS Quick Input DOM; it is NOT the real Workbench.
"""

import os
import signal
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

import yaml

from gui_debugger import gui_map
from gui_debugger.artifacts import RunArtifacts
from gui_debugger.runner import CheckpointRun
from tests.helpers import minimal_roadmap
from tests.test_runner import FakeDriver

try:
	from playwright.sync_api import sync_playwright  # noqa: F401
	HAVE_PLAYWRIGHT = True
except ImportError:
	HAVE_PLAYWRIGHT = False

CHROMIUM = os.environ.get("GUI_DEBUG_TEST_CHROMIUM") or next(iter(sorted(Path("/opt/pw-browsers").glob("chromium-*/chrome-linux/chrome"))), None)


def command_map(value: str, timeout_ms: int | None = None, expect: list | None = None) -> dict:
	step = {"id": "s01", "action": "command", "value": value}
	if timeout_ms is not None:
		step["timeout_ms"] = timeout_ms
	if expect:
		step["expect"] = expect
	return {"gui_map": {
		"version": 1,
		"checkpoint": {"id": "cp.stand.command", "title": "command", "bundles": ["b.one"], "condition": {"require": [{"bundle": "b.one"}]}, "regression": True},
		"preconditions": {"window": "workbench.html", "markers": ["ran"]},
		"markers": {"ran": {"kind": "marker", "value": "stand.ran"}},
		"steps": [step],
		"report": {"destination": "roadmap.diagnostics", "summary": "s", "category": "c", "suspected_bundles": ["b.one"]},
	}}


class CommandRunner(unittest.TestCase):
	"""The runner gives the driver the step timeout, within which command waits for its entry."""

	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)

	def run_map(self, data, driver):
		p = Path(self.tmp.name, "cp.stand.command.yaml")
		p.write_text(yaml.safe_dump(data))
		m = gui_map.load_map(p, {"b.one"})
		run = CheckpointRun(m, driver, RunArtifacts(Path(self.tmp.name, "runs")), {"b.one": "implemented"}, default_timeout_ms=700, poll_interval_s=0.01)
		return run, run.run()

	def test_step_timeout_reaches_the_driver(self):
		timeouts = []

		class Recording(FakeDriver):
			def perform(self, action, chain, item, value, timeout_ms=5000):
				timeouts.append((action, value, timeout_ms))
				super().perform(action, chain, item, value, timeout_ms)

		world = {"workbench.parts.statusbar": [{}], "stand.ran": [{}]}
		for data, want in ((command_map("View: Close Editor", 2500), 2500), (command_map("View: Close Editor"), 700)):
			with self.subTest(want=want):
				timeouts.clear()
				_, result = self.run_map(data, Recording(world))
				self.assertEqual(result.result, "passed")
				self.assertEqual(timeouts, [("command", "View: Close Editor", want)])

	def test_driver_error_is_operation_error(self):
		d = FakeDriver({"workbench.parts.statusbar": [{}], "stand.ran": [{}]})
		d.perform_error = "command 'X': 0 Command Palette entries have this label within 700ms (exactly 1 required; nothing was run)"
		run, result = self.run_map(command_map("X"), d)
		self.assertEqual(result.result, "failed")
		self.assertEqual(run.records[0]["kind"], "operation_error")


# Stand-in Command Palette: F1 opens the widget with '>' in its input; the list is filtered (every query word in the
# label) and re-rendered asynchronously after each input, like Code OSS. Recently used entries come first, the others
# by label, so for 'View: Close Editor' the focused (first) entry is 'View: Close All Editor Groups'. Enter runs the
# focused entry, a click runs the clicked entry, Escape closes. The run label is written to [data-pae-marker=stand.ran].
# window.standInOnFirstHover (set by a test) changes the list once, after the label match and before the click.
# Focus hooks (Command Palette 確認): window.standInNoPalette makes F1 do nothing; window.standInEditorOnF1 opens the
# Editor (textarea.stand-editor) and gives it the focus right after F1 (on its keyup), as an Editor opening asynchronously
# did in the GUI re-verification on b3aee53; window.standInEditorOnInput does the same after the value reached the input.
PAGE = """<!doctype html><html><head><title>stand-in</title><style>.quick-input-widget{display:none}</style></head><body>
<div id="workbench.parts.statusbar"></div>
<div data-pae-marker="stand.ran" data-runs="0"></div>
<div class="quick-input-widget"><div class="quick-input-box"><input></div><div class="quick-input-list"></div></div>
<textarea class="stand-editor" style="display:none"></textarea>
<script>
 const COMMANDS = [
   { label: 'View: Close All Editor Groups', keys: 'Ctrl+K Ctrl+Shift+W', recent: true },
   { label: 'View: Close Editor', keys: 'Ctrl+F4' },
   { label: 'View: Close All Editors' },
   { label: 'View: Close All Editors in Group' },
   { label: 'Dup: Same Label' },
   { label: 'Dup: Same Label' },
 ];
 const w = document.querySelector('.quick-input-widget'), input = w.querySelector('input'), list = w.querySelector('.quick-input-list');
 const ran = document.querySelector('[data-pae-marker="stand.ran"]');
 let shown = [];
 const run = (c) => { ran.textContent = c.label; ran.setAttribute('data-runs', String(Number(ran.getAttribute('data-runs')) + 1)); close(); };
 const close = () => { w.style.display = 'none'; list.textContent = ''; shown = []; };
 const render = () => {
   const words = input.value.replace(/^>/, '').toLowerCase().split(/\\s+/).filter(Boolean);
   shown = COMMANDS.filter(c => words.every(x => c.label.toLowerCase().includes(x)))
     .sort((a, b) => (b.recent ? 1 : 0) - (a.recent ? 1 : 0) || a.label.localeCompare(b.label));
   list.textContent = '';
   shown.forEach((c, i) => {
     const row = document.createElement('div');
     row.className = 'monaco-list-row' + (i === 0 ? ' focused' : '');
     row.innerHTML = '<div class="quick-input-list-entry"><label class="quick-input-list-label"><div class="quick-input-list-rows">'
       + '<div class="quick-input-list-row"><div class="monaco-icon-label"><div class="monaco-icon-label-container">'
       + '<span class="monaco-icon-name-container"><a class="label-name"></a></span>'
       + '<span class="monaco-icon-description-container"><span class="label-description"></span></span></div></div>'
       + '<div class="quick-input-list-entry-keybinding"></div></div>'
       + '<div class="quick-input-list-row"><div class="quick-input-list-label-meta"><div class="monaco-icon-label"><div class="monaco-icon-label-container">'
       + '<span class="monaco-icon-name-container"><a class="label-name"></a></span></div></div></div></div></div></label>'
       + '<div class="quick-input-list-separator"></div></div>';
     row.querySelector('.quick-input-list-row .label-name').textContent = c.label;
     row.querySelector('.label-description').textContent = c.recent ? 'recently used' : '';
     row.querySelector('.quick-input-list-entry-keybinding').textContent = c.keys || '';
     row.querySelector('.quick-input-list-separator').textContent = i === 0 ? (c.recent ? 'recently used' : 'other commands') : '';
     row.addEventListener('click', () => run(c));
     list.appendChild(row);
   });
 };
 input.addEventListener('input', () => setTimeout(render, 150));
 // Test hook: the first pointer move over the list (Playwright moves the pointer before pressing) mutates COMMANDS and
 // re-renders the list, i.e. the list changes after the Driver matched the label and before the click lands.
 window.standInCommands = COMMANDS;
 window.standInOnFirstHover = null;
 list.addEventListener('mousemove', () => { const f = window.standInOnFirstHover; if (f) { window.standInOnFirstHover = null; f(COMMANDS); render(); } });
 const editor = document.querySelector('.stand-editor');
 const openEditor = () => { editor.style.display = 'block'; editor.focus(); };
 window.standInNoPalette = false; window.standInEditorOnF1 = false; window.standInEditorOnInput = false;
 input.addEventListener('input', () => { if (window.standInEditorOnInput) { window.standInEditorOnInput = false; openEditor(); } });
 document.addEventListener('keyup', e => { if (e.key === 'F1' && window.standInEditorOnF1) { window.standInEditorOnF1 = false; openEditor(); } });
 document.addEventListener('keydown', e => {
   if (e.key === 'F1') { e.preventDefault(); if (window.standInNoPalette) { return; } w.style.display = 'block'; input.value = '>'; input.focus(); render(); }
   else if (e.key === 'Escape') { close(); }
   else if (e.key === 'Enter' && w.style.display === 'block' && shown.length) { e.preventDefault(); run(shown[0]); }
 });
</script></body></html>"""


def free_port():
	with socket.socket() as s:
		s.bind(("127.0.0.1", 0))
		return s.getsockname()[1]


@unittest.skipUnless(HAVE_PLAYWRIGHT and CHROMIUM, "Python Playwright and a Chromium binary are required")
class StandInCommand(unittest.TestCase):
	WINDOW = "workbench.html"

	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
		self.addCleanup(self.tmp.cleanup)
		tmp = Path(self.tmp.name)
		page = tmp / "workbench" / self.WINDOW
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
		(tmp / "roadmap.yaml").write_text(minimal_roadmap({"b.one": "implemented"}), encoding="utf-8")
		self.maps = tmp / "maps"
		self.maps.mkdir()

	def stop_browser(self):
		try:
			if hasattr(os, "killpg"):
				os.killpg(self.proc.pid, signal.SIGKILL)
			else:
				self.proc.kill()
		except ProcessLookupError:
			pass
		self.proc.wait()
		time.sleep(0.3)

	def run_map(self, data, on_first_hover: str | None = None, setup_js: str | None = None):
		from gui_debugger.driver import PlaywrightDriver
		from gui_debugger.session import Config, Session
		(self.maps / "cp.stand.command.yaml").write_text(yaml.safe_dump(data))
		cfg = Config(str(Path(self.tmp.name, "roadmap.yaml")), str(self.maps), "127.0.0.1", self.port, str(Path(self.tmp.name, "runs")))
		driver = PlaywrightDriver("127.0.0.1", self.port)
		driver.connect(self.WINDOW)
		self.addCleanup(driver.disconnect)
		if on_first_hover:
			driver.page.evaluate(f"() => {{ window.standInOnFirstHover = {on_first_hover}; }}")
		if setup_js:
			driver.page.evaluate(f"() => {{ {setup_js} }}")
		s = Session(cfg, driver)
		s.reload()
		run = s.prepare("cp.stand.command")
		result = run.run()
		page = driver.page.evaluate("""() => ({ ran: document.querySelector('[data-pae-marker="stand.ran"]').textContent,
			runs: document.querySelector('[data-pae-marker="stand.ran"]').getAttribute('data-runs'),
			palette: getComputedStyle(document.querySelector('.quick-input-widget')).display })""")
		self.driver = driver
		self.editor_text = driver.page.evaluate("() => document.querySelector('.stand-editor').value")
		return run, result, page

	def test_exact_entry_runs_when_a_recently_used_label_sorted_entry_precedes_it(self):
		# The list is re-rendered 150 ms after the input: the entry is looked up after the update, not in the first list.
		run, result, page = self.run_map(command_map("View: Close Editor", expect=[
			{"assert": "text_equals", "target": "ran", "value": "View: Close Editor"}]))
		self.assertEqual(result.result, "passed", [(x.id, x.error, x.actual) for x in result.steps])
		self.assertEqual(page, {"ran": "View: Close Editor", "runs": "1", "palette": "none"})

	def test_whitespace_is_normalized_in_the_label_match(self):
		_, result, page = self.run_map(command_map("View:  Close  All  Editors"))
		self.assertEqual(result.result, "passed", [(x.id, x.error, x.actual) for x in result.steps])
		self.assertEqual(page["ran"], "View: Close All Editors")

	def test_no_matching_label_is_operation_error_and_nothing_runs(self):
		# 'View: Close' matches the words of four entries but the label of none: Enter would have run the first one.
		run, result, page = self.run_map(command_map("View: Close", timeout_ms=1000))
		self.assertEqual(result.result, "failed")
		self.assertEqual((run.records[0]["kind"], page), ("operation_error", {"ran": "", "runs": "0", "palette": "none"}))
		self.assertIn("0 Command Palette entries", result.steps[0].error)

	def test_list_reordered_after_the_match_still_runs_the_entry_with_the_label(self):
		# After the match 'View: Close Editor' is 4th; the re-render moves it to 2nd and 'View: Close All Editors in Group'
		# to 4th. The click target is the entry with the label, never the matched position (§8 Prohibited).
		run, result, page = self.run_map(command_map("View: Close Editor", expect=[
			{"assert": "text_equals", "target": "ran", "value": "View: Close Editor"}]),
			on_first_hover="cs => { cs.find(c => c.label === 'View: Close Editor').recent = true; }")
		self.assertEqual(result.result, "passed", [(x.id, x.error, x.actual) for x in result.steps])
		self.assertEqual(page, {"ran": "View: Close Editor", "runs": "1", "palette": "none"})

	def test_duplicate_label_appearing_after_the_match_is_operation_error_and_nothing_runs(self):
		run, result, page = self.run_map(command_map("View: Close Editor", timeout_ms=1500),
			on_first_hover="cs => { cs.unshift({ label: 'View: Close Editor' }); }")
		self.assertEqual(result.result, "failed")
		self.assertEqual((run.records[0]["kind"], page), ("operation_error", {"ran": "", "runs": "0", "palette": "none"}))
		self.assertIn("2 Command Palette entries", result.steps[0].error)

	def test_duplicate_labels_are_operation_error_and_nothing_runs(self):
		run, result, page = self.run_map(command_map("Dup: Same Label", timeout_ms=1000))
		self.assertEqual(result.result, "failed")
		self.assertEqual((run.records[0]["kind"], page), ("operation_error", {"ran": "", "runs": "0", "palette": "none"}))
		self.assertIn("2 Command Palette entries", result.steps[0].error)

	# ---- Command Palette 確認 (tooling.gui-debugger-command-focus) ----
	def test_editor_taking_the_focus_right_after_f1_receives_no_character(self):
		# The palette opens, then an Editor opens and takes the focus: the value is never sent to the Editor.
		run, result, page = self.run_map(command_map("View: Close Editor", timeout_ms=1000), setup_js="window.standInEditorOnF1 = true;")
		self.assertEqual(result.result, "failed")
		self.assertEqual((run.records[0]["kind"], page), ("operation_error", {"ran": "", "runs": "0", "palette": "none"}))
		self.assertEqual(self.editor_text, "")
		self.assertIn("did not hold the focus", result.steps[0].error)
		self.assertIn("textarea", result.steps[0].error)

	def test_palette_that_never_opens_is_operation_error_and_nothing_is_typed(self):
		# The Editor holds the focus before F1 and F1 opens nothing: nothing is typed into the Editor.
		run, result, page = self.run_map(command_map("View: Close Editor", timeout_ms=1000),
			setup_js="window.standInNoPalette = true; const e = document.querySelector('.stand-editor'); e.style.display = 'block'; e.focus();")
		self.assertEqual(result.result, "failed")
		self.assertEqual((run.records[0]["kind"], page), ("operation_error", {"ran": "", "runs": "0", "palette": "none"}))
		self.assertEqual(self.editor_text, "")
		self.assertIn("did not open", result.steps[0].error)

	def test_focus_lost_after_the_entry_runs_nothing(self):
		# The value reached the Quick Input, then an Editor took the focus before the list update: no entry is run.
		run, result, page = self.run_map(command_map("View: Close Editor", timeout_ms=1500), setup_js="window.standInEditorOnInput = true;")
		self.assertEqual(result.result, "failed")
		self.assertEqual((run.records[0]["kind"], page), ("operation_error", {"ran": "", "runs": "0", "palette": "none"}))
		self.assertEqual(self.editor_text, "")
		self.assertIn("lost the focus", result.steps[0].error)

	def test_value_is_entered_into_the_quick_input_once_with_the_command_prefix(self):
		# Normal path: one input event, value with the '>' prefix, then the exact entry runs (unchanged selection).
		run, result, page = self.run_map(command_map("View: Close Editor"), setup_js="""
			const i = document.querySelector('.quick-input-box input'); window.standInInputs = [];
			i.addEventListener('input', () => window.standInInputs.push(i.value));""")
		self.assertEqual(result.result, "passed", [(x.id, x.error, x.actual) for x in result.steps])
		self.assertEqual(page, {"ran": "View: Close Editor", "runs": "1", "palette": "none"})
		self.assertEqual(self.driver.page.evaluate("() => window.standInInputs"), [">View: Close Editor"])
		self.assertEqual(self.editor_text, "")


if __name__ == "__main__":
	unittest.main()
