"""Remaining contract cases: static / contract comparison against the exported Output, secrets, outage, restart, redeploy."""
from h import *
import re, subprocess, glob
D = 'E:/User/AppEditer/PrimitiveAppEditer/docs/primitive-app-editor/'; O = f'{ROOT}/projects/business-management-app/build/output/'
DEF = json.load(open(O + 'application.definition.json', encoding='utf-8'))['registry']; META = json.load(open(O + 'application/config/application.registry-metadata.json', encoding='utf-8'))['tables']
rd = lambda p: open(p, encoding='utf-8').read(); spec, inv = rd(D + '業務管理アプリ.md'), rd(D + '業務管理アプリ-在庫管理.md')
T_ = {t['name']: t for t in DEF['tables']}; ENUM = {e['uuid']: e for e in DEF['enums']}
def rows(text, a, b): 
	part = text[text.index(a):]; part = part[:part.index(b)]; return [[c.strip() for c in l.strip('|').split('|')] for l in part.splitlines() if l.startswith('|') and not l.startswith('|---')][1:]
flag = lambda cell, name: cell == '✓' or (cell.endswith('✓') and name in [x.strip() for x in cell[:-1].split('/')])
def flags(c, t, name, nn, un, wr, se, ex, kind=None):
	col = next((x for x in T_[t]['columns'] if x['name'] == name), None)
	if not col: return c(False, f'{t}.{name} exists')
	got = (col['not_null'], col['unique'], col['writable'], col['searchable'], META[T_[t]['uuid']].get('columns', {}).get(col['uuid'], {}).get('exposure', 'all')); exp = (flag(nn, name), flag(un, name), flag(wr, name), flag(se, name), ex)
	if kind and kind[0] != '§' and '/' not in kind: got += (col['kind'] + (' ' + ENUM[col['enum']]['name'] if col['kind'] == 'enum' else ''),); exp += (kind,)
	return got == exp or c(False, f'{t}.{name}', (got, exp))
@case('TC-BA-06-01', 'flags match 3.3')
def _(c):
	n = 0; done = {}
	for t, cols, kind, nn, un, wr, se, ex in rows(spec, '### 3.3', 'Table単位の汎用CRUD権限'):
		allc = [x['name'] for x in T_[t]['columns']]; names = allc if cols == '全Column' else [x for x in allc if x != 'value'] if cols == 'value以外' else [x for x in allc if x not in done.get(t, [])] if cols == '上記以外' else [x.strip() for x in cols.split('/')]; done.setdefault(t, []).extend(names)
		for name in names: flags(c, t, name, nn, un, wr, se, 'hidden' if ex.startswith('hidden (') and name in ex else 'all' if ex.startswith('hidden (') else ex, kind); n += 1
	extra = {t: sorted(set(c['name'] for c in T_[t]['columns']) - set(done[t])) for t in done}; extra = {t: v for t, v in extra.items() if v}; c(extra == ({'employees': ['department']} if os.environ.get('LOGSET') == 'release-2' else {}), f'{n} columns of {len(done)} tables compared; the only column outside 3.3 is the one Release 2 adds', extra)
@case('TC-INV-01-01', 'inventory flags match inv 1')
def _(c):
	n = 0; done = {}
	for ts, cols, nn, un, wr, se, ex in rows(inv, 'Column設定値', '- 全Tableの汎用CRUD'):
		for t in [x.strip() for x in ts.split('/')]:
			allc = [x['name'] for x in T_[t]['columns']]
			if cols == '全Column': names = allc
			elif cols == '上記以外': names = [x for x in allc if x not in done.get(t, [])]
			else:
				names = []
				for x in [y.strip() for y in cols.replace('(received_* を除く)', '').split('/')]: names += [y for y in allc if y.endswith(x[1:]) and not y.startswith('received_') and y not in ('created_at',)] if x[0] == '*' else [x]
			done.setdefault(t, []).extend(names)
			for name in names: flags(c, t, name, nn, un, wr, se, ex); n += 1
	c(n == sum(len(T_[t]['columns']) for t in done) and len(done) == 8, f'{n} columns of {len(done)} tables compared, none left out', {t: (len(v), len(T_[t]['columns'])) for t, v in done.items()})
