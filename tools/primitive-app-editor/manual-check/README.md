# Operation manual link / path check (docs.operation-manual-application-code)

```
node --experimental-strip-types tools/primitive-app-editor/manual-check/check.ts
```

Checks every file of `docs/operation-manual/` (the manual has no specification authority; this only proves that what it
references exists in the repository):

- Markdown links and images: the target file exists, and a `#anchor` matches a heading of the target (GitHub slug).
- Repository paths in code spans (`src/`, `tools/`, `docs/`, `test/`, `scripts/`, `.github/`).
- `SRC` paths (`common/...`, `browser/...`, `test/...`) under `src/vs/workbench/contrib/primitiveAppEditor/`.
- `DOC` references: the design document exists in `docs/primitive-app-editor/`, has the numbered section, and, when an
  English title follows the section number, a heading of that section starting with the title.
- UI labels (`docs.operation-manual-registry-json-import`): ``Command Palette `Category: Title` `` is a command title
  registered in `src/vs` (for the `Primitive App Editor` category, title and category literals in the same source file of
  `src/vs/workbench/contrib/primitiveAppEditor/`), and ``Context Menu `Title` `` is a title literal in a `src/vs` source
  file that appends to a context menu (`MenuId.<...>Context`).
- Commands in code spans and fenced blocks (`node`, `npm`, `python`, `dotnet`, ...): every repository path argument exists.

Exit code 0 when there is no finding; otherwise each finding is printed as `<file>:<line>: <reason>` and the exit code is 1.
Needs only Node.js 22 (no `npm ci`).
