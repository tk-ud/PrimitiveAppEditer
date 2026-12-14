"""Playwright (CDP attach) driver and UI Marker resolver (GUI Debug Tool.md §6 / §8).

Locators: part / view / status -> DOM id, marker -> data-pae-marker, role -> ARIA role + accessible name,
css -> justified selector. No image recognition, no coordinates, no positional selection of ambiguous candidates.
`item.identity` matches the target element's `data-pae-item` exactly; `item.text` matches the normalized text exactly.
"""

from __future__ import annotations

import os
import re
import time
from typing import Any
from urllib.parse import urlsplit

from .expectations import normalize_text
from .runner import ConnectionLost, DriverError
from .workspace import folder_from_uri

# Read-only observation of the window configuration the sandbox preload exposes (`globalThis.vscode.context`):
# the opened folder (workspace) and the user-data-dir. No Workbench state is changed.
_CONTEXT_JS = """() => {
	const c = globalThis.vscode && globalThis.vscode.context && globalThis.vscode.context.configuration && globalThis.vscode.context.configuration();
	if (!c) { return null; }
	const w = c.workspace;
	return { workspace_uri: (w && w.uri) ? w.uri : null, multi_root: !!(w && w.configPath), user_data_dir: c.userDataDir || null,
		home_dir: c.homeDir || null };
}"""
# Navigation identity of the current document (Window Reload Step, §10). Read-only.
_DOCUMENT_JS = "() => String(performance.timeOrigin)"
OPEN_FOLDER_COMMAND = "File: Open Folder..."  # Code OSS workbench.action.files.openFolder (en)
# Command Palette candidates (GUI Debug Tool.md §9 Action command の候補選択), read-only from the Code OSS-owned Quick Input
# DOM: the open widget's input value and, per rendered list row, the label of its first line (the IconLabel name; not the
# description, keybinding, separator or detail). null while the widget is hidden.
_QUICK_INPUT_ROW = ".quick-input-widget .quick-input-list .monaco-list-row"
# The entry label (IconLabel name of the entry's first row); description / detail / keybinding are not part of the label.
_QUICK_INPUT_LABEL = ".quick-input-list-row > .monaco-icon-label .monaco-icon-name-container"
_QUICK_INPUT_JS = """() => {
	const w = document.querySelector('.quick-input-widget');
	if (!w || getComputedStyle(w).display === 'none') { return null; }
	const input = w.querySelector('.quick-input-box input');
	const labels = Array.from(w.querySelectorAll('.quick-input-list .monaco-list-row')).map(r => {
		const n = r.querySelector('.quick-input-list-row > .monaco-icon-label .monaco-icon-name-container');
		return n ? (n.innerText || n.textContent || '') : '';
	});
	return { input: input ? input.value : null, labels, focused: !!input && document.activeElement === input };
}"""
# Command Palette 確認 (GUI Debug Tool.md §9 Action command の Command Palette 確認): enters the value into the Quick Input
# input element in one page task, only while the widget is shown and that input holds focus (document.activeElement).
# Nothing is dispatched as a page-wide key event, so no character can reach an Editor that took the focus. The Command
# mode prefix '>' is kept; one `input` event lets the Quick Input filter its list (Code OSS InputBox listens to it).
_QUICK_INPUT_ENTER_JS = """(value) => {
	const w = document.querySelector('.quick-input-widget');
	if (!w || getComputedStyle(w).display === 'none') { return 'closed'; }
	const input = w.querySelector('.quick-input-box input');
	if (!input || document.activeElement !== input) { return 'unfocused'; }
	input.value = '>' + value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	return 'entered';
}"""
# Checkpoint間の未保存Editorの分離 (GUI Debug Tool.md §17): Code OSS Editor tabs showing the dirty state (`.tab.dirty`), read-only.
# A tab's resource is read from its label: the tab IconLabel `aria-label` is the editor's long title (the LabelService URI label:
# the file path, `~`-tildified under the user home; ` • <decoration tooltip>` may follow). Dirty editors are always pinned
# (Code OSS editorGroupView onDidChangeEditorDirty), so their long title is a string. Untitled editors carry their name only.
_EDITOR_TAB = ".tabs-container > .tab"
_EDITOR_TAB_LABEL = ".monaco-icon-label"
_DIRTY_TABS_JS = """() => Array.from(document.querySelectorAll('.tabs-container > .tab.dirty')).map(t => {
	const l = t.querySelector('.monaco-icon-label');
	return l ? (l.getAttribute('aria-label') || '') : '';
})"""
REVERT_AND_CLOSE_COMMAND = "View: Revert and Close Editor"  # Code OSS workbench.action.revertAndCloseActiveEditor (en)
_LABEL_DECORATION_SEPARATOR = " • "  # labels.ts appends ` • <decoration tooltip>` to the title
_COMMAND_MIN_CLICK_MS = 500
_COMMAND_POLL_MS = 50
_OPEN_FOLDER_COMMAND_TIMEOUT_MS = 5000  # Command Palette confirmation + entry lookup for Open Folder (the default step timeout)

