"""Per-Checkpoint Workspace contract (GUI Debug Tool.md §17 Per-Checkpoint Workspace) against a scripted driver."""

import json
import tempfile
import unittest
from pathlib import Path

import yaml

from gui_debugger import gui_map, workspace
from gui_debugger.artifacts import RunArtifacts
from gui_debugger.runner import CheckpointRun, ConnectionLost
from gui_debugger.session import Config, Session
from gui_debugger.workspace import FixtureLayout, WorkspaceGate
from tests.helpers import fresh_map, minimal_roadmap
from tests.test_runner import FakeDriver

STATUS = "status.primitiveAppEditor.project"


class WorkbenchDriver(FakeDriver):
	"""FakeDriver + a Workbench window whose folder / user-data-dir / Project state the test scripts."""

	def __init__(self, folder=None, user_data_dir="/profiles/default", switch=True, ready=True, world=None):
		super().__init__(world or {"workbench.parts.statusbar": [{}], "status.x": [{}], "registry.tree.table": [{"text": "Enemy"}]})
		self.folder, self.user_data_dir, self.switch, self.ready = folder, user_data_dir, switch, ready
		self.opened: list[str] = []
		self.reconnects = 0
		self.reconnect_error = None
		# dirty Editor tabs [{"label", "path"}] (Checkpoint間の未保存Editorの分離, §17); reverted labels in order
		self.dirty: list[dict] = []
		self.reverted: list[str] = []
		self._update_status()

	def dirty_editors(self):
		if self.lost:
			raise ConnectionLost("gone")
		return [dict(e) for e in self.dirty]

	def revert_and_close_editor(self, label):
		self.reverted.append(label)
		self.dirty = [e for e in self.dirty if e["label"] != label]

	def _update_status(self):
		self.world[STATUS] = [{"text": "$(database) Project: Ready" if self.ready else "$(database) Project: Opening"}]

	def workbench_context(self):
		if self.lost:
			raise ConnectionLost("gone")
		return {"folder": self.folder, "user_data_dir": self.user_data_dir}

	def open_folder(self, path):
		self.opened.append(path)
		if self.switch:
			self.folder = path
			self._update_status()

	def reconnect(self, window, timeout_ms):
		self.reconnects += 1
		if self.reconnect_error:
			raise ConnectionLost(self.reconnect_error)


