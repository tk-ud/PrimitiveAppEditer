#!/bin/sh
# PAE_LAMBDA_RIE of the Host Conformance: the emulator of the Lambda image, one container per execution environment, on the ports
# and with the files of the host. The tests end an environment by killing this process, which closes the input of the container.
set -eu
names=$(env | sed -n 's/^\(\(PAE_TEST_\|PrimitiveStorage__\|PrimitiveHost__\|AWS_\)[A-Za-z0-9_]*\)=.*/-e \1/p')
# shellcheck disable=SC2086
tail -f /dev/null | docker run -i --rm --network host --label "$PAE_E2E_LABEL" -v /tmp:/tmp -v "$PAE_E2E_WORK:$PAE_E2E_WORK" $names \
	--entrypoint /bin/sh "$PAE_E2E_IMAGE" -c '/usr/local/bin/aws-lambda-rie "$@" & cat > /dev/null' rie "$@"
