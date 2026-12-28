"""PlaywrightDriver Window Reload Step / Step Error against a stand-in Workbench page (NOT the real Code OSS Workbench).

The stand-in reloads itself (navigation to a new document) shortly after Enter, like Open Folder in a window that already has
a folder, and reaches `Project: Ready` only on the reloaded document. GUI Debug Tool.md §10 Window Reload Step / Step Error.
"""

import json
import os
import signal
import socket
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

import yaml

from gui_debugger.session import Config, Session
from tests.helpers import fresh_map, minimal_roadmap
from tests.test_playwright_driver import CHROMIUM, HAVE_PLAYWRIGHT, free_port

PAGE = """<!doctype html><html><head><title>stand-in</title></head><body>
<div id="workbench.parts.statusbar"><div id="status.primitiveAppEditor.project">$(database) Project: Opening</div></div>
<div data-pae-marker="plain">not a select</div>
<script>
 const reloaded = new URLSearchParams(location.search).get('reloaded') === '1';
 const status = document.getElementById('status.primitiveAppEditor.project');
 // the pre-reload document already shows Ready: a step must not take it for the reloaded document
 status.textContent = reloaded ? '$(database) Project: Opening' : '$(database) Project: Ready';
 if (reloaded) { setTimeout(() => { status.textContent = '$(database) Project: Ready'; }, 400); }
 document.addEventListener('keydown', e => {
   if (e.key !== 'Enter') { return; }
   e.preventDefault();
   status.textContent = '$(database) Project: Ready';
   setTimeout(() => { location.search = '?reloaded=1&n=' + Date.now(); }, 300);
 });
</script></body></html>"""


def write_map(maps: Path, cp_id: str, steps: list[dict]) -> None:
	m = fresh_map()
	m["gui_map"]["checkpoint"]["id"] = cp_id
	m["gui_map"]["preconditions"] = {"window": "workbench/workbench", "locale": "en", "markers": ["bar"]}
	m["gui_map"]["markers"]["entry"] = {"kind": "status", "value": "status.primitiveAppEditor.project", "within": "bar"}
	m["gui_map"]["markers"]["plain"] = {"kind": "marker", "value": "plain"}
	m["gui_map"]["steps"] = steps
	(maps / f"{cp_id}.yaml").write_text(yaml.safe_dump(m))


@unittest.skipUnless(HAVE_PLAYWRIGHT and CHROMIUM, "Python Playwright and a Chromium binary are required")
class StandInStepReload(unittest.TestCase):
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
		self.maps = tmp / "maps"
		self.maps.mkdir()
		(tmp / "roadmap.yaml").write_text(minimal_roadmap({"b.one": "implemented"}), encoding="utf-8")

	def stop_browser(self):
		try:
			os.killpg(self.proc.pid, signal.SIGKILL)
		except ProcessLookupError:
			pass
		self.proc.wait()
		time.sleep(0.3)

	def session(self, timeout_ms=15000):
		from gui_debugger.driver import PlaywrightDriver
		cfg = Config(str(Path(self.tmp.name, "roadmap.yaml")), str(self.maps), "127.0.0.1", self.port, str(Path(self.tmp.name, "runs")),
					 None, None, timeout_ms)
		driver = PlaywrightDriver("127.0.0.1", self.port)
		driver.connect("workbench/workbench")
		self.addCleanup(driver.disconnect)
		return Session(cfg, driver)

	def test_reload_step_reconnects_and_the_run_continues_after_a_driver_error(self):
		# a: Driver Error (not a <select>) -> operation_error, the Run goes on
		write_map(self.maps, "cp.test.a", [{"id": "s01", "action": "select", "target": "plain", "value": "x", "timeout_ms": 1000}])
		# b: in-Checkpoint reload; expect is evaluated on the reloaded document only
		write_map(self.maps, "cp.test.b", [
			{"id": "s01", "action": "press", "value": "Enter", "reloads": True,
			 "expect": [{"assert": "text_contains", "target": "entry", "value": "Project: Ready"}]},
			{"id": "s02", "action": "wait", "expect": [{"assert": "text_contains", "target": "entry", "value": "Project: Ready"}]},
		])
		s = self.session()
		before = s.driver.document_token()
		results = s.regression()
		self.assertEqual([(r.checkpoint, r.result) for r in results], [("cp.test.a", "failed"), ("cp.test.b", "passed")],
						 [(r.checkpoint, r.message, [(x.id, x.kind, x.error) for x in r.steps]) for r in results])
		self.assertEqual(results[0].steps[0].kind, "operation_error")
		self.assertTrue((s.artifacts.root / results[0].steps[0].screenshot).is_file())
		self.assertIn("reloaded=1", s.driver.page.url)
		self.assertNotEqual(s.driver.document_token(), before)
		written = yaml.safe_load((s.artifacts.root / "result.yaml").read_text(encoding="utf-8"))["checkpoints"]
		self.assertEqual([(c["checkpoint"], c["result"]) for c in written], [("cp.test.a", "failed"), ("cp.test.b", "passed")])
		events = [json.loads(line)["event"] for line in (s.artifacts.root / "run.jsonl").read_text(encoding="utf-8").splitlines()]
		self.assertIn("step_reloaded", events)

	def test_reload_step_without_navigation_is_operation_error(self):
		write_map(self.maps, "cp.test.a", [{"id": "s01", "action": "press", "value": "Escape", "reloads": True,
											"expect": [{"assert": "text_contains", "target": "entry", "value": "Project: Ready"}]}])
		s = self.session(timeout_ms=1500)
		before = s.driver.document_token()
		s.reload()
		result = s.prepare("cp.test.a").run()
		self.assertEqual((result.result, result.steps[0].kind, result.steps[0].actual), ("failed", "operation_error", "no navigation"))
		self.assertEqual(s.driver.document_token(), before)


if __name__ == "__main__":
	unittest.main()
