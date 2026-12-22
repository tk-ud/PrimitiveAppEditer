# Library Release Contract Data Generator (library.release-registry)

Generates the Contract data that the Contract Release Artifacts carry (`docs/primitive-app-editor/Library Release.md` §4 / §5), under
`src/vs/workbench/contrib/primitiveAppEditor/common/`:

- `primitiveLibrary/contract.json` and `rendererLibrary/contract.json`: `contract.ts` as JSON
- `libraryRelease/libraryReleaseResources.ts`: those files, the conformance `vectors/` and `libraryRelease/ledger.json`, embedded so the
  Editor computes Contract Artifacts and validates the Ledger without reading loose files

```
node --experimental-strip-types tools/primitive-app-editor/library-release-resources/generate.ts          # write the files
node --experimental-strip-types tools/primitive-app-editor/library-release-resources/generate.ts --check  # exit 1 on drift
```

Regenerate after every change to a `contract.ts`, a `vectors/` file or `ledger.json`: the drift check test
(`test/node/libraryRelease.test.ts`) fails when they differ. The Library sources themselves are embedded by the existing
`*-library-resources` generators.
