# Deploy E2E harness (completion.end-to-end)

Runs `Deploy Configuration.md` 7.2 against a real Docker Engine + Compose plugin (Linux host).

```
npm ci --ignore-scripts
node --experimental-strip-types tools/primitive-app-editor/e2e/run.ts
```

The harness projects a fixture (Authoring Data -> Build Validation -> Application Output -> Deploy Scaffold; its Function Binding
declares `execution.contexts` `[backend]` explicitly, App Editer.md §19 Execution Context),
writes the files to a temp directory, then explicitly runs `docker compose -f <YAML> config / build / up -d`
(the Editor never does), probes API health, CRUD, validation (400 problem+json), the Next.js UI, and stop / start persistence.
Container builds need direct access to the NuGet and npm registries; Docker Hub library images fall back to public mirrors.

### Primitive Library Integration (build.primitive-library-integration)

The fixture binds the Core Primitives Linear and Filter in `execution.contexts` `[frontend, backend]` (one binding per distinct
constructor of `primitiveLibrary/vectors/linear.json` / `filter.json`) and one Linear binding in `[frontend]` only, with **no**
hand-written Application Function: the Build copies the csharp / typescript Library (`api/PrimitiveLibrary/`,
`ui/lib/primitive-library/`). The harness posts every vector case to `POST /api/functions/{binding}` (value, or 400
problem+json for an error case; the frontend-only binding is 404 problem+json) and opens the fixture's Application page
`/function-check` in Chromium (Playwright): its `useEffect` evaluates the same cases with the generated `ui/lib/functions.ts`
in the browser. The results must match the vectors, agree between frontend and backend, and the page must make no request
to the API. `PAE_E2E_CHROMIUM` may name a preinstalled Chromium executable (CI installs one with `npx playwright install`).

## Generated C# contract test (build.web-program-value-conformance)

```
node --experimental-strip-types tools/primitive-app-editor/e2e/contract.ts
```

Needs only the .NET 8 SDK (NuGet restore of Npgsql), no Docker. It compiles the generated `ApplicationDefinition.cs` /
`RequestValidation.cs` / `TableRuntime.cs` as is and checks them against the fixture's Application Definition:
enum values outside `values[].value`, zone-less timestamps and dates with a time part are rejected (all violations in
one response), and response values are JSON values for json, UTC ISO 8601 (Z) for timestamp and YYYY-MM-DD for date.
Array columns (registry.column-unique-array): the Definition carries `elementKind` / `unique` / `uniqueConstraint`, arrays are
validated element by element (null element, element of another kind, enum element outside the values -> 400) and returned as
JSON arrays, and a PostgreSQL unique violation on the UNIQUE constraint of a unique column maps to the column (409).
The Deploy E2E (`run.ts`) checks the same value conformance end to end through PostgreSQL (Seed and CRUD round trip,
array round trip, 409 ProblemDetails on a duplicated unique value for POST and PUT).

### Authentication / Authorization Extension (build.application-auth-extension-contract)

The same script builds the full generated `api/` project twice and runs it without a database (the connection string
points to a closed port; every probed request is answered before SQL): once as generated, once with a test-only
Application Module (`api/Application/ContractAuthModule.cs`) that registers the framework-provided BearerToken
authentication and an Authorization FallbackPolicy requiring an authenticated user.
With the Module, unauthenticated requests to the generated endpoints (Definition / Table CRUD / Function) and to an
Application endpoint return 401, a token issued by the Application's own AllowAnonymous endpoint reaches them, and a
CORS preflight (OPTIONS) is answered 204 with CORS headers before authorization. Without the Module the generated
endpoints stay anonymous and the preflight is still 204.

### Primitive Library (build.primitive-library-integration)

The generated `api/` project (no database) executes the Linear / Filter vector cases through `POST /api/functions/{binding}`
with the copied csharp Library, answers 404 ProblemDetails for the frontend-only binding, and a third copy with a test-only
Application Function whose `Executor` is `Linear` must stop at startup (before listening) with the Core Primitive collision
message.

## CI / diagnostics

`.github/workflows/deploy-e2e.yml` runs this harness on a GitHub-hosted Ubuntu runner (preinstalled Docker Engine + Compose). Set `PAE_E2E_LOG_DIR` to have the harness write `steps.log`, `error.log`, `compose-build.log`, `compose-ps.log` and `compose-logs.log` before compose teardown; the workflow uploads that directory as an artifact on failure.
