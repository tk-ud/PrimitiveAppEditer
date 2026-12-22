# Host Library Conformance (library.host-aspnetcore-csharp, library.host-browser-typescript)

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

- `aspnetcore/`: compiles `host-aspnetcore-csharp` with the Runtime / Primitive Libraries and the Storage Port, without any package
- `csharp/`: starts the Host on a loopback port, as an Application does
  - `common/runtimeLibrary/persistence-vectors/*.json`: in process and through `POST /api/runtime/persistence`; Results equal the vectors and
    both adapters end in the same Storage state
  - `common/hostLibrary/vectors/load.json`: missing parts of the Storage Port and missing capabilities reject the start
  - frames, scopes, 400 / 401 / 403 / 422, the bounded repetition of the Initial State read, and a save that is never repeated
  - `persistence-vectors/*.json` and Save / Load frames of the browser Host, started as `node` processes
- `browser/runner.ts`: runs one batch or explicit frames with `host-browser-typescript` against the address of a Host
