"""Per-Checkpoint Workspace (GUI Debug Tool.md §17 Per-Checkpoint Workspace).

Before a Checkpoint's steps run, the Tool opens the Checkpoint's own `preconditions.workspace` Fixture directory
(<root>/<checkpoint id>/<fixture>[+<profile>], never shared between Checkpoints) in the connected Workbench through the
Workbench GUI (Code OSS Open Folder), re-establishes the CDP connection after the window reload and confirms
`Project: Ready`. A Checkpoint runs only when

  1. the Working Directory is a Fixture Generator output whose fixture.manifest.json names the `preconditions.workspace`
     fixture and the Checkpoint id (and the profile),
  2. the connected Workbench has exactly that directory open,
  3. the Status Bar Project state is Ready,
  (+ `writes: profile`) the connected Workbench user-data-dir is the profile generated together with that fixture.

Any failed condition is `precondition_failed` (no step runs, no diagnostics). The Tool only reads fixture.manifest.json; it
never creates, copies or changes a Working Directory / project.sqlite / user-data-dir (§14). The Fixture Plan
(`fixture_plan`) only lists what the Fixture Generator (gui-fixtures/generate.ts --plan) has to build before the run.
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Protocol

FIXTURE_GENERATOR = "tooling.gui-fixtures"  # fixture.manifest.json `generator` (gui-fixtures/fixtures.ts FIXTURE_GENERATOR)
FIXTURE_MANIFEST_FILE = "fixture.manifest.json"
FIXTURE_NAMES = ("empty-project", "project-open", "registry-duplicate-name", "seeded-project",
				 "seeded-project-pending-dependency", "seeded-project-b",
				 "declared-function-project", "uuid-relation-project", "dependency-declaration-project",
				 "registry-import-project", "runtime-readonly-column-project",
				 "null-target-overwrite-project", "null-target-overlay-project", "required-bool-project")
PROFILE_NAMES = ("clean", "invalid-template", "timezone-tokyo", "invalid-github-actions-template")
WRITES = ("working-directory", "profile")

PROJECT_STATUS_CHAIN = [{"kind": "status", "value": "status.primitiveAppEditor.project"}]
PROJECT_READY_TEXT = "Project: Ready"  # en display text (preconditions.locale: en), same contract as cp.workbench.project-open

_FIXTURE_RE = re.compile(r"^\s*fixture:([a-z0-9][a-z0-9-]*)(?:\s|$)")
FIXTURE_PLAN_VERSION = 1


def fixture_name(workspace: Any) -> str | None:
	"""`preconditions.workspace` = "fixture:<name>[ <free text>]" -> <name>; anything else -> None."""
	if not isinstance(workspace, str):
		return None
	m = _FIXTURE_RE.match(workspace)
	return m.group(1) if m else None


def validate_preconditions(checkpoint: dict, pre: dict) -> list[str]:
	"""GUI Map load-time checks for `checkpoint.writes` / `preconditions.workspace` / `preconditions.profile`."""
	problems: list[str] = []
	writes = checkpoint.get("writes")
	profile = pre.get("profile")
	fixture = fixture_name(pre.get("workspace"))
	if writes is not None and writes not in WRITES:
		problems.append(f"checkpoint.writes must be one of {', '.join(WRITES)}")
	if fixture is not None and fixture not in FIXTURE_NAMES:
		problems.append(f"preconditions.workspace fixture '{fixture}' is not a Fixture Generator fixture ({', '.join(FIXTURE_NAMES)})")
	if writes is not None and fixture is None:
		problems.append("a write Checkpoint (checkpoint.writes) requires preconditions.workspace 'fixture:<name>'")
	if profile is not None:
		if profile not in PROFILE_NAMES:
			problems.append(f"preconditions.profile must be one of {', '.join(PROFILE_NAMES)}")
		if fixture is None:
			problems.append("preconditions.profile requires preconditions.workspace 'fixture:<name>'")
	if writes == "profile" and profile is None:
		problems.append("checkpoint.writes 'profile' requires preconditions.profile")
	return problems


def normalize_path(path: str | os.PathLike) -> str:
	return os.path.normcase(os.path.realpath(os.path.abspath(os.fspath(path))))


def same_path(a: str | os.PathLike | None, b: str | os.PathLike | None) -> bool:
	return a is not None and b is not None and normalize_path(a) == normalize_path(b)


def folder_from_uri(uri: Any) -> str | None:
	"""Serialized `file` URI (UriComponents of the window configuration) -> local path; other schemes -> None."""
	if not isinstance(uri, dict) or uri.get("scheme") != "file":
		return None
	if isinstance(uri.get("fsPath"), str) and uri["fsPath"]:
		return uri["fsPath"]
	path = uri.get("path")
	if not isinstance(path, str) or not path:
		return None
	if re.match(r"^/[A-Za-z]:", path):  # /c:/x -> c:/x (Windows)
		path = path[1:]
	return path


def working_directory_name(fixture: str, profile: str | None = None) -> str:
	return f"{fixture}+{profile}" if profile else fixture


def profile_directory_name(fixture: str, profile: str) -> str:
	return f"{fixture}+{profile}.user-data"


@dataclass(frozen=True)
class FixtureLayout:
	"""Where the pre-generated fixtures live (Fixture Generator output of the Fixture Plan, created before the run).

	  <root>/<checkpoint id>/<fixture>             the Checkpoint's own Working Directory (no profile)
	  <root>/<checkpoint id>/<fixture>+<profile>   the Checkpoint's own Working Directory (preconditions.profile)
	  <root>/<checkpoint id>/<other fixture>       {{ fixtures.<other fixture> }} switch target inside the Checkpoint
	  <root>/<fixture>+<profile>.user-data         that profile's user-data-dir (Workbench --user-data-dir)
	"""

	root: str

	def working_directory(self, checkpoint: str, fixture: str, profile: str | None = None) -> Path:
		return Path(self.root).resolve() / checkpoint / working_directory_name(fixture, profile)

	def profile_directory(self, fixture: str, profile: str) -> Path:
		return Path(self.root).resolve() / profile_directory_name(fixture, profile)

	def fixture_paths(self, checkpoint: str, names: Iterable[str]) -> dict[str, str]:
		"""{{ fixtures.<name> }} -> absolute path of the Checkpoint's own <name> Fixture directory (§9 Expectation)."""
		return {name: str(self.working_directory(checkpoint, name)) for name in names}


