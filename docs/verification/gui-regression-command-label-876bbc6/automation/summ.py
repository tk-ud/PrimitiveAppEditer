import sys,yaml,collections,pathlib
R=pathlib.Path(r'E:/User/AppEditer/PrimitiveAppEditer/.build/primitive-app-editor/gui-debug/runs')
for label,rid in zip(sys.argv[1::2],sys.argv[2::2]):
    y=yaml.safe_load(open(R/rid/'result.yaml',encoding='utf-8'))
    cps=y.get('checkpoints') or y.get('results') or []
    cc=collections.Counter(); sc=collections.Counter(); lines=[]
    for c in cps:
        cc[c['result']]+=1
        for s in c.get('steps',[]):
            sc[s.get('state')]+=1
            if c['checkpoint'] in('cp.data.value-display','cp.inspector.save-pointer','cp.registry.table-namespace','cp.registry.relation-identity','cp.workbench.views','cp.build.export-checklists') and s['id'] in('s03','s05h1','s06','s07','s10','s11','s12','s13','s21','s01'):
                lines.append(f"    {c['checkpoint']} {s['id']} {s.get('state')}")
            if s.get('state')=='failed': lines.append(f"    FAIL {c['checkpoint']} {s['id']} {s.get('error')} {s.get('actual')}")
    print(label,rid,dict(cc),dict(sc)); print('\n'.join(lines))
