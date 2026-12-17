/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Directory Tree Projection real GitHub verification: reference projection
 *  (github-actions.directory-tree-verification, GitHub Actions Template.md 7.2 / 8)
 *
 *  An implementation of the 7.2 projection that is independent of the generation script (no Python), used to
 *  compute the directory.json expected for a commit from `git ls-tree -r -z --full-tree <commit>`, the flat
 *  (path, type) comparison with that listing, and the expected output of the 8 jq examples.
 *--------------------------------------------------------------------------------------------*/

export const DIRECTORY_TREE_FORMAT = 'primitive-app-editor.directory-tree';
export const DIRECTORY_TREE_FILE = 'directory.json';

export interface ITreeNode {
	readonly name: string;
	readonly path: string;
	readonly type: 'directory' | 'file' | 'symlink' | 'submodule';
	readonly children?: ITreeNode[];
}

const MODE_TYPES: Record<string, ITreeNode['type']> = { '100644': 'file', '100755': 'file', '120000': 'symlink', '160000': 'submodule' };

/** UTF-8 byte order = Unicode code point order (7.2 children order). */
function byName(a: ITreeNode, b: ITreeNode): number {
	return Buffer.compare(Buffer.from(a.name, 'utf8'), Buffer.from(b.name, 'utf8'));
}

/** One `git ls-tree -r -z --full-tree` record: mode and path (UTF-8 validated). */
export interface IListingEntry { readonly mode: string; readonly path: string }

export function parseListing(listing: Buffer): IListingEntry[] {
	const entries: IListingEntry[] = [];
	const decoder = new TextDecoder('utf-8', { fatal: true });
	let start = 0;
	while (start < listing.length) {
		let end = listing.indexOf(0, start);
		if (end < 0) { end = listing.length; }
		const record = listing.subarray(start, end);
		start = end + 1;
		if (record.length === 0) { continue; }
		const tab = record.indexOf(9);
		if (tab < 0) { throw new Error(`malformed ls-tree record: ${record.toString('latin1')}`); }
		const mode = record.subarray(0, record.indexOf(32)).toString('ascii');
		entries.push({ mode, path: decoder.decode(record.subarray(tab + 1)) });
	}
	return entries;
}

/** The 7.2 tree of a listing: directory.json itself excluded, directories derived from paths. */
export function projectTree(entries: readonly IListingEntry[]): ITreeNode {
	const root: ITreeNode = { name: '', path: '.', type: 'directory', children: [] };
	const directories = new Map<string, ITreeNode>([['.', root]]);
	for (const { mode, path } of entries) {
		if (path === DIRECTORY_TREE_FILE) { continue; }
		const type = MODE_TYPES[mode];
		if (!type) { throw new Error(`unsupported mode ${mode} of ${path}`); }
		const parts = path.split('/');
		let parent = root;
		for (let depth = 0; depth < parts.length - 1; depth++) {
			const directoryPath = parts.slice(0, depth + 1).join('/');
			let directory = directories.get(directoryPath);
			if (!directory) {
				directory = { name: parts[depth], path: directoryPath, type: 'directory', children: [] };
				directories.set(directoryPath, directory);
				parent.children!.push(directory);
			}
			parent = directory;
		}
		parent.children!.push({ name: parts[parts.length - 1], path, type });
	}
	for (const directory of directories.values()) {
		directory.children!.sort(byName);
	}
	return root;
}

/** The exact directory.json bytes 7.2 requires for `root` (key order, 2 space indent, LF, one trailing newline). */
export function serializeProjection(root: ITreeNode): string {
	return `${JSON.stringify({ format: DIRECTORY_TREE_FORMAT, version: 1, root }, undefined, 2)}\n`;
}

/** Pre-order traversal (the order of jq `..` over the document). */
export function preorder(root: ITreeNode): ITreeNode[] {
	const nodes: ITreeNode[] = [];
	const visit = (node: ITreeNode) => {
		nodes.push(node);
		node.children?.forEach(visit);
	};
	visit(root);
	return nodes;
}

/** Flat `<type>\t<path>` lines (sorted) of a projection document, for the JSON versus `git ls-tree` comparison. */
export function flattenDocument(document: unknown): string[] {
	const value = document as { format?: unknown; version?: unknown; root?: ITreeNode };
	if (value?.format !== DIRECTORY_TREE_FORMAT || value.version !== 1 || !value.root) {
		throw new Error('not a primitive-app-editor.directory-tree version 1 document');
	}
	return preorder(value.root).filter(node => node.path !== '.').map(node => `${node.type}\t${node.path}`).sort();
}

