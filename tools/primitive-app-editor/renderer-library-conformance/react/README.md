# Renderer Conformance - react runner (renderer.library-react)

Renders every case of `src/vs/workbench/contrib/primitiveAppEditor/common/rendererLibrary/vectors/<executor>.json` with
`react-dom/server` through the React Presentation of the Renderer Library (`presentation/react/`) as specified by
`docs/primitive-app-editor/App Editer.md` §27 Renderer Library / Renderer Conformance and §31 Renderer Library Integration
(Application Contract). Cases are never rewritten or skipped.

```
cd tools/primitive-app-editor/renderer-library-conformance/react
npm ci
npm test
```

`npm test` = `scripts/materialize.ts` (writes the embedded Library Resource `rendererLibraryResources.ts` to `.library/`, the
same copy the Build integrates into a generated Next.js UI) -> `tsc -p .` type check (strict, `jsx: react-jsx`) -> `node --test`.
react / react-dom (and jsdom, typescript, tsx) are pinned in `package.json` / `package-lock.json`. Requires Node.js 22.

Comparison per case (one Renderer Binding on a `RendererCanvas`):

- error case (`{ "error": true }`): the Binding is drawn only as the error element (`data-pae-renderer-error` = reason,
  `data-pae-renderer` = executor, `data-pae-item` = binding uuid) with no value / image display
- otherwise: the Projection without the Host specific `resource` equals `expect.projection`, and the Presentation semantics
  read back from the markers equal `expect.presentation`: `data-pae-visible` (hidden by `display: none` exactly when false),
  `data-pae-x` / `-y` / `-scale` (and `left` / `top` = Canvas centre + placement under the identity camera, `transform` scale),
  `data-pae-gauge-ratio` (and the bar fill width), `data-pae-text` text content (Gauge / Text); a Sprite draws
  `img[data-pae-image]` with the Host resolved resource exactly when the Projection has an Asset
- the Canvas constants equal `contract.ts` `rendererCanvas`; every react Registry entry resolves (browser, react) to the exported
  Presentation of the same executor; multi-Binding stacking, per-Binding errors, `RendererResolveError` for a missing executor
  and the `onRendererError(binding uuid, executor, reason)` notification (react-dom/client under jsdom) are checked as well

If the toolchain is not available the runner is "not executed" and is never counted as success. The runner and `vectors/` are
not part of the Library Resource and are never written to the Application Output.
