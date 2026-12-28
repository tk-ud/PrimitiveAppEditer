"""Digest of every row of items / logs, reg and schema_history of one database: argv <out.json> [dbname]"""
from h import *
import hashlib
if len(sys.argv) > 2: DB['dbname'] = sys.argv[2]
def digest():
	o = {}
	for r in sql("SELECT table_schema s, table_name t FROM information_schema.tables WHERE table_schema IN ('items','logs','reg','primitive_app') AND table_type='BASE TABLE' ORDER BY 1,2"):
		n = f'"{r["s"]}"."{r["t"]}"'; rows = sorted(json.dumps(x['j'], sort_keys=True) for x in sql(f'SELECT to_jsonb(t) j FROM {n} t')); o[f'{r["s"]}.{r["t"]}'] = [len(rows), hashlib.sha256('\n'.join(rows).encode()).hexdigest()[:16]]
	o['physical'] = hashlib.sha256(json.dumps(sql("SELECT table_schema, table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema IN ('items','logs') ORDER BY 1,2,3")).encode()).hexdigest()[:16]
	o['indexes'] = hashlib.sha256(json.dumps(sql("SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE schemaname IN ('items','logs') ORDER BY 1,2,3")).encode()).hexdigest()[:16]
	return o
if __name__ == '__main__': d = digest(); json.dump(d, open(sys.argv[1], 'w'), indent=1); print(sum(v[0] for v in d.values() if isinstance(v, list)), 'rows', d['physical'], d['indexes'])