def write_fixture(root: Path, name: str, fixture: str, profile: str | None = None, generator: str = "tooling.gui-fixtures",
				  checkpoint: str | None = "cp.x.y") -> Path:
	"""A Fixture Generator output at the Per-Checkpoint layout <root>/<checkpoint>/<name> (+ <root>/<name>.user-data)."""
	d = (root / checkpoint / name) if checkpoint else (root / name)
	d.mkdir(parents=True)
	manifest = {"generator": generator, "version": 1, "fixture": fixture, "tables": {}}
	if checkpoint:
		manifest["checkpoint"] = checkpoint
	if profile:
		manifest["profile"] = {"name": profile, "deploy_template_store": "x", "templates": {}}
		(root / f"{name}.user-data").mkdir(exist_ok=True)
	(d / "fixture.manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
	return d


class Clock:
	def __init__(self):
		self.t = 0.0

	def __call__(self):
		return self.t

	def sleep(self, s):
		self.t += s


def gate(root, **kw):
	clock = Clock()
	return WorkspaceGate(FixtureLayout(str(root)) if root is not None else None, timeout_ms=kw.pop("timeout_ms", 1000), poll_interval_s=0.1,
						 clock=clock, sleep=clock.sleep, **kw)


class ParseAndValidate(unittest.TestCase):
	def test_fixture_name(self):
		self.assertEqual(workspace.fixture_name("fixture:project-open (disposable Working Directory; ...)"), "project-open")
		self.assertEqual(workspace.fixture_name("fixture:seeded-project"), "seeded-project")
		self.assertIsNone(workspace.fixture_name("any disposable directory"))
		self.assertIsNone(workspace.fixture_name(None))

	def test_validation(self):
		v = workspace.validate_preconditions
		self.assertEqual(v({}, {"workspace": "free text"}), [])
		self.assertEqual(v({"writes": "working-directory"}, {"workspace": "fixture:empty-project"}), [])
		self.assertEqual(v({"writes": "profile"}, {"workspace": "fixture:empty-project", "profile": "clean"}), [])
		self.assertIn("checkpoint.writes must be one of", v({"writes": "disk"}, {"workspace": "fixture:empty-project"})[0])
		self.assertIn("requires preconditions.workspace", v({"writes": "working-directory"}, {"workspace": "free text"})[0])
		self.assertIn("is not a Fixture Generator fixture", v({}, {"workspace": "fixture:nope"})[0])
		self.assertIn("requires preconditions.profile", v({"writes": "profile"}, {"workspace": "fixture:empty-project"})[0])
		self.assertIn("preconditions.profile must be one of", v({}, {"workspace": "fixture:empty-project", "profile": "dirty"})[0])

	def test_gui_map_carries_writes_and_rejects_invalid(self):
		with tempfile.TemporaryDirectory() as tmp:
			m = fresh_map()
			m["gui_map"]["checkpoint"]["writes"] = "working-directory"
			m["gui_map"]["preconditions"]["workspace"] = "fixture:empty-project"
			p = Path(tmp, "cp.test.sample.yaml")
			p.write_text(yaml.safe_dump(m))
			self.assertEqual(gui_map.load_map(p, {"b.one"}).writes, "working-directory")
			m["gui_map"]["preconditions"]["workspace"] = "my project"
			p.write_text(yaml.safe_dump(m))
			with self.assertRaises(gui_map.GuiMapError) as e:
				gui_map.load_map(p, {"b.one"})
			self.assertIn("requires preconditions.workspace", str(e.exception))

	def test_shipped_maps_still_load(self):
		maps = Path(__file__).resolve().parent.parent / "maps"
		for p in maps.glob("*.yaml"):
			gui_map.load_map(p, None)


class Manifest(unittest.TestCase):
	def test_conditions(self):
		with tempfile.TemporaryDirectory() as tmp:
			root = Path(tmp)
			self.assertIn("does not exist", workspace.check_manifest(root / "missing", "empty-project", None))
			(root / "plain").mkdir()
			self.assertIn("not a Fixture Generator output", workspace.check_manifest(root / "plain", "empty-project", None))
			bad = write_fixture(root, "bad", "empty-project", generator="someone", checkpoint=None)
			self.assertIn("generator is not", workspace.check_manifest(bad, "empty-project", None))
			d = write_fixture(root, "empty-project", "empty-project", checkpoint=None)
			self.assertIsNone(workspace.check_manifest(d, "empty-project", None))
			self.assertIn("does not match preconditions.workspace fixture 'seeded-project'", workspace.check_manifest(d, "seeded-project", None))
			self.assertIn("profile 'None' does not match", workspace.check_manifest(d, "empty-project", "clean"))
			pd = write_fixture(root, "empty-project+clean", "empty-project", "clean", checkpoint=None)
			self.assertIsNone(workspace.check_manifest(pd, "empty-project", "clean"))
			self.assertIn("does not match preconditions.profile 'invalid-template'", workspace.check_manifest(pd, "empty-project", "invalid-template"))
			(root / "broken").mkdir()
			(root / "broken" / "fixture.manifest.json").write_text("{", encoding="utf-8")
			self.assertIn("is not readable", workspace.check_manifest(root / "broken", "empty-project", None))

	def test_checkpoint_id_is_matched(self):
		with tempfile.TemporaryDirectory() as tmp:
			root = Path(tmp)
			d = write_fixture(root, "seeded-project", "seeded-project", checkpoint="cp.a.b")
			self.assertIsNone(workspace.check_manifest(d, "seeded-project", None, "cp.a.b"))
			self.assertIn("checkpoint 'cp.a.b' does not match the running Checkpoint 'cp.c.d'",
						  workspace.check_manifest(d, "seeded-project", None, "cp.c.d"))
			legacy = write_fixture(root, "legacy", "seeded-project", checkpoint=None)  # generated without a Fixture Plan
			self.assertIn("checkpoint 'None' does not match", workspace.check_manifest(legacy, "seeded-project", None, "cp.a.b"))

	def test_folder_from_uri(self):
		self.assertEqual(workspace.folder_from_uri({"scheme": "file", "path": "/tmp/a"}), "/tmp/a")
		self.assertEqual(workspace.folder_from_uri({"scheme": "file", "path": "/c:/x/y"}), "c:/x/y")
		self.assertEqual(workspace.folder_from_uri({"scheme": "file", "path": "/p", "fsPath": "/q"}), "/q")
		self.assertIsNone(workspace.folder_from_uri({"scheme": "vscode-remote", "path": "/x"}))
		self.assertIsNone(workspace.folder_from_uri(None))


class Gate(unittest.TestCase):
	WRITE = {"id": "cp.x.y", "writes": "working-directory"}
	READ = {"id": "cp.x.y", "writes": None}

	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)
		self.root = Path(self.tmp.name)
		self.empty = write_fixture(self.root, "empty-project", "empty-project")
		self.seeded = write_fixture(self.root, "seeded-project", "seeded-project")

	def test_opens_fixture_reconnects_and_confirms_ready(self):
		d = WorkbenchDriver(folder="/somewhere/else")
		self.assertIsNone(gate(self.root).prepare(self.WRITE, {"workspace": "fixture:empty-project", "window": "w"}, d))
		self.assertEqual(d.opened, [str(self.empty)])
		self.assertEqual(d.reconnects, 1)

	def test_already_open_fixture_is_not_reopened(self):
		d = WorkbenchDriver(folder=str(self.empty))
		self.assertIsNone(gate(self.root).prepare(self.WRITE, {"workspace": "fixture:empty-project"}, d))
		self.assertEqual((d.opened, d.reconnects), ([], 0))

	def test_manifest_mismatch_fails_before_any_gui_operation(self):
		(self.root / "cp.x.y" / "registry-duplicate-name").mkdir()  # not a generator output
		d = WorkbenchDriver(folder="/x")
		problem = gate(self.root).prepare(self.WRITE, {"workspace": "fixture:registry-duplicate-name"}, d)
		self.assertIn("not a Fixture Generator output", problem)
		self.assertEqual(d.opened, [])

	def test_open_folder_that_does_not_switch_fails(self):
		d = WorkbenchDriver(folder="/x", switch=False)
		problem = gate(self.root).prepare(self.WRITE, {"workspace": "fixture:empty-project"}, d)
		self.assertIn("Open Folder did not switch the Workbench", problem)

	def test_project_not_ready_fails(self):
		d = WorkbenchDriver(folder=str(self.empty), ready=False)
		self.assertIn("is not 'Project: Ready'", gate(self.root).prepare(self.WRITE, {"workspace": "fixture:empty-project"}, d))

	def test_folder_moved_after_ready_fails(self):
		d = WorkbenchDriver(folder=str(self.empty))
		orig = d.observe

		def observe(chain, item):
			d.folder = "/moved"
			return orig(chain, item)
		d.observe = observe
		self.assertIn("is not the fixture directory", gate(self.root).prepare(self.WRITE, {"workspace": "fixture:empty-project"}, d))

	def test_profile_requires_matching_user_data_dir(self):
		pd = write_fixture(self.root, "empty-project+clean", "empty-project", "clean")
		pre = {"workspace": "fixture:empty-project", "profile": "clean"}
		cp = {"id": "cp.x.y", "writes": "profile"}
		d = WorkbenchDriver(folder="/x", user_data_dir="/other/profile")
		self.assertIn("is not the 'clean' profile", gate(self.root).prepare(cp, pre, d))
		self.assertEqual(pd, self.root / "cp.x.y" / "empty-project+clean")
		self.assertEqual(d.opened, [])
		d = WorkbenchDriver(folder="/x", user_data_dir=str(self.root / "empty-project+clean.user-data"))
		self.assertIsNone(gate(self.root).prepare(cp, pre, d))
		self.assertEqual(d.opened, [str(pd)])

	def test_without_fixtures_dir(self):
		d = WorkbenchDriver(folder="/x")
		self.assertIn("no fixtures directory configured", gate(None).prepare(self.WRITE, {"workspace": "fixture:empty-project"}, d))
		d.lost = True  # read-only Checkpoint without --fixtures: legacy single-fixture operation, no driver access
		self.assertIsNone(gate(None).prepare(self.READ, {"workspace": "fixture:empty-project"}, d))
		self.assertIsNone(gate(self.root).prepare(self.READ, {"workspace": "free text"}, d))

	def test_read_checkpoint_is_switched_too(self):
		d = WorkbenchDriver(folder=str(self.empty))
		self.assertIsNone(gate(self.root).prepare(self.READ, {"workspace": "fixture:seeded-project"}, d))
		self.assertEqual(d.opened, [str(self.seeded)])

	def test_fixture_of_another_checkpoint_is_refused(self):
		write_fixture(self.root, "empty-project", "empty-project", checkpoint="cp.other.one")
		d = WorkbenchDriver(folder="/x")
		problem = gate(self.root).prepare({"id": "cp.other.one", "writes": None}, {"workspace": "fixture:empty-project"}, d)
		self.assertIsNone(problem)
		# the same directory relabelled for another Checkpoint (shared / copied) does not pass the manifest match
		shared = self.root / "cp.other.two" / "empty-project"
		shared.parent.mkdir()
		shared.symlink_to(self.root / "cp.other.one" / "empty-project", target_is_directory=True)
		problem = gate(self.root).prepare({"id": "cp.other.two", "writes": None}, {"workspace": "fixture:empty-project"}, d)
		self.assertIn("does not match the running Checkpoint 'cp.other.two'", problem)

	def test_directory_is_never_reused_in_a_session(self):
		used: set[str] = set()
		d = WorkbenchDriver(folder="/x")
		self.assertIsNone(gate(self.root, used=used).prepare(self.READ, {"workspace": "fixture:empty-project"}, d))
		d.folder = "/elsewhere"
		problem = gate(self.root, used=used).prepare(self.READ, {"workspace": "fixture:empty-project"}, d)
		self.assertIn("was already used by an earlier run", problem)
		self.assertEqual(d.opened, [str(self.empty)])

	def test_fixture_references_are_checked_and_need_fixtures_root(self):
		cp = {"id": "cp.x.y", "writes": None, "fixture_refs": ["seeded-project-b"]}
		d = WorkbenchDriver(folder="/x")
		self.assertIn("{{ fixtures.seeded-project-b }}: fixture directory", gate(self.root).prepare(cp, {"workspace": "fixture:empty-project"}, d))
		self.assertEqual(d.opened, [])
		self.assertIn("no fixtures directory configured (--fixtures): {{ fixtures.seeded-project-b }}",
					  gate(None).prepare(cp, {"workspace": "fixture:empty-project"}, d))
		write_fixture(self.root, "seeded-project-b", "seeded-project-b")
		self.assertIsNone(gate(self.root).prepare(cp, {"workspace": "fixture:empty-project"}, d))

	def test_reconnect_failure_propagates_as_connection_lost(self):
		d = WorkbenchDriver(folder="/x")
		d.reconnect_error = "CDP reconnect after workspace switch failed"
		with self.assertRaises(ConnectionLost):
			gate(self.root).prepare(self.WRITE, {"workspace": "fixture:empty-project"}, d)


