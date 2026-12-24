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

### Generated Function Runtime (build.generated-runtime-integration, Deploy Configuration.md 7.2 step 10)

The fixture adds the table `runtime_check` and, in `execution.contexts` `[frontend, backend]`, an input-triggered overlay binding
(`input 'boost' -> base`) and a `function_output` chain (`3 x base -> chained` overwrite, `0.5 x chain -> accum` overlay, with its
`function_dependency`). The Build emits the typescript / csharp Runtime Library (`ui/lib/runtime/`, `api/RuntimeCore/`), the
Host / Storage Libraries (`ui/lib/primitive-host/`, `api/PrimitiveHost/`, `api/PrimitiveStorage/`) and their composition (`ui/lib/function-runtime.ts`, `api/Program.cs`); the fixture's Application code (`/runtime-check`) only calls
`loadFrontendRuntime()` and the Host contract (`step` / `setInput` / `setProgress` / `start` / `stop` / `onFrame`), never a Plan,
Source Resolve or Target Merge. With the Editor not running, the harness

- posts the Frame Input sequence `RUNTIME_FRAMES` to `POST /api/runtime/frame` (time = Host time read back from `GET /api/runtime/state`)
  and opens `/runtime-check` in Chromium (explicit `step` frames, then three Frame Loop frames);
- compares every Frame Result + Next State (and the rejected frame) with the Editor Runtime (`runtime.execution-plan` + `runtime.loop`,
  `fixture.editorRuntimeFrames`) over the same Context Plan, the same Initial State (the rows read through the generated Table read API)
  and the same Frame Inputs (`runtime-check.ts`);
- checks 400 ProblemDetails for invalid bodies (non-object, `time`, `persistence`, input / events of the wrong type, unknown member),
  422 for the frame reject, that `/api/functions/{binding}` and invalid requests leave the Runtime State unchanged, that the Runtime
  State is never written to PostgreSQL, that the browser requests only the Table read API (at Load) and nothing during frames, and
  that after `stop` / `start` the backend Runtime State is the Initial State again.

### Asset Resource Integration (build.asset-web-integration, Deploy Configuration.md 7.2 step 11)

The fixture's Asset Registry has `assets/image/hero.png` (sprite, bound by a Sprite Renderer Binding), `assets/image/ui/hero.png`
(the same file name in another directory, another UUID) and `assets/other/unused.bin` (not in `include.assets`); the Working Directory
bytes cover every byte value. Before compose, `asset-check.ts` checks the Output: `ui/public/assets/<uuid>.png` / `api/Assets/<uuid>.png`
carry the source bytes, `ui/lib/asset-manifest.json` / `api/Assets/asset-manifest.json` list exactly the selected Assets with the source
SHA-256, the unselected Asset is absent, a rebuild is byte-identical and no Output file names a Working Directory path or `project.sqlite`.
With the Editor not running, the harness

- calls the fixture's Application Module endpoint `GET /asset-check/{uuid}`, which reads each Asset through the generated
  `IAssetResolver.Resolve(uuid).OpenRead()` (hash = Manifest = source; unknown uuid -> `AssetNotFoundException`; no Asset HTTP endpoint);
- opens `/asset-check` in Chromium: the Application page calls the generated `resolveAsset(uuid)`, fetches `url` and hashes the bytes in
  the browser (hash = Manifest = source; unknown uuid -> `AssetResolveError`); the unselected Asset is not served;
- checks that the Sprite Renderer Binding on the generated page (Renderer Canvas, read from the browser DOM) draws the `resolveAsset` url
  whose bytes hash to the Manifest sha256, not the bare `asset_uuid`.

The contract test (`contract.ts`) runs the same Output and `IAssetResolver` checks against the built API, without Docker.

The compose healthcheck uses `pg_isready -h 127.0.0.1` so the API (which Loads its backend Runtime from PostgreSQL at startup) starts
only after the image's init phase (DDL / Seed) has finished.

### Persistence Host (build.persistence-host-backend)

`contract.ts` also builds the Save / Load fixture (`fixture.buildPersistenceFiles()`: Save / Load Bindings in `[backend]` and in
`[frontend]`) and runs its generated `api/` project on a second throwaway PostgreSQL cluster (`persistence-check.ts`):

