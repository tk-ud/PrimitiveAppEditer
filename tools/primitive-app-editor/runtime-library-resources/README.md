# Runtime Library Resource Generator (runtime.library-typescript, runtime.library-csharp)

Generates `src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary/runtimeLibraryResources.ts`, the Library Resource of the
Runtime Library (`docs/primitive-app-editor/App Editer.md` §31 Generated Function Runtime): the language sources (`typescript/` and
`csharp/`) embedded as `{ language, path, content }` so the Build outputs them without reading loose files. `vectors/`
and the conformance runners are not included.

```
node --experimental-strip-types tools/primitive-app-editor/runtime-library-resources/generate.ts          # write the Resource
node --experimental-strip-types tools/primitive-app-editor/runtime-library-resources/generate.ts --check  # exit 1 on drift
```

It first writes `csharp/RuntimePrimitiveContractData.cs`, the Function Definition Contract data of `primitiveLibrary/contract.ts` as a C#
verbatim JSON string (the C# Runtime Library reads it for Registry Conformance and Code Primitive defaults at Load); the drift check test
`test/node/runtimeLibraryCsharp.test.ts` compares it with `contract.ts`.

The output is deterministic (sorted by path, ASCII-only single-quoted literals). Regenerate after every change to a language directory:
the drift check test (`test/node/runtimeLibraryTypescript.test.ts`) fails when the Resource and the directory sources differ.