class RunnerIntegration(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)
		self.root = Path(self.tmp.name, "fixtures")
		self.empty = write_fixture(self.root, "empty-project", "empty-project", checkpoint="cp.test.sample")

	def make_run(self, driver, writes="working-directory", root="default", workspace_value="fixture:empty-project"):
		m = fresh_map()
		if writes:
			m["gui_map"]["checkpoint"]["writes"] = writes
		m["gui_map"]["preconditions"]["workspace"] = workspace_value
		p = Path(self.tmp.name, "cp.test.sample.yaml")
		p.write_text(yaml.safe_dump(m))
		gm = gui_map.load_map(p, {"b.one"})
		art = RunArtifacts(Path(self.tmp.name, "runs"))
		g = gate(self.root if root == "default" else root, log=art.log)
		return CheckpointRun(gm, driver, art, {"b.one": "implemented"}, default_timeout_ms=200, poll_interval_s=0.01, workspace=g)

	def test_write_checkpoint_precondition_failed_runs_no_step_and_records_nothing(self):
		d = WorkbenchDriver(folder="/x", switch=False)
		run = self.make_run(d)
		result = run.run()
		self.assertEqual(result.result, "precondition_failed")
		self.assertIn("Open Folder did not switch", result.message)
		self.assertEqual([s.state for s in result.steps], ["pending", "pending"])
		self.assertEqual((result.records, d.actions), ([], []))
		log = (run.artifacts.root / "run.jsonl").read_text(encoding="utf-8")
		self.assertIn("workspace_precondition", log)

	def test_write_checkpoint_without_gate_is_precondition_failed(self):
		d = WorkbenchDriver(folder=str(self.empty))
		run = self.make_run(d)
		run.workspace = None
		self.assertEqual(run.run().result, "precondition_failed")
		self.assertEqual(d.actions, [])

	def test_write_checkpoint_runs_steps_after_switch(self):
		d = WorkbenchDriver(folder="/x")
		run = self.make_run(d)
		run.run()
		self.assertEqual(d.opened, [str(self.empty)])
		self.assertTrue(d.actions)  # steps executed after the workspace gate (results are the map's own business)
		self.assertNotEqual(run.result, "precondition_failed")

	def test_reconnect_failure_is_connection_error(self):
		d = WorkbenchDriver(folder="/x")
		d.reconnect_error = "dropped"
		result = self.make_run(d).run()
		self.assertEqual(result.result, "connection_error")
		self.assertEqual(result.records, [])

	def test_step_also_checks_workspace_first(self):
		d = WorkbenchDriver(folder="/x", switch=False)
		run = self.make_run(d)
		self.assertEqual(run.step().result, "precondition_failed")
		self.assertEqual(d.actions, [])