def check_manifest(directory: Path, fixture: str, profile: str | None, checkpoint: str | None = None) -> str | None:
	"""Condition 1: the directory is a Fixture Generator output of `fixture` for `checkpoint` (and of `profile`).

	Returns a problem or None. `checkpoint` None skips the Checkpoint id match (only used by callers that check a
	directory outside a Checkpoint)."""
	path = directory / FIXTURE_MANIFEST_FILE
	if not directory.is_dir():
		return (f"fixture directory {directory} does not exist (write the Fixture Plan with --fixture-plan and generate it with "
				f"gui-fixtures/generate.ts --plan <file> <new-empty-root> before the run)")
	try:
		manifest = json.loads(path.read_text(encoding="utf-8"))
	except FileNotFoundError:
		return f"{path} not found: {directory} is not a Fixture Generator output"
	except (OSError, ValueError) as e:
		return f"{path} is not readable: {e}"
	if not isinstance(manifest, dict) or manifest.get("generator") != FIXTURE_GENERATOR:
		return f"{path}: generator is not {FIXTURE_GENERATOR}"
	if manifest.get("fixture") != fixture:
		return f"{path}: fixture '{manifest.get('fixture')}' does not match preconditions.workspace fixture '{fixture}'"
	if profile is not None:
		recorded = (manifest.get("profile") or {}).get("name") if isinstance(manifest.get("profile"), dict) else None
		if recorded != profile:
			return f"{path}: profile '{recorded}' does not match preconditions.profile '{profile}'"
	if checkpoint is not None and manifest.get("checkpoint") != checkpoint:
		return (f"{path}: checkpoint '{manifest.get('checkpoint')}' does not match the running Checkpoint '{checkpoint}' "
				f"(each Checkpoint runs on its own Fixture directory generated from the Fixture Plan)")
	return None


def manifest_checkpoint(directory: Path) -> str | None:
	"""The Checkpoint id a Fixture Generator output was generated for (fixture.manifest.json), else None."""
	try:
		manifest = json.loads((directory / FIXTURE_MANIFEST_FILE).read_text(encoding="utf-8"))
	except (OSError, ValueError):
		return None
	if not isinstance(manifest, dict) or manifest.get("generator") != FIXTURE_GENERATOR:
		return None
	checkpoint = manifest.get("checkpoint")
	return checkpoint if isinstance(checkpoint, str) and checkpoint else None


