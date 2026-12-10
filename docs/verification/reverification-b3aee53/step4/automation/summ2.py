"""Summarize GUI Debug Tool Run Artifacts: per-Checkpoint result, step state counts, failed steps.

usage: python summ2.py <label> <run id> [<label> <run id> ...]
"""
import collections
import json
import pathlib
import sys

import yaml

R = pathlib.Path(r'E:/User/AppEditer/PrimitiveAppEditer/.build/primitive-app-editor/gui-debug/runs')
out = {}
for label, rid in zip(sys.argv[1::2], sys.argv[2::2]):
	y = yaml.safe_load(open(R / rid / 'result.yaml', encoding='utf-8'))
	cps = y.get('checkpoints') or y.get('results') or []
	cc = collections.Counter()
	sc = collections.Counter()
	per = {}
	fails = []
	for c in cps:
		cc[c['result']] += 1
		steps = c.get('steps', [])
		per[c['checkpoint']] = {'result': c['result'], 'steps': dict(collections.Counter(s.get('state') for s in steps))}
		for s in steps:
			sc[s.get('state')] += 1
			if s.get('state') == 'failed':
				fails.append({'checkpoint': c['checkpoint'], 'step': s['id'], 'error': s.get('error'), 'actual': s.get('actual')})
	out[label] = {'run': rid, 'checkpoints': dict(cc), 'steps': dict(sc), 'per_checkpoint': per, 'failed_steps': fails}
	print(label, rid, 'checkpoints', dict(cc), 'steps', dict(sc))
	for f in fails:
		print('   FAIL', f['checkpoint'], f['step'], str(f['error'])[:160])
	for k, v in per.items():
		if v['result'] != 'passed':
			print('   ', k, v)
json.dump(out, open(pathlib.Path(sys.argv[0]).with_name('summary-' + '-'.join(sys.argv[1::2]) + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
