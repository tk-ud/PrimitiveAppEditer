"""Launch settings only (GUI Debug Tool.md §5). Run / Step / Pause / Stop / Retry are GUI operations."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .session import Config

HERE = Path(__file__).resolve().parent.parent
REPO = HERE.parent.parent.parent


def parse_args(argv: list[str] | None = None) -> Config:
	p = argparse.ArgumentParser(prog="gui_debugger", description="Roadmap Driven GUI Debug Tool (launches the Tool window).")
	p.add_argument("--roadmap", default=str(REPO / "docs/primitive-app-editor/roadmap.yaml"))
	p.add_argument("--maps", default=str(HERE / "maps"))
	p.add_argument("--host", default="127.0.0.1", help="CDP host (localhost only)")
	p.add_argument("--port", type=int, default=9222, help="CDP port of the running Primitive App Editor")
	p.add_argument("--artifacts", default=str(REPO / ".build/primitive-app-editor/gui-debug/runs"))
	p.add_argument("--window", default=None, help="Workbench window title / url fragment when several windows exist")
	p.add_argument("--fixtures", default=None,
				   help="root of the Fixture Working Directories generated from the Fixture Plan (<root>/<checkpoint id>/<fixture>[+<profile>], "
						"<root>/<fixture>+<profile>.user-data); required for write / profile Checkpoints and {{ fixtures.* }} "
						"(GUI Debug Tool.md §17 Per-Checkpoint Workspace)")
	p.add_argument("--workspace-timeout-ms", type=int, default=30000, help="Open Folder / reconnect / Project Ready wait per Checkpoint")
	p.add_argument("--fixture-plan", default=None, metavar="FILE",
				   help="write the Fixture Plan of the GUI Maps to FILE and exit without opening the Tool window or connecting CDP "
						"(build it with gui-fixtures/generate.ts --plan FILE <new-empty-root>; GUI Debug Tool.md §17 Verification Fixture)")
	a = p.parse_args(argv)
	if a.host not in ("127.0.0.1", "localhost", "::1"):
		p.error("--host must be a localhost address")
	return Config(a.roadmap, a.maps, a.host, a.port, a.artifacts, a.window, a.fixtures, a.workspace_timeout_ms, a.fixture_plan)


def write_fixture_plan(config: Config, path: str, err=sys.stderr) -> int:
	"""--fixture-plan: GUI Maps -> Fixture Plan JSON. Invalid GUI Maps are not run by the Tool, so they are left out (reported)."""
	from . import roadmap_io
	from .gui_map import load_directory
	from .workspace import fixture_plan
	entries = load_directory(config.maps_dir, set(roadmap_io.read_statuses(config.roadmap)))
	for e in entries:
		if e.gui_map is None:
			print(f"fixture-plan: skipped invalid GUI Map {e.path}: {'; '.join(e.problems)}", file=err)
	plan = fixture_plan(e.gui_map for e in entries if e.gui_map is not None)
	out = Path(path)
	out.parent.mkdir(parents=True, exist_ok=True)
	out.write_text(json.dumps(plan, indent="\t", ensure_ascii=False) + "\n", encoding="utf-8")
	print(f"fixture-plan: {len(plan['fixtures'])} fixture(s), {len(plan['profiles'])} profile(s) -> {out}")
	return 0


def main(argv: list[str] | None = None) -> int:
	config = parse_args(argv)
	if config.fixture_plan:
		return write_fixture_plan(config, config.fixture_plan)
	try:
		from .app import run_app
	except ImportError as e:  # PySide6 missing
		print(f"PySide6 is required for the Tool window: {e}", file=sys.stderr)
		return 2
	return run_app(config)
