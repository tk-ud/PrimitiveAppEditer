"""Aggregate the 4 phases of each independent Run into the final per-Checkpoint / step result.

usage: python summ.py <evidence dir> <n> [<n> ...]    (reads the Run Artifacts and the GUI Maps)
Final result of a Checkpoint = the phase whose Workbench profile matches its preconditions.profile. Every GUI Map must have
exactly one final result; a missing one is reported as MISSING, never as passed.
"""
import collections, json, pathlib, re, sys
import yaml

REPO = pathlib.Path('E:/User/AppEditer/PrimitiveAppEditer')
RUNS = REPO / '.build/primitive-app-editor/gui-debug/runs'
E = pathlib.Path(sys.argv[1])
# start time of Run #1 (first line of cycle1.txt); older Run Artifacts belong to other verifications
FIRST = 'run-' + re.sub(r'[-:]', '', re.search(r'== gen run1 (\S+)Z', (E / 'cycle1.txt').read_text(encoding='utf-8')).group(1))
PHASE = {'invalid-template': 'a', None: 'a', 'timezone-tokyo': 'b', 'clean': 'c', 'invalid-github-actions-template': 'd'}
maps = {}
for f in sorted((REPO / 'tools/primitive-app-editor/gui-debugger/maps').glob('*.yaml')):
	g = yaml.safe_load(f.read_text(encoding='utf-8'))['gui_map']
	maps[g['checkpoint']['id']] = (g['preconditions'].get('profile'), [s['id'] for s in g['steps']])
# Run Artifacts of this verification in start order: 4 phases (a..d) per Run
artifacts = sorted(d.name for d in RUNS.glob('run-*') if d.name >= FIRST)
out = {}
for n in sys.argv[2:]:
	res, run_ids = {}, {}
	for l in 'abcd':
		run_ids[l] = artifacts[(int(n) - 1) * 4 + 'abcd'.index(l)]
		y = yaml.safe_load((RUNS / run_ids[l] / 'result.yaml').read_text(encoding='utf-8'))
		res[l] = {c['checkpoint']: c for c in (y.get('checkpoints') or y.get('results') or [])}
	final, cc, sc = {}, collections.Counter(), collections.Counter()
	print(f'## Run #{n}', run_ids)
	for l in 'abcd':
		print(f'  phase {l}:', dict(collections.Counter(c["result"] for c in res[l].values())))
	for cp, (prof, steps) in maps.items():
		c = res[PHASE[prof]].get(cp)
		r = c['result'] if c else 'MISSING'
		st = {s['id']: s.get('state') for s in (c or {}).get('steps', [])}
		states = [st.get(s, 'pending') for s in steps]
		final[cp] = {'phase': PHASE[prof], 'result': r, 'message': (c or {}).get('message', ''), 'steps': dict(zip(steps, states)),
					 'failed': [{k: s.get(k) for k in ('id', 'title', 'kind', 'marker', 'locator', 'expected', 'actual', 'error', 'screenshot')} for s in (c or {}).get('steps', []) if s.get('state') == 'failed']}
		cc[r] += 1; sc.update(states)
	print('  final checkpoints', dict(cc), 'total', sum(cc.values()), '| steps', dict(sc), 'total', sum(sc.values()))
	for cp, v in final.items():
		k = collections.Counter(v['steps'].values())
		print(f"  {v['phase']} {cp}: {v['result']} {k['passed']}/{len(v['steps'])}" + (f" -- {v['message']}" if v['message'] else ''))
		for s in v['failed']:
			print('     FAILED', json.dumps(s, ensure_ascii=False))
	out[n] = {'runs': run_ids, 'phase_results': {l: dict(collections.Counter(c['result'] for c in res[l].values())) for l in 'abcd'},
			  'checkpoints': dict(cc), 'steps': dict(sc), 'final': final}
if len(out) == 2:
	a, b = (o['final'] for o in out.values())
	diff = [cp for cp in maps if (a[cp]['result'], a[cp]['steps']) != (b[cp]['result'], b[cp]['steps'])]
	print('## Run diff (checkpoint / step):', diff or 'none')
(E / 'summary.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
