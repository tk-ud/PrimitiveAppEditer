# Primitive Library Conformance - dart runner (function.primitive-library-dart)

Runs every case of `src/vs/workbench/contrib/primitiveAppEditor/common/primitiveLibrary/vectors/<executor>.json` against the Dart
Primitive Library (`primitiveLibrary/dart/`, imported by relative path) as specified by `docs/primitive-app-editor/App Editer.md`
§17 Primitive Library Conformance. Cases are never rewritten or skipped.

```
cd tools/primitive-app-editor/primitive-library-conformance/dart
dart pub get
dart test
```

Requires the Dart SDK 3.3+ on the Dart VM (pub.dev access for the `test` package). The Flutter SDK is not used and no Build
Target integrates the Dart Library: this runner verifies the Library standalone only. Comparison rules (same as the typescript
and csharp runners):

- numbers are binary64; bit equality except the transcendental executors (Sin / Exp / Logistic / Rotate / Distance):
  `|actual - expect| <= 1e-12 * max(1, |expect|)`; a non-finite result is an Evaluate failure
- `{ "error": true }` = Evaluate fails with `PrimitiveEvaluateException`
- JSON object key order has no meaning; json / vector outputs must not alias an input
- text order is code point order (`PrimitiveSupport.compareTextCodePoints`)

If the toolchain is not available the runner is "not executed" and is never counted as success.
The runner is not part of the Library Resource and is never written to the Application Output.
