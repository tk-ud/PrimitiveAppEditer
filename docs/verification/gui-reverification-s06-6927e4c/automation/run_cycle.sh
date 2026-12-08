#!/bin/bash
# usage: run_cycle.sh <n> <portA> <portB>
set -u
n=$1; pa=$2; pb=$3
ROOT=/e/User/AppEditer/PrimitiveAppEditer; S=${SCRATCH:?directory holding drive_tool.py / profile_settings.py}
PY=$ROOT/.venv312/Scripts/python.exe
E=$ROOT/.build/primitive-app-editor/gui-reverification-s06; Rw="E:\tmp\pae-gui-reverify-s06-run$n"; Ru=/e/tmp/pae-gui-reverify-s06-run$n
cd $ROOT
kill_wb() { powershell -NoProfile -Command "Get-CimInstance Win32_Process | ? { \$_.Name -eq 'Code - OSS.exe' -and \$_.CommandLine -like '*pae-gui-reverify-s06-run$n*' } | % { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 3"; }
wait_wb() { for i in $(seq 1 90); do curl -s http://127.0.0.1:$1/json/list | grep -q workbench && { echo "ready $1"; break; }; sleep 2; done; sleep 20; }
echo "== gen run$n $(date -u +%FT%TZ)"
node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts --plan $E/plan.json "$Rw" > $E/fixtures-generate-run$n.log 2>&1; echo "gen $?"
$PY $S/profile_settings.py "$Rw"
echo "== phase A"
cmd.exe //c "scripts\code.bat --remote-debugging-port=$pa --locale=en --disable-workspace-trust --skip-welcome --user-data-dir $Rw\empty-project+invalid-template.user-data --extensions-dir $Rw\extensions-a $Rw\cp.build.deploy-template-registrar\empty-project+invalid-template" > $E/workbench-run$n-a.log 2>&1 &
wait_wb $pa
(cd tools/primitive-app-editor/gui-debugger && $PY $S/drive_tool.py "$E/run$n-a" regression -- --port $pa --fixtures "$Rw" > $E/run$n-a-stdout.txt 2>&1); echo "driveA $?"
kill_wb
echo "== phase B"
cmd.exe //c "scripts\code.bat --remote-debugging-port=$pb --locale=en --disable-workspace-trust --skip-welcome --user-data-dir $Rw\seeded-project+timezone-tokyo.user-data --extensions-dir $Rw\extensions-b $Rw\cp.data.value-display\seeded-project+timezone-tokyo" > $E/workbench-run$n-b.log 2>&1 &
wait_wb $pb
(cd tools/primitive-app-editor/gui-debugger && $PY $S/drive_tool.py "$E/run$n-b" checkpoint:cp.data.value-display -- --port $pb --fixtures "$Rw" > $E/run$n-b-stdout.txt 2>&1); echo "driveB $?"
kill_wb
echo "== done run$n $(date -u +%FT%TZ)"