class RegressionAcrossFixtures(unittest.TestCase):
	def test_each_checkpoint_opens_its_own_fixture(self):
		with tempfile.TemporaryDirectory() as tmp:
			tmp = Path(tmp)
			root = tmp / "fixtures"
			dirs = {cp_id: write_fixture(root, fixture, fixture, checkpoint=cp_id)
					for cp_id, fixture in (("cp.test.a", "empty-project"), ("cp.test.b", "seeded-project"), ("cp.test.c", "empty-project"))}
			(tmp / "roadmap.yaml").write_text(minimal_roadmap({"b.one": "implemented"}), encoding="utf-8")
			maps = tmp / "maps"
			maps.mkdir()
			for cp_id, fixture in (("cp.test.a", "empty-project"), ("cp.test.b", "seeded-project"), ("cp.test.c", "empty-project")):
				m = fresh_map()
				m["gui_map"]["checkpoint"]["id"] = cp_id
				m["gui_map"]["preconditions"]["workspace"] = f"fixture:{fixture}"
				m["gui_map"]["steps"] = [{"id": "s01", "action": "wait", "expect": [{"assert": "visible", "target": "bar"}]}]
				(maps / f"{cp_id}.yaml").write_text(yaml.safe_dump(m))
			d = WorkbenchDriver(folder="/user/project")
			s = Session(Config(str(tmp / "roadmap.yaml"), str(maps), artifacts_dir=str(tmp / "runs"), fixtures_dir=str(root), workspace_timeout_ms=500), d)
			results = s.regression()
			self.assertEqual([(r.checkpoint, r.result) for r in results], [("cp.test.a", "passed"), ("cp.test.b", "passed"), ("cp.test.c", "passed")])
			# cp.test.a and cp.test.c use the same fixture but never the same directory: every Checkpoint reloads the window
			self.assertEqual(d.opened, [str(dirs["cp.test.a"]), str(dirs["cp.test.b"]), str(dirs["cp.test.c"])])
			self.assertEqual(len(set(d.opened)), 3)
			self.assertEqual(d.reconnects, 3)
			# a second Regression Run on the same root reuses no Fixture directory
			again = s.regression()
			self.assertEqual({r.result for r in again}, {"precondition_failed"})
			self.assertTrue(all("already used" in r.message for r in again))
			self.assertEqual(len(d.opened), 3)


