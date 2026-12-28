"""contract-coverage.json: every contract test case -> result and evidence. A case is pass only if every recorded result that names it passes in the final runs."""
import glob, json, os, re
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))).replace('\\', '/'); D = 'E:/User/AppEditer/PrimitiveAppEditer/docs/primitive-app-editor/business-app-contract/'
got = {}
for f in glob.glob(R + '/evidence/logs/release-2/*.json') + glob.glob(R + '/evidence/logs/conflict_*.json') + [R + '/evidence/logs/r2_after.json']:
	f = f.replace('\\', '/')
	if f.endswith('conflict_c10_c12.json'): continue  # superseded by conflict_c10.json / conflict_c12.json (README 5)
	for r in json.load(open(f, encoding='utf-8'))['results']:
		for i in re.findall(r'TC-(?:BA|INV)-\d+-\d+', r['tc'] + ' ' + ' '.join(o['check'] for o in r['observations'])): got.setdefault(i, []).append((r['status'], 'evidence/' + f.split('evidence/')[1], r['tc']))
X = json.load(open(R + '/tests/coverage-notes.json', encoding='utf-8')) if os.path.exists(R + '/tests/coverage-notes.json') else {}
out = []
for t in json.load(open(D + 'testcases.json', encoding='utf-8'))['test_cases']:
	g = got.get(t['id'], []) + [tuple(x) for x in X.get(t['id'], [])]; out.append({'id': t['id'], 'title': t['title'], 'result': 'not_executed' if not g else 'pass' if all(x[0] == 'pass' for x in g) else 'fail', 'evidence': [f'{e} ({c})' for _, e, c in g]})
json.dump({'cases': out}, open(R + '/evidence/contract-coverage.json', 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=1); n = {}
for o in out: n[o['result']] = n.get(o['result'], 0) + 1
print(n, [o['id'] for o in out if o['result'] != 'pass'])
