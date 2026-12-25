"""TC-BA-00-01 .. 03 and the code coverage of TC-BA-28-01 (reads the results of the other suites of this LOGSET)."""
from h import *
import glob, re, subprocess
D = 'E:/User/AppEditer/PrimitiveAppEditer/docs/primitive-app-editor/'; C = json.load(open(D + 'business-app-contract/contract.json', encoding='utf-8'))['units']; app = open(D + '業務管理アプリ.md', encoding='utf-8').read(); inv = open(D + '業務管理アプリ-在庫管理.md', encoding='utf-8').read()
CODES = set(re.findall(r'^\| \d{3} \| ([a-z_]+) \|', app + '\n' + inv, re.M)); SRC = {f: open(f, encoding='utf-8').read() for f in glob.glob(ROOT + '/src/functions/BusinessApp/*.cs')}
OBS = {}
@case('TC-BA-00-01', 'contract test')
def _(c): r = subprocess.run([sys.executable, '-I', D + 'business-app-contract/tests/contract_test.py'], capture_output=True, text=True, encoding='utf-8'); c(r.returncode == 0, 'exit 0', (r.stdout + r.stderr)[-400:])
@case('TC-BA-00-02', 'no unresolved behavior issued')
def _(c): c({u['status'] for u in C} == {'issued'} and not [u['id'] for u in C if u['open_decisions']], 'no draft unit, no open decision', len(C)); c('Owner 判断の未確定事項 = なし' in app[app.index('\n## 18'):], 'spec §18 lists none')
@case('TC-BA-00-03', 'no route, table, enum value or error code outside the contract')
def _(c):
	src = '\n'.join(SRC.values()); used = set(re.findall(r'\["([a-z_]+)"\] = "', src[src.index('Titles = '):src.index('};', src.index('Titles = '))])) | set(re.findall(r'\((?:\w+, )?[45]\d\d, "([a-z_]+)"', src)); c(used == CODES, 'error codes used = codes of §15 and inventory', sorted(used ^ CODES) or len(used))
	groups, routes = {}, set()
	for s in SRC.values():
		g = {'app': ''}
		for v, p, r in re.findall(r'var (\w+) = (\w+)\.MapGroup\(\$?"([^"]*)"', s): g[v] = (g.get(p, '/api')) + r
		for p, m, r in re.findall(r'(\w+)\.Map(Get|Post|Patch|Delete)\(\$?"([^"]*)"', s): routes.add((m.upper(), (g.get(p, '/api') + r).replace('{{', '{').replace('}}', '}')))
	routes |= {('POST', '/api/inventory' + r) for r in re.findall(r'\bPost\("([^"]+)"', src)}
	spec = app + inv + json.dumps(C, ensure_ascii=False); bad = []
	for m, r in sorted(routes):
		for one_ in ([r.replace('{path}', k_) for k_ in ('enums', 'tables', 'dtos', 'aggregates')] if '{path}' in r else [r]):
			if one_ not in spec: bad.append(f'{m} {one_}')
	OBS['routes'] = sorted(f'{m} {r}' for m, r in routes); c(not bad, f'{len(routes)} mapped routes: paths not literally in the documents', bad)
	js = json.load(open(ROOT + '/src/config/business-app.registry.json', encoding='utf-8')); t = {x['name'] for x in js['table_registry']}; c(len(t) == 18 and all(n in app + inv for n in t), 'tables', len(t)); c(all(v['value'] in app + inv for e in js['enum_registry'] for v in e['values']), 'enum values')
@case('TC-BA-28-01', 'every code of §15 and inventory was observed as a response')
def _(c):
	txt = ' '.join(str(o['observed']) for f in glob.glob(f'{ROOT}/evidence/logs/{os.environ["LOGSET"]}/*.json') if 'contract_check' not in f for r in json.load(open(f, encoding='utf-8'))['results'] for o in r['observations']); miss = sorted(k_ for k_ in CODES if not re.search(rf"\b\d{{3}} {k_}\b|'code': '{k_}'|\(\d{{3}}, '{k_}'\)", txt)); c(not miss, f'{len(CODES)} codes; not observed in the recorded responses', miss)
save('contract_check.json')
print(json.dumps(OBS))
