# usage: dc.sh <docker compose args> ; the same -f set for every operation (Deploy Configuration.md §5)
cd ${OUT:-/e/User/AppEditer/pae-step6-r5/projects/business-management-app/build/output} && MSYS_NO_PATHCONV=1 docker compose -p step6r5 --env-file E:/User/AppEditer/pae-step6-r5/deploy/secrets/app.env -f compose.yml -f ${OVR:-E:/User/AppEditer/pae-step6-r5/deploy/compose.operator.yml} "$@"