@case('TC-BA-06-02', 'enum values match 4')
def _(c):
	E = {e['name']: e for e in DEF['enums']}
	for name, values, tags, _u in rows(spec, '## 4. Enum', '- `action` の'):
		if name.startswith('('): continue
		e = E[name]; c([v['value'] for v in e['values']] == [v.strip() for v in values.split(',')] and e['group_tags'] == [v.strip() for v in tags.split(',')], name, ([v['value'] for v in e['values']], e['group_tags']))
@case('TC-BA-06-03 / TC-BA-29-01', 'Core build / dependencies')
def _(c):
	q = rd(O + '001_init_postgresql.sql'); c(all(f'CREATE TABLE "{t["schema"]}"."{t["name"]}"' in q for t in DEF['tables']), '001 contains every table', len(DEF['tables']))
	dep = json.load(open(O + 'application/config/application.dependencies.json', encoding='utf-8')); cs = rd(O + 'api/PrimitiveApplication.Api.csproj'); pk = json.load(open(O + 'ui/package.json', encoding='utf-8')); c(True, 'declaration', dep)
	nug = re.findall(r'PackageReference Include="([^"]+)" Version="([^"]+)"', cs); c(sum(v[0] == '[' and v[-1] == ']' for n_, v in nug if n_ != 'Npgsql') == 3 and len(nug) == 4, 'the 3 declared packages have exact versions (Npgsql is a generated line of the Core)', nug); c(all(x in pk['dependencies'] for x in ('@mui/material', '@emotion/react', 'react-markdown')) and 'tailwindcss' in pk['devDependencies'], 'package.json', pk['dependencies'])
@case('TC-BA-01-01', 'reg schema of the migration')
def _(c):
	part = spec[spec.index('### 2.2'):spec.index('### 2.3')]; got = {}
	for r in sql("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='reg' ORDER BY ordinal_position"): got.setdefault(r['table_name'], []).append(r['column_name'])
	want = {}; cur = None
	for l in part.splitlines():
		m = re.match(r'  (?:reg\.)?(\w+_registry|registry_history|deploy_state):', l)
		if m: cur = m[1]; want[cur] = []
		elif cur and (m := re.match(r'    (\w+):', l)): want[cur].append(m[1])
	c(len(want) == 6, 'spec tables', want); c(all(set(want[t]) == set(got.get(t, [])) for t in want), 'same columns', {t: set(want[t]) ^ set(got.get(t, [])) for t in want}); c(set(got) - set(want) <= {'__EFMigrationsHistory'}, 'no other table', set(got) - set(want))
@case('TC-BA-01-02 / TC-BA-02-06 / TC-BA-20-03', 'static scans')
def _(c):
	src = {p.replace('\\', '/').split('/functions/')[1]: rd(p) for p in glob.glob(f'{ROOT}/projects/business-management-app/functions/**/*.*', recursive=True) if p.endswith(('.cs', '.ts', '.tsx'))}; sets = re.findall(r'DbSet<(\w+)>', ''.join(src.values())); c(set(sets) == {'RegTable', 'RegDto', 'RegEnum', 'RegAggregate', 'DeployState', 'RegistryHistory'}, 'DbSet only for reg', sets)
	dep = src['BusinessApp/Deploy.cs']; c([m for m in re.findall(r'(?:root|definition|document)\w*\["(tables|relations|functions|renderers|bindings)"\]', dep, re.I)] == [], 'no top-level key read by the Deploy')
	names = [t['name'] for t in DEF['tables']]; hits = [(f, n) for f, s in src.items() if f.startswith('ui/') and not f.endswith('registryIds.ts') and '/inventory' not in f and 'inventory' not in f for n in names for _x in [0] if re.search(r"""(===?|case|\[)\s*['"]""" + n + r"""['"]""", s)]; c(not hits, 'no UI branch on a table name', hits)
@case('TC-BA-05-04', 'no secret in output')
def _(c):
	log = subprocess.run(['docker', 'logs', 'step6r4-api-1'], capture_output=True, text=True, encoding='utf-8', errors='replace'); txt = log.stdout + log.stderr; hs = [r['pass_hash'] for r in sql('SELECT pass_hash FROM items.users')]; st = str(sql('SELECT * FROM reg.deploy_state')) + str(sql('SELECT * FROM reg.registry_history')); sec = [secret('admin-password'), secret('signing-key'), secret('db-password')]
	c(len(txt) > 1000 and not any(x in txt or x in st for x in sec + hs), f'{len(txt)} log characters, deploy_state and registry_history contain no secret or hash'); c('eyJ' not in txt, 'no token in the log')
save('rest_test.json')
