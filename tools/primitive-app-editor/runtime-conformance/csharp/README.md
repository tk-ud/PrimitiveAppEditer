# Runtime Conformance - csharp runner (runtime.library-csharp)

Runs every case of `src/vs/workbench/contrib/primitiveAppEditor/common/runtimeLibrary/vectors/*.json` (§22 Runtime Conformance Vectors) against the
C# Runtime Library (`runtimeLibrary/csharp/`) over the Primitive Library csharp implementations (`primitiveLibrary/csharp/`), both compiled by
relative path, as specified by `docs/primitive-app-editor/App Editer.md` §22 Runtime Conformance and §31 Generated Function Runtime.
Cases are never rewritten or skipped and every frame is counted.

```
dotnet test tools/primitive-app-editor/runtime-conformance/csharp
```

Requires the .NET 8 SDK (NuGet access for the xunit test packages). Comparison rules (same as the Editor Runtime and typescript runners):

- a reject is compared by kind (Load / frame) and the binding uuids it names, never by message
- `executed` / `persistence` / `diagnostics` in order, `targets` order-independent, Next State with entities order-independent
- a rejected frame must leave the Runtime State unchanged
- numbers are binary64 (equality; the vectors use arithmetic only), JSON object key order has no meaning

`RuntimeInstanceTests.cs` also covers the backend Runtime Instance: the backend Execution Context Plan, `ExecuteFrame` with the time the caller
gives, serialized frames under concurrent calls, independent additional Instances, detached state reads and the Library layout (standard
library only, no Storage access).

If the toolchain is not available the runner is "not executed" and is never counted as success.
The runner is not part of the Library Resource and is never written to the Application Output.