- `POST /api/runtime/frame`: the Requests of frame N are performed after the commit (`persistenceResults`), reflected in frame N+1;
  a body `persistence` is 400 and a rejected frame (422) performs nothing; a same-key re-Save keeps the `registry.current` uuid;
- `POST /api/runtime/persistence`: every invalid batch (not JSON / not an object / no `requests` list / unknown or backend-only Binding /
  operation or key not matching the Binding / save without data / load with data / a valid Request followed by an invalid one) is 400
  with the Storage unchanged; a valid batch returns the Results in Request order; a body / header scope is ignored;
- named mode (test Application Module registering `IPersistenceScopeProvider`): stored key = scope + '/' + key, another scope does not
  see it, no / invalid scope -> 403 with the Storage unchanged, the default backend Instance has no scope (Save failed + diagnostics);
- Application authorization policy (test Module, FallbackPolicy with a required claim): 401 unauthenticated, 403 without the claim,
  both with the Storage unchanged; 200 when authorized.

Persistence Host Conformance Vectors through the endpoint (build.persistence-host-frontend, `persistence-vectors-check.ts`): every case
of `runtimeLibrary/persistence-vectors/*.json` runs through `POST /api/runtime/persistence` with the Frontend Persistence Host batch of the
browser Host Library (`performPersistenceBatch`, what `ui/lib/primitive-host/` sends), on a fresh Storage per case, with the
Build's Definition holding the frontend Save / Load Bindings the case's Requests name (the API restarts with the next Definition when a
batch names a binding with another key; the Storage is kept). Named cases use the named-mode API (the scope is the Application's own `user`
query parameter; a null scope sends none -> 403 -> failed). Results per batch and the Storage after the last batch are compared with
`persistenceHostConformance.ts`; no case is rewritten or skipped.

## Save / Load E2E (build.persistence-host-frontend, Deploy Configuration.md 7.2 step 13)

```
node --experimental-strip-types tools/primitive-app-editor/e2e/persistence.ts
```

Builds the Save / Load fixture with its Application code (`/persistence-check`, which drives only the generated Frontend Runtime Host:
`loadFrontendRuntime`, `step`, `start` / `stop`) and deploys it with docker compose; the Editor is not running and the database volume is
kept for the whole run. The harness checks:

- no hand-written Core Storage / Persistence Host in the Application code, no Save Data in the Seed, an empty Save Data Storage after
  `up -d` (nothing copied from `project.sqlite`);
- frontend (browser): an unsaved key is `not_found`; Save -> Load reflected frame N -> N+1 (step) and, in the Frame Loop (start), the Load
  Result reaches the first frame after the response with no target change before it; a same-key re-Save keeps the `registry.current`
  uuid; only the Table read API and `POST /api/runtime/persistence` are requested; no browser storage is used;
- backend (`POST /api/runtime/frame`): unsaved key `not_found`, Save -> Load, re-Save keeps the uuid;
- every frontend / backend frame equals the Editor Preview (Editor Runtime + Editor Preview Persistence Host on an Editor `001_savedata.sql`
  schema in `node:sqlite`) for the same Definition / Frame Input sequence (the Editor DB is only the expectation, never the success);
- `POST /api/runtime/persistence` refuses an undeclared key / Binding (400) with the Storage unchanged;
- `docker compose -f <YAML> restart api database`: the rows are kept and the frontend / backend Load return the saved values;
- named mode: an Application Module (BearerToken, FallbackPolicy with a claim, `IPersistenceScopeProvider` = the user name) is added and
  the api image rebuilt: unauthenticated -> 401 and no claim -> 403 with the Storage unchanged; alice's Save is stored as `alice/fslot`,
  bob's Load is `not_found`, a body / header scope is ignored.

## Renderer E2E (build.renderer-library-integration, Deploy Configuration.md 7.2 step 14)

```
node --experimental-strip-types tools/primitive-app-editor/e2e/renderer.ts
```

Builds the Renderer fixture (`fixture.buildRendererFiles()`: a `render_check` row bound to Gauge / Text / Sprite Renderer Bindings, a
hidden Sprite on the second Asset, an Application Renderer `Badge`, and input-triggered Linear Bindings in `[frontend]`) with its
Application code (`ui/application/renderers.tsx` registering only `Badge`, `/renderer-check` driving only the generated Frontend Runtime
Host and drawing the generated `RendererCanvas`), and deploys it with docker compose; the Editor is not running. The harness checks:

