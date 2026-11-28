"""PlaywrightDriver workspace switch against a stand-in Workbench page (NOT the real Code OSS Workbench).

The stand-in exposes `globalThis.vscode.context.configuration()` like the sandbox preload (workspace / userDataDir from the
query string), a Command Palette / simple Open Folder dialog driven by the same keystrokes, and reloads itself (navigation)
for the chosen folder, then reaches `Project: Ready`.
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
from tests.test_workspace import write_fixture

PAGE = """<!doctype html><html><head><title>stand-in</title></head><body>
<div id="workbench.parts.statusbar"><div id="status.primitiveAppEditor.project">$(database) Project: Opening</div></div>
<input id="quick" style="display:none">
<script>
 const q = new URLSearchParams(location.search);
 const folder = q.get('folder');
 const cfg = { userDataDir: q.get('udd') || '/default/udd', workspace: folder ? { id: 'x', uri: { $mid: 1, scheme: 'file', path: folder } } : undefined };
 globalThis.vscode = { context: { configuration: () => cfg } };
 const quick = document.getElementById('quick');
 let mode = null;
 document.addEventListener('keydown', e => {
   if (e.key === 'F1') { e.preventDefault(); mode = 'palette'; quick.style.display = ''; quick.value = '>'; quick.focus(); return; }
   if (e.key !== 'Enter' || !mode) { return; }
   e.preventDefault();
   if (mode === 'palette') {
     if (quick.value === '>File: Open Folder...') { mode = 'dialog'; quick.value = (folder || '/home') + '/'; quick.focus(); }
     return;
   }
   const target = quick.value.replace(/[\\/\\\\]+$/, '');
   mode = null;
   setTimeout(() => { location.search = '?folder=' + encodeURIComponent(target) + '&udd=' + encodeURIComponent(cfg.userDataDir); }, 200);
 });
 if (folder) { setTimeout(() => { document.getElementById('status.primitiveAppEditor.project').textContent = '$(database) Project: Ready'; }, 400); }
</script></body></html>"""


@unittest.skipUnless(HAVE_PLAYWRIGHT and CHROMIUM, "Python Playwright and a Chromium binary are required")
class StandInWorkspaceSwitch(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
		self.addCleanup(self.tmp.cleanup)
		tmp = Path(self.tmp.name)
		self.page_path = tmp / "workbench" / "workbench.html"
		self.page_path.parent.mkdir()
		self.page_path.write_text(PAGE, encoding="utf-8")
		self.port = free_port()
		self.proc = subprocess.Popen([str(CHROMIUM), "--headless=new", "--no-sandbox", f"--remote-debugging-port={self.port}",
									  f"--user-data-dir={tmp / 'profile'}", self.page_path.as_uri()],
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
		self.fixtures = Path(self.tmp.name, "fixtures")
		self.empty = write_fixture(self.fixtures, "empty-project", "empty-project")
		self.seeded = write_fixture(self.fixtures, "seeded-project", "seeded-project")
		Path(self.tmp.name, "roadmap.yaml").write_text(minimal_roadmap({"b.one": "implemented"}), encoding="utf-8")
		for cp_id, fixture in (("cp.test.empty", "empty-project"), ("cp.test.seeded", "seeded-project")):
			m = fresh_map()
			m["gui_map"]["checkpoint"]["id"] = cp_id
			m["gui_map"]["checkpoint"]["writes"] = "working-directory"
			m["gui_map"]["preconditions"] = {"window": "workbench/workbench", "locale": "en", "workspace": f"fixture:{fixture}", "markers": ["bar"]}
			m["gui_map"]["steps"] = [{"id": "s01", "action": "wait", "expect": [{"assert": "text_contains", "target": "entry", "value": "Project: Ready"}]}]
			m["gui_map"]["markers"]["entry"] = {"kind": "status", "value": "status.primitiveAppEditor.project", "within": "bar"}
			(self.maps / f"{cp_id}.yaml").write_text(yaml.safe_dump(m))

	def stop_browser(self):
		try:
			os.killpg(self.proc.pid, signal.SIGKILL)
		except ProcessLookupError:
			pass
		self.proc.wait()
		time.sleep(0.3)

	def session_with_fixtures(self):
		from gui_debugger.driver import PlaywrightDriver
		cfg = Config(str(Path(self.tmp.name, "roadmap.yaml")), str(self.maps), "127.0.0.1", self.port, str(Path(self.tmp.name, "runs")),
					 None, str(self.fixtures), 20000)
		driver = PlaywrightDriver("127.0.0.1", self.port)
		driver.connect("workbench/workbench")
		self.addCleanup(driver.disconnect)
		return Session(cfg, driver)

	def test_context_read_is_none_before_a_folder_is_open(self):
		s = self.session_with_fixtures()
		self.assertEqual(s.driver.workbench_context(), {"folder": None, "user_data_dir": "/default/udd"})

	def test_regression_switches_fixture_per_checkpoint_over_reconnect(self):
		s = self.session_with_fixtures()
		results = s.regression()
		self.assertEqual([(r.checkpoint, r.result, r.message) for r in results],
						 [("cp.test.empty", "passed", ""), ("cp.test.seeded", "passed", "")])
		self.assertEqual(os.path.realpath(s.driver.workbench_context()["folder"]), os.path.realpath(self.seeded))
		events = [json.loads(line) for line in (s.artifacts.root / "run.jsonl").read_text(encoding="utf-8").splitlines()]
		opened = [e["folder"] for e in events if e["event"] == "workspace_opened"]
		self.assertEqual(opened, [str(self.empty), str(self.seeded)])

	def test_profile_mismatch_is_precondition_failed_without_switch(self):
		write_fixture(self.fixtures, "empty-project+clean", "empty-project", "clean")
		m = yaml.safe_load((self.maps / "cp.test.empty.yaml").read_text())
		m["gui_map"]["checkpoint"]["writes"] = "profile"
		m["gui_map"]["preconditions"]["profile"] = "clean"
		(self.maps / "cp.test.empty.yaml").write_text(yaml.safe_dump(m))
		s = self.session_with_fixtures()
		s.reload()
		result = s.prepare("cp.test.empty").run()
		self.assertEqual(result.result, "precondition_failed")
		self.assertIn("is not the 'clean' profile", result.message)
		self.assertIsNone(s.driver.workbench_context()["folder"])


if __name__ == "__main__":
	unittest.main()
