/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - GitHub Actions Template Schema / Workflow body / Registry / built-in contract tests (github-actions.template-registry)
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { parse as parseYaml, YamlMapNode, YamlNode } from '../../../../../base/common/yaml.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	BUILTIN_DIRECTORY_TREE_PROJECTION_ID, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, checkWorkflowBody, createGitHubActionsTemplate, createGitHubActionsTemplateRegistry,
	DIRECTORY_TREE_PROJECTION_CHECKOUT_ACTION, DIRECTORY_TREE_PROJECTION_JOB_CONDITION, DIRECTORY_TREE_PROJECTION_STEP, gitHubActionsTemplateBody, GitHubActionsTemplateOrigin, GitHubActionsTemplateValidationError,
	GITHUB_ACTIONS_WORKFLOW_FILE, parseGitHubActionsTemplate, serializeGitHubActionsTemplate
} from '../../common/githubActionsTemplate.js';

const WORKFLOW = 'name: Hello\non:\n  push:\n  workflow_dispatch:\npermissions: {}\njobs:\n  hello:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo hello\n';

function body(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return { id: 'hello', label: 'Hello', workflow_file: 'hello.yml', workflow: WORKFLOW, ...overrides };
}

/** Asserts a {@link GitHubActionsTemplateValidationError} with `path` (explicit try / catch: the browser assert treats a function argument as a class). */
function rejects(action: () => unknown, path: string, reason?: RegExp): void {
	try {
		action();
	} catch (error) {
		assert.ok(error instanceof GitHubActionsTemplateValidationError, String(error));
		assert.strictEqual(error.path, path, error.message);
		if (reason) {
			assert.match(error.reason, reason);
		}
		return;
	}
	assert.fail(`expected a validation error at ${path}`);
}

function property(node: YamlNode | undefined, key: string): YamlNode | undefined {
	return node?.type === 'map' ? node.properties.find(candidate => candidate.key.value === key)?.value : undefined;
}

function scalar(node: YamlNode | undefined): string | undefined {
	return node?.type === 'scalar' ? node.value : undefined;
}

