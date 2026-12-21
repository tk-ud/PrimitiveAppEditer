# Directory Tree Projection real GitHub verification (github-actions.directory-tree-verification)

Verifies the built-in `directory-tree-projection` Workflow (`docs/primitive-app-editor/GitHub Actions Template.md`
§7 / §8, verification contract §10) with real GitHub Actions runs on an **Owner-provided verification Application
Repository**. The verification never runs against this repository and never changes the built-in Workflow.

```
npm ci --ignore-scripts
PAE_VERIFY_REPOSITORY=<owner>/<name> PAE_VERIFY_TOKEN=<token> \
  node --experimental-strip-types tools/primitive-app-editor/directory-tree-verification/verify.ts
```

The Owner-designated verification repository (Issue #359) is
[`tk-ud/PrimitiveAppEditor-Verification`](https://github.com/tk-ud/PrimitiveAppEditor-Verification):
`PAE_VERIFY_REPOSITORY=tk-ud/PrimitiveAppEditor-Verification`. The tool has no default repository; it is always given at
run time. Never store the token in a repository. Behind an HTTPS proxy, add `NODE_USE_ENV_PROXY=1` (Node.js `fetch`
does not read `HTTPS_PROXY` otherwise). Do not run the local tests during a verification: both compile into
`.build/directory-tree-verification`.

## Requirements

- A repository other than this one, with GitHub Actions enabled. It may be empty; a previous verification run may
  be repeated on it (the committed Workflow must then be byte-identical to the Editor Scaffold output).
- A token for that repository with: contents write, workflows write (to push `.github/workflows/`), actions read /
  write (run list and `workflow_dispatch`). The token is passed to git through the environment, never on a command
  line, and is masked in the report.
- The default branch must accept pushes (no protection rule forbidding them), otherwise the projection run fails (§7.1).
- Node.js 22, `git`, `jq`.

| Variable | Meaning |
|---|---|
| `PAE_VERIFY_REPOSITORY` | `<owner>/<name>` of the verification repository (required) |
| `PAE_VERIFY_TOKEN` | Token (fallback `GITHUB_TOKEN` / `GH_TOKEN`) (required) |
| `PAE_VERIFY_REPORT` | Report path (default `.build/directory-tree-verification/report.json`) |
| `PAE_VERIFY_API` / `PAE_VERIFY_GIT_HOST` | REST API / git host (default `https://api.github.com` / `https://github.com`) |
| `PAE_VERIFY_APPEAR_TIMEOUT` / `PAE_VERIFY_COMPLETE_TIMEOUT` / `PAE_VERIFY_QUIET_WINDOW` | Seconds (180 / 900 / 90) |

## What it does

All changes live under `pae-verification/<UTC timestamp>/` of the verification repository; every push is non-force.

1. **Scaffold + initial generation:** the Editor GitHub Actions Scaffold Service (compiled from `src/` by
   `compile.ts`) writes `.github/workflows/directory-tree-projection.yml` into the clone; it is committed with seed
   files and pushed. One push run succeeds and a `github-actions[bot]` commit whose parent is the pushed commit changes
   only `directory.json`.
2. **paths-ignore / workflow_dispatch:** a push removing only `directory.json` starts no run; a `workflow_dispatch`
   on the default branch regenerates it from the latest tree.
3. **Directory add / move / delete:** after each push the whole `directory.json` is the projection of the tree.
4. **Content-only push:** the run succeeds without a commit.
5. **Rapid pushes:** four pushes in a row; replaced pending runs may be cancelled, the last run succeeds and the final
   `directory.json` equals the latest tree; every bot commit equals the projection of its own parent (no older
   snapshot).
6. **Issue #349:** a fixed delay after pushing A to the default branch (varied per attempt), push B to the default
   branch and then C to a temporary non-default branch (the projection job takes only seconds, so intermediate states are
   not awaited). From the run / job timestamps, B must have been created while A's job was running, C after B and before
   A's job completed, and B's job must have started only after it (B was the pending run when C was queued). B must not
   be cancelled and must succeed in every attempt, C's run must not project, and the final `directory.json` equals the
   latest tree. If the pending window is not established in 6 attempts the check FAILS (not executed is not success).
   The temporary branch is deleted afterwards through `git push --delete`. Cleanup is housekeeping outside the
   verification contract: its outcome is recorded in the report's `cleanup` (with any leftover branch for the Owner to
   delete when the environment refuses the ref deletion) and does not change the verification result.
7. **History:** no force push (starting tip and every pushed commit are ancestors of the final tip; the repository
   activity API shows no `force_push`), bot commits start no run, exactly one push run per push (none for the
   `directory.json`-only push), and the 8 `readme_example` jq commands (verbatim and re-targeted at the verification
   namespace) print the output expected from the tree.

"The projection of a commit" is computed by `projection.ts` from `git ls-tree -r -z --full-tree <commit>`,
independently of the generation script, and compared byte for byte and as a flat `(type, path)` list.

## Result

Exit code `0` = PASS, `1` = FAIL, `2` = NOT EXECUTED (no repository / token, or this repository given). The JSON report
records run ids / URLs, commit SHAs, the JSON versus `git ls-tree` comparisons and every check. A NOT EXECUTED report
has `executed: false` and is never a success.

## Local tests

```
node --experimental-strip-types --test tools/primitive-app-editor/directory-tree-verification/test/verify.test.ts
```

They prove the harness (preconditions, Editor Scaffold, and that the reference projection and jq expectations agree
with the unchanged built-in generation script and real jq on local bare repositories). They are not the real GitHub
verification.
