"""The Release 1 -> 2 update repeated with the final code on the clone taken right before the real update."""
import sys; sys.argv = [sys.argv[0]]
exec(open('conflict_test.py', encoding='utf-8').read().split("@scenario('c03'")[0])
@case('REDEPLOY-FINAL-CODE', 'Release 1 -> 2 with the final image')
def _(c):
	PORT['r2'] = 8111; s = Case('r2'); s.meta = OLDMETA; sh('docker', 'exec', 'step6r4-database-1', 'psql', '-U', 'application', '-d', 'postgres', '-c', 'DROP DATABASE scn_r2 WITH (FORCE)'); r = sh('docker', 'exec', 'step6r4-database-1', 'psql', '-U', 'application', '-d', 'postgres', '-c', 'CREATE DATABASE scn_r2 TEMPLATE r1clone'); assert r.returncode == 0, r.stderr
	real = json.load(open(f'{ROOT}/evidence/logs/snap-r2-applied.json')); c(s.digest() == json.load(open(f'{ROOT}/evidence/logs/snap-r1.json')), 'starts from the state before the real update'); p = s.migrate('--plan'); x = s.migrate('--apply'); c((p[0], x[0]) == (0, 0), 'plan and apply succeed', x[1][-300:]); d = s.digest(); diff = {k_ for k_ in d if d[k_] != real.get(k_)}; c(diff <= {'primitive_app.schema_history'}, 'same result as the real update (schema_history holds the time)', diff)
	c(s.api() is True, 'the final API starts'); st = s.q('SELECT status, summary FROM reg.deploy_state ORDER BY started_at DESC LIMIT 1')[0]; c(st['status'] == 'succeeded' and len(st['summary']['changes']) == 3, 'three registry changes applied', st['summary']['changes']); a = admin(s); c(a.search(json.load(open(f'{ROOT}/evidence/logs/r2-before-state.json'))['runtime_table']).j['total'] == 3, 'runtime rows kept'); s.down()
save('final_update_test.json')
