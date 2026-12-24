"""Consistency test of the Sample Application JSON contract.

Run from the repository root: python -I docs/primitive-app-editor/business-app-contract/tests/contract_test.py
Checks that every requirement quote is on the cited line of the current spec, that every unit is complete,
that unit status / implementability follow the status model, that prerequisites match roadmap.yaml, and that
units, requirements, test cases and decisions reference each other.

A PASS is structural: it does not verify semantic completeness of the spec or any runtime behavior.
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
	check(u.get('status') in contract['status_model']['status'], f"{u['id']}: unknown status {u.get('status')}")
	if u.get('status') == 'issued':
		check(u.get('open_decisions') == [], f"{u['id']}: issued unit with open decisions {u.get('open_decisions')}")
	else:
		check(bool(u.get('open_decisions')), f"{u['id']}: draft unit without open_decisions")
	check(len(u.get('requirements', [])) > 0, f"{u['id']}: no requirements")
	check(len(u.get('test_cases', [])) > 0, f"{u['id']}: no test cases")
	check(len(u.get('expected', [])) == len(u.get('test_cases', [])), f"{u['id']}: expected / test_cases count differs")
	impl = u.get('implementability', {})
	check(impl.get('state') in contract['status_model']['implementability'], f"{u['id']}: bad implementability state")
	check((impl.get('state') == 'blocked') == bool(impl.get('blocked_by')), f"{u['id']}: implementability state and blocked_by disagree")
	for b in impl.get('blocked_by', []):
		check(b in prereq_ids, f"{u['id']}: unknown prerequisite {b}")
	for rid in u.get('requirements', []):
		check(rid in reqs, f"{u['id']}: unknown requirement {rid}")
	for ref in u.get('references', []):
		check(re.fullmatch(r'(app|inv) §[0-9]+(\.[0-9]+)?|(app|inv) [^§].*', ref) is not None, f"{u['id']}: bad reference {ref}")

# 2b. prerequisites match roadmap.yaml, and no unit is draft while the spec lists no open Owner decision
roadmap = (REPO / 'docs/primitive-app-editor/roadmap.yaml').read_text(encoding='utf-8')
for p in contract['prerequisites']:
	m = re.search(r'- id: "' + re.escape(p['ref']) + r'"\n(?:.*\n)*?        status: "([^"]+)"', roadmap)
	check(m is not None, f"{p['id']}: Bundle {p['ref']} not in roadmap.yaml")
	if m:
		check(m.group(1) == p['state'], f"{p['id']}: state {p['state']} != roadmap status {m.group(1)}")
		if m.group(1) == 'implemented':
			check(not any(p['id'] in u['implementability']['blocked_by'] for u in units.values()), f"{p['id']}: implemented but still blocks units")
check('Owner 判断の未確定事項 = なし' in '\n'.join(lines['app']), 'spec §18 lists open Owner decisions')
check(all(u['status'] == 'issued' for u in units.values()), 'draft units exist while spec §18 lists no open Owner decision')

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

# 5. decisions are applied and used
dec_ids = [d['id'] for d in decisions['decisions']]
expected_ids = [f'OQ-{n:02d}' for n in range(2, 20)] + [f'PR264-D{n}' for n in range(1, 6)] + [f'ISSUE390-F{n:02d}' for n in range(1, 5)]
check(dec_ids == expected_ids, f'decisions are not exactly OQ-02..OQ-19, PR264-D1..D5, ISSUE390-F01..F04: {dec_ids}')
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

# 7. Definition fixtures (App Editer.md §31 Application Definition Registry Projection)
fixture_refs = sorted(set(re.findall(r'fixtures/[A-Za-z0-9_.-]+\.json', tc_text)))
for ref in fixture_refs:
	check((BASE / ref).is_file(), f'test cases reference missing fixture {ref}')
LEGACY_KEYS = ['tables', 'relations', 'functions', 'renderers', 'bindings']
TABLE_KEYS = ['uuid', 'index', 'schema', 'name', 'label', 'created_at', 'columns']
COLUMN_KEYS = ['uuid', 'index', 'name', 'label', 'kind', 'not_null', 'unique', 'writable', 'searchable', 'enum', 'element_kind']
ENUM_KEYS = ['uuid', 'index', 'name', 'label', 'values', 'group_tags', 'created_at']
RELATION_KEYS = ['uuid', 'index', 'name', 'label', 'main_table', 'relations', 'created_at']
full_path = BASE / 'fixtures/application.definition.full-registry.json'
legacy_path = BASE / 'fixtures/application.definition.legacy-only.json'
check(full_path.is_file() and legacy_path.is_file(), 'Definition fixtures missing')
if full_path.is_file() and legacy_path.is_file():
	with open(full_path, encoding='utf-8') as f:
		full = json.load(f)
	with open(legacy_path, encoding='utf-8') as f:
		legacy = json.load(f)
	check(list(full) == LEGACY_KEYS + ['registry'], f'full fixture top-level keys {list(full)}')
	check(list(legacy) == LEGACY_KEYS, f'legacy fixture top-level keys {list(legacy)}')
	check(all(full[k] == legacy[k] for k in LEGACY_KEYS), 'legacy top-level projection differs between the fixtures')
	reg = full.get('registry', {})
	check(list(reg) == ['tables', 'enums', 'relations'], f'registry keys {list(reg)}')
	enum_ids = {e['uuid'] for e in reg.get('enums', [])}
	columns = {}
	for t in reg.get('tables', []):
		check(list(t) == TABLE_KEYS, f"registry table {t.get('name')} keys {list(t)}")
		for c in t.get('columns', []):
			check(list(c) == COLUMN_KEYS, f"registry column {t.get('name')}.{c.get('name')} keys {list(c)}")
			columns[c['uuid']] = t['uuid']
			check(c['enum'] is None or c['enum'] in enum_ids, f"column {c['name']} enum does not resolve")
	table_ids = {t['uuid'] for t in reg.get('tables', [])}
	for e in reg.get('enums', []):
		check(list(e) == ENUM_KEYS, f"registry enum {e.get('name')} keys {list(e)}")
		check(all(list(v) == ['value', 'label'] for v in e['values']), f"enum {e['name']} values")
	for r in reg.get('relations', []):
		check(list(r) == RELATION_KEYS, f"registry relation {r.get('name')} keys {list(r)}")
		check(r['main_table'] in table_ids, f"relation {r['name']} main_table does not resolve")
		for j in r['relations']:
			check(j['join_table'] in table_ids, f"relation {r['name']} join_table does not resolve")
			for side, table in (('main_column', r['main_table']), ('join_column', j['join_table'])):
				ref = j[side]
				check(ref == {'row_identity': True} or columns.get(ref.get('column_uuid')) == table, f"relation {r['name']} {side} does not resolve")
	# the fixture must exercise the fields the legacy projection lacks
	cols = [c for t in reg.get('tables', []) for c in t['columns']]
	check(any(c['writable'] is False for c in cols) and any(c['writable'] is True for c in cols), 'fixture lacks writable true / false')
	check(any(c['label'] == '' for c in cols) and any(c['label'] for c in cols), 'fixture lacks empty and non-empty labels')
	check(any(c['enum'] for c in cols), 'fixture lacks an enum column')
	check(any(e['group_tags'] for e in reg.get('enums', [])), 'fixture lacks group_tags')
	check(any(j['join_column'] == {'row_identity': True} or j['main_column'] == {'row_identity': True} for r in reg.get('relations', []) for j in r['relations']), 'fixture lacks a row_identity join')
	legacy_cols = [c for t in legacy['tables'] for c in t['columns']]
	check(all('writable' not in c and 'label' not in c and 'index' not in c for c in legacy_cols), 'legacy fixture columns must keep the lossy projection shape')

# 8. the Kind -> PostgreSQL map of app §2.4 equals App Editer.md §31 PostgreSQL DDL
def kind_map(text, start, end):
	block = text.split(start, 1)[1].split(end, 1)[0]
	return dict(re.findall(r'\b(uuid|text|int|double|bool|date|timestamp|enum|json)\s*-> (DOUBLE PRECISION|[A-Z]+)', block))


core_text = (REPO / 'docs/primitive-app-editor/App Editer.md').read_text(encoding='utf-8')
app_kinds = kind_map(app_text, 'Kind -> PostgreSQL (App Editer.md §31 PostgreSQL DDL と同じ)', '物理Table')
core_kinds = kind_map(core_text, 'Kind -> PostgreSQL\n', '```')
check(len(core_kinds) == 9, f'App Editer.md §31 Kind map is incomplete: {core_kinds}')
check(app_kinds == core_kinds, f'app §2.4 Kind map {app_kinds} != App Editer.md §31 {core_kinds}')

print(f'requirements {len(reqs)}, units {len(units)}, test cases {len(tcs)}, decisions {len(dec_ids)}')
if failures:
	for f in failures:
		print('FAIL', f)
	sys.exit(1)
print('PASS (structural only: not a verification of implementation or runtime behavior)')
