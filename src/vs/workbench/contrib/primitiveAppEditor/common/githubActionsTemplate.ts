/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GitHub Actions Template Schema, Workflow body check and the Editor-wide Registry (github-actions.template-registry)
 *  Specification SSOT: docs/primitive-app-editor/GitHub Actions Template.md (3. Definition Schema, 4. Registry, 7. Directory Tree Projection, 8. README, 9. Validation)
 *--------------------------------------------------------------------------------------------*/

import { parse as parseYaml, YamlNode, YamlParseError } from '../../../../base/common/yaml.js';

/**
 * ```text
 * github_actions_template document (UTF-8 YAML 1.2, single document)
 *        -> Schema (3.1) + Workflow body (3.2) -> IGitHubActionsTemplate
 *        -> Editor-wide GitHub Actions Template Registry (built-in + user, 4)
 * ```
 *
 * The Registry is separate from the Deploy Template Registry (`deploy-templates/`), the Application
 * Registry, `project.sqlite`, `build.configuration.json` and the project `config/`: it shares neither the
 * storage nor the id space with them. A Template carries a fixed Workflow body (no parameters / variable
 * substitution); the user edits the scaffolded file afterwards. This module is pure: nothing is written.
 */

// #region Schema (3.1)

export const enum GitHubActionsTemplateOrigin {
	Builtin = 'builtin',
	User = 'user',
}

export interface IGitHubActionsTemplate {
	readonly id: string;
	readonly label: string;
	/** `''` when omitted. */
	readonly description: string;
	/** The default Scaffold file name. */
	readonly workflow_file: string;
	/** The Workflow body, LF normalized and ending with exactly one line break (3.2). */
	readonly workflow: string;
	/** Markdown for the Application README (8); `''` when omitted. */
	readonly readme_example: string;
}

export class GitHubActionsTemplateValidationError extends Error {
	constructor(readonly path: string, readonly reason: string) {
		super(`Primitive App Editor GitHub Actions Template (${path}): ${reason}`);
		this.name = 'GitHubActionsTemplateValidationError';
	}
}

function fail(path: string, reason: string): never {
	throw new GitHubActionsTemplateValidationError(path, reason);
}

export const GITHUB_ACTIONS_TEMPLATE_ID = /^[a-z][a-z0-9-]{0,62}$/;
/**
 * The Workflow file name (3.1). This pattern alone decides: it allows no path separator and starts with a letter or
 * digit, so `.` / `..` segments and hidden files are impossible; consecutive dots inside a name (`a..b.yml`) are allowed.
 */
export const GITHUB_ACTIONS_WORKFLOW_FILE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}\.(yml|yaml)$/;

const ROOT_KEY = 'github_actions_template';
const REQUIRED_KEYS: readonly string[] = ['id', 'label', 'workflow_file', 'workflow'];
const OPTIONAL_KEYS: readonly string[] = ['description', 'readme_example'];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function requireString(path: string, value: unknown): string {
	if (typeof value !== 'string') {
		fail(path, 'must be a string');
	}
	return value;
}

function normalizeLineBreaks(value: string): string {
	return value.replace(/\r\n?/g, '\n');
}

/**
 * Validates the content of a `github_actions_template` document (already parsed to plain values). Unknown keys at
 * every level, missing required keys and type errors are rejected with their Key Path.
 */
