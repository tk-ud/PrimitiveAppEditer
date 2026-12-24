/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - roadmap Agent Tool
 *  Specification SSOT: docs/primitive-app-editor/Agent tool.md
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { blockedMessage, conflictMessage, deferredMessage, noCandidateMessage, roadmapNext } from '../next';
import { nextPromptTemplate } from '../promptTemplate';
import { RoadmapError } from '../roadmap';
import { deferral, IFixtureBundle, isSelected, realRoadmapPath, realRoadmapWithToolingReset, repositoryRoot, roadmapYaml, writeFixture } from './fixture';

function selectedId(roadmap: string): string | undefined {
	const result = roadmapNext(writeFixture(roadmap));
	if (isSelected(result)) {
		return result.id;
	}
	return result.status === 'blocked' ? result.id : undefined;
}

describe('roadmap.next', () => {

	test('selects the first executable bundle in section order, then bundle order', () => {
		assert.deepStrictEqual({
			firstNotStarted: selectedId(roadmapYaml([
				{ name: 'A', bundle: [{ id: 'a.done', status: 'implemented' }, { id: 'a.next' }, { id: 'a.later' }] },
				{ name: 'B', bundle: [{ id: 'b.first' }] },
			])),
			partialRemainsSelectable: selectedId(roadmapYaml([
				{ name: 'A', bundle: [{ id: 'a.done', status: 'implemented' }, { id: 'a.partial', status: 'partial', remaining: ['x'] }] },
			])),
			laterSectionWhenEarlierBlocked: selectedId(roadmapYaml([
				{ name: 'A', bundle: [{ id: 'a.blocked', depends_on: ['b.first'] }] },
				{ name: 'B', bundle: [{ id: 'b.first' }] },
			])),
		}, {
			firstNotStarted: 'a.next',
			partialRemainsSelectable: 'a.partial',
			laterSectionWhenEarlierBlocked: 'b.first',
		});
	});

	test('requires all depends_on bundles to be implemented', () => {
		assert.deepStrictEqual([
			selectedId(roadmapYaml([{ name: 'A', bundle: [{ id: 'a', status: 'partial', remaining: ['x'] }, { id: 'b', depends_on: ['a'] }] }])),
			selectedId(roadmapYaml([{ name: 'A', bundle: [{ id: 'a', status: 'implemented' }, { id: 'c' }, { id: 'b', depends_on: ['a', 'c'] }] }])),
			selectedId(roadmapYaml([{ name: 'A', bundle: [{ id: 'a', status: 'implemented' }, { id: 'c', status: 'implemented' }, { id: 'b', depends_on: ['a', 'c'] }] }])),
		], ['a', 'c', 'b']);
	});

	test('reports no candidate and blocked', () => {
		assert.deepStrictEqual([
			roadmapNext(writeFixture(roadmapYaml([{ name: 'A', bundle: [{ id: 'a', status: 'implemented' }] }]))),
			roadmapNext(writeFixture(roadmapYaml([{ name: 'A', bundle: [{ id: 'a', status: 'implemented' }, { id: 'b', depends_on: ['c'] }, { id: 'c', depends_on: ['b'] }] }]))),
		], [
			{ status: 'completed', message: noCandidateMessage },
			{ status: 'blocked', message: blockedMessage },
		]);
	});

	test('skips deferred bundles and reports deferred only when nothing else is unimplemented', () => {
		const next = (bundle: IFixtureBundle[]) => {
			const result = roadmapNext(writeFixture(roadmapYaml([{ name: 'A', bundle }])));
			return isSelected(result) ? result.id : result;
		};
		const blocked = { status: 'blocked', message: blockedMessage };
		assert.deepStrictEqual({
			deferredOnly: next([{ id: 'done', status: 'implemented' }, { id: 'x', status: 'partial', evidence: ['e'], remaining: ['r'], deferral }, { id: 'y', depends_on: ['x'], deferral: { ...deferral, issue: '#2' } }]),
			withExecutable: next([{ id: 'x', deferral }, { id: 'a' }]),
			withBlocked: next([{ id: 'x', deferral }, { id: 'b', depends_on: ['c'] }, { id: 'c', depends_on: ['b'] }]),
			dependsOnDeferred: next([{ id: 'x', deferral }, { id: 'b', depends_on: ['x'] }]),
			deferralRemoved: next([{ id: 'x', status: 'partial', evidence: ['e'], remaining: ['r'] }]),
		}, {
			deferredOnly: { status: 'deferred', message: deferredMessage, deferred: [{ id: 'x', status: 'partial', ...deferral }, { id: 'y', status: 'not started', ...deferral, issue: '#2' }] },
			withExecutable: 'a',
			withBlocked: blocked,
			dependsOnDeferred: blocked,
			deferralRemoved: 'x',
		});
	});

	test('rejects a malformed deferral and a deferral on an implemented bundle', () => {
		const problems = (bundle: IFixtureBundle) => {
			try {
				roadmapNext(writeFixture(roadmapYaml([{ name: 'A', bundle: [bundle] }])));
			} catch (error) {
				assert.ok(error instanceof RoadmapError, String(error));
				return error.details;
			}
			return [];
		};
		const where = 'section[0].bundle[0].deferral';
		const notMapping = [`${where} must be a mapping with 'issue', 'reason', 'resume_condition'`];
		assert.deepStrictEqual({
			nullValue: problems({ id: 'a', deferral: null }),
			text: problems({ id: 'a', deferral: 'later' }),
			list: problems({ id: 'a', deferral: [] }),
			missing: problems({ id: 'a', deferral: { issue: '#1', reason: 'r' } }),
			wrongType: problems({ id: 'a', deferral: { ...deferral, issue: 1 } }),
			blank: problems({ id: 'a', deferral: { ...deferral, reason: ' ' } }),
			unknownKey: problems({ id: 'a', deferral: { ...deferral, until: 'x' } }),
			implemented: problems({ id: 'a', status: 'implemented', deferral }),
		}, {
			nullValue: notMapping,
			text: notMapping,
			list: notMapping,
			missing: [`${where}.resume_condition must be a non-empty string`],
			wrongType: [`${where}.issue must be a non-empty string`],
			blank: [`${where}.reason must be a non-empty string`],
			unknownKey: [`${where} has unknown key 'until'`],
			implemented: [`${where} is not allowed on an implemented bundle`],
		});
	});

	test('extracts referenced sections only and separates implementation from boundary', () => {
		const result = roadmapNext(writeFixture(roadmapYaml([{
			name: 'A', bundle: [{
				id: 'a',
				status: 'partial',
				evidence: ['did x'],
				remaining: ['do y'],
				reference: [
					{ source: './spec.md', role: 'boundary', sections: ['Tool First'] },
					{ source: './spec.md', role: 'implementation', sections: ['§2 Runtime / Load', '§1 Rule'] },
				],
			}],
		}])));
		assert.ok(isSelected(result));
		assert.deepStrictEqual(result.specifications, [
			{ source: './spec.md', role: 'boundary', sections: ['Tool First'], content: '## Tool First\ntool first body with {{ source }} kept verbatim' },
			{ source: './spec.md', role: 'implementation', sections: ['§2 Runtime / Load', '§1 Rule'], content: '### Load\nruntime load\n\n### Rule\nauthority rule' },
		]);
		const prompt = result.prompt;
		assert.deepStrictEqual(prompt.slice(0, prompt.indexOf('## Execution Rules')), [
			'Implement the following roadmap bundle.',
			'',
			'## Bundle',
			'id: a',
			'title: Title of a',
			'status: partial',
			'',
			'## Dependencies',
			'[]',
			'',
			'## Current Evidence',
			'- did x',
			'',
			'## Remaining Work',
			'- do y',
			'',
			'## Implementation Specification',
			'### ./spec.md',
			'### Load\nruntime load\n\n### Rule\nauthority rule',
			'',
			'',
			'## Boundary Constraints',
			'### ./spec.md',
			'## Tool First\ntool first body with {{ source }} kept verbatim',
			'',
			'',
			'',
		].join('\n'));
		assert.strictEqual(prompt.includes('runtime intro'), false);
		assert.strictEqual(prompt.includes('scan body'), false);
	});

	test('blocks on a reference conflict and fails on unresolvable references', () => {
		const conflict = roadmapNext(writeFixture(roadmapYaml([{
			name: 'A', bundle: [{
				id: 'a', reference: [
					{ source: './spec.md', role: 'implementation', sections: ['§1 Authority'] },
					{ source: './spec.md', role: 'boundary', sections: ['§1 Authority'] },
				],
			}],
		}])));
		assert.deepStrictEqual(conflict, { status: 'blocked', message: conflictMessage, id: 'a', conflicts: [{ source: './spec.md', section: '§1 Authority', heading: '1. Authority' }] });
		assert.throws(() => roadmapNext(writeFixture(roadmapYaml([{ name: 'A', bundle: [{ id: 'a', reference: [{ source: './spec.md', role: 'implementation', sections: ['§1 Missing'] }] }] }]))), RoadmapError);
		assert.throws(() => roadmapNext(writeFixture(roadmapYaml([{ name: 'A', bundle: [{ id: 'a', depends_on: ['unknown'] }] }]))), RoadmapError);
	});

	test('prompt template is identical to the Agent tool.md specification', () => {
		const specification = fs.readFileSync(path.join(repositoryRoot, 'docs', 'primitive-app-editor', 'Agent tool.md'), 'utf8');
		const toolBlock = [...specification.matchAll(/```yaml\n(?<body>[\s\S]*?)```/g)].map(match => parse(match.groups!.body)).find(block => block?.tool);
		const renderPrompt = toolBlock.tool.commands.next.sequence.find((step: { id: string }) => step.id === 'render_prompt');
		assert.strictEqual(nextPromptTemplate, renderPrompt.template);
	});

	test('extracts the real tooling.roadmap-agent specification', () => {
		// Mirror the repository layout so './Agent tool.md' and '../../README.md' resolve as in the real roadmap,
		// with tooling.roadmap-agent reset to "not started" so it is selected regardless of its current progress.
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roadmap-mcp-real-'));
		const docs = path.join(root, 'docs', 'primitive-app-editor');
		fs.mkdirSync(docs, { recursive: true });
		fs.copyFileSync(path.join(repositoryRoot, 'README.md'), path.join(root, 'README.md'));
		fs.copyFileSync(path.join(path.dirname(realRoadmapPath), 'Agent tool.md'), path.join(docs, 'Agent tool.md'));
		const roadmap = realRoadmapWithToolingReset();
		fs.writeFileSync(path.join(docs, 'roadmap.yaml'), roadmap);

		const result = roadmapNext(path.join(docs, 'roadmap.yaml'));
		assert.ok(isSelected(result));
		assert.deepStrictEqual({
			id: result.id,
			specifications: result.specifications.map(specification => [specification.source, specification.role, specification.content.split('\n')[0]]),
			templateSyntaxInContentKeptVerbatim: result.prompt.includes('{{#each implementation_specifications}}'),
		}, {
			id: 'tooling.roadmap-agent',
			specifications: [
				['./Agent tool.md', 'implementation', '## roadmap Tool'],
				['../../README.md', 'boundary', '## Tool First'],
			],
			templateSyntaxInContentKeptVerbatim: true,
		});
	});
});
