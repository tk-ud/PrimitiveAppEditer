/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Directory Tree Projection real GitHub verification: Editor Scaffold entry
 *  (github-actions.directory-tree-verification, GitHub Actions Template.md 10 / 6 / 7)
 *
 *  Compiled by compile.ts (tsc) together with the src/ Services it imports. The verification never writes the
 *  Workflow file itself: it asks the Editor GitHub Actions Scaffold Service (6.3) to write the built-in
 *  directory-tree-projection Template into the verification clone, exactly as the Scaffold Surface does.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'fs';
import { join } from 'path';
import { URI } from '../../../src/vs/base/common/uri.js';
import { parse as parseYaml, YamlNode } from '../../../src/vs/base/common/yaml.js';
import { FileService } from '../../../src/vs/platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '../../../src/vs/platform/files/node/diskFileSystemProvider.js';
import { NullLogService } from '../../../src/vs/platform/log/common/log.js';
import { GITHUB_WORKFLOWS_DIRECTORY, GitHubActionsScaffoldService } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/githubActionsScaffold.js';
import { BUILTIN_DIRECTORY_TREE_PROJECTION_ID, BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE, DIRECTORY_TREE_PROJECTION_STEP } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/githubActionsTemplate.js';
import { GitHubActionsTemplateService } from '../../../src/vs/workbench/contrib/primitiveAppEditor/common/githubActionsTemplateService.js';

export interface IScaffoldOutcome {
	/** Working Directory relative path of the Workflow file (`.github/workflows/<workflow_file>`). */
	readonly target: string;
	/** Bytes of the file the Scaffold Service wrote (read back from disk). */
	readonly content: string;
	/** The Scaffold Log / diagnostics as text (for the report). */
	readonly log: readonly string[];
}

/**
 * Runs the Editor Scaffold Service (built-in Template, default file name) on `workingDirectory`.
 * Throws when the Scaffold is refused (Validation diagnostics: collision, symbolic link, ...).
 */
export async function scaffoldDirectoryTreeProjection(workingDirectory: string): Promise<IScaffoldOutcome> {
	const logService = new NullLogService();
	const files = new FileService(logService);
	const provider = new DiskFileSystemProvider(logService);
	const registration = files.registerProvider('file', provider);
	try {
		const templates = new GitHubActionsTemplateService();
		await templates.load();
		const scaffold = new GitHubActionsScaffoldService(files, () => templates.registry);
		scaffold.setProject(URI.file(workingDirectory));
		const selection = scaffold.select(BUILTIN_DIRECTORY_TREE_PROJECTION_ID);
		const result = await scaffold.scaffold();
		if (!result.success) {
			throw new Error(`Editor Scaffold refused ${GITHUB_WORKFLOWS_DIRECTORY}/${selection.file_name}: ${result.diagnostics.map(diagnostic => `${diagnostic.path}: ${diagnostic.reason}`).join('; ')}`);
		}
		const content = readFileSync(join(workingDirectory, result.target), 'utf8');
		return { target: result.target, content, log: [`Scaffold ${result.templateId} -> ${result.target}`] };
	} finally {
		registration.dispose();
		provider.dispose();
		files.dispose();
	}
}

/** The built-in Template's Workflow bytes (what a byte-identical existing Workflow must equal). */
export function builtinWorkflow(): string {
	return BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.workflow;
}

/** The built-in Template's readme_example (8): the source of the jq examples run on the published JSON. */
export function builtinReadmeExample(): string {
	return BUILTIN_DIRECTORY_TREE_PROJECTION_TEMPLATE.readme_example ?? '';
}

function property(node: YamlNode | undefined, key: string): YamlNode | undefined {
	return node?.type === 'map' ? node.properties.find(candidate => candidate.key.value === key)?.value : undefined;
}

/** The `run` script of the generation step exactly as `workflow` carries it (used by the local self-check only). */
export function generationStepScript(workflow: string): string {
	const document = parseYaml(workflow, []);
	const steps = property(property(property(document, 'jobs'), 'project'), 'steps');
	if (steps?.type !== 'sequence') {
		throw new Error('the Workflow has no jobs.project.steps sequence');
	}
	const step = steps.items.find(item => {
		const name = property(item, 'name');
		return name?.type === 'scalar' && name.value === DIRECTORY_TREE_PROJECTION_STEP;
	});
	const run = property(step, 'run');
	if (run?.type !== 'scalar') {
		throw new Error(`the Workflow has no '${DIRECTORY_TREE_PROJECTION_STEP}' run script`);
	}
	return run.value;
}
