"""JSON Contract Test (業務管理アプリ.md 運用方法 1) for the Step 6 re-verification contract.

Usage: python -I tests/contract_test.py [--write-traceability]
Run from docs/verification/step6-reverification-51165eb. Exit code 0 when every check passes.
"""
import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent.parent
REPO = HERE.parents[2]
CONTRACT = HERE / 'contract'

results = []


def check(name, ok, detail=''):
	results.append((name, bool(ok), detail))


def load(name):
	with open(CONTRACT / name, encoding='utf-8') as f:
		return json.load(f)


req_doc = load('requirements.json')
oq_doc = load('owner_questions.json')
unit_doc = load('contract.json')
tc_doc = load('testcases.json')

# The specifications were rewritten after the Owner decisions (see docs/primitive-app-editor/business-app-contract).
# This historical contract is checked against the specification text at target_main, the commit it was transcribed from.
import subprocess


def read_at(commit, path):
	return subprocess.run(['git', '-C', str(REPO), 'show', f'{commit}:{path}'], capture_output=True, check=True).stdout.decode('utf-8')


sources = {key: read_at(req_doc['target_main'], path).splitlines() for key, path in req_doc['sources'].items()}

# 1. Requirements: unique ids, cited lines exist, quote inside the cited lines.
reqs = req_doc['requirements']
req_ids = [r['id'] for r in reqs]
check('requirements: ids unique', len(req_ids) == len(set(req_ids)))
for r in reqs:
	lines = sources[r['source']]
	a, b = r['lines']
	in_range = 1 <= a <= b <= len(lines)
	check(f"{r['id']}: lines {a}-{b} exist", in_range)
	if in_range:
		text = '\n'.join(lines[a - 1:b])
		check(f"{r['id']}: quote found in cited lines", r['quote'] in text, r['quote'])

# 2. Owner questions.
oqs = oq_doc['questions']
oq_ids = [q['id'] for q in oqs]
check('owner questions: ids unique', len(oq_ids) == len(set(oq_ids)))
for q in oqs:
	for key in ['id', 'classification', 'title', 'location', 'missing', 'impact', 'decision_needed', 'previous', 'recheck']:
		check(f"{q['id']}: key {key}", key in q and q[key] not in (None, ''))

# 3. Units.
required = unit_doc['required_keys']
units = unit_doc['units']
unit_ids = [u['id'] for u in units]
by_id = {u['id']: u for u in units}
check('units: ids unique', len(unit_ids) == len(set(unit_ids)))
ref_pattern = re.compile(r'^(app|inv) L(\d+)(?:-(\d+))?')


def contains_pending(value):
	if isinstance(value, str):
		return value.startswith('pending')
	if isinstance(value, list):
		return any(contains_pending(v) for v in value)
	if isinstance(value, dict):
		return any(contains_pending(v) for v in value.values())
	return False


for u in units:
	uid = u['id']
	for key in required:
		check(f'{uid}: key {key}', key in u)
	check(f'{uid}: status valid', u['status'] in ('issued', 'pending_owner_decision'), u['status'])
	for rid in u['requirements']:
		check(f'{uid}: requirement {rid} exists', rid in req_ids)
	for oid in u['open_questions'] + u['implementability']['blocked_by']:
		check(f'{uid}: question {oid} exists', oid in oq_ids)
	for dep in u['depends_on']:
		check(f'{uid}: depends_on {dep} exists', dep in by_id)
	for ref in u['references']:
		m = ref_pattern.match(ref)
		if m:
			lines = sources[m.group(1)]
			last = int(m.group(3) or m.group(2))
			check(f'{uid}: reference {ref} within file', int(m.group(2)) <= last <= len(lines))
	if u['status'] == 'issued':
		check(f'{uid}: issued has expected values', len(u['expected']) > 0)
		check(f'{uid}: issued has test cases', len(u['test_cases']) > 0)
		check(f'{uid}: issued has no open question', len(u['open_questions']) == 0)
		check(f'{uid}: issued has no pending field', not contains_pending({k: u[k] for k in required if k not in ('open_questions',)}))
	else:
		check(f'{uid}: pending names open questions', len(u['open_questions']) > 0)
		check(f'{uid}: pending defines no expected value', len(u['expected']) == 0)
		check(f'{uid}: pending defines no test case', len(u['test_cases']) == 0)
	check(f"{uid}: implementability state valid", u['implementability']['state'] in ('ready', 'blocked'))
	check(f"{uid}: blocked state names a blocker", u['implementability']['state'] == 'ready' or len(u['implementability']['blocked_by']) > 0)

covered = {rid for u in units for rid in u['requirements']}
for rid in req_ids:
	check(f'{rid}: covered by a unit', rid in covered)
referenced_oq = {oid for u in units for oid in u['open_questions'] + u['implementability']['blocked_by']}
for oid in oq_ids:
	check(f'{oid}: referenced by a unit', oid in referenced_oq)

# 4. Test cases.
tcs = tc_doc['test_cases']
tc_ids = [t['id'] for t in tcs]
check('test cases: ids unique', len(tc_ids) == len(set(tc_ids)))
stages = {'json_contract', 'implementation_consistency', 'build_static', 'runtime', 'acceptance'}
for t in tcs:
	check(f"{t['id']}: unit exists and is issued", t['unit'] in by_id and by_id[t['unit']]['status'] == 'issued')
	check(f"{t['id']}: stage valid", t['stage'] in stages, t['stage'])
	check(f"{t['id']}: expected defined", bool(t.get('expected')))
for u in units:
	listed = sorted(u['test_cases'])
	actual = sorted(t['id'] for t in tcs if t['unit'] == u['id'])
	check(f"{u['id']}: test case list matches testcases.json", listed == actual, f'{listed} vs {actual}')

failed = [r for r in results if not r[1]]
for name, ok, detail in results:
	print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if not ok and detail else ''))
print(f'\n{len(results) - len(failed)}/{len(results)} checks passed')

if '--write-traceability' in sys.argv and not failed:
	out = ['# Traceability (generated from contract/*.json by tests/contract_test.py --write-traceability)', '']
	out.append('## Requirement -> unit -> test case')
	out.append('')
	out.append('| Requirement | Source | Unit | Unit status | Implementability | Test cases | Open questions |')
	out.append('|---|---|---|---|---|---|---|')
	for r in reqs:
		for u in units:
			if r['id'] in u['requirements']:
				out.append(f"| {r['id']} | {r['source']} L{r['lines'][0]}-{r['lines'][1]} | {u['id']} {u['title']} | {u['status']} | {u['implementability']['state']} ({', '.join(u['implementability']['blocked_by']) or '-'}) | {', '.join(u['test_cases']) or '-'} | {', '.join(u['open_questions']) or '-'} |")
	out.append('')
	out.append('## Test case -> expected value')
	out.append('')
	out.append('| Test case | Unit | Stage | Expected |')
	out.append('|---|---|---|---|')
	for t in tcs:
		out.append(f"| {t['id']} | {t['unit']} | {t['stage']} | {t['expected']} |")
	out.append('')
	(HERE / 'traceability.md').write_text('\n'.join(out), encoding='utf-8')
	print('wrote traceability.md')

sys.exit(1 if failed else 0)