def is_within(path: str, directory: str) -> bool:
	"""`path` is `directory` itself or below it (both normalized; no `..` escape)."""
	p, d = normalize_path(path), normalize_path(directory)
	try:
		return os.path.commonpath([p, d]) == d and p != d
	except ValueError:  # different drives
		return False


ISOLATION_FAILED = "workspace isolation failed"


class WorkspaceDriver(Protocol):
	def workbench_context(self) -> dict: ...  # {"folder": str | None, "user_data_dir": str | None}
	def open_folder(self, path: str) -> None: ...
	def reconnect(self, window: str | None, timeout_ms: int) -> None: ...
	def count(self, chain: list[dict], item: dict | None) -> int: ...
	def observe(self, chain: list[dict], item: dict | None) -> dict: ...
	# Checkpoint間の未保存Editorの分離 (§17): [{"label": tab resource label, "path": local file path | None}]
	def dirty_editors(self) -> list[dict]: ...
	def revert_and_close_editor(self, label: str) -> None: ...
	def screenshot(self, path: str) -> None: ...


class WorkspaceGate:
	"""Opens and verifies the Checkpoint's Fixture Working Directory. ConnectionLost propagates (connection_error)."""

	def __init__(self, layout: FixtureLayout | None, *, timeout_ms: int = 30000, poll_interval_s: float = 0.25,
				 clock: Callable[[], float] | None = None, sleep: Callable[[float], None] | None = None, log: Callable[..., None] | None = None,
				 used: set[str] | None = None, history: dict | None = None, screenshot_path: Callable[[str, str], Path] | None = None):
		import time
		self.layout, self.timeout_ms, self.poll_interval_s = layout, timeout_ms, poll_interval_s
		# Fixture directories already run on in this Tool session (shared by the Session): never reused (§17)
		self.used = used if used is not None else set()
		# Tool session state shared by the Session's gates: `checkpoint` = the last Checkpoint whose steps the gate let run on its
		# own Fixture Working Directory (the scope of the unsaved-editor isolation, §17)
		self.history = history if history is not None else {}
		self.screenshot_path = screenshot_path  # Run Artifact screenshots/<checkpoint id>/<name>.png (§13)
		self.clock, self.sleep = clock or time.monotonic, sleep or time.sleep
		self.log = log or (lambda *a, **k: None)

	def _wait(self, probe: Callable[[], bool]) -> bool:
		deadline = self.clock() + self.timeout_ms / 1000.0
		while True:
			if probe():
				return True
			if self.clock() >= deadline:
				return False
			self.sleep(self.poll_interval_s)

	def prepare(self, checkpoint: dict, pre: dict, driver: WorkspaceDriver) -> str | None:
		"""Returns None when the steps may run, else the precondition_failed reason."""
		writes = checkpoint.get("writes")
		fixture = fixture_name(pre.get("workspace"))
		profile = pre.get("profile")
		refs = sorted(set(checkpoint.get("fixture_refs") or ()))  # {{ fixtures.<name> }} switch targets
		if refs and self.layout is None:
			return (f"no fixtures directory configured (--fixtures): {{{{ fixtures.{refs[0]} }}}} cannot be resolved to the "
					f"Checkpoint's own Fixture directory")
		checkpoint_id = checkpoint.get("id")
		for name in refs:
			problem = check_manifest(self.layout.working_directory(checkpoint_id, name), name, None, checkpoint_id)
			if problem:
				return f"{{{{ fixtures.{name} }}}}: {problem}"
		if fixture is None:
			# validated maps never reach here with writes; free-text workspace stays the operator's responsibility
			return "write Checkpoint without a preconditions.workspace fixture" if writes else None
		if self.layout is None:
			if writes or profile:
				return "no fixtures directory configured (--fixtures): a write / profile Checkpoint cannot verify its Fixture Working Directory"
			return None  # single-fixture operation: the operator opened the fixture before the run
		directory = self.layout.working_directory(checkpoint_id, fixture, profile)
		problem = check_manifest(directory, fixture, profile, checkpoint_id)
		if problem:
			return problem
		if normalize_path(directory) in self.used:
			return (f"fixture directory {directory} was already used by an earlier run of {checkpoint_id} in this session; a Fixture "
					f"directory is never reused (generate a new root from the Fixture Plan and restart with --fixtures <new root>)")
		ctx = driver.workbench_context()
		if profile is not None:
			expected = self.layout.profile_directory(fixture, profile)
			if not same_path(ctx.get("user_data_dir"), expected):
				return (f"connected Workbench user-data-dir {ctx.get('user_data_dir')!r} is not the '{profile}' profile {expected} "
						f"(start the Workbench with --user-data-dir {expected})")
		if not same_path(ctx.get("folder"), directory):
			problem = self.isolate(checkpoint_id, ctx.get("folder"), driver)
			if problem:
				return problem
			self.log("workspace_open", checkpoint=checkpoint.get("id"), folder=str(directory), previous=ctx.get("folder"))
			driver.open_folder(str(directory))
			driver.reconnect(pre.get("window"), self.timeout_ms)
			if not self._wait(lambda: same_path(driver.workbench_context().get("folder"), directory)):
				now = driver.workbench_context().get("folder")
				return (f"Open Folder did not switch the Workbench to {directory} (open: {now!r}; the Open Folder dialog must be the "
						f"Workbench simple dialog: files.simpleDialog.enable)")
			self.log("workspace_opened", checkpoint=checkpoint.get("id"), folder=str(directory))
		if not self._wait(lambda: self._project_ready(driver)):
			return f"Status Bar Project state is not '{PROJECT_READY_TEXT}' for {directory}"
		# Condition 2 again after Ready: the window must not have moved to another folder meanwhile
		ctx = driver.workbench_context()
		if not same_path(ctx.get("folder"), directory):
			return f"connected Workbench folder {ctx.get('folder')!r} is not the fixture directory {directory}"
		if profile is not None and not same_path(ctx.get("user_data_dir"), self.layout.profile_directory(fixture, profile)):
			return "connected Workbench user-data-dir changed during the workspace switch"
		self.used.add(normalize_path(directory))
		self.history["checkpoint"] = checkpoint_id
		return None

	def isolate(self, next_checkpoint: str, folder: str | None, driver: WorkspaceDriver) -> str | None:
		"""Checkpoint間の未保存Editorの分離 (§17), right before the next Checkpoint's Open Folder (--fixtures only).

		No dirty editor -> nothing happens. Otherwise the evidence (run.jsonl `workspace_isolation`, screenshots/<previous
		checkpoint>/isolation-dirty.png) is recorded first; then, only when the connected folder is a Fixture Working Directory
		this Tool session ran the previous Checkpoint on (<root>/<previous checkpoint>/..., manifest generator tooling.gui-fixtures
		and checkpoint = previous Checkpoint) and every dirty resource is a file inside it, each dirty editor is closed without
		saving ('View: Revert and Close Editor', tab resolved by resource) and the absence of dirty editors is observed.
		Out of scope / failure -> nothing is discarded and the reason (`workspace isolation failed: ...`) is returned for the next
		Checkpoint's precondition_failed. The previous Checkpoint's result / evidence are final before this runs and untouched."""
		from .runner import ConnectionLost  # local import: runner -> gui_map -> this module
		try:
			dirty = driver.dirty_editors()
		except ConnectionLost:
			raise
		except Exception as e:
			self.log("workspace_isolation", checkpoint=self.history.get("checkpoint"), next_checkpoint=next_checkpoint, folder=folder,
					 dirty_editors=None, result="failed", cause=f"dirty editors could not be read: {e}")
			return f"{ISOLATION_FAILED}: dirty editors could not be read: {e}"
		if not dirty:
			return None
		previous = self.history.get("checkpoint")
		paths = [self._relative(e, folder) for e in dirty]
		evidence_checkpoint = previous or next_checkpoint
		shot: str | None = None
		shot_error: str | None = None
		if self.screenshot_path is not None:
			target = self.screenshot_path(evidence_checkpoint, "isolation-dirty")
			try:
				driver.screenshot(str(target))
				shot = str(target)
			except Exception as e:  # without its evidence nothing is discarded
				shot_error = str(e) or type(e).__name__
		self.log("workspace_isolation", checkpoint=previous, next_checkpoint=next_checkpoint, folder=folder, dirty_editors=paths,
				 screenshot=shot, result="detected")
		cause = shot_error and f"the evidence screenshot could not be taken ({shot_error})"
		if cause is None:
			cause = self._out_of_scope(previous, folder, dirty)
		if cause is None:
			try:
				for e in dirty:
					driver.revert_and_close_editor(e["label"])
				if not self._wait(lambda: not driver.dirty_editors()):
					remaining = [self._relative(e, folder) for e in driver.dirty_editors()]
					cause = f"dirty editors remain after Revert and Close Editor: {remaining}"
			except ConnectionLost:
				raise
			except Exception as e:
				cause = f"Revert and Close Editor failed: {e}"
		if cause is None:
			self.log("workspace_isolation", checkpoint=previous, next_checkpoint=next_checkpoint, folder=folder, dirty_editors=paths,
					 result="isolated")
			return None
		self.log("workspace_isolation", checkpoint=previous, next_checkpoint=next_checkpoint, folder=folder, dirty_editors=paths,
				 result="failed", cause=cause)
		return f"{ISOLATION_FAILED}: {cause}; dirty_editors={paths}"

	@staticmethod
	def _relative(editor: dict, folder: str | None) -> str:
		"""Working Directory relative path of a dirty resource inside `folder`, else its label (untitled / outside)."""
		path = editor.get("path")
		if path and folder and is_within(path, folder):
			return Path(os.path.relpath(normalize_path(path), normalize_path(folder))).as_posix()
		return editor.get("label") or ""

	def _out_of_scope(self, previous: str | None, folder: str | None, dirty: list[dict]) -> str | None:
		"""None when the isolation may discard the dirty editors (the Tool-owned Fixture of the previous Checkpoint), else why not."""
		if self.layout is None:
			return "no fixtures directory configured (--fixtures)"
		if previous is None:
			return "no earlier Checkpoint of this Tool session ran on a Fixture Working Directory"
		if folder is None:
			return "the connected Workbench has no single folder open"
		if not same_path(Path(folder).parent, Path(self.layout.root).resolve() / previous):
			return f"the connected folder {folder} is not a Fixture Working Directory of the previous Checkpoint {previous}"
		if manifest_checkpoint(Path(folder)) != previous:
			return f"{Path(folder) / FIXTURE_MANIFEST_FILE} does not name generator {FIXTURE_GENERATOR} / checkpoint {previous}"
		outside = [e.get("label") or "" for e in dirty if not (e.get("path") and is_within(e["path"], folder))]
		if outside:
			return f"dirty editors outside the Fixture Working Directory (untitled / other files): {outside}"
		return None

	@staticmethod
	def _project_ready(driver: WorkspaceDriver) -> bool:
		if driver.count(PROJECT_STATUS_CHAIN, None) != 1:
			return False
		return PROJECT_READY_TEXT in (driver.observe(PROJECT_STATUS_CHAIN, None).get("text") or "")


