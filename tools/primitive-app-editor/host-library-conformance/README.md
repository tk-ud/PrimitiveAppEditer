# Host Library Conformance (library.host-aspnetcore-csharp, library.host-browser-typescript, library.host-lambda-csharp)

Runs the Host Conformance Vectors (`docs/primitive-app-editor/Host Storage Library.md` §4) on `host-aspnetcore-csharp` with the reference
adapter and with `storage-postgresql-csharp`. Only the registration of the Storage Port differs. Cases are never rewritten or skipped.
The Persistence Host vectors also run from `host-browser-typescript` through the endpoint of that Host.

```
npm ci --ignore-scripts
dotnet test tools/primitive-app-editor/host-library-conformance/csharp
```

PostgreSQL is found as in `persistence-host-conformance/csharp/README.md`; without one the tests fail.
The browser Host runs in node (`.nvmrc`), compiled with the `typescript` of the repository; without them the tests fail.
`.github/workflows/storage-library-conformance.yml` runs them with a PostgreSQL service container.

`host-lambda-csharp` runs the same vectors on the Lambda Runtime Interface Emulator, with the reference adapter and with
`storage-dynamodb-csharp` on DynamoDB Local. Both are emulators: a pass is not a result on AWS
(`docs/primitive-app-editor/AWS Lambda DynamoDB Library.md` §11). Without `PAE_LAMBDA_RIE` or `PAE_DYNAMODB_ENDPOINT` the tests fail.
The version and sha256 of the emulator are in the workflow.

```
curl -fsSL -o aws-lambda-rie https://github.com/aws/aws-lambda-runtime-interface-emulator/releases/download/v1.38/aws-lambda-rie && chmod +x aws-lambda-rie
docker run -p 8000:8000 amazon/dynamodb-local:3.3.2
PAE_LAMBDA_RIE=$PWD/aws-lambda-rie PAE_DYNAMODB_ENDPOINT=http://127.0.0.1:8000 dotnet test tools/primitive-app-editor/host-library-conformance/csharp-lambda
```

- `aspnetcore/`: compiles `host-aspnetcore-csharp` with the Runtime / Primitive Libraries and the Storage Port, without any package
- `csharp/`: starts the Host on a loopback port, as an Application does
  - `common/runtimeLibrary/persistence-vectors/*.json`: in process and through `POST /api/runtime/persistence`; Results equal the vectors and
    both adapters end in the same Storage state
  - `common/hostLibrary/vectors/load.json`: missing parts of the Storage Port and missing capabilities reject the start
  - frames, scopes, 400 / 401 / 403 / 422, the bounded repetition of the Initial State read, and a save that is never repeated
  - `persistence-vectors/*.json` and Save / Load frames of the browser Host, started as `node` processes
- `lambda/`: compiles `host-lambda-csharp` with `host-aspnetcore-csharp`, the Storage Port and Amazon.Lambda.AspNetCoreServer.Hosting only
- `lambda-function/`: the function under test, an Application that only registers the Host, a Storage and its policy
- `csharp-lambda/`: starts the function under the emulator, one process per execution environment
  - the vectors above through payload 2.0 events; responses and Storage states equal those of `host-aspnetcore-csharp`
  - the 400 / 401 / 403 / 405 / 422 responses, events other than payload 2.0, the path under a stage, and API Gateway authorizers
  - every failure of the INIT phase, a start outside Lambda, two execution environments, and a cold start
  - the reference adapter lives in the test process and takes the name of a registered Storage, since the Host accepts no other
- `browser/runner.ts`: runs one batch or explicit frames with `host-browser-typescript` against the address of a Host
