# Primitive Library Conformance - csharp runner (function.primitive-library-csharp)

Runs every case of `src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/vectors/<executor>.json` against the C#
Primitive Library (`primitiveLibrary/csharp/`, compiled by relative path) as specified by `docs/primitive-app-editor/App Editer.md`
§17 Primitive Library Conformance. Cases are never rewritten or skipped.

```
dotnet test tools/primitive-app-editor/primitive-library-conformance/csharp
```

Requires the .NET 8 SDK (NuGet access for the xunit test packages). Comparison rules (same as the typescript runner):

- numbers are binary64; bit equality except the transcendental executors (Sin / Exp / Logistic / Rotate / Distance):
  `|actual - expect| <= 1e-12 * max(1, |expect|)`; a non-finite result is an Evaluate failure
- `{ "error": true }` = Evaluate fails with `PrimitiveEvaluateException`
- JSON object key order has no meaning; json / vector outputs must not alias an input
- text order is code point order (`PrimitiveSupport.CompareTextCodePoints`)

If the toolchain is not available the runner is "not executed" and is never counted as success.
The runner is not part of the Library Resource and is never written to the Application Output.