_CONNECTION_HINTS = ("Target closed", "Target page, context or browser has been closed", "Connection closed", "has been disconnected", "Browser has been closed")


def _is_workbench_url(url: str) -> bool:
	# workbench.html (packaged) and workbench-dev.html (scripts/code.*), with or without query / fragment
	path = urlsplit(url).path
	return "workbench" in path and path.endswith(".html")


def _label_pattern(label: str) -> "re.Pattern[str]":
	"""Whole-text match of a whitespace-normalized label: each run of whitespace in the label matches any whitespace run."""
	return re.compile(r"^\s*" + r"\s+".join(re.escape(w) for w in label.split(" ")) + r"\s*$")


def editor_label_path(label: str, home_dir: str | None) -> str | None:
	"""Editor tab label (LabelService URI label) -> absolute local path, or None when it is not a local file path."""
	text = label.split(_LABEL_DECORATION_SEPARATOR, 1)[0].strip()
	if text == "~" or text.startswith(("~/", "~\\")):
		if not home_dir:
			return None
		return os.path.join(home_dir, text[2:]) if len(text) > 1 else home_dir
	if text.startswith("/") or re.match(r"^[A-Za-z]:[\\/]", text):
		return text
	return None


def _css_attr(value: str) -> str:
	return value.replace("\\", "\\\\").replace('"', '\\"')


