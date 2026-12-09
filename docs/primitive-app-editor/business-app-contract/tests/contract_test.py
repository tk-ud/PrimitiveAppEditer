"""Consistency test of the Sample Application JSON contract.

Run from the repository root: python -I docs/primitive-app-editor/business-app-contract/tests/contract_test.py
Checks that every requirement quote is on the cited line of the current spec, that every unit is complete
and issued, and that units, requirements, test cases, decisions and prerequisites reference each other.
"""
import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
BASE = HERE.parent
REPO = BASE.parents[2]
failures = []


def check(cond, message):
	if not cond:
		failures.append(message)


def load(name):
	with open(BASE / name, encoding='utf-8') as f:
		return json.load(f)


req_doc = load('requirements.json')
contract = load('contract.json')
tests = load('testcases.json')
decisions = load('decisions.json')

# 1. requirement quotes are on the cited lines of the current spec
lines = {k: (REPO / p).read_text(encoding='utf-8').splitlines() for k, p in req_doc['sources'].items()}
reqs = {}
for r in req_doc['requirements']:
	check(r['id'] not in reqs, f"duplicate requirement {r['id']}")
	reqs[r['id']] = r
	src = lines.get(r['source'])
	check(src is not None, f"{r['id']}: unknown source {r['source']}")
	if src is None:
		continue
	start, end = r['lines']
	check(1 <= start <= end <= len(src), f"{r['id']}: line range out of bounds")
	text = '\n'.join(src[start - 1:end])
	check(r['quote'] in text, f"{r['id']}: quote not on {r['source']}:{start}")

# 2. units are complete and issued
units = {}
keys = contract['required_keys']
prereq_ids = {p['id'] for p in contract['prerequisites']}
for u in contract['units']:
	check(u['id'] not in units, f"duplicate unit {u['id']}")
	units[u['id']] = u
	for k in keys:
		check(k in u, f"{u['id']}: missing key {k}")
	check(u.get('status') == 'issued', f"{u['id']}: status {u.get('status')} is not issued")
	check(len(u.get('requirements', [])) > 0, f"{u['id']}: no requirements")
	check(len(u.get('test_cases', [])) > 0, f"{u['id']}: no test cases")
	check(len(u.get('expected', [])) == len(u.get('test_cases', [])), f"{u['id']}: expected / test_cases count differs")
	impl = u.get('implementability', {})
	check(impl.get('state') in ('ready', 'blocked'), f"{u['id']}: bad implementability state")
	check((impl.get('state') == 'blocked') == bool(impl.get('blocked_by')), f"{u['id']}: implementability state and blocked_by disagree")
	for b in impl.get('blocked_by', []):
		check(b in prereq_ids, f"{u['id']}: unknown prerequisite {b}")
	for rid in u.get('requirements', []):
		check(rid in reqs, f"{u['id']}: unknown requirement {rid}")
	for ref in u.get('references', []):
		check(re.fullmatch(r'(app|inv) §[0-9]+(\.[0-9]+)?|(app|inv) [^§].*', ref) is not None, f"{u['id']}: bad reference {ref}")

for u in units.values():
	for d in u['depends_on']:
		check(d in units, f"{u['id']}: unknown dependency {d}")

# 3. every requirement is covered by a unit
covered = {rid for u in units.values() for rid in u['requirements']}
for rid in reqs:
	check(rid in covered, f"{rid}: not covered by any unit")

# 4. test cases
stages = {'json_contract', 'implementation_consistency', 'build_static', 'runtime', 'acceptance'}
tcs = {}
for t in tests['test_cases']:
	check(t['id'] not in tcs, f"duplicate test case {t['id']}")
	tcs[t['id']] = t
	check(t['unit'] in units, f"{t['id']}: unknown unit {t['unit']}")
	check(t['stage'] in stages, f"{t['id']}: unknown stage {t['stage']}")
	for k in ('title', 'input', 'expected'):
		check(bool(t.get(k)), f"{t['id']}: empty {k}")
for u in units.values():
	for tid in u['test_cases']:
		check(tid in tcs and tcs[tid]['unit'] == u['id'], f"{u['id']}: test case {tid} missing or owned by another unit")
check(len(tcs) == sum(len(u['test_cases']) for u in units.values()), 'test cases not referenced by a unit')

# 5. decisions OQ-02..OQ-19 are applied and used
dec_ids = [d['id'] for d in decisions['decisions']]
check(dec_ids == [f'OQ-{n:02d}' for n in range(2, 20)], f'decisions are not exactly OQ-02..OQ-19: {dec_ids}')
used = {d for u in units.values() for d in u['decisions']}
for d in dec_ids:
	check(d in used, f'{d}: not referenced by any unit')
for u in units.values():
	for d in u['decisions']:
		check(d in dec_ids, f"{u['id']}: unknown decision {d}")

# 6. acceptance IDs of the spec are covered by test cases
app_text = '\n'.join(lines['app'])
inv_text = '\n'.join(lines['inv'])
tc_text = json.dumps(tests, ensure_ascii=False)
for at in sorted(set(re.findall(r'\| (AT-\d\d) \|', app_text))):
	check(f'({at})' in tc_text, f'{at}: no test case')
for at in sorted(set(re.findall(r'\| (INV-AT-\d\d) \|', inv_text))):
	check(f'({at})' in tc_text, f'{at}: no test case')

print(f'requirements {len(reqs)}, units {len(units)}, test cases {len(tcs)}, decisions {len(dec_ids)}')
if failures:
	for f in failures:
		print('FAIL', f)
	sys.exit(1)
print('PASS')
