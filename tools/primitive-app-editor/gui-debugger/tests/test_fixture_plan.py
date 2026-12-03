"""Checkpoint verification independence (GUI Debug Tool.md §9 {{ fixtures.<name> }}, §17 Per-Checkpoint Workspace /
Verification Fixture: Fixture Plan, tooling.gui-verification-isolation)."""

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

import yaml

from gui_debugger import cli, expectations, gui_map, roadmap_io, workspace
from gui_debugger.artifacts import RunArtifacts
from gui_debugger.runner import CheckpointRun
from gui_debugger.workspace import FixtureLayout
from tests.helpers import HERE, REAL_ROADMAP, fresh_map, minimal_roadmap
from tests.test_workspace import WorkbenchDriver, gate, write_fixture

MAPS = HERE / "maps"


def switch_map(checkpoint_id: str = "cp.test.sample") -> dict:
	"""A map that types {{ fixtures.seeded-project-b }} mid-run (the cp.workbench.project-switch shape)."""
	m = fresh_map()
	m["gui_map"]["checkpoint"]["id"] = checkpoint_id
	m["gui_map"]["preconditions"]["workspace"] = "fixture:seeded-project"
	m["gui_map"]["steps"] = [
		{"id": "s01", "title": "type the switch target", "action": "type", "target": "entry", "value": "{{ fixtures.seeded-project-b }}/",
		 "expect": [{"assert": "text_equals", "target": "entry", "source": "input_value", "value": "{{ fixtures.seeded-project-b }}/"}]},
	]
	return m


class Templating(unittest.TestCase):
	def test_substitute_fixtures(self):
		self.assertEqual(expectations.substitute({"v": ["{{ fixtures.seeded-project-b }}/x", "{{inputs.a}}"]}, {"a": 1}, {},
												 {"seeded-project-b": "/r/cp.a.b/seeded-project-b"}),
						 {"v": ["/r/cp.a.b/seeded-project-b/x", "1"]})

	def test_layout_resolves_to_the_checkpoint_directory(self):
		layout = FixtureLayout("/r")
		self.assertEqual(layout.working_directory("cp.a.b", "seeded-project"), Path("/r/cp.a.b/seeded-project").resolve())
		self.assertEqual(layout.working_directory("cp.a.b", "empty-project", "clean"), Path("/r/cp.a.b/empty-project+clean").resolve())
		self.assertEqual(layout.profile_directory("empty-project", "clean"), Path("/r/empty-project+clean.user-data").resolve())
		self.assertEqual(layout.fixture_paths("cp.a.b", ["seeded-project-b"]),
						 {"seeded-project-b": str(Path("/r/cp.a.b/seeded-project-b").resolve())})

	def test_validation(self):
		self.assertEqual(gui_map.validate_map(switch_map(), "cp.test.sample", None), [])
		bad = switch_map()
		bad["gui_map"]["steps"][0]["value"] = "{{ fixtures.nope }}"
		self.assertTrue(any("{{ fixtures.nope }} is not a Fixture Generator fixture" in p for p in gui_map.validate_map(bad, "cp.test.sample", None)))
		ident = fresh_map()
		ident["gui_map"]["steps"][1]["item"]["identity"] = "{{ fixtures.seeded-project }}"
		self.assertTrue(any("item.identity must be a UUID" in p for p in gui_map.validate_map(ident, "cp.test.sample", None)))

	def test_map_records_fixture_refs(self):
		with tempfile.TemporaryDirectory() as tmp:
			p = Path(tmp, "cp.test.sample.yaml")
			p.write_text(yaml.safe_dump(switch_map()))
			self.assertEqual(gui_map.load_map(p, None).fixture_refs, ["seeded-project-b"])


class RunnerResolvesFixtures(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)
		self.root = Path(self.tmp.name, "fixtures")
		p = Path(self.tmp.name, "cp.test.sample.yaml")
		p.write_text(yaml.safe_dump(switch_map()))
		self.map = gui_map.load_map(p, {"b.one"})

	def run_with(self, root):
		art = RunArtifacts(Path(self.tmp.name, "runs"))
		d = WorkbenchDriver(folder="/x", world={"workbench.parts.statusbar": [{}], "status.x": [{}]})
		run = CheckpointRun(self.map, d, art, {"b.one": "implemented"}, default_timeout_ms=100, poll_interval_s=0.01,
							workspace=gate(root, log=art.log) if root is not False else None)
		return run, d, run.run()

	def test_types_the_checkpoint_own_fixture_path(self):
		own = write_fixture(self.root, "seeded-project", "seeded-project", checkpoint="cp.test.sample")
		other = write_fixture(self.root, "seeded-project-b", "seeded-project-b", checkpoint="cp.test.sample")
		run, d, result = self.run_with(self.root)
		self.assertEqual(d.opened, [str(own)])
		self.assertEqual(d.actions, [("type", "status.x", f"{other}/")])

	def test_unresolvable_without_fixtures_is_precondition_failed(self):
		for root in (None, False):
			with self.subTest(root=root):
				run, d, result = self.run_with(root)
				self.assertEqual(result.result, "precondition_failed")
				self.assertIn("fixtures", result.message)
				self.assertEqual(d.actions, [])