suite('Primitive App Editor - GitHub Actions Template', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	suite('Schema (3.1)', () => {

		test('a minimal Template validates; optional keys default to empty', () => {
			const template = createGitHubActionsTemplate({ github_actions_template: body() });
			assert.deepStrictEqual({ ...template }, { id: 'hello', label: 'Hello', description: '', workflow_file: 'hello.yml', workflow: WORKFLOW, readme_example: '' });
		});

		test('unknown keys at every level, missing keys and type errors are rejected with the Key Path', () => {
			rejects(() => createGitHubActionsTemplate({ github_actions_template: body(), extra: 1 }), 'extra', /unknown key/);
			rejects(() => createGitHubActionsTemplate({}), 'github_actions_template', /required/);
			rejects(() => createGitHubActionsTemplate({ github_actions_template: 'x' }), 'github_actions_template', /mapping/);
			rejects(() => createGitHubActionsTemplate({ github_actions_template: body({ parameters: {} }) }), 'github_actions_template.parameters', /unknown key/);
			for (const key of ['id', 'label', 'workflow_file', 'workflow']) {
				const value = body();
				delete value[key];
				rejects(() => createGitHubActionsTemplate({ github_actions_template: value }), `github_actions_template.${key}`, /required key is missing/);
				rejects(() => createGitHubActionsTemplate({ github_actions_template: body({ [key]: 1 }) }), `github_actions_template.${key}`, /string/);
			}
			rejects(() => createGitHubActionsTemplate({ github_actions_template: body({ description: true }) }), 'github_actions_template.description', /string/);
			rejects(() => createGitHubActionsTemplate({ github_actions_template: body({ readme_example: [] }) }), 'github_actions_template.readme_example', /string/);
		});

		test('id / label / workflow_file rules', () => {
			for (const id of ['Hello', '1abc', 'a_b', `a${'b'.repeat(63)}`, '']) {
				rejects(() => createGitHubActionsTemplate({ github_actions_template: body({ id }) }), 'github_actions_template.id');
			}
			createGitHubActionsTemplate({ github_actions_template: body({ id: `a${'b'.repeat(62)}` }) });
			for (const label of ['', 'a\nb', 'x'.repeat(129)]) {
				rejects(() => createGitHubActionsTemplate({ github_actions_template: body({ label }) }), 'github_actions_template.label');
			}
			for (const file of ['../x.yml', 'a/b.yml', 'a\\b.yml', '.hidden.yml', '..yml', 'x.json', '-x.yml', 'x.YML', `${'a'.repeat(64)}.yml`]) {
				rejects(() => createGitHubActionsTemplate({ github_actions_template: body({ workflow_file: file }) }), 'github_actions_template.workflow_file');
			}
			for (const file of ['a..b.yml', 'A_b-c.yaml', 'x.yml', `${'a'.repeat(63)}.yml`]) {
				assert.ok(GITHUB_ACTIONS_WORKFLOW_FILE.test(file), file);
				createGitHubActionsTemplate({ github_actions_template: body({ workflow_file: file }) });
			}
		});
	});

	suite('Workflow body (3.2)', () => {

		test('requires a single mapping document with on / jobs (non-empty) / permissions', () => {
			rejects(() => checkWorkflowBody('w', 'on: push\njobs:\n  a:\n    runs-on: x\n'), 'w.permissions', /missing/);
			rejects(() => checkWorkflowBody('w', 'permissions: {}\njobs:\n  a:\n    runs-on: x\n'), 'w.on', /missing/);
			rejects(() => checkWorkflowBody('w', 'on: push\npermissions: {}\n'), 'w.jobs', /missing/);
			rejects(() => checkWorkflowBody('w', 'on: push\npermissions: {}\njobs: {}\n'), 'w.jobs', /at least one job/);
			rejects(() => checkWorkflowBody('w', 'on: push\npermissions: {}\njobs: x\n'), 'w.jobs', /at least one job/);
			rejects(() => checkWorkflowBody('w', '- a\n- b\n'), 'w', /mapping/);
			rejects(() => checkWorkflowBody('w', ''), 'w', /empty/);
			rejects(() => checkWorkflowBody('w', `${WORKFLOW}---\n${WORKFLOW}`), 'w (line 11)', /multiple YAML documents/);
			rejects(() => checkWorkflowBody('w', `${WORKFLOW}...\n`), 'w (line 11)', /multiple YAML documents/);
			rejects(() => checkWorkflowBody('w', 'on: [push\npermissions: {}\njobs:\n  a: {}\n'), 'w', /not a valid YAML/);
		});

		test('normalizes to LF with exactly one trailing line break', () => {
			assert.strictEqual(checkWorkflowBody('w', WORKFLOW.replace(/\n/g, '\r\n') + '\r\n\r\n'), WORKFLOW);
			assert.strictEqual(checkWorkflowBody('w', WORKFLOW.slice(0, -1)), WORKFLOW);
			assert.strictEqual(createGitHubActionsTemplate({ github_actions_template: body({ workflow: WORKFLOW.replace(/\n/g, '\r') }) }).workflow, WORKFLOW);
			assert.strictEqual(checkWorkflowBody('w', `---\n${WORKFLOW}`), `---\n${WORKFLOW}`, 'one explicit document start is a single document');
		});
	});

	suite('document reader / writer', () => {

		test('the writer is deterministic (key order, literal block scalars, optional keys only when not empty) and round-trips', () => {
			const template = createGitHubActionsTemplate({ github_actions_template: body({ description: 'Says "hi"', readme_example: '## Hello\n\n  indented\n' }) });
			const text = serializeGitHubActionsTemplate(template);
			assert.strictEqual(text, [
				'github_actions_template:',
				'  id: hello',
				'  label: "Hello"',
				'  description: "Says \\"hi\\""',
				'  workflow_file: "hello.yml"',
				'  workflow: |',
				...WORKFLOW.slice(0, -1).split('\n').map(line => `    ${line}`),
				'  readme_example: |',
				'    ## Hello',
				'',
				'      indented',
				'',
			].join('\n'));
			assert.deepStrictEqual(parseGitHubActionsTemplate(text), template);
			assert.strictEqual(serializeGitHubActionsTemplate(parseGitHubActionsTemplate(text)), text, 'same Definition, same bytes');
			const minimal = serializeGitHubActionsTemplate(createGitHubActionsTemplate({ github_actions_template: body() }));
			assert.ok(!/description|readme_example/.test(minimal), 'empty optional keys are omitted');
		});

		test('literal blocks keep text that needs indentation / chomping indicators', () => {
			for (const readme of ['no trailing newline', 'two trailing\n\n', '  leading spaces\nnext\n', '\nleading blank line\n', 'a\n\n\nb\n']) {
				const template = createGitHubActionsTemplate({ github_actions_template: body({ readme_example: readme }) });
				assert.strictEqual(parseGitHubActionsTemplate(serializeGitHubActionsTemplate(template)).readme_example, readme, JSON.stringify(readme));
			}
		});

		test('multiple documents, anchors / aliases / merge keys and tags are rejected; block scalar content is text', () => {
			const text = serializeGitHubActionsTemplate(createGitHubActionsTemplate({ github_actions_template: body() }));
			rejects(() => parseGitHubActionsTemplate(`${text}---\n${text}`), `document (line ${text.split('\n').length})`, /multiple YAML documents/);
			rejects(() => parseGitHubActionsTemplate(text.replace('  id: hello', '  id: &a hello')), 'document (line 2)', /anchor/);
			rejects(() => parseGitHubActionsTemplate(text.replace('  label: "Hello"', '  label: !!str Hello')), 'document (line 3)', /tag/);
			rejects(() => parseGitHubActionsTemplate(text.replace('  label: "Hello"', '  <<: *base')), 'document (line 3)', /merge key/);
			rejects(() => parseGitHubActionsTemplate(`${text}extra: 1\n`), 'extra', /unknown key/);
			// `*`, `&`, `!` and `---` inside the Workflow body are Workflow text, not Template document structure.
			const workflow = `${WORKFLOW}      - run: test "$a" != b && ls * | cat\n`;
			const withSymbols = serializeGitHubActionsTemplate(createGitHubActionsTemplate({ github_actions_template: body({ workflow }) }));
			assert.strictEqual(parseGitHubActionsTemplate(withSymbols).workflow, workflow);
			assert.strictEqual(parseGitHubActionsTemplate(`# comment\n${text}`).id, 'hello', 'comments are allowed (not preserved on write)');
		});

		test('& / * / ! inside a plain scalar are part of the value and round-trip (Issue #350)', () => {
			const text = serializeGitHubActionsTemplate(createGitHubActionsTemplate({ github_actions_template: body() }));
			const cases: [string, string, keyof ReturnType<typeof parseGitHubActionsTemplate>, string][] = [
				['  label: "Hello"', '  label: Hello !', 'label', 'Hello !'],
				['  label: "Hello"', '  label: R&D', 'label', 'R&D'],
				['  label: "Hello"', '  label: a*b!c&d', 'label', 'a*b!c&d'],
				['  label: "Hello"', '  label: Hello\n  description: R & D tools', 'description', 'R & D tools'],
				['  label: "Hello"', '  label: Hello\n  description: Update *.md files', 'description', 'Update *.md files'],
				['  label: "Hello"', '  label: Hello\n  description: Say hi! & * ! end', 'description', 'Say hi! & * ! end'],
			];
			for (const [from, to, key, expected] of cases) {
				const parsed = parseGitHubActionsTemplate(text.replace(from, to));
				assert.strictEqual(parsed[key], expected, to);
				assert.deepStrictEqual(parseGitHubActionsTemplate(serializeGitHubActionsTemplate(parsed)), parsed, `round-trip: ${to}`);
			}
		});

		test('anchors / aliases / tags at a node start are rejected with the line (mapping value, sequence item, flow item, line-start key)', () => {
			const text = serializeGitHubActionsTemplate(createGitHubActionsTemplate({ github_actions_template: body() }));
			const label = '  label: "Hello"';
			const cases: [string, RegExp][] = [
				['  label: &a Hello', /'&'/],
				['  label: *a', /'\*'/],
				['  label: !tag Hello', /'!'/],
				['  label: !!str Hello', /'!'/],
				['  label: !<tag:yaml.org,2002:str> Hello', /'!'/],
				['  label:   &a Hello', /'&'/],
				['  label:\t*a', /'\*'/],
				['  label:\n    - &a x', /'&'/],
				['  label:\n    -   *a', /'\*'/],
				['  label:\n    - - !!str x', /'!'/],
				['  label: [a, &b c]', /'&'/],
				['  label: [*a]', /'\*'/],
				['  label: { k: !!str v }', /'!'/],
				['  label: {k: x,*a : y}', /'\*'/],
				['  label: [a,\n    !t b]', /'!'/],
				['  &a label: Hello', /'&'/],
				['  *a : Hello', /'\*'/],
				['  !!str label: Hello', /'!'/],
				['  ? &a label\n  : Hello', /'&'/],
				['  "label": &a Hello', /'&'/],
			];
			for (const [replacement, reason] of cases) {
				const document = text.replace(label, replacement);
				const offset = replacement.split('\n').findIndex(line => /(^|[\s:\-?\[{,])[&*!]/.test(line));
				rejects(() => parseGitHubActionsTemplate(document), `document (line ${3 + offset})`, reason);
			}
		});

		test('quoted scalars, block scalars and comments are not inspected; merge keys and multiple documents stay rejected', () => {
			const text = serializeGitHubActionsTemplate(createGitHubActionsTemplate({ github_actions_template: body() }));
			const label = '  label: "Hello"';
			assert.strictEqual(parseGitHubActionsTemplate(text.replace(label, '  label: "&a *b !c"')).label, '&a *b !c');
			assert.strictEqual(parseGitHubActionsTemplate(text.replace(label, `  label: '&a *b ''!c'' &d'`)).label, `&a *b '!c' &d`);
			assert.strictEqual(parseGitHubActionsTemplate(text.replace(label, '  label: "x \\" &a"')).label, 'x " &a');
			assert.strictEqual(parseGitHubActionsTemplate(text.replace(label, '  label: Hello # &a *b !c')).label, 'Hello');
			assert.strictEqual(parseGitHubActionsTemplate(text.replace(label, '  # &a *b !!str\n  label: Hello')).label, 'Hello');
			const readme = '&anchor line\n*alias line\n!tag line\n- &a item\nkey: *b\n';
			const template = createGitHubActionsTemplate({ github_actions_template: body({ readme_example: readme }) });
			assert.strictEqual(parseGitHubActionsTemplate(serializeGitHubActionsTemplate(template)).readme_example, readme);
			assert.strictEqual(parseGitHubActionsTemplate(text.replace(label, '  label: Hello\n  description: >-\n    &a *b\n    !c')).description, '&a *b !c');
			rejects(() => parseGitHubActionsTemplate(text.replace(label, '  <<: {a: 1}')), 'document (line 3)', /merge key/);
			rejects(() => parseGitHubActionsTemplate(`${text}---\nextra: 1\n`), `document (line ${text.split('\n').length})`, /multiple YAML documents/);
		});
	});

	suite('Registry (4)', () => {

		test('built-in first, user Templates after; Invalid documents are listed with the Key Path and not selectable', () => {
			const valid = serializeGitHubActionsTemplate(createGitHubActionsTemplate({ github_actions_template: body() }));
			const registry = createGitHubActionsTemplateRegistry([
				{ source: 'hello', text: valid },
				{ source: 'broken', text: valid.replace('  id: hello', '  id: broken').replace('permissions: {}', 'perms: {}') },
				{ source: 'shadow', text: valid.replace('  id: hello', `  id: ${BUILTIN_DIRECTORY_TREE_PROJECTION_ID}`) },
				{ source: 'again', text: valid },
				{ source: 'garbage', text: 'not: [yaml' },
			]);
			assert.deepStrictEqual(registry.entries.map(entry => [entry.id, entry.origin, entry.valid, entry.path]), [
				[BUILTIN_DIRECTORY_TREE_PROJECTION_ID, GitHubActionsTemplateOrigin.Builtin, true, undefined],
				['hello', GitHubActionsTemplateOrigin.User, true, undefined],
				['broken', GitHubActionsTemplateOrigin.User, false, 'github_actions_template.workflow.permissions'],
				[BUILTIN_DIRECTORY_TREE_PROJECTION_ID, GitHubActionsTemplateOrigin.User, false, 'github_actions_template.id'],
				['hello', GitHubActionsTemplateOrigin.User, false, 'github_actions_template.id'],
				['garbage', GitHubActionsTemplateOrigin.User, false, 'document'],
			]);
			assert.match(registry.entries[3].diagnostic!, /reserved built-in id/);
			assert.match(registry.entries[4].diagnostic!, /already registered/);
			assert.deepStrictEqual(registry.selectable().map(template => template.id), [BUILTIN_DIRECTORY_TREE_PROJECTION_ID, 'hello']);
			assert.strictEqual(registry.resolve(BUILTIN_DIRECTORY_TREE_PROJECTION_ID)?.origin, GitHubActionsTemplateOrigin.Builtin, 'a shadowing document never wins');
			assert.strictEqual(registry.resolve('broken')?.valid, false);
			assert.strictEqual(registry.resolve('Hello'), undefined, 'exact match only');
		});
	});

	suite('built-in directory-tree-projection (7.1 / 8)', () => {

		const template = BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE;
		const workflow = parseYaml(template.workflow, []) as YamlMapNode;

		test('identity and a Valid round trip through the document writer', () => {
			assert.strictEqual(template.id, 'directory-tree-projection');
			assert.strictEqual(template.workflow_file, 'directory-tree-projection.yml');
			assert.deepStrictEqual(parseGitHubActionsTemplate(serializeGitHubActionsTemplate(template)), template);
			assert.deepStrictEqual(createGitHubActionsTemplate({ github_actions_template: gitHubActionsTemplateBody(template) }), template);
		});

		test('triggers, permissions, concurrency and the default branch / bot guard', () => {
			assert.deepStrictEqual(workflow.properties.map(entry => entry.key.value), ['name', 'on', 'permissions', 'concurrency', 'jobs']);
			const on = property(workflow, 'on');
			const ignored = property(property(on, 'push'), 'paths-ignore');
			assert.deepStrictEqual(ignored?.type === 'sequence' ? ignored.items.map(scalar) : undefined, ['directory.json']);
			assert.ok(on?.type === 'map' && on.properties.some(entry => entry.key.value === 'workflow_dispatch'));
			assert.deepStrictEqual(on?.type === 'map' ? on.properties.map(entry => entry.key.value) : [], ['push', 'workflow_dispatch']);
			const permissions = property(workflow, 'permissions');
			assert.ok(permissions?.type === 'map' && permissions.properties.length === 0, 'permissions: {} at the workflow level');
			const concurrency = property(workflow, 'concurrency');
			assert.deepStrictEqual(concurrency?.type === 'map' ? concurrency.properties.map(entry => entry.key.value) : [], ['group', 'cancel-in-progress']);
			assert.strictEqual(scalar(property(property(workflow, 'concurrency'), 'cancel-in-progress')), 'false');
			const jobs = property(workflow, 'jobs');
			assert.deepStrictEqual(jobs?.type === 'map' ? jobs.properties.map(entry => entry.key.value) : [], ['project']);
			const job = property(jobs, 'project');
			assert.strictEqual(scalar(property(job, 'if')), `github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.actor != 'github-actions[bot]'`);
			assert.strictEqual(scalar(property(job, 'runs-on')), 'ubuntu-24.04');
			// 7.1 concurrency group (Issue #349): the fixed group only under the job `if` condition, otherwise unique per run.
			const jobCondition = `github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.actor != 'github-actions[bot]'`;
			const group = scalar(property(property(workflow, 'concurrency'), 'group'));
			assert.strictEqual(group, `\${{ github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.actor != 'github-actions[bot]' && 'directory-tree-projection' || format('directory-tree-projection-{0}', github.run_id) }}`);
			assert.strictEqual(DIRECTORY_TREE_PROJECTION_JOB_CONDITION, jobCondition);
			assert.strictEqual(scalar(property(job, 'if')), jobCondition);
			const groupMatch = /^\$\{\{ (.+) && 'directory-tree-projection' \|\| (format\('directory-tree-projection-\{0\}', github\.run_id\)) \}\}$/.exec(group!);
			assert.ok(groupMatch, 'group = <job if> && fixed name || unique run_id name');
			assert.strictEqual(groupMatch[1], scalar(property(job, 'if')), 'the fixed group is selected by exactly the job `if` condition');
			assert.match(groupMatch[2], /github\.run_id/);
			assert.strictEqual(scalar(property(job, 'timeout-minutes')), '10');
			const jobPermissions = property(job, 'permissions');
			assert.deepStrictEqual(jobPermissions?.type === 'map' ? jobPermissions.properties.map(entry => [entry.key.value, scalar(entry.value)]) : [], [['contents', 'write']]);
		});

		test('steps: actions/checkout pinned by a full commit SHA is the only Action; the script uses only GITHUB_TOKEN and never forces', () => {
			const steps = property(property(property(workflow, 'jobs'), 'project'), 'steps');
			assert.ok(steps?.type === 'sequence' && steps.items.length === 2);
			const uses = steps.items.map(step => scalar(property(step, 'uses'))).filter(value => value !== undefined);
			assert.deepStrictEqual(uses, [DIRECTORY_TREE_PROJECTION_CHECKOUT_ACTION]);
			assert.match(DIRECTORY_TREE_PROJECTION_CHECKOUT_ACTION, /^actions\/checkout@[0-9a-f]{40}$/);
			const checkout = property(steps.items[0], 'with');
			assert.strictEqual(scalar(property(checkout, 'ref')), '${{ github.event.repository.default_branch }}');
			assert.strictEqual(scalar(property(checkout, 'fetch-depth')), '1');
			const run = steps.items[1];
			assert.strictEqual(scalar(property(run, 'name')), DIRECTORY_TREE_PROJECTION_STEP);
			assert.strictEqual(scalar(property(run, 'shell')), 'bash');
			assert.strictEqual(scalar(property(property(run, 'env'), 'BRANCH')), '${{ github.event.repository.default_branch }}');
			const script = scalar(property(run, 'run'))!;
			const pushes = script.split('\n').filter(line => /\bgit push\b/.test(line));
			assert.strictEqual(pushes.length, 1);
			assert.ok(!/--force|\s-f\b|--mirror|\s\+/.test(pushes[0]), 'no force push');
			assert.ok(!/--no-verify|GH_TOKEN|GITHUB_TOKEN|PAT\b|api\.github\.com/.test(script), 'no protection bypass, no extra token, no GitHub API');
			assert.match(script, /git push --porcelain origin "\$commit:refs\/heads\/\$BRANCH"/);
			assert.match(script, /git ls-tree -r -z --full-tree "\$parent"/);
			assert.ok(!/\b(apt|pip|npm|curl|wget)\b/.test(script), 'no additional package is installed');
			assert.ok(!/secrets\./.test(template.workflow), 'no Secret is referenced');
		});

		test('the README example (8) documents the projection and the jq lookups', () => {
			assert.match(template.readme_example, /^## Directory Tree \(directory\.json\)\n/);
			assert.ok(template.readme_example.includes('.github/workflows/directory-tree-projection.yml'));
			const commands = template.readme_example.split('\n').filter(line => line.startsWith('jq '));
			assert.strictEqual(commands.length, 4);
		});
	});
});
