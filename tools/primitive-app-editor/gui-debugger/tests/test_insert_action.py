"""GUI Map action insert (GUI Debug Tool.md §9 Action / §9 Validation, tooling.gui-debugger-insert-action).

insert clicks the step target and passes the whole value as one input event (no key events); type stays one key event per
character. The stand-in page is NOT the real Code OSS Workbench.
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
from tests.helpers import HERE, REAL_ROADMAP, fresh_map, minimal_roadmap
from tests.test_fixture_plan import switch_map
from tests.test_runner import FakeDriver
from tests.test_workspace import WorkbenchDriver, gate, write_fixture

try:
	from playwright.sync_api import sync_playwright  # noqa: F401
	HAVE_PLAYWRIGHT = True
except ImportError:
	HAVE_PLAYWRIGHT = False

CHROMIUM = os.environ.get("GUI_DEBUG_TEST_CHROMIUM") or next(iter(sorted(Path("/opt/pw-browsers").glob("chromium-*/chrome-linux/chrome"))), None)


def problems(data):
	return gui_map.validate_map(data, "cp.test.sample", {"b.one"})


def with_step(step: dict) -> dict:
	m = fresh_map()
	m["gui_map"]["steps"] = [{"id": "s01", **step}]
	return m


class InsertValidation(unittest.TestCase):
	def test_insert_is_a_valid_action(self):
		self.assertIn("insert", gui_map.ACTIONS)
		self.assertEqual(problems(with_step({"action": "insert", "target": "entry", "value": "{{ inputs.name }}"})), [])
		self.assertEqual(problems(with_step({"action": "insert", "target": "entry", "value": 12})), [])

	def test_insert_requires_target_and_value(self):
		self.assertIn("step s01: action 'insert' requires target", problems(with_step({"action": "insert", "value": "x"})))
		self.assertIn("step s01: action 'insert' requires value", problems(with_step({"action": "insert", "target": "entry"})))
		for bad in (None, True, ["x"], {"a": 1}):
			with self.subTest(value=bad):
				self.assertIn("step s01: action 'insert' requires value", problems(with_step({"action": "insert", "target": "entry", "value": bad})))

	def test_insert_value_references_are_checked_like_type(self):
		for action in ("type", "insert"):
			with self.subTest(action=action):
				found = problems(with_step({"action": action, "target": "entry", "value": "{{ inputs.missing }}"}))
				self.assertTrue(any("{{ inputs.missing }}" in p and "not defined in inputs" in p for p in found), found)
				found = problems(with_step({"action": action, "target": "entry", "value": "{{ fixtures.nope }}"}))
				self.assertTrue(any("{{ fixtures.nope }} is not a Fixture Generator fixture" in p for p in found), found)

	def test_every_action_kind_target_and_value_requirements(self):
		need_target = {"click", "double_click", "context_click", "hover", "focus", "type", "insert", "select"}
		need_value = {"type", "insert", "press", "select", "command"}
		self.assertEqual(set(gui_map.ACTIONS), need_target | need_value | {"wait", "screenshot"})
		for action in gui_map.ACTIONS:
			with self.subTest(action=action):
				expect = [{"assert": "visible", "target": "entry"}] if action == "wait" else []
				bare = problems(with_step({"action": action, "expect": expect} if expect else {"action": action}))
				self.assertEqual(f"step s01: action '{action}' requires target" in bare, action in need_target, bare)
				self.assertEqual(f"step s01: action '{action}' requires value" in bare, action in need_value, bare)
				full = {"action": action, "target": "entry", "value": "x"}
				if expect:
					full["expect"] = expect
				self.assertEqual(problems(with_step(full)), [])

	def test_unknown_or_missing_action_is_rejected(self):
		for step in ({"action": "insert_text", "target": "entry", "value": "x"}, {"target": "entry"}, {"action": "Insert", "target": "entry", "value": "x"}):
			with self.subTest(step=step):
				self.assertTrue(any("action must be one of" in p and "insert" in p for p in problems(with_step(step))))

	def test_invalid_insert_map_is_not_loadable(self):
		with tempfile.TemporaryDirectory() as tmp:
			p = Path(tmp, "cp.test.sample.yaml")
			p.write_text(yaml.safe_dump(with_step({"action": "insert", "value": "x"})))
			with self.assertRaises(gui_map.GuiMapError) as ctx:
				gui_map.load_map(p, {"b.one"})
			self.assertIn("step s01: action 'insert' requires target", ctx.exception.problems)

	def test_shipped_maps_keep_loading(self):
		from gui_debugger import roadmap_io
		known = set(roadmap_io.read_statuses(REAL_ROADMAP))
		maps = sorted((HERE / "maps").glob("*.yaml"))
		self.assertTrue(maps)
		for p in maps:
			with self.subTest(map=p.name):
				gui_map.load_map(p, known)


class InsertRunner(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)

	def load(self, data):
		p = Path(self.tmp.name, "cp.test.sample.yaml")
		p.write_text(yaml.safe_dump(data))
		return gui_map.load_map(p, {"b.one"})

	def test_inputs_are_resolved_like_type(self):
		m = fresh_map()
		m["gui_map"]["steps"] = [
			{"id": "s01", "action": "type", "target": "entry", "value": "{{ inputs.name }}/a"},
			{"id": "s02", "action": "insert", "target": "entry", "value": "{{ inputs.name }}/a"},
		]
		d = FakeDriver({"workbench.parts.statusbar": [{}], "status.x": [{}]})
		run = CheckpointRun(self.load(m), d, RunArtifacts(Path(self.tmp.name, "runs")), {"b.one": "implemented"},
							default_timeout_ms=100, poll_interval_s=0.01)
		self.assertEqual(run.run().result, "passed")
		self.assertEqual(d.actions, [("type", "status.x", "Enemy/a"), ("insert", "status.x", "Enemy/a")])

	def test_fixtures_are_resolved_like_type(self):
		m = switch_map()
		m["gui_map"]["steps"][0]["action"] = "insert"
		root = Path(self.tmp.name, "fixtures")
		write_fixture(root, "seeded-project", "seeded-project", checkpoint="cp.test.sample")
		other = write_fixture(root, "seeded-project-b", "seeded-project-b", checkpoint="cp.test.sample")
		art = RunArtifacts(Path(self.tmp.name, "runs"))
		d = WorkbenchDriver(folder="/x", world={"workbench.parts.statusbar": [{}], "status.x": [{}]})
		run = CheckpointRun(self.load(m), d, art, {"b.one": "implemented"}, default_timeout_ms=100, poll_interval_s=0.01,
							workspace=gate(root, log=art.log))
		run.run()
		self.assertEqual(d.actions, [("insert", "status.x", f"{other}/")])

	def test_driver_error_is_operation_error(self):
		m = with_step({"action": "insert", "target": "entry", "value": "x"})
		d = FakeDriver({"workbench.parts.statusbar": [{}], "status.x": [{}]})
		d.perform_error = "element is not editable"
		run = CheckpointRun(self.load(m), d, RunArtifacts(Path(self.tmp.name, "runs")), {"b.one": "implemented"},
							default_timeout_ms=100, poll_interval_s=0.01)
		self.assertEqual(run.run().result, "failed")
		self.assertEqual(run.records[0]["kind"], "operation_error")


# The input reports every keydown / input event and whether it was focused when the value arrived. It also lists each
# intermediate value like the Code OSS simple file dialog does when it updates its folder list per input change.
PAGE = """<!doctype html><html><head><title>stand-in</title></head><body>
<div id="workbench.parts.statusbar"></div>
<button data-pae-marker="other">other</button>
<input data-pae-marker="dialog.input" data-keys="0" data-inputs="0" data-focused-on-input="" data-seen="">
<script>
 const i = document.querySelector('input');
 const bump = (a) => i.setAttribute(a, String(Number(i.getAttribute(a)) + 1));
 i.addEventListener('keydown', () => bump('data-keys'));
 i.addEventListener('input', () => { bump('data-inputs'); i.setAttribute('data-focused-on-input', String(document.activeElement === i));
   i.setAttribute('data-seen', i.getAttribute('data-seen') + '|' + i.value); });
 document.querySelector('button').focus();