class FixturePlan(unittest.TestCase):
	def test_shipped_maps_plan(self):
		known = set(roadmap_io.read_statuses(REAL_ROADMAP))
		entries = gui_map.load_directory(MAPS, known)
		maps = [e.gui_map for e in entries if e.gui_map]
		self.assertEqual(len(maps), len(entries))
		plan = workspace.fixture_plan(maps)
		self.assertEqual((plan["version"], plan["generator"]), (1, "tooling.gui-fixtures"))
		paths = [f["path"] for f in plan["fixtures"]]
		self.assertEqual(len(paths), len(set(paths)), "a Fixture directory is never shared")
		for f in plan["fixtures"]:
			self.assertTrue(f["path"].startswith(f["checkpoint"] + "/"))
		by_cp = {}
		for f in plan["fixtures"]:
			by_cp.setdefault(f["checkpoint"], []).append(f)
		# every Checkpoint with a fixture workspace has its own directory
		for gm in maps:
			name = workspace.fixture_name(gm.preconditions.get("workspace"))
			if name:
				self.assertIn(name, [f["fixture"] for f in by_cp[gm.checkpoint_id]])
		switch = {f["fixture"]: f["path"] for f in by_cp["cp.workbench.project-switch"]}
		self.assertEqual(switch, {"seeded-project": "cp.workbench.project-switch/seeded-project",
								  "seeded-project-b": "cp.workbench.project-switch/seeded-project-b"})
		for f in plan["fixtures"]:
			if "profile" in f:
				self.assertIn(f["profile"]["path"], [p["path"] for p in plan["profiles"]])
				self.assertEqual(f["path"], f"{f['checkpoint']}/{f['fixture']}+{f['profile']['name']}")

	def test_profile_is_shared_and_paths_follow_the_layout(self):
		maps = []
		with tempfile.TemporaryDirectory() as tmp:
			for cp_id in ("cp.a.one", "cp.a.two"):
				m = fresh_map()
				m["gui_map"]["checkpoint"]["id"] = cp_id
				m["gui_map"]["checkpoint"]["writes"] = "profile"
				m["gui_map"]["preconditions"].update({"workspace": "fixture:empty-project", "profile": "clean"})
				p = Path(tmp, f"{cp_id}.yaml")
				p.write_text(yaml.safe_dump(m))
				maps.append(gui_map.load_map(p, None))
		plan = workspace.fixture_plan(maps)
		self.assertEqual(plan["fixtures"], [
			{"checkpoint": "cp.a.one", "fixture": "empty-project", "path": "cp.a.one/empty-project+clean",
			 "profile": {"name": "clean", "path": "empty-project+clean.user-data"}},
			{"checkpoint": "cp.a.two", "fixture": "empty-project", "path": "cp.a.two/empty-project+clean",
			 "profile": {"name": "clean", "path": "empty-project+clean.user-data"}},
		])
		self.assertEqual(plan["profiles"], [{"fixture": "empty-project", "name": "clean", "path": "empty-project+clean.user-data"}])

	def test_cli_writes_the_plan_without_a_window(self):
		with tempfile.TemporaryDirectory() as tmp:
			tmp = Path(tmp)
			(tmp / "roadmap.yaml").write_text(minimal_roadmap({"b.one": "implemented"}), encoding="utf-8")
			maps = tmp / "maps"
			maps.mkdir()
			(maps / "cp.test.sample.yaml").write_text(yaml.safe_dump(switch_map()))
			(maps / "cp.test.broken.yaml").write_text("gui_map: {}")
			out = tmp / "out" / "plan.json"
			config = cli.parse_args(["--roadmap", str(tmp / "roadmap.yaml"), "--maps", str(maps), "--fixture-plan", str(out)])
			self.assertEqual(config.fixture_plan, str(out))
			err = io.StringIO()
			self.assertEqual(cli.write_fixture_plan(config, config.fixture_plan, err=err), 0)
			self.assertIn("skipped invalid GUI Map", err.getvalue())
			plan = json.loads(out.read_text(encoding="utf-8"))
			self.assertEqual([f["path"] for f in plan["fixtures"]], ["cp.test.sample/seeded-project", "cp.test.sample/seeded-project-b"])

	def test_main_dispatches_fixture_plan_before_the_window(self):
		with tempfile.TemporaryDirectory() as tmp:
			out = Path(tmp, "plan.json")
			saved = sys.modules.get("gui_debugger.app")
			sys.modules["gui_debugger.app"] = None  # importing the Tool window would fail: --fixture-plan must not need it
			try:
				self.assertEqual(cli.main(["--fixture-plan", str(out)]), 0)
			finally:
				if saved is None:
					sys.modules.pop("gui_debugger.app", None)
				else:
					sys.modules["gui_debugger.app"] = saved
			self.assertTrue(json.loads(out.read_text(encoding="utf-8"))["fixtures"])


if __name__ == "__main__":
	unittest.main()