class PlaywrightDriver:
	def __init__(self, host: str = "127.0.0.1", port: int = 9222):
		if host not in ("127.0.0.1", "localhost", "::1"):
			raise ValueError("CDP endpoint must be bound to localhost (GUI Debug Tool.md §6)")
		self.host, self.port = host, port
		self._pw = None
		self._browser = None
		self.page = None
		self.window_filter: str | None = None

	# ---- connection ----
	def connect(self, window: str | None = None) -> None:
		from playwright.sync_api import sync_playwright  # lazy: GUI-independent parts need no Playwright
		try:
			self._pw = sync_playwright().start()
			self._browser = self._pw.chromium.connect_over_cdp(f"http://{self.host}:{self.port}")
		except Exception as e:
			self.disconnect()
			raise ConnectionLost(f"CDP connect failed on {self.host}:{self.port}: {e}") from e
		self.window_filter = window
		self.select_window(window)

	def disconnect(self) -> None:
		for closer in (lambda: self._browser and self._browser.close(), lambda: self._pw and self._pw.stop()):
			try:
				closer()
			except Exception:
				pass
		self._pw = self._browser = self.page = None

	def workbench_pages(self) -> list[Any]:
		pages = [p for ctx in (self._browser.contexts if self._browser else []) for p in ctx.pages]
		return [p for p in pages if _is_workbench_url(p.url)]

	def select_window(self, window: str | None) -> Any:
		pages = self.workbench_pages()
		if window:
			pages = [p for p in pages if window in (p.title() or "") or window in p.url]
		self.page = pages[0] if len(pages) >= 1 else None
		if len(pages) > 1:
			self.page = None  # multiple windows: explicit selection required
		return self.page

	def check_window(self, window: str | None) -> str | None:
		try:
			if self._browser is None:
				raise ConnectionLost("not connected")
			pages = self.workbench_pages()
			if window:
				pages = [p for p in pages if window in (p.title() or "") or window in p.url]
			if not pages:
				return f"no Workbench window matching '{window or 'workbench.html'}'"
			if len(pages) > 1:
				return f"{len(pages)} Workbench windows match; select the target window explicitly"
			self.page = pages[0]
			return None
		except ConnectionLost:
			raise
		except Exception as e:
			self._raise(e)

	# ---- workspace (§17 Per-Checkpoint Workspace) ----
	def workbench_context(self) -> dict:
		if self.page is None:
			raise ConnectionLost("no Workbench page selected")
		try:
			info = self.page.evaluate(_CONTEXT_JS)
		except Exception as e:
			self._raise(e)
		if not info:
			return {"folder": None, "user_data_dir": None}
		folder = None if info.get("multi_root") else folder_from_uri(info.get("workspace_uri"))
		return {"folder": folder, "user_data_dir": info.get("user_data_dir")}

	# ---- Checkpoint間の未保存Editorの分離 (§17) ----
	def dirty_editors(self) -> list[dict]:
		"""Dirty Code OSS Editor tabs: [{"label": tab label (its identity), "path": local file path or None}] (read-only).

		`path` is None when the label is not a local file path (untitled / other resources)."""
		if self.page is None:
			raise ConnectionLost("no Workbench page selected")
		try:
			labels = self.page.evaluate(_DIRTY_TABS_JS)
			home = (self.page.evaluate(_CONTEXT_JS) or {}).get("home_dir")
		except Exception as e:
			self._raise(e)
		return [{"label": label, "path": editor_label_path(label, home)} for label in labels]

	def revert_and_close_editor(self, label: str, timeout_ms: int = 5000) -> None:
		"""Close one dirty editor without saving: make the tab whose label is exactly `label` the active editor of the active
		group, then run 'View: Revert and Close Editor' through the confirmed Command Palette (§9 command action).

		The tab is resolved by its resource label, never by position / order (§8 Prohibited): 0 or 2+ tabs with this label,
		a tab that does not become the active editor, or an unconfirmed palette -> DriverError (nothing is reverted)."""
		if self.page is None:
			raise ConnectionLost("no Workbench page selected")
		try:
			tab = self.page.locator(_EDITOR_TAB).filter(has=self.page.locator(f'{_EDITOR_TAB_LABEL}[aria-label="{_css_attr(label)}"]'))
			count = tab.count()
			if count != 1:
				raise DriverError(f"{count} Editor tabs have the resource label {label!r} (exactly 1 required; nothing was reverted)")
			tab.click(timeout=timeout_ms)  # strict locator: 2+ tabs with this label at the click fail before anything is pressed
			deadline = time.monotonic() + timeout_ms / 1000.0
			while not tab.evaluate("t => t.classList.contains('active') && !!t.closest('.editor-group-container.active')"):
				if time.monotonic() >= deadline:
					raise DriverError(f"the Editor tab {label!r} did not become the active editor within {timeout_ms}ms (nothing was reverted)")
				self.page.wait_for_timeout(_COMMAND_POLL_MS)
			self._run_command(REVERT_AND_CLOSE_COMMAND, timeout_ms)
		except (ConnectionLost, DriverError):
			raise
		except Exception as e:
			self._raise(e)

	def open_folder(self, path: str, timeout_ms: int = _OPEN_FOLDER_COMMAND_TIMEOUT_MS) -> None:
		"""Workbench GUI Open Folder: Command Palette -> simple Open Folder dialog -> path -> Enter (the window reloads)."""
		if self.page is None:
			raise ConnectionLost("no Workbench page selected")
		# The 'File: Open Folder...' entry goes through the same Command Palette confirmation and exact-label selection as
		# the command action (§9 / §17): a palette that is not confirmed is a DriverError (workspace switch failed).
		try:
			self._run_command(OPEN_FOLDER_COMMAND, timeout_ms)
		except (ConnectionLost, DriverError):
			raise
		except Exception as e:
			self._raise(e)
		try:
			kb = self.page.keyboard
			self.page.wait_for_timeout(500)
			kb.press("ControlOrMeta+A")
			kb.insert_text(path.rstrip("/\\") + os.sep)
			self.page.wait_for_timeout(500)
			kb.press("Enter")
		except Exception as e:
			if "closed" in str(e) or "Navigat" in str(e):
				return  # the window started reloading for the new folder
			self._raise(e)

	# ---- Window Reload Step (§10) ----
	def document_token(self) -> str:
		"""Identity of the current Workbench document (read-only: its navigation time origin changes on every reload)."""
		if self.page is None:
			raise ConnectionLost("no Workbench page selected")
		try:
			return str(self.page.evaluate(_DOCUMENT_JS))
		except Exception as e:
			self._raise(e)

	def wait_navigation(self, token: str, timeout_ms: int) -> bool:
		"""True once the page left the recorded document (new document, or the old one torn down); False on timeout."""
		deadline = time.monotonic() + timeout_ms / 1000.0
		while True:
			try:
				if self.page is None or str(self.page.evaluate(_DOCUMENT_JS)) != token:
					return True
			except Exception:
				return True  # execution context destroyed / target closed: the document is navigating away
			if time.monotonic() >= deadline:
				return False
			time.sleep(0.1)

	def reconnect(self, window: str | None, timeout_ms: int) -> None:
		"""Re-establish CDP after the window reload and select the Workbench page again."""
		deadline = time.monotonic() + timeout_ms / 1000.0
		last: Exception | None = None
		time.sleep(1.0)  # let the reload start before the old target is re-read
		while True:
			self.disconnect()
			try:
				self.connect(window if window is not None else self.window_filter)
				if self.page is not None:
					self.page.wait_for_load_state("domcontentloaded", timeout=max(1000, int((deadline - time.monotonic()) * 1000)))
					return
				last = ConnectionLost("no unique Workbench page after reload")
			except ConnectionLost as e:
				last = e
			except Exception as e:  # page navigated / closed while waiting
				last = e
			if time.monotonic() >= deadline:
				raise ConnectionLost(f"CDP reconnect after workspace switch failed: {last}")
			time.sleep(0.5)

	def _raise(self, e: Exception):
		if any(h in str(e) for h in _CONNECTION_HINTS):
			raise ConnectionLost(str(e)) from e
		raise DriverError(str(e)) from e

	# ---- resolution ----
	def _locator(self, chain: list[dict], item: dict | None):
		loc: Any = self.page
		for part in chain:
			kind, value = part["kind"], part["value"]
			if kind in ("part", "view", "status"):
				loc = loc.locator(f'[id="{_css_attr(value)}"]')
			elif kind == "marker":
				loc = loc.locator(f'[data-pae-marker="{_css_attr(value)}"]')
			elif kind == "role":
				role, _, name = value.partition(":")
				loc = loc.get_by_role(role.strip(), name=name.strip(), exact=True)
			else:
				loc = loc.locator(value)
		if item and item.get("identity"):
			loc = loc.and_(self.page.locator(f'[data-pae-item="{_css_attr(item["identity"])}"]'))
		return loc

	def _matches(self, chain: list[dict], item: dict | None) -> tuple[Any, list[int]]:
		if self.page is None:
			raise ConnectionLost("no Workbench page selected")
		try:
			loc = self._locator(chain, item)
			text = item.get("text") if item else None
			if text is None:
				return loc, list(range(loc.count()))
			want = normalize_text(text)
			texts = loc.evaluate_all("els => els.map(e => e.innerText || e.textContent || '')")
			return loc, [i for i, t in enumerate(texts) if normalize_text(t) == want]
		except (ConnectionLost, DriverError):
			raise
		except Exception as e:
			self._raise(e)

	def count(self, chain: list[dict], item: dict | None) -> int:
		return len(self._matches(chain, item)[1])

	def observe(self, chain: list[dict], item: dict | None) -> dict:
		loc, idx = self._matches(chain, item)
		if len(idx) != 1:
			raise DriverError(f"observe requires a unique match, got {len(idx)}")
		el = loc.nth(idx[0])  # idx[0] is the single resolved candidate, not a positional choice
		try:
			info = el.evaluate("""e => ({
				focused: document.activeElement === e || e.contains(document.activeElement),
				text: e.innerText || e.textContent || '',
				input_value: ('value' in e) ? String(e.value) : null,
				attributes: Object.fromEntries(Array.from(e.attributes).map(a => [a.name, a.value])),
			})""")
			info["visible"] = el.is_visible()
			info["enabled"] = el.is_enabled()
			return info
		except Exception as e:
			self._raise(e)

	def item_ids(self, chain: list[dict]) -> set[str]:
		loc = self._locator(chain, None)
		try:
			return {v for v in loc.evaluate_all("els => els.map(e => e.getAttribute('data-pae-item'))") if v}
		except Exception as e:
			self._raise(e)

	# ---- operation ----
	def perform(self, action: str, chain: list[dict] | None, item: dict | None, value: Any, timeout_ms: int = 5000) -> None:
		try:
			if chain is not None:
				loc, idx = self._matches(chain, item)
				if len(idx) != 1:
					raise DriverError(f"{action} requires a unique target, got {len(idx)}")
				el = loc.nth(idx[0])
			if action == "click":
				el.click(timeout=5000)
			elif action == "double_click":
				el.dblclick(timeout=5000)
			elif action == "context_click":
				el.click(button="right", timeout=5000)
			elif action == "hover":
				el.hover(timeout=5000)
			elif action == "focus":
				el.focus(timeout=5000)
			elif action == "type":
				el.click(timeout=5000)
				el.press_sequentially(str(value))
			elif action == "insert":
				# One input event for the whole value (no keydown / keyup), so the focused control never sees
				# intermediate values (e.g. the Code OSS simple file dialog folder update per typed character).
				el.click(timeout=5000)
				self.page.keyboard.insert_text(str(value))
			elif action == "select":
				el.select_option(label=str(value))
			elif action == "press":
				self.page.keyboard.press(str(value))
			elif action == "command":
				self._run_command(str(value), timeout_ms)
			else:
				raise DriverError(f"unsupported action {action}")
		except (ConnectionLost, DriverError):
			raise
		except Exception as e:
			self._raise(e)

	def _run_command(self, value: str, timeout_ms: int) -> None:
		"""§9 Action command: open the Command Palette, confirm it (Command Palette 確認), enter `value` into its input, wait
		within the step timeout for the candidate list to hold exactly one entry whose whitespace-normalized label equals
		`value`, and run that entry (候補選択).

		Command Palette 確認: after F1, wait within the step timeout until the Code OSS Quick Input widget is shown AND its
		input element is document.activeElement; only then enter `value`, into that input element (never as page-wide key
		events). The input value must equal `value` ('>' removed, whitespace-normalized) with the focus still in the input
		before an entry is looked up. Not confirmed within the timeout, or the widget closed / the focus left the input
		after the entry -> the palette is closed, nothing is run (DriverError -> operation_error). No fixed sleep / retry.

		候補選択: the first / focused entry is never run by position (§8 Prohibited). 0 matches (timeout) or 2+ matches
		close the palette and run nothing (DriverError -> operation_error)."""
		want = normalize_text(value)
		self.page.keyboard.press("F1")
		deadline = time.monotonic() + timeout_ms / 1000.0
		# 1. Command Palette confirmation: widget shown and its input focused, then the value goes into that input only.
		while True:
			outcome = self.page.evaluate(_QUICK_INPUT_ENTER_JS, value)
			if outcome == "entered":
				break
			if time.monotonic() >= deadline:
				self._close_palette()
				if outcome == "closed":
					raise DriverError(f"command '{value}': the Command Palette did not open within {timeout_ms}ms (nothing was typed or run)")
				raise DriverError(f"command '{value}': the Command Palette input did not hold the focus within {timeout_ms}ms "
								  f"(focus: {self._active_element()}; nothing was typed or run)")
			self.page.wait_for_timeout(_COMMAND_POLL_MS)
		# 2. Candidate selection, while the entered value stays in the focused Quick Input.
		matches: list[int] = []
		while True:
			state = self.page.evaluate(_QUICK_INPUT_JS)
			if state is None or not state.get("focused"):
				lost = "closed" if state is None else f"lost the focus to {self._active_element()}"
				self._close_palette()
				raise DriverError(f"command '{value}': the Command Palette {lost} after the value was entered (nothing was run)")
			entered = normalize_text((state.get("input") or "").removeprefix(">"))
			if entered != want:
				self._close_palette()
				raise DriverError(f"command '{value}': the Command Palette input holds {state.get('input')!r}, not the value "
								  f"(nothing was run)")
			matches = [i for i, label in enumerate(state["labels"]) if normalize_text(label) == want]
			if len(matches) == 1:
				break
			if time.monotonic() >= deadline:
				self._close_palette()
				raise DriverError(f"command '{value}': {len(matches)} Command Palette entries have this label within {timeout_ms}ms "
								  f"(exactly 1 required; nothing was run)")
			self.page.wait_for_timeout(_COMMAND_POLL_MS)
		# The click target is bound to the label, never to the matched position (§8 Prohibited): Playwright re-resolves the
		# locator for every attempt, so a list re-rendered / re-sorted after the match still yields the entry with this label,
		# and a list holding 2+ entries with this label at the click is a strict-mode error before anything is pressed.
		row = self.page.locator(_QUICK_INPUT_ROW).filter(has=self.page.locator(_QUICK_INPUT_LABEL, has_text=_label_pattern(want)))
		remaining_ms = max(int((deadline - time.monotonic()) * 1000), _COMMAND_MIN_CLICK_MS)
		try:
			row.click(timeout=remaining_ms)
		except Exception as e:
			if any(h in str(e) for h in _CONNECTION_HINTS):
				raise ConnectionLost(str(e)) from e
			try:
				count = row.count()
			except Exception:
				count = -1
			self._close_palette()
			found = f"{count} Command Palette entries have this label" if count >= 0 else "the entry could not be resolved"
			raise DriverError(f"command '{value}': {found} at the click within {remaining_ms}ms (exactly 1 required; nothing was run)") from e

	def _active_element(self) -> str:
		"""Diagnostic description of document.activeElement (read-only)."""
		try:
			return str(self.page.evaluate("""() => { const e = document.activeElement; if (!e) { return 'none'; }
				return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).join('.') : ''); }"""))
		except Exception:
			return "unknown"

	def _close_palette(self) -> None:
		"""Escape, then wait (bounded) until the Quick Input widget is hidden, so the failed step leaves it closed."""
		self.page.keyboard.press("Escape")
		deadline = time.monotonic() + 2.0
		while self.page.evaluate(_QUICK_INPUT_JS) is not None and time.monotonic() < deadline:
			self.page.wait_for_timeout(_COMMAND_POLL_MS)

	def screenshot(self, path: str) -> None:
		if self.page is None:
			raise DriverError("no page for screenshot")
		self.page.screenshot(path=path)