</script></body></html>"""


def free_port():
	with socket.socket() as s:
		s.bind(("127.0.0.1", 0))
		return s.getsockname()[1]


@unittest.skipUnless(HAVE_PLAYWRIGHT and CHROMIUM, "Python Playwright and a Chromium binary are required")
class StandInInsert(unittest.TestCase):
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
			os.killpg(self.proc.pid, signal.SIGKILL)
		except ProcessLookupError:
			pass
		self.proc.wait()
		time.sleep(0.3)

	def run_map(self, action: str, value: str):
		from gui_debugger.driver import PlaywrightDriver
		from gui_debugger.session import Config, Session
		m = {"gui_map": {
			"version": 1,
			"checkpoint": {"id": "cp.stand.input", "title": "input", "bundles": ["b.one"], "condition": {"require": [{"bundle": "b.one"}]}, "regression": True},
			"preconditions": {"window": self.WINDOW, "markers": ["field"]},
			"markers": {"field": {"kind": "marker", "value": "dialog.input"}},
			"inputs": {"base": "/tmp/fixtures/cp.x.y"},
			"steps": [
				{"id": "s01", "action": action, "target": "field", "value": value,
				 "expect": [{"assert": "focused", "target": "field"},
							{"assert": "text_equals", "target": "field", "source": "input_value", "value": value}]},
			],
			"report": {"destination": "roadmap.diagnostics", "summary": "s", "category": "c", "suspected_bundles": ["b.one"]},
		}}
		(self.maps / "cp.stand.input.yaml").write_text(yaml.safe_dump(m))
		cfg = Config(str(Path(self.tmp.name, "roadmap.yaml")), str(self.maps), "127.0.0.1", self.port, str(Path(self.tmp.name, "runs")))
		driver = PlaywrightDriver("127.0.0.1", self.port)
		driver.connect(self.WINDOW)
		self.addCleanup(driver.disconnect)
		s = Session(cfg, driver)
		s.reload()
		run = s.prepare("cp.stand.input")
		result = run.run()
		attrs = driver.observe([{"kind": "marker", "value": "dialog.input"}], None)
		return result, attrs

	def test_insert_is_one_input_event_without_key_events(self):
		result, obs = self.run_map("insert", "{{ inputs.base }}/seeded-project-b/")
		self.assertEqual(result.result, "passed", [(x.id, x.error, x.actual) for x in result.steps])
		want = "/tmp/fixtures/cp.x.y/seeded-project-b/"
		self.assertEqual(obs["input_value"], want)
		a = obs["attributes"]
		self.assertEqual((a["data-keys"], a["data-inputs"], a["data-focused-on-input"]), ("0", "1", "true"))
		self.assertEqual(a["data-seen"], "|" + want)  # no intermediate value reached the control

	def test_type_stays_one_key_event_per_character(self):
		result, obs = self.run_map("type", "ab/c")
		self.assertEqual(result.result, "passed", [(x.id, x.error, x.actual) for x in result.steps])
		a = obs["attributes"]
		self.assertEqual((a["data-keys"], a["data-inputs"]), ("4", "4"))
		self.assertEqual(a["data-seen"], "|a|ab|ab/|ab/c")


if __name__ == "__main__":
	unittest.main()
