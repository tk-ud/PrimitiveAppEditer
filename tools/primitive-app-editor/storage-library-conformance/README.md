# Storage Library Conformance (library.host-storage-contract)

Runs every case of `src/vs/workbench/contrib/primitiveAppEditor/common/storageLibrary/vectors/*.json` through the C# Storage Port
(`docs/primitive-app-editor/Host Storage Library.md` §5). Cases are never rewritten or skipped, and there are no Storage-specific
expectations. If .NET is not available, the runner is not executed, which never counts as success.

```
dotnet test tools/primitive-app-editor/storage-library-conformance/csharp              # reference adapter
dotnet test tools/primitive-app-editor/storage-library-conformance/csharp-postgresql   # storage-postgresql-csharp
dotnet test tools/primitive-app-editor/storage-library-conformance/csharp-dynamodb     # storage-dynamodb-csharp
```

The PostgreSQL runner needs a real server: `PAE_PG_CONNECTION` (a user that may `CREATE DATABASE`),
otherwise it starts a throwaway cluster from the host's PostgreSQL binaries (`persistence-host-conformance/csharp/README.md`). Without one
every test fails.

The DynamoDB runner needs DynamoDB Local at `PAE_DYNAMODB_ENDPOINT`; without it every test fails. It is an emulator: a pass is not a
result on AWS (`docs/primitive-app-editor/AWS Lambda DynamoDB Library.md` §11).

```
docker run -p 8000:8000 amazon/dynamodb-local:3.3.2      # or: java -jar DynamoDBLocal.jar -inMemory -port 8000
PAE_DYNAMODB_ENDPOINT=http://127.0.0.1:8000 dotnet test tools/primitive-app-editor/storage-library-conformance/csharp-dynamodb
```

`.github/workflows/storage-library-conformance.yml` runs all of them with service containers.

- `port/`: compiles `storage-port-csharp` alone, without any package reference
- `csharp/StorageVectors.cs`: execution and comparison, independent of the adapter; an adapter's runner supplies a `StorageUnderTest`
- `csharp/InMemoryStorage.cs`: the reference adapter, for tests only (never in the Library Resource, a Release or an Application Output)
- `csharp/StorageConformanceTests.cs`: the vectors on the reference adapter, defective adapters that the vectors must detect, atomic
  save, the stored key range, and the references of the Port
- `postgresql/`: compiles `storage-postgresql-csharp` alone with the Port, Npgsql and the shared framework
- `csharp-postgresql/`: the vectors on PostgreSQL, each in a new database, plus failures (connection, constraint, commit, lost connection,
  cancellation), values PostgreSQL cannot store, every column kind of `state.initial_read`, and the registration
- `dynamodb/`: compiles `storage-dynamodb-csharp` alone with the Port, AWSSDK.DynamoDBv2 and the shared framework
- `csharp-dynamodb/`: the vectors on DynamoDB Local, each in new tables created from `storageLibrary/dynamodb/tables.json`, plus the sent
  requests (one transaction, its token, no Scan / Query), a retry inside the SDK, canonical JSON, the longest key and `max_data_bytes`,
  failures (missing table, connection, error responses, timeout, unprocessed keys), and the registration with its check of the tables

The format of the vectors and the coverage of the required cases are checked by `test/node/storageLibrary.test.ts`.