export function createGitHubActionsTemplate(input: unknown): IGitHubActionsTemplate {
	if (!isPlainRecord(input)) {
		fail('document', 'the document root must be a mapping');
	}
	for (const key of Object.keys(input)) {
		if (key !== ROOT_KEY) {
			fail(key, 'unknown key');
		}
	}
	if (!Object.prototype.hasOwnProperty.call(input, ROOT_KEY)) {
		fail(ROOT_KEY, 'required key is missing');
	}
	const body = input[ROOT_KEY];
	if (!isPlainRecord(body)) {
		fail(ROOT_KEY, 'must be a mapping');
	}
	for (const key of Object.keys(body)) {
		if (!REQUIRED_KEYS.includes(key) && !OPTIONAL_KEYS.includes(key)) {
			fail(`${ROOT_KEY}.${key}`, 'unknown key');
		}
	}
	for (const key of REQUIRED_KEYS) {
		if (!Object.prototype.hasOwnProperty.call(body, key)) {
			fail(`${ROOT_KEY}.${key}`, 'required key is missing');
		}
	}
	const id = requireString(`${ROOT_KEY}.id`, body.id);
	if (!GITHUB_ACTIONS_TEMPLATE_ID.test(id)) {
		fail(`${ROOT_KEY}.id`, `'${id}' does not match ${GITHUB_ACTIONS_TEMPLATE_ID.source}`);
	}
	const label = requireString(`${ROOT_KEY}.label`, body.label);
	if (label.length < 1 || label.length > 128 || /[\r\n]/.test(label)) {
		fail(`${ROOT_KEY}.label`, 'must be 1..128 characters without line breaks');
	}
	const description = body.description === undefined ? '' : requireString(`${ROOT_KEY}.description`, body.description);
	const workflowFile = requireString(`${ROOT_KEY}.workflow_file`, body.workflow_file);
	if (!GITHUB_ACTIONS_WORKFLOW_FILE.test(workflowFile)) {
		fail(`${ROOT_KEY}.workflow_file`, `'${workflowFile}' does not match ${GITHUB_ACTIONS_WORKFLOW_FILE.source}`);
	}
	const workflow = checkWorkflowBody(`${ROOT_KEY}.workflow`, requireString(`${ROOT_KEY}.workflow`, body.workflow));
	const readmeExample = body.readme_example === undefined ? '' : normalizeLineBreaks(requireString(`${ROOT_KEY}.readme_example`, body.readme_example));
	return Object.freeze({ id, label, description, workflow_file: workflowFile, workflow, readme_example: readmeExample });
}

// #endregion

// #region Workflow body (3.2)

function parseErrors(text: string): readonly YamlParseError[] {
	const errors: YamlParseError[] = [];
	parseYaml(text, errors);
	return errors;
}

/**
 * The minimal Workflow body check (3.2) and its normalization: a single YAML document whose root is a mapping with
 * `on`, `jobs` (a non-empty mapping) and `permissions`; line breaks normalized to LF and exactly one trailing line
 * break. This is not a GitHub Actions Schema validation and does not guarantee the Workflow runs.
 *
 * @returns the normalized body (the bytes the Scaffold writes)
 */
export function checkWorkflowBody(path: string, workflow: string): string {
	const normalized = `${normalizeLineBreaks(workflow).replace(/\n+$/, '')}\n`;
	if (normalized.trim() === '') {
		fail(path, 'the Workflow body is empty');
	}
	let content = false;
	for (const [index, line] of normalized.split('\n').entries()) {
		if (line === '...' || line.startsWith('... ')) {
			fail(`${path} (line ${index + 1})`, 'multiple YAML documents are not allowed');
		}
		if (line === '---' || line.startsWith('--- ')) {
			if (content) {
				fail(`${path} (line ${index + 1})`, 'multiple YAML documents are not allowed');
			}
			continue;
		}
		if (line.trim() !== '' && !line.trimStart().startsWith('#')) {
			content = true;
		}
	}
	// An empty mapping value (`workflow_dispatch:`) is a YAML 1.2 null, which the Workflow syntax uses; the parser
	// reports it as `missing-value` while still producing the empty node, so that code alone is not an error here.
	const errors = parseErrors(normalized).filter(error => error.code !== 'missing-value');
	const node = parseYaml(normalized, []);
	if (errors.length > 0 || !node) {
		fail(path, `is not a valid YAML document: ${errors.length > 0 ? errors.map(error => error.message).join('; ') : 'empty document'}`);
	}
	if (node.type !== 'map') {
		fail(path, 'the Workflow root must be a mapping');
	}
	const keys = node.properties.map(property => property.key.value);
	for (const key of ['on', 'jobs', 'permissions']) {
		if (!keys.includes(key)) {
			fail(`${path}.${key}`, 'required Workflow key is missing');
		}
	}
	const jobs = node.properties.find(property => property.key.value === 'jobs')!.value;
	if (jobs.type !== 'map' || jobs.properties.length === 0) {
		fail(`${path}.jobs`, 'must be a mapping with at least one job');
	}
	return normalized;
}

