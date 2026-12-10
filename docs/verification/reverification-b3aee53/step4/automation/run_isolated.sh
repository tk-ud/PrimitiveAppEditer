#!/bin/bash
# Supplementary run (not one of the two Regression Runs): every Checkpoint as its own single-Checkpoint Tool Run
# (Tool window Select + Run, same entry as the toolbar), on a new Fixture root and new Workbenches.
# A failed step is not retried (drive_tool sends Stop). Phase A: invalid-template profile Workbench for every
# Checkpoint except cp.data.value-display; Phase B: timezone-tokyo Workbench for cp.data.value-display.
# usage: run_isolated.sh <name> <portA> <portB>
set -u
n=$1; pa=$2; pb=$3
ROOT=/e/User/AppEditer/PrimitiveAppEditer; S=${SCRATCH:?}
PY=$ROOT/.venv312/Scripts/python.exe
E=$ROOT/.build/primitive-app-editor/${TAG:?}; Rw="E:\tmp\pae-${TAG}-$n"
cd $ROOT
kill_wb() { powershell -NoProfile -Command "Get-CimInstance Win32_Process | ? { \$_.Name -eq 'Code - OSS.exe' -and \$_.CommandLine -like '*pae-${TAG}-$n*' } | % { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 3"; }
wait_wb() { for i in $(seq 1 90); do curl -s http://127.0.0.1:$1/json/list | grep -q workbench && { echo "ready $1"; break; }; sleep 2; done; sleep 20; }
echo "== gen $n $(date -u +%FT%TZ)"
node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts --plan $E/plan.json "$Rw" > $E/fixtures-generate-$n.log 2>&1; echo "gen $?"
$PY $S/profile_settings.py "$Rw"
ids=$($PY -c "import json;p=json.load(open(r'$E/plan.json'));last='cp.build.export-selection-persistence';ids=sorted({f['checkpoint'] for f in p['fixtures']}-{last});print(' '.join(ids+[last]))")
# cp.build.export-selection-persistence runs last: in Regression Run #1 its s08 failure left an unsaved editor that kept
# every later Open Folder from switching the Workbench (precondition_failed cascade).
echo "== phase A"
cmd.exe //c "scripts\code.bat --remote-debugging-port=$pa --locale=en --disable-workspace-trust --skip-welcome --user-data-dir $Rw\empty-project+invalid-template.user-data --extensions-dir $Rw\extensions-a $Rw\cp.build.deploy-template-registrar\empty-project+invalid-template" > $E/workbench-$n-a.log 2>&1 &
wait_wb $pa
for id in $ids; do
	[ "$id" = "cp.data.value-display" ] && continue
	(cd tools/primitive-app-editor/gui-debugger && $PY $S/drive_tool.py "$E/$n/$id" checkpoint:$id -- --port $pa --fixtures "$Rw" > $E/$n-$id-stdout.txt 2>&1)
	echo "$id $(grep -E 'Finished|precondition|connection_error' $E/$n-$id-stdout.txt | tail -1)"
done
kill_wb
echo "== phase B"
cmd.exe //c "scripts\code.bat --remote-debugging-port=$pb --locale=en --disable-workspace-trust --skip-welcome --user-data-dir $Rw\seeded-project+timezone-tokyo.user-data --extensions-dir $Rw\extensions-b $Rw\cp.data.value-display\seeded-project+timezone-tokyo" > $E/workbench-$n-b.log 2>&1 &
wait_wb $pb
(cd tools/primitive-app-editor/gui-debugger && $PY $S/drive_tool.py "$E/$n/cp.data.value-display" checkpoint:cp.data.value-display -- --port $pb --fixtures "$Rw" > $E/$n-cp.data.value-display-stdout.txt 2>&1)
echo "cp.data.value-display $(grep -E 'Finished|precondition|connection_error' $E/$n-cp.data.value-display-stdout.txt | tail -1)"
kill_wb
echo "== done $n $(date -u +%FT%TZ)"