/** Flat `<type>\t<path>` lines (sorted) derived directly from `git ls-tree` (directories from path prefixes). */
export function flattenListing(entries: readonly IListingEntry[]): string[] {
	const lines = new Set<string>();
	for (const { mode, path } of entries) {
		if (path === DIRECTORY_TREE_FILE) { continue; }
		const parts = path.split('/');
		for (let depth = 1; depth < parts.length; depth++) {
			lines.add(`directory\t${parts.slice(0, depth).join('/')}`);
		}
		lines.add(`${MODE_TYPES[mode] ?? `unsupported:${mode}`}\t${path}`);
	}
	return [...lines].sort();
}

/** One jq example of the 8 readme_example: argv after `jq` (shell-unquoted), and the comment above it. */
export interface IJqExample {
	readonly title: string;
	readonly args: readonly string[];
}

/** Minimal POSIX shell word split for the example lines (single quotes, double quotes, plain words). */
function shellWords(line: string): string[] {
	const words: string[] = [];
	let current = '';
	let started = false;
	for (let index = 0; index < line.length; index++) {
		const char = line[index];
		if (char === '\'') {
			const end = line.indexOf('\'', index + 1);
			if (end < 0) { throw new Error(`unterminated quote: ${line}`); }
			current += line.slice(index + 1, end);
			index = end;
			started = true;
		} else if (char === '"') {
			let end = index + 1;
			while (end < line.length && line[end] !== '"') {
				if (line[end] === '\\') { end++; }
				current += line[end];
				end++;
			}
			index = end;
			started = true;
		} else if (char === ' ' || char === '\t') {
			if (started) { words.push(current); current = ''; started = false; }
		} else {
			current += char;
			started = true;
		}
	}
	if (started) { words.push(current); }
	return words;
}

/** The jq commands of the ```bash block of the readme_example, in order. */
export function readmeJqExamples(readme: string): IJqExample[] {
	const block = /```bash\n([\s\S]*?)```/.exec(readme);
	if (!block) { throw new Error('readme_example has no ```bash block'); }
	const examples: IJqExample[] = [];
	let title = '';
	for (const line of block[1].split('\n')) {
		if (line.startsWith('#')) { title = line.replace(/^#\s*/, ''); continue; }
		if (!line.startsWith('jq ')) { continue; }
		const words = shellWords(line);
		if (words[words.length - 1] !== DIRECTORY_TREE_FILE) { throw new Error(`jq example does not read ${DIRECTORY_TREE_FILE}: ${line}`); }
		examples.push({ title, args: words.slice(1, -1) });
	}
	return examples;
}

/** Replaces the `--arg <name> <value>` values of an example (to aim it at the verification namespace). */
export function withArgs(example: IJqExample, values: Readonly<Record<string, string>>): IJqExample {
	const args = [...example.args];
	for (let index = 0; index < args.length - 2; index++) {
		if (args[index] === '--arg' && Object.prototype.hasOwnProperty.call(values, args[index + 1])) {
			args[index + 2] = values[args[index + 1]];
		}
	}
	return { title: example.title, args };
}

/**
 * The output the 8 examples must print for `root` (jq `..` = pre-order). Recognizes the four documented filters;
 * an unknown filter throws (the verification then fails instead of skipping an example).
 */
export function expectedJqOutput(root: ITreeNode, example: IJqExample): string {
	const filter = example.args.find((arg, index) => index > 0 && !arg.startsWith('-') && example.args[index - 1] !== '--arg' && example.args[index - 2] !== '--arg') ?? '';
	const arg = (name: string) => {
		const index = example.args.findIndex((value, position) => value === '--arg' && example.args[position + 1] === name);
		if (index < 0) { throw new Error(`jq example has no --arg ${name}`); }
		return example.args[index + 2];
	};
	const nodes = preorder(root);
	let lines: string[];
	if (filter === '.. | objects | select(.type == "directory") | .path') {
		lines = nodes.filter(node => node.type === 'directory').map(node => node.path);
	} else if (filter === '.. | objects | select(.path == $d) | .children[] | "\\(.type)\\t\\(.name)"') {
		lines = nodes.filter(node => node.path === arg('d')).flatMap(node => {
			if (!node.children) { throw new Error(`jq would fail: ${node.path} has no children`); }
			return node.children.map(child => `${child.type}\t${child.name}`);
		});
	} else if (filter === '.. | objects | select(.type == "file" and (.path | startswith($d + "/"))) | .path') {
		lines = nodes.filter(node => node.type === 'file' && node.path.startsWith(`${arg('d')}/`)).map(node => node.path);
	} else if (filter === '.. | objects | select(.name == $n) | .path') {
		lines = nodes.filter(node => node.name === arg('n')).map(node => node.path);
	} else {
		throw new Error(`unknown readme_example jq filter: ${filter}`);
	}
	return lines.map(line => `${line}\n`).join('');
}
