# usage: dc.sh <docker compose args> ; the same -f set for every operation (Deploy Configuration.md §5)
cd ${OUT:-/e/User/AppEditer/pae-step6-r4/projects/business-management-app/build/output} && MSYS_NO_PATHCONV=1 docker compose -p step6r4 --env-file E:/User/AppEditer/pae-step6-r4/deploy/secrets/app.env -f compose.yml -f ${OVR:-E:/User/AppEditer/pae-step6-r4/deploy/compose.operator.yml} "$@"
