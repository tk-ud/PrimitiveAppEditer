# Storage Library Resource Generator (library.host-storage-contract)

Generates `src/vs/workbench/contrib/primitiveAppEditor/common/storageLibrary/storageLibraryResources.ts`, the Library Resource of the
Storage Libraries (`docs/primitive-app-editor/Host Storage Library.md` §7): the sources of `port/csharp/`, `postgresql/csharp/` and `dynamodb/csharp/`, and `dynamodb/tables.json`, embedded as
`{ language, path, content }`. `vectors/`, the reference adapter and the conformance runner are not included.

```
node --experimental-strip-types tools/primitive-app-editor/storage-library-resources/generate.ts          # write the Resource
node --experimental-strip-types tools/primitive-app-editor/storage-library-resources/generate.ts --check  # exit 1 on drift
```

Regenerate after every change to a Library directory: the drift check test (`test/node/storageLibrary.test.ts`) fails when they differ.
