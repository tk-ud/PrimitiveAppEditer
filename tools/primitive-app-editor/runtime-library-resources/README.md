# Runtime Library Resource Generator (runtime.library-typescript)

Generates `src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary/runtimeLibraryResources.ts`, the Library Resource of the
Runtime Library (`docs/primitive-app-editor/App Editer.md` §31 Generated Function Runtime): the language sources (`typescript/`, and
`csharp/` once it exists) embedded as `{ language, path, content }` so the Build outputs them without reading loose files. `vectors/`
and the conformance runners are not included.

```
node --experimental-strip-types tools/primitive-app-editor/runtime-library-resources/generate.ts          # write the Resource
node --experimental-strip-types tools/primitive-app-editor/runtime-library-resources/generate.ts --check  # exit 1 on drift
```

The output is deterministic (sorted by path, ASCII-only single-quoted literals). Regenerate after every change to a language directory:
the drift check test (`test/node/runtimeLibraryTypescript.test.ts`) fails when the Resource and the directory sources differ.
