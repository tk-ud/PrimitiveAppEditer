# Persistence Host Conformance - C# Host runner (build.persistence-host-backend)

Runs every case of `src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary/persistence-vectors/*.json` (§31 Persistence Host
Conformance Vectors) against the PostgreSQL Persistence Host (`runtimeLibrary/csharpPersistenceHost/`, superseded by
`storage-postgresql-csharp` + `host-aspnetcore-csharp`, which the Build outputs since library.host-storage-build-integration) on a **real PostgreSQL**, as specified by `docs/primitive-app-editor/App Editer.md` §31 Persistence Host.
Cases are never rewritten or skipped and there are no Host-specific expectations (same comparison as the Editor Host runner
`test/node/persistenceHostConformance.test.ts`).

```
dotnet test tools/primitive-app-editor/persistence-host-conformance/csharp
```

PostgreSQL: `PAE_PG_CONNECTION` (a connection string to an existing server whose user may `CREATE DATABASE`), otherwise a throwaway
cluster from the host's PostgreSQL binaries (`PAE_PG_BIN`, else the newest `/usr/lib/postgresql/<v>/bin`): `initdb` / `pg_ctl` on
127.0.0.1 (as root the server tools run as `postgres`). Every case gets a fresh database with the Save Data Storage DDL.

- results: one Result per Request in Request order (22. Runtime Conformance value rule)
- a Request refused by the Persistence Scope (named mode without a valid scope) reports a Diagnostic and performs no Storage Operation
- storage: Save Event count, initial Save Events kept, every `saveId` references `logs.savedata`, current keys / data, `uuid` / `saveId`
  as the kept literal or a Host-generated identity bound to its label

It also runs the backend Runtime Instance (C# Runtime Library) bound to the Host through `IRuntimePersistenceHost`: frame N Requests are
performed after the commit and reflected in frame N+1, a frame reject performs nothing and keeps the pending Results, an external
`persistence` is refused with `ArgumentException`, a named Instance without a scope is `failed` + diagnostics, and concurrent frames of
one Instance perform each Request exactly once.

If .NET or PostgreSQL is not available the runner fails ("not executed" is never counted as success).
The runner is not part of the Library Resource and is never written to the Application Output.
