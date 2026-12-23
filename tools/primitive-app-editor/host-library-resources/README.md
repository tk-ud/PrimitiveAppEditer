# Host Library Resource Generator (library.host-aspnetcore-csharp, library.host-browser-typescript, library.host-lambda-csharp)

Generates `src/vs/workbench/contrib/primitiveAppEditor/common/hostLibrary/hostLibraryResources.ts`, the Library Resource of the Host
Libraries (`docs/primitive-app-editor/Host Storage Library.md` §7): the sources of `aspnetcore/csharp/`, `lambda/csharp/` and `web/typescript/` embedded as `{ language, path, content }`.

```
node --experimental-strip-types tools/primitive-app-editor/host-library-resources/generate.ts          # write the Resource
node --experimental-strip-types tools/primitive-app-editor/host-library-resources/generate.ts --check  # exit 1 on drift
```

Regenerate after every change to a Library directory: the drift check test (`test/node/hostLibrary.test.ts`) fails when they differ.