if __name__ == "__main__":
	unittest.main()


class FixtureNamesMirrorGenerator(unittest.TestCase):
	"""FIXTURE_NAMES / PROFILE_NAMES are the Fixture Generator's (gui-fixtures/fixtures.ts) names: a GUI Map / Fixture Plan
	can only name a fixture / profile the generator builds (GUI Debug Tool.md §17 Verification Fixture)."""

	def _enum_values(self, source: str, enum: str) -> tuple[str, ...]:
		import re
		body = re.search(r"export const enum " + enum + r" \{(.*?)\}", source, re.S)
		self.assertIsNotNone(body, enum)
		return tuple(re.findall(r"=\s*'([a-z0-9-]+)'", body.group(1)))

	def test_names_match_fixtures_ts(self):
		source = (Path(__file__).resolve().parents[2] / "gui-fixtures" / "fixtures.ts").read_text(encoding="utf-8")
		self.assertEqual(workspace.FIXTURE_NAMES, self._enum_values(source, "FixtureName"))
		self.assertEqual(workspace.PROFILE_NAMES, self._enum_values(source, "ProfileName"))
		for name in ("declared-function-project", "uuid-relation-project", "dependency-declaration-project",
					 "registry-import-project", "runtime-readonly-column-project",
					 "null-target-overwrite-project", "null-target-overlay-project", "required-bool-project"):
			self.assertIn(name, workspace.FIXTURE_NAMES)
		self.assertIn("timezone-tokyo", workspace.PROFILE_NAMES)