// #endregion

// #region Document boundary / reader / writer

function nodeToValue(node: YamlNode): unknown {
	switch (node.type) {
		case 'map': {
			const result: Record<string, unknown> = {};
			for (const { key, value } of node.properties) {
				result[key.value] = nodeToValue(value);
			}
			return result;
		}
		case 'sequence':
			return node.items.map(nodeToValue);
		case 'scalar': {
			if (node.format !== 'none') {
				return node.value;
			}
			if (node.value === 'true') {
				return true;
			}
			if (node.value === 'false') {
				return false;
			}
			if (node.value === 'null' || node.value === '~') {
				return null;
			}
			if (/^-?\d+(\.\d+)?$/.test(node.value)) {
				return Number(node.value);
			}
			return node.value;
		}
	}
}

/**
 * Rejects multiple documents, anchors / aliases / merge keys and explicit tags in the Template document (3.1). An
 * anchor (`&name`) / alias (`*name`) / explicit tag (`!tag`, `!!type`, `!<...>`) is only recognised at a node start:
 * the line start after indentation, after `: ` of a mapping value, after `- ` of a block sequence, after `? ` of an
 * explicit key and after `[` / `{` / `,` of a flow collection (with optional spaces). `&` / `*` / `!` inside a plain
 * scalar (`description: R & D tools`) are part of the value (YAML 1.2, Issue #350). Quoted scalars, block scalars
 * (`workflow` / `readme_example`: text, not document structure; the Workflow body gets its own check, 3.2) and
 * comments are not inspected. Comments are allowed (they are not preserved on write).
 */
function checkDocumentBoundary(text: string): void {
	let content = false;
	let blockIndent: number | undefined;
	let quote: string | undefined;
	let flowDepth = 0;
	const isBlank = (char: string | undefined) => char === undefined || char === ' ' || char === '\t';
	for (const [index, line] of text.split('\n').entries()) {
		const at = `document (line ${index + 1})`;
		const indent = line.length - line.trimStart().length;
		if (blockIndent !== undefined) {
			if (line.trim() === '' || indent > blockIndent) {
				continue;
			}
			blockIndent = undefined;
		}
		const trimmed = line.trim();
		if (quote === undefined) {
			if (trimmed === '' || trimmed.startsWith('#')) {
				continue;
			}
			if (trimmed === '---' || trimmed.startsWith('--- ') || trimmed === '...') {
				if (content || trimmed === '...') {
					fail(at, 'multiple YAML documents are not allowed');
				}
				continue;
			}
		}
		content = true;
		if (/(^|[\s{,\-])<<\s*:/.test(trimmed)) {
			fail(at, `merge key '<<' is not allowed`);
		}
		let nodeStart = quote === undefined;
		for (let i = quote === undefined ? indent : 0; i < line.length; i++) {
			const char = line[i];
			if (quote !== undefined) {
				if (char === '\\' && quote === '"') {
					i++;
				} else if (char === quote) {
					if (quote === '\'' && line[i + 1] === '\'') {
						i++;
					} else {
						quote = undefined;
					}
				}
				continue;
			}
			if (nodeStart) {
				if (isBlank(char)) {
					continue;
				}
				if (char === '#') {
					break;
				}
				if (char === '&' || char === '*' || char === '!') {
					fail(at, `'${char}' (anchor / alias / tag) is not allowed at a node start`);
				}
				if ((char === '-' || char === '?') && flowDepth === 0 && isBlank(line[i + 1])) {
					continue;
				}
				if (char === '"' || char === '\'') {
					quote = char;
					nodeStart = false;
					continue;
				}
				if (char === '[' || char === '{') {
					flowDepth++;
					continue;
				}
				if ((char === '|' || char === '>') && flowDepth === 0 && /^[|>][1-9+-]{0,2}\s*(#.*)?$/.test(line.slice(i))) {
					blockIndent = indent;
					break;
				}
				nodeStart = false;
			}
			if (char === '#' && isBlank(line[i - 1])) {
				break;
			}
			if (char === ':' && (isBlank(line[i + 1]) || (flowDepth > 0 && /[,\]}]/.test(line[i + 1])))) {
				nodeStart = true;
			} else if (flowDepth > 0 && char === ',') {
				nodeStart = true;
			} else if (flowDepth > 0 && (char === ']' || char === '}')) {
				flowDepth--;
			}
		}
	}
}

