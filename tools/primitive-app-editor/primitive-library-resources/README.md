# Primitive Library Resource Generator (function.primitive-library-registry)

Generates `src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/primitiveLibraryResources.ts`, the Library Resource of
`docs/primitive-app-editor/App Editer.md` §17 Primitive Library: the language sources (`typescript/`, `csharp/`, `dart/`) embedded as
`{ language, path, content }` so the Build outputs them without reading loose files. `vectors/` and the conformance runners are not included.

```
node --experimental-strip-types tools/primitive-app-editor/primitive-library-resources/generate.ts          # write the Resource
node --experimental-strip-types tools/primitive-app-editor/primitive-library-resources/generate.ts --check  # exit 1 on drift
```

The output is deterministic (sorted by path, ASCII-only single-quoted literals). Regenerate after every change to a language directory:
the drift check test (`test/node/primitiveLibrary.test.ts`) fails when the Resource and the directory sources differ.
