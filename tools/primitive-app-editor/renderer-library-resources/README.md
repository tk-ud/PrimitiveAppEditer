# Renderer Library Resource Generator (renderer.library-contract)

Generates `src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary/rendererLibraryResources.ts`, the Library Resource of
`docs/primitive-app-editor/App Editer.md` §27 Renderer Library: the Projection sources (`projection/typescript/`) and the React
Presentation sources (`presentation/react/*.tsx`, renderer.library-react) embedded as `{ language, path, content }` so the Build outputs them without reading
loose files. `contract.ts`, `registry.ts`, `conformance.ts`, `vectors/` and the conformance runners are not included; the workbench-dom
Presentation is the Editor Debug Viewer Application Canvas and is not part of the Resource either.

```
node --experimental-strip-types tools/primitive-app-editor/renderer-library-resources/generate.ts          # write the Resource
node --experimental-strip-types tools/primitive-app-editor/renderer-library-resources/generate.ts --check  # exit 1 on drift
```

The output is deterministic (sorted by path, ASCII-only single-quoted literals). Regenerate after every change to a Library directory:
the drift check test (`test/node/rendererLibrary.test.ts`) fails when the Resource and the directory sources differ.

The react conformance runner (`tools/primitive-app-editor/renderer-library-conformance/react`) materializes this Resource and
renders the vectors with it.