- Build rejects (in process): missing Asset (not in the Asset Registry / not in `include.assets`, stage Asset), incompatible Asset kind
  (Sprite bound to kind `other`) and incompatible executor (Gauge / Sprite `renderer_registry` inputs differ from the Renderer Contract),
  stage Renderer; the Build Log lists `Application Renderer: Badge`;
- the Output: `ui/lib/renderer-library/` holds the projection / react sources of the used Core executors, no Renderer in `api/`, the
  frontend Runtime with the Renderer rows in the Initial State, no `GenericRenderer` / JSON display and no hand-written Core Renderer
  in the Application code;
- `/` (generated page) and `/renderer-check` in Chromium: per Core Renderer Binding the DOM markers (`data-pae-renderer` /
  `data-pae-item` / placement / `data-pae-gauge-ratio` / `data-pae-text` / `data-pae-visible`) equal the Editor Preview Application
  Canvas (`fixture.editorRendererCanvas`: Editor Runtime + Renderer Runtime + `layoutDebugCanvas`, identity camera) for the same
  Renderer Binding / input values / Asset; the Sprite `img` bytes hash to the Asset Manifest sha256 and the Editor's Asset source;
- redraw: after `step(frame)` and after `setInput` + `start` / `stop` the Canvas equals the Editor Preview after the same frames; the
  browser requests only the Table read API at Load, nothing during frames;
- the Application Renderer is drawn through `ui/application/renderers.tsx`; a re-Build whose Application registers the Core executor
  `Gauge` shows the `RendererRegistrationError` (no Canvas, Application notified), one without `Badge` shows a `RendererResolveError`
  element for that Binding (Application notified) while the Core Bindings are still drawn; nothing is shown as JSON.

## Schema Migration E2E (build.schema-migration-runtime, Deploy Configuration.md 7.2 step 12)

```
node --experimental-strip-types tools/primitive-app-editor/e2e/migration.ts
```

`migration-fixture.ts` keeps a Project's Registry and append-only Schema Releases (the Registry Service record,
`prepareSchemaRelease`) and runs the Build command (`recordBuildSchemaRelease`, then Build Validation + Output + Scaffold). The Output
carries `001_init_postgresql.sql` (latest release schema + `primitive_app.schema_history` baseline row, mode `init`) and
`api/Migrations/` (`manifest.json`, `<seq>.snapshot.json`, frozen `<seq>.sql`). On a real docker compose, **keeping the database
volume for the whole run**, the harness

- deploys v1 (`items.member`), inserts rows through the API and creates Application owned objects (table, extra column, index);
- v2 (table / column rename, Column Add, Conditional `accept` unique): Build without Decisions is refused, the release is recorded with
  `accept`, rebuilt (the adopted Compose YAML is not re-scaffolded) and updated with Deploy Configuration.md 5 (`build`, `stop api ui`,
  `run --rm api migrate --plan`, `migrate --apply`, `up -d`); rows are kept, CRUD works on the new schema, a re-run of `--apply`
  is a no-op, Application owned objects are untouched;
- Schema Version Check: the new API on the old schema and the old (v1) API image on the new schema refuse to start;
- Destructive Column Remove without `drop` and a Rejected kind change are refused by the record and the Build;
- v3 (Conditional `accept` NOT NULL) with a NULL row: `--apply` fails and rolls back (data, catalog and `schema_history` unchanged),
  the new API still refuses to start; after the operator fixes the data `--apply` succeeds;
- Application Migration Check: v3 carries an Application Module that rejects while its conflict exists; `--plan` / `--apply` exit non-zero
  with its reason and execute no DDL, and `--apply` succeeds after the conflict is resolved;
- `--adopt`: a deploy whose `001` predates Schema Migration (DDL only) is refused by `--apply` / the API start, `--adopt 2` is refused
  (catalog does not satisfy release 2), `--adopt 1` registers it and `--apply` brings it to the latest release with its rows kept.

Only the `database` and `api` services are started (the UI is not part of the Migration).

### Application Migration Check (build.application-migration-check)

```
node --experimental-strip-types tools/primitive-app-editor/e2e/migration-check.ts
```