# ---- Fixture Plan (§17 Verification Fixture) ----

def fixture_references(value: Any) -> list[str]:
	"""Every {{ fixtures.<name> }} name in a GUI Map node (strings inside dicts / lists, recursively)."""
	from .gui_map import REF_RE  # local import: gui_map imports this module
	out: list[str] = []
	if isinstance(value, str):
		out.extend(name for scope, name in REF_RE.findall(value) if scope == "fixtures")
	elif isinstance(value, dict):
		for v in value.values():
			out.extend(fixture_references(v))
	elif isinstance(value, list):
		for v in value:
			out.extend(fixture_references(v))
	return out


def fixture_plan(maps: Iterable[Any]) -> dict:
	"""The Fixture Plan of one Regression Run: every Checkpoint's own Fixture directories and the shared profiles.

	`maps` are loaded GuiMap objects. Paths are relative to the --fixtures root (§17 Per-Checkpoint Workspace layout); the
	Fixture Generator (generate.ts --plan <file> <new-empty-root>) builds them, the Tool never does."""
	fixtures: list[dict] = []
	profiles: dict[str, dict] = {}
	for gm in sorted(maps, key=lambda m: m.checkpoint_id):
		pre = gm.preconditions or {}
		fixture = fixture_name(pre.get("workspace"))
		profile = pre.get("profile") if fixture else None
		entries: list[tuple[str, str | None]] = []
		if fixture:
			entries.append((fixture, profile))
		for name in sorted(set(fixture_references(gm.raw.get("gui_map", {}).get("steps")))):
			if (name, None) not in entries:
				entries.append((name, None))
		for name, prof in entries:
			entry = {"checkpoint": gm.checkpoint_id, "fixture": name,
					 "path": f"{gm.checkpoint_id}/{working_directory_name(name, prof)}"}
			if prof:
				user_data = profile_directory_name(name, prof)
				entry["profile"] = {"name": prof, "path": user_data}
				profiles.setdefault(user_data, {"fixture": name, "name": prof, "path": user_data})
			fixtures.append(entry)
	return {"version": FIXTURE_PLAN_VERSION, "generator": FIXTURE_GENERATOR, "fixtures": fixtures,
			"profiles": [profiles[k] for k in sorted(profiles)]}
