import json, sys, pathlib
root = pathlib.Path(sys.argv[1])
for ud in sorted(root.glob('*.user-data')):
    f = ud / 'User' / 'settings.json'
    cur = json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}
    cur.update({"files.simpleDialog.enable": True, "window.dialogStyle": "custom"})
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(cur, indent="\t") + "\n", encoding='utf-8')
    print(f, json.dumps(cur))
