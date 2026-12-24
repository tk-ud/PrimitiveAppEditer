# usage: redeploy.sh <args of the API container>; database "redeploy" is a restored copy of the deployed one
set -a; . /e/User/AppEditer/pae-step6-r3/deploy/secrets/app.env; set +a
export ConnectionStrings__Application="Host=database;Database=${DBNAME:-redeploy};Username=application;Password=$DB_PASSWORD" Auth__SigningKey="$APP_SIGNING_KEY"
MSYS_NO_PATHCONV=1 timeout 40 docker run --rm --name step6r3-redeploy --network step6r3_default -e ConnectionStrings__Application -e Auth__SigningKey -e Auth__Issuer=business-app -e Auth__Audience=business-app -e Registry__MetadataFile=/m.json -v E:/User/AppEditer/pae-step6-r3/projects-copy/redeploy-check/build/output/application/config/application.registry-metadata.json:/m.json:ro ${IMG:-step6r3-redeploy-api} "$@"
echo "exit $?"