/** Parses a Template document (UTF-8 YAML 1.2 single document) and validates it with {@link createGitHubActionsTemplate}. */
export function parseGitHubActionsTemplate(text: string): IGitHubActionsTemplate {
	const normalized = normalizeLineBreaks(text.replace(/^\uFEFF/, ''));
	checkDocumentBoundary(normalized);
	const errors: YamlParseError[] = [];
	const node = parseYaml(normalized, errors);
	if (errors.length > 0 || !node) {
		fail('document', errors.length > 0 ? errors.map(error => error.message).join('; ') : 'empty document');
	}
	return createGitHubActionsTemplate(nodeToValue(node));
}

function quoted(value: string): string {
	return JSON.stringify(value);
}

/** A literal block scalar (`|`) of `value` at `indent`, with the indentation / chomping indicators the text needs. */
function literalBlock(value: string, indent: string): string {
	const trailing = /\n*$/.exec(value)![0].length;
	const chomping = trailing === 0 ? '-' : trailing === 1 ? '' : '+';
	const lines = value.slice(0, value.length - trailing).split('\n');
	const indicator = /^[ \t]/.test(lines[0]) || (lines[0] === '' && lines.length > 1) ? '2' : '';
	const body = [...lines, ...new Array<string>(Math.max(0, trailing - 1)).fill('')].map(line => line === '' ? '' : `${indent}${line}`);
	return `|${indicator}${chomping}\n${body.join('\n')}`;
}

/**
 * Deterministic writer (3.1): the key order of the Key table, 2 space indent, `workflow` / `readme_example` as literal
 * block scalars, optional keys only when not empty. The same Definition always yields the same bytes; comments are
 * not preserved.
 */
export function serializeGitHubActionsTemplate(template: IGitHubActionsTemplate): string {
	const lines: string[] = [
		`${ROOT_KEY}:`,
		`  id: ${template.id}`,
		`  label: ${quoted(template.label)}`,
	];
	if (template.description !== '') {
		lines.push(`  description: ${quoted(template.description)}`);
	}
	lines.push(`  workflow_file: ${quoted(template.workflow_file)}`);
	lines.push(`  workflow: ${literalBlock(template.workflow, '    ')}`);
	if (template.readme_example !== '') {
		lines.push(`  readme_example: ${literalBlock(template.readme_example, '    ')}`);
	}
	return `${lines.join('\n')}\n`;
}

/** The content of `github_actions_template` of a Template (a duplicate / an Editor draft starts from this). */
export function gitHubActionsTemplateBody(template: IGitHubActionsTemplate): Record<string, unknown> {
	const body: Record<string, unknown> = { id: template.id, label: template.label };
	if (template.description !== '') {
		body.description = template.description;
	}
	body.workflow_file = template.workflow_file;
	body.workflow = template.workflow;
	if (template.readme_example !== '') {
		body.readme_example = template.readme_example;
	}
	return body;
}

// #endregion

// #region Built-in Template: directory-tree-projection (7, 8)

export const BUILTIN_DIRECTORY_TREE_PROJECTION_ID = 'directory-tree-projection';

/** The only external Action, pinned by its full commit SHA (7.1). */
export const DIRECTORY_TREE_PROJECTION_CHECKOUT_ACTION = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
export const DIRECTORY_TREE_PROJECTION_CHECKOUT_VERSION = 'v7.0.1';

/** The `name` of the step that runs the generation script (7.2 / 7.3). */
export const DIRECTORY_TREE_PROJECTION_STEP = 'Project directory tree';

/**
 * The generation / update script (7.2 / 7.3). It runs under `bash -eo pipefail` with `BRANCH` = the default branch,
 * uses only the runner's `bash` / `git` / `python3`, reads only `git ls-tree` of the latest default-branch commit `P`,
 * commits `directory.json` only when it changed (parent `P`, author github-actions[bot]) and pushes without force,
 * regenerating from the newer tip after a non-fast-forward rejection (at most 5 attempts).
 */
