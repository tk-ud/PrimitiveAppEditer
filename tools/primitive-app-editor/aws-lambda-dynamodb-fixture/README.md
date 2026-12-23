# AWS Lambda / DynamoDB fixture (library.aws-lambda-dynamodb-release-fixture)

Specification: `docs/primitive-app-editor/AWS Lambda DynamoDB Library.md` §9 / §10. An Application built outside the Editor from the
released Libraries of the External Composition `aws-lambda-dynamodb`. It is a test fixture and an example to copy, not part of a
Library Release. The Editor has no Build Target for it, and the workflow and infrastructure of an Application stay its own.

| Path | Content |
|---|---|
| `application.definition.json` | the Editor Build output of the fixture project (generated) |
| `library.lock.json` | the Libraries and Contracts of the composition at fixed versions (generated) |
| `initial-state.json` | the Application Rows the Runtime starts from (generated) |
| `backend/` | the Lambda function: registers the Host, the Storage and the authorization policy |
| `frontend/` | the static site: `host-browser-typescript` and `renderer-react`. `config.json` has the address of the backend |
| `tables/create.ts` | creates the tables of `tables.json` and writes the rows, on DynamoDB Local or AWS |
| `e2e/`, `generate/` | for this repository only: the E2E, and the generation of the files above |

## Procedure for an Application Repository

Copy everything except `e2e/` and `generate/`, and replace the three generated files with your own. Needs Node.js 22.6+ and the .NET 8
SDK; neither the Editor nor `project.sqlite` is read. Converting a `project.sqlite` to `application.definition.json` is a step of your
Build. Run the steps in your own workflow:

```sh
# 1. The Libraries. The sha256 of library-fetch and of every Library is fixed, so a changed download is rejected.
curl -fsSLO https://github.com/tk-ud/PrimitiveAppEditer/releases/download/lib-library-fetch-v1.1.0/library-fetch-1.1.0.mjs
echo "92b2f3aca1b6e5a1a5ba628eb0a4d18c477012327a900b519afe48b8c7596c67  library-fetch-1.1.0.mjs" | sha256sum -c -
node library-fetch-1.1.0.mjs fetch --lock library.lock.json --out libraries

# 2. The function: a self-contained executable named bootstrap, for the runtime provided.al2023 (x86_64).
dotnet publish backend -c Release -o build/function
(cd build/function && zip -qr ../function.zip .)

# 3. The site.
npm ci --ignore-scripts
npm run build:frontend        # build/site/; write the address of the backend to build/site/config.json

# 4. The tables, once. Set the variables below, a region and credentials.
npm run create-tables
```

`fetch` does not overwrite `libraries/`: delete it before fetching again. `library-fetch lock` writes a Lock for other versions.

If your Definition uses other executors than Linear, Load, Save and Gauge, register them in `backend/Program.cs` and `frontend/main.tsx`.

### What you configure on AWS

- Function: runtime `provided.al2023`, architecture x86_64, any handler name, and the variables
  `PrimitiveStorage__DynamoDb__CurrentTable`, `__LogTable` and `__RowsTable`. `__ServiceUrl` is for an emulator only.
- Role of the function: `dynamodb:DescribeTable` on the three tables, `GetItem` and `UpdateItem` on the current table, `PutItem` on the
  log table, `BatchGetItem` on the rows table. `create-tables` needs `CreateTable`, `DescribeTable` and `PutItem`, which the function does not.
- Entry: an API Gateway HTTP API with payload format 2.0 and a JWT authorizer, or a Function URL with AuthType `AWS_IAM`. The policy of
  `backend/Program.cs` refuses a request without either (401). The site needs CORS for its origin, with the header `authorization`.
- Every execution environment has its own Runtime Instance. For a single one, limit the reserved concurrency.

A missing table, variable or row fails the INIT phase; the reason is in CloudWatch Logs.

## In this repository

```sh
npm ci --ignore-scripts
node --experimental-strip-types tools/primitive-app-editor/aws-lambda-dynamodb-fixture/generate/generate.ts [--check]

# Needs docker, the .NET 8 SDK and Chromium (npx playwright-core install chromium, or its path in PAE_E2E_CHROMIUM).
npm ci --ignore-scripts --prefix tools/primitive-app-editor/library-release
GITHUB_REPOSITORY=tk-ud/PrimitiveAppEditer GITHUB_TOKEN=... node --experimental-strip-types tools/primitive-app-editor/library-release/release/run.ts check --out <releases>
node --experimental-strip-types tools/primitive-app-editor/aws-lambda-dynamodb-fixture/e2e/run.ts <releases>
```

- `generate.ts` builds the project from the Deploy E2E fixtures and writes the generated files and `e2e/editor-runtime.json`, the results
  of the Editor Runtime. `.github/workflows/deploy-e2e.yml` runs it with `--check`. Run it after a change of the Ledger or the Build output.
- `e2e/run.ts` copies the Application files, runs the procedure above with the Artifacts of the Release dry run, and starts the function
  in the image of `provided.al2023` with DynamoDB Local. It is a job of `.github/workflows/library-release.yml`, which does not check out `src/`:
  - backend: frames with a dependency chain, overwrite and overlay targets, a frame reject, Save and Load, each run in a new execution
    environment on the same tables. Results and states equal the Editor Runtime
  - frontend: the same in Chromium through a stand-in for API Gateway, with the Canvas of the Editor Preview
  - the Host Conformance Vectors, compiled from the fetched sources
- The function and DynamoDB run on emulators. A pass is not a result on AWS (§11).
