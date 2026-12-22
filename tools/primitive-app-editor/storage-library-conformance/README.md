# Storage Library Conformance (library.host-storage-contract)

Runs every case of `src/vs/workbench/contrib/primitiveAppEditor/common/storageLibrary/vectors/*.json` through the C# Storage Port
(`docs/primitive-app-editor/Host Storage Library.md` §5). Cases are never rewritten or skipped, and there are no Storage-specific
expectations. If .NET is not available, the runner is not executed, which never counts as success.

```
dotnet test tools/primitive-app-editor/storage-library-conformance/csharp              # reference adapter
dotnet test tools/primitive-app-editor/storage-library-conformance/csharp-postgresql   # storage-postgresql-csharp
```

The PostgreSQL runner needs a real server: `PAE_PG_CONNECTION` (a user that may `CREATE DATABASE`),
otherwise it starts a throwaway cluster from the host's PostgreSQL binaries (`persistence-host-conformance/csharp/README.md`). Without one
every test fails. `.github/workflows/storage-library-conformance.yml` runs both with a PostgreSQL service container.

- `port/`: compiles `storage-port-csharp` alone, without any package reference
- `csharp/StorageVectors.cs`: execution and comparison, independent of the adapter; an adapter's runner supplies a `StorageUnderTest`
- `csharp/InMemoryStorage.cs`: the reference adapter, for tests only (never in the Library Resource, a Release or an Application Output)
- `csharp/StorageConformanceTests.cs`: the vectors on the reference adapter, defective adapters that the vectors must detect, atomic
  save, the stored key range, and the references of the Port
- `postgresql/`: compiles `storage-postgresql-csharp` alone with the Port, Npgsql and the shared framework
- `csharp-postgresql/`: the vectors on PostgreSQL, each in a new database, plus failures (connection, constraint, commit, lost connection,
  cancellation), values PostgreSQL cannot store, every column kind of `state.initial_read`, and the registration

The format of the vectors and the coverage of the required cases are checked by `test/node/storageLibrary.test.ts`.
