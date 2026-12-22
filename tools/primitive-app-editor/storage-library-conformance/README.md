# Storage Library Conformance (library.host-storage-contract)

Runs every case of `src/vs/workbench/contrib/primitiveAppEditor/common/storageLibrary/vectors/*.json` through the C# Storage Port
(`docs/primitive-app-editor/Host Storage Library.md` §5). Cases are never rewritten or skipped, and there are no Storage-specific
expectations. If .NET is not available, the runner is not executed, which never counts as success.

```
dotnet test tools/primitive-app-editor/storage-library-conformance/csharp
```

- `port/`: compiles `storage-port-csharp` alone, without any package reference
- `csharp/StorageVectors.cs`: execution and comparison, independent of the adapter; an adapter's runner supplies a `StorageUnderTest`
- `csharp/InMemoryStorage.cs`: the reference adapter, for tests only (never in the Library Resource, a Release or an Application Output)
- `csharp/StorageConformanceTests.cs`: the vectors on the reference adapter, defective adapters that the vectors must detect, atomic
  save, the stored key range, and the references of the Port

The format of the vectors and the coverage of the required cases are checked by `test/node/storageLibrary.test.ts`.