const DIRECTORY_TREE_PROJECTION_SCRIPT = String.raw`set -euo pipefail
if [ -z "$(printenv BRANCH || true)" ]; then echo '::error::directory-tree-projection: BRANCH (the default branch) is required'; exit 1; fi
export LC_ALL=C
export GIT_AUTHOR_NAME='github-actions[bot]' GIT_AUTHOR_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
attempt=1
while :; do
	# P = the latest commit of the default branch (not the event commit), fetched with depth 1 and checked out detached
	git fetch --quiet --no-tags --depth=1 origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
	git checkout --quiet --force --detach "refs/remotes/origin/$BRANCH"
	parent="$(git rev-parse HEAD)"
	git ls-tree -r -z --full-tree "$parent" > "$work/tree"
	python3 - "$work/tree" "$work/directory.json" <<'PY'
import json, sys
types = {"100644": "file", "100755": "file", "120000": "symlink", "160000": "submodule"}
root = {"name": "", "path": ".", "type": "directory", "children": {}}
with open(sys.argv[1], "rb") as listing:
	records = listing.read().split(b"\0")
for record in records:
	if not record:
		continue
	meta, raw = record.split(b"\t", 1)
	mode = meta.split(b" ", 1)[0].decode("ascii")
	try:
		path = raw.decode("utf-8")
	except UnicodeDecodeError:
		sys.exit("directory-tree-projection: a path is not valid UTF-8: %r" % raw)
	if path == "directory.json":
		continue
	if mode not in types:
		sys.exit("directory-tree-projection: unsupported mode %s of %s" % (mode, path))
	parts = path.split("/")
	node = root
	for depth, name in enumerate(parts[:-1]):
		child = node["children"].get(name)
		if child is None:
			child = {"name": name, "path": "/".join(parts[:depth + 1]), "type": "directory", "children": {}}
			node["children"][name] = child
		node = child
	node["children"][parts[-1]] = {"name": parts[-1], "path": path, "type": types[mode]}
def emit(node):
	result = {"name": node["name"], "path": node["path"], "type": node["type"]}
	if node["type"] == "directory":
		result["children"] = [emit(node["children"][name]) for name in sorted(node["children"])]
	return result
document = {"format": "primitive-app-editor.directory-tree", "version": 1, "root": emit(root)}
with open(sys.argv[2], "w", encoding="utf-8", newline="\n") as output:
	output.write(json.dumps(document, ensure_ascii=False, indent=2) + "\n")
PY
	if [ "$(git cat-file -t "$parent:directory.json" 2>/dev/null || true)" = blob ] && git cat-file blob "$parent:directory.json" | cmp -s - "$work/directory.json"; then
		echo "directory.json is up to date at $parent; nothing to commit"
		exit 0
	fi
	blob="$(git hash-object -w "$work/directory.json")"
	GIT_INDEX_FILE="$work/index" git read-tree "$parent"
	GIT_INDEX_FILE="$work/index" git update-index --add --cacheinfo "100644,$blob,directory.json"
	tree="$(GIT_INDEX_FILE="$work/index" git write-tree)"
	commit="$(git commit-tree "$tree" -p "$parent" -m 'Update directory.json')"
	if git push --porcelain origin "$commit:refs/heads/$BRANCH" > "$work/push" 2>&1; then
		echo "directory.json updated: $commit (parent $parent)"
		exit 0
	fi
	cat "$work/push"
	if ! grep -Eq '^!.*\((fetch first|non-fast-forward)\)' "$work/push"; then
		echo "::error::directory-tree-projection: the push of directory.json was rejected (branch protection or another reason); directory.json was not updated"
		exit 1
	fi
	if [ "$attempt" -ge 5 ]; then
		echo "::error::directory-tree-projection: the push was rejected as non-fast-forward $attempt times; a queued run projects the newer state"
		exit 1
	fi
	echo "the default branch moved (non-fast-forward); regenerating from the newer tip"
	attempt=$((attempt + 1))
done
`;