No Docker: it needs the same host tools as the contract test below. The generated `api/` project is built without a Module and with test
Modules, and `migrate` runs against a fresh database per case, with a release that removes a Table: call order and inputs, no call for
nothing pending / `--adopt` / the API start, reasons of several Modules, exceptions (no Detail, no exception message), refused writes,
a check that ends the transaction, and success after the reason is resolved.

## Generated C# contract test (build.web-program-value-conformance)

```
node --experimental-strip-types tools/primitive-app-editor/e2e/contract.ts
```

Needs the .NET 8 SDK (NuGet restore of Npgsql) and the host's PostgreSQL server binaries (`initdb` / `pg_ctl` / `psql`; `PAE_PG_BIN`,
else the newest `/usr/lib/postgresql/<version>/bin`), no Docker: the generated API Loads its backend Runtime from PostgreSQL at startup,
so the script starts a throwaway cluster on a free port (as the `postgres` user when run as root) and applies the generated DDL and Seed. It compiles the generated `ApplicationDefinition.cs` /
`RequestValidation.cs` / `TableRuntime.cs` as is and checks them against the fixture's Application Definition:
enum values outside `values[].value`, zone-less timestamps and dates with a time part are rejected (all violations in
one response), and response values are JSON values for json, UTC ISO 8601 (Z) for timestamp and YYYY-MM-DD for date.
Array columns (registry.column-unique-array): the Definition carries `elementKind` / `unique` / `uniqueConstraint`, arrays are
validated element by element (null element, element of another kind, enum element outside the values -> 400) and returned as
JSON arrays, and a PostgreSQL unique violation on the UNIQUE constraint of a unique column maps to the column (409).
The Deploy E2E (`run.ts`) checks the same value conformance end to end through PostgreSQL (Seed and CRUD round trip,
array round trip, 409 ProblemDetails on a duplicated unique value for POST and PUT).

### Authentication / Authorization Extension (build.application-auth-extension-contract)

The same script builds the full generated `api/` project twice and runs it against the throwaway PostgreSQL (every probed
generated request is answered before SQL): once as generated, once with a test-only
Application Module (`api/Application/ContractAuthModule.cs`) that registers the framework-provided BearerToken
authentication and an Authorization FallbackPolicy requiring an authenticated user.
With the Module, unauthenticated requests to the generated endpoints (Definition / Table CRUD / Function) and to an
Application endpoint return 401, a token issued by the Application's own AllowAnonymous endpoint reaches them, and a
CORS preflight (OPTIONS) is answered 204 with CORS headers before authorization. Without the Module the generated
endpoints stay anonymous and the preflight is still 204.

### Generated Function Runtime (build.generated-runtime-integration)

The generated `api/` project runs `checkBackendRuntime` (the same comparison with the Editor Runtime as the Deploy E2E), the runtime
endpoints follow the Application authorization policy (401 / reached with the test Module), and after the `runtime_check` row is
deleted the API refuses to start (Load reject naming the binding uuids, before listening).

### Primitive Library (build.primitive-library-integration)

The generated `api/` project executes the Linear / Filter vector cases through `POST /api/functions/{binding}`
with the copied csharp Library, answers 404 ProblemDetails for the frontend-only binding, and a third copy with a test-only
Application Function whose `Executor` is `Linear` must stop at startup (before listening) with the Core Primitive collision
message.

### Output and publication conditions of the backend Host (library.host-storage-build-integration, Issue #371)

The Save / Load fixture is built with frontend-only, backend-only and mixed Bindings. All three carry `api/RuntimeCore/` and
`api/PrimitiveLibrary/Support.cs`, because the backend Host Library depends on them. Each generated API is then run: frame / state are
404 without a backend Binding, persistence is 404 without a frontend Save / Load. With the Initial State row deleted, the
frontend-only API still starts and saves (no backend Plan is Loaded) and the backend-only API refuses to start.

## CI / diagnostics

`.github/workflows/deploy-e2e.yml` runs this harness on a GitHub-hosted Ubuntu runner (preinstalled Docker Engine + Compose). Set `PAE_E2E_LOG_DIR` to have the harness write `steps.log`, `error.log`, `compose-build.log`, `compose-ps.log` and `compose-logs.log` before compose teardown; the workflow uploads that directory as an artifact on failure.
