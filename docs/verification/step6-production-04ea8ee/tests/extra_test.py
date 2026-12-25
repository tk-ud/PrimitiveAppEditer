"""DDL double application under concurrent `migrate --apply`, and restore of the pre-update backup."""
import sys; sys.argv = [sys.argv[0]]
exec(open('conflict_test.py', encoding='utf-8').read().split("@scenario('c03'")[0])
from concurrent.futures import ThreadPoolExecutor
@case('EXTRA-APPLY-CONCURRENT', 'three concurrent migrate --apply run the DDL once')
def _(c):
	PORT['cc'] = 8110; s = Case('cc', 'c10'); b = s.digest(); r = list(ThreadPoolExecutor(3).map(lambda i: s.migrate('--apply'), range(3))); d = s.digest(); st = s.q('SELECT seq, mode FROM primitive_app.schema_history ORDER BY seq')
	c([dict(x) for x in st] == [{'seq': 1, 'mode': 'init'}, {'seq': 2, 'mode': 'migrate'}, {'seq': 3, 'mode': 'migrate'}], 'release 3 recorded once', st); c(sorted(x[0] for x in r) == [0, 0, 0] and sum('release 3 (' in x[1] for x in r) == 1, 'exactly one process ran 3.sql', [x[1][-160:] for x in r]); c({k_ for k_ in d if d[k_] != b.get(k_)} == {'items.departments', 'primitive_app.schema_history', 'physical'}, 'only departments and schema_history changed', {k_ for k_ in d if d[k_] != b.get(k_)})
@case('EXTRA-BACKUP', 'the pg_dump taken before the update restores the Release 1 state')
def _(c):
	psql = lambda q: sh('docker', 'exec', 'step6r4-database-1', 'psql', '-U', 'application', '-d', 'postgres', '-c', q); psql('DROP DATABASE IF EXISTS restored'); psql('CREATE DATABASE restored'); r = subprocess.run(['docker', 'exec', '-i', 'step6r4-database-1', 'pg_restore', '-U', 'application', '-d', 'restored'], stdin=open(f'{ROOT}/deploy/secrets/backup-r1.dump', 'rb'), capture_output=True); c(r.returncode == 0, 'pg_restore', r.stderr[-300:])
	p = subprocess.run([sys.executable, '-X', 'utf8', 'snap.py', f'{ROOT}/evidence/logs/snap-r1-restored.json', 'restored'], capture_output=True, text=True); a, b = (json.load(open(f'{ROOT}/evidence/logs/{n}.json')) for n in ('snap-r1', 'snap-r1-restored')); c(a == b, 'digest of every table, column and index equals the one before the update', {k_ for k_ in a if a[k_] != b.get(k_)})
save('extra_test.json')