function indentBlock(text: string, indent: string): string {
	return text.replace(/\n$/, '').split('\n').map(line => line === '' ? '' : `${indent}${line}`).join('\n');
}

/**
 * 7.1 job `if`: only default-branch runs by a non-bot actor project the tree. The same condition selects the
 * fixed concurrency group, so runs whose job is skipped never enter it and cannot cancel a pending default-branch
 * run (Issue #349); they get a unique group through `github.run_id`.
 */
export const DIRECTORY_TREE_PROJECTION_JOB_CONDITION = `github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.actor != 'github-actions[bot]'`;

/** The built-in Workflow body (7.1 execution contract + the 7.2 / 7.3 script). */
export const DIRECTORY_TREE_PROJECTION_WORKFLOW = [
	'name: Directory Tree Projection',
	'on:',
	'  push:',
	'    paths-ignore:',
	'      - directory.json',
	'  workflow_dispatch:',
	'permissions: {}',
	'concurrency:',
	`  group: \${{ ${DIRECTORY_TREE_PROJECTION_JOB_CONDITION} && 'directory-tree-projection' || format('directory-tree-projection-{0}', github.run_id) }}`,
	'  cancel-in-progress: false',
	'jobs:',
	'  project:',
	`    if: ${DIRECTORY_TREE_PROJECTION_JOB_CONDITION}`,
	'    runs-on: ubuntu-24.04',
	'    timeout-minutes: 10',
	'    permissions:',
	'      contents: write',
	'    steps:',
	`      - uses: ${DIRECTORY_TREE_PROJECTION_CHECKOUT_ACTION} # ${DIRECTORY_TREE_PROJECTION_CHECKOUT_VERSION}`,
	'        with:',
	'          ref: ${{ github.event.repository.default_branch }}',
	'          fetch-depth: 1',
	`      - name: ${DIRECTORY_TREE_PROJECTION_STEP}`,
	'        shell: bash',
	'        env:',
	'          BRANCH: ${{ github.event.repository.default_branch }}',
	'        run: |',
	indentBlock(DIRECTORY_TREE_PROJECTION_SCRIPT, '          '),
	'',
].join('\n');

/** The Application README example (8). */
export const DIRECTORY_TREE_PROJECTION_README_EXAMPLE = [
	'## Directory Tree (directory.json)',
	'',
	// allow-any-unicode-next-line
	'`directory.json` はdefault branchへのpushごとにGitHub Actions (`.github/workflows/directory-tree-projection.yml`) が更新する、Git管理下のDirectory Treeの参照用Projectionです。正本はRepositoryのtreeであり、手動で編集しません。default branchがpushを禁止する保護規則を持つ場合は更新されません。',
	'',
	// allow-any-unicode-next-line
	'- 構造: `{"format": "primitive-app-editor.directory-tree", "version": 1, "root": <node>}`。nodeは `name` / `path` (root相対) / `type` (`directory` | `file` | `symlink` | `submodule`) / `children` (directoryのみ)。',
	'',
	'```bash',
	// allow-any-unicode-next-line
	'# すべてのdirectory',
	`jq -r '.. | objects | select(.type == "directory") | .path' directory.json`,
	// allow-any-unicode-next-line
	'# 指定directory直下の項目 (種別と名前)',
	`jq -r --arg d src '.. | objects | select(.path == $d) | .children[] | "\\(.type)\\t\\(.name)"' directory.json`,
	// allow-any-unicode-next-line
	'# 指定directory配下のすべてのfile',
	`jq -r --arg d src '.. | objects | select(.type == "file" and (.path | startswith($d + "/"))) | .path' directory.json`,
	// allow-any-unicode-next-line
	'# 名前でpathを探す',
	`jq -r --arg n main.ts '.. | objects | select(.name == $n) | .path' directory.json`,
	'```',
	'',
].join('\n');

/** The built-in Template (read-only, never written to the store). */
export const BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE: IGitHubActionsTemplate = createGitHubActionsTemplate({
	[ROOT_KEY]: {
		id: BUILTIN_DIRECTORY_TREE_PROJECTION_ID,
		label: 'Directory Tree Projection',
		description: 'Push to the default branch updates directory.json with the Git tree',
		workflow_file: 'directory-tree-projection.yml',
		workflow: DIRECTORY_TREE_PROJECTION_WORKFLOW,
		readme_example: DIRECTORY_TREE_PROJECTION_README_EXAMPLE,
	},
});

