#!/bin/bash
# One independent Regression Run: new Fixture root, one new Workbench per profile phase, no Retry.
# usage: run_cycle.sh <n> <first CDP port>   (uses 4 consecutive ports)
#   A  invalid-template                  Regression Run (all GUI Maps; the 3 Maps of other profiles are precondition_failed by contract)
#   B  timezone-tokyo                    cp.data.value-display
#   C  clean                             cp.build.github-actions-scaffold
#   D  invalid-github-actions-template   cp.build.github-actions-template-registrar
set -u
n=$1; p=$2; TAG=gui-verify-0a592b4
ROOT=/e/User/AppEditer/PrimitiveAppEditer
PY=$ROOT/.venv312/Scripts/python.exe
E=$ROOT/.build/primitive-app-editor/$TAG; S=$E/automation; Rw="E:\\tmp\\pae-$TAG-run$n"
export PYTHONIOENCODING=utf-8
cd $ROOT
[ -e "/e/tmp/pae-$TAG-run$n" ] && { echo "fixture root exists"; exit 1; }
# only Workbench processes started on this Run's own Fixture root
kill_wb() { powershell -NoProfile -Command "Get-CimInstance Win32_Process | ? { \$_.Name -eq 'Code - OSS.exe' -and \$_.CommandLine -like '*pae-$TAG-run$n*' } | % { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 3"; }
wait_wb() { for i in $(seq 1 90); do curl -s http://127.0.0.1:$1/json/list | grep -q workbench && { echo "ready $1"; break; }; sleep 2; done; sleep 20; }
phase() { # <letter> <fixture+profile> <checkpoint of the first folder> <mode>
	local l=$1 fp=$2 cp=$3 mode=$4
	echo "== run$n phase $l port $p $(date -u +%FT%TZ)"
	cmd.exe //c "scripts\\code.bat --remote-debugging-port=$p --locale=en --disable-workspace-trust --skip-welcome --user-data-dir $Rw\\$fp.user-data --extensions-dir $Rw\\extensions-$l $Rw\\$cp\\$fp" > $E/workbench-run$n-$l.log 2>&1 &
	wait_wb $p
	(cd tools/primitive-app-editor/gui-debugger && $PY $S/drive_tool.py "$E/run$n-$l" $mode -- --port $p --fixtures "$Rw" > $E/run$n-$l-stdout.txt 2>&1); echo "drive $l exit $?"
	kill_wb
	p=$((p+1))
}
echo "== gen run$n $(date -u +%FT%TZ) HEAD $(git rev-parse HEAD)"
node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts --plan $E/plan.json "$Rw" > $E/fixtures-generate-run$n.log 2>&1 || { echo "gen failed"; exit 1; }
$PY $S/profile_settings.py "$Rw"
phase a empty-project+invalid-template cp.build.deploy-template-registrar regression
phase b seeded-project+timezone-tokyo cp.data.value-display checkpoint:cp.data.value-display
phase c empty-project+clean cp.build.github-actions-scaffold checkpoint:cp.build.github-actions-scaffold
phase d empty-project+invalid-github-actions-template cp.build.github-actions-template-registrar checkpoint:cp.build.github-actions-template-registrar
git diff -- docs/primitive-app-editor/roadmap.yaml > $E/roadmap-diagnostics-after-run$n.diff
echo "== done run$n $(date -u +%FT%TZ)"