const BUILTIN_TEMPLATES: readonly IGitHubActionsTemplate[] = [BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE];

export const BUILTIN_GITHUB_ACTIONS_TEMPLATE_IDS: readonly string[] = BUILTIN_TEMPLATES.map(template => template.id);

// #endregion

// #region Editor-wide GitHub Actions Template Registry (4)

/** One Registry entry: a Valid Template, or an `Invalid` document listed with its diagnostic (never selectable; delete only). */
export interface IGitHubActionsTemplateRegistryEntry {
	/** The Template id, or the document's `source` name when no id could be read. */
	readonly id: string;
	readonly origin: GitHubActionsTemplateOrigin;
	readonly valid: boolean;
	readonly template?: IGitHubActionsTemplate;
	/** The Key Path and reason of an Invalid entry. */
	readonly path?: string;
	readonly diagnostic?: string;
}

/** A user-registered Template document as the store hands it over (`source` = the storage name, `<source>.yml`). */
export interface IGitHubActionsTemplateDocument {
	readonly source: string;
	readonly text: string;
}

export interface IGitHubActionsTemplateRegistry {
	/** Built-in first, then user-registered in the given order. */
	readonly entries: readonly IGitHubActionsTemplateRegistryEntry[];
	/** Exact-match resolution of an id; there is no priority between origins (ids are unique). */
	resolve(id: string): IGitHubActionsTemplateRegistryEntry | undefined;
	/** The Templates a Scaffold can pick: registered and Valid. */
	selectable(): readonly IGitHubActionsTemplate[];
}

/** The `id` of a Template document without validating it (to name an Invalid document); `undefined` when none can be read. */
export function readGitHubActionsTemplateDocumentId(text: string): string | undefined {
	return /^ {2}id:\s*["']?([a-z][a-z0-9-]{0,62})["']?\s*(#.*)?$/m.exec(text)?.[1];
}

/**
 * Reads the Registry: the built-in Templates plus the user documents. Every document gets the same validation; ids
 * are unique and a user Template never shadows a built-in id (it is listed `Invalid`). Pure: nothing is written.
 */
export function createGitHubActionsTemplateRegistry(userDocuments: readonly IGitHubActionsTemplateDocument[] = []): IGitHubActionsTemplateRegistry {
	const entries: IGitHubActionsTemplateRegistryEntry[] = [];
	const taken = new Set<string>();
	for (const template of BUILTIN_TEMPLATES) {
		taken.add(template.id);
		entries.push(Object.freeze({ id: template.id, origin: GitHubActionsTemplateOrigin.Builtin, valid: true, template }));
	}
	for (const document of userDocuments) {
		try {
			const template = parseGitHubActionsTemplate(document.text);
			if (taken.has(template.id)) {
				fail(`${ROOT_KEY}.id`, BUILTIN_GITHUB_ACTIONS_TEMPLATE_IDS.includes(template.id) ? `'${template.id}' is a reserved built-in id` : `'${template.id}' is already registered (ids are unique)`);
			}
			taken.add(template.id);
			entries.push(Object.freeze({ id: template.id, origin: GitHubActionsTemplateOrigin.User, valid: true, template }));
		} catch (error) {
			const path = error instanceof GitHubActionsTemplateValidationError ? error.path : 'document';
			const reason = error instanceof GitHubActionsTemplateValidationError ? error.reason : error instanceof Error ? error.message : String(error);
			entries.push(Object.freeze({ id: readGitHubActionsTemplateDocumentId(document.text) ?? document.source, origin: GitHubActionsTemplateOrigin.User, valid: false, path, diagnostic: reason }));
		}
	}
	Object.freeze(entries);
	return Object.freeze({
		entries,
		resolve: (id: string) => entries.find(entry => entry.valid && entry.id === id) ?? entries.find(entry => entry.id === id),
		selectable: () => entries.flatMap(entry => entry.valid && entry.template ? [entry.template] : []),
	});
}

// #endregion
