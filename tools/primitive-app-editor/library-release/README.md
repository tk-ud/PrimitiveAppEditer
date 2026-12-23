# Library Release tools (library.release-distribution)

Specification: `docs/primitive-app-editor/Library Release.md` §6 / §7.2 / §8. Requires Node.js 24 (`.nvmrc`); the built
`library-fetch` runs on Node.js 20+.

| Directory | Content |
|---|---|
| `fetch/` | `library-fetch`, the CLI a Build outside the Editor uses. `build.ts` bundles it with the Lock / Artifact modules of the Editor into one file |
| `release/` | the checks, conformance runners and publishing that `.github/workflows/library-release.yml` calls |
| `external-build/` | the external Build fixture: an Application Build that has only the Artifacts, not the Editor or its sources |

```
npm ci --ignore-scripts --prefix tools/primitive-app-editor/library-release
npm test --prefix tools/primitive-app-editor/library-release
node --experimental-strip-types tools/primitive-app-editor/library-release/build.ts <out file>                    # build library-fetch
node --experimental-strip-types tools/primitive-app-editor/library-release/release/run.ts digests                 # current versions as Ledger entries
node --experimental-strip-types tools/primitive-app-editor/library-release/release/run.ts check --out <dir>       # needs GITHUB_REPOSITORY and GITHUB_TOKEN
node --experimental-strip-types tools/primitive-app-editor/library-release/release/run.ts conformance             # needs dotnet 8, dart, PostgreSQL, DynamoDB Local (PAE_DYNAMODB_ENDPOINT), the Lambda emulator (PAE_LAMBDA_RIE) and `npm run transpile-client`
node --experimental-strip-types tools/primitive-app-editor/library-release/external-build/run.ts <dir of check>   # needs dotnet 8, openssl, curl
```

## library-fetch

```
library-fetch fetch --lock <path> --out <dir> [--cache <dir>] [--offline] [--require <id>:<executor>]...
library-fetch lock --out <path> [--source <https url>] [--ledger <path | https url>] <id>@<version>...
```

Exit code 0 = done, 1 = rejected (nothing is written to the output), 2 = wrong command line. A Build gets the tool itself by a
fixed URL and sha256 (the values are in `ledger.json`):

```
curl -fsSLO https://github.com/tk-ud/PrimitiveAppEditer/releases/download/lib-library-fetch-v<version>/library-fetch-<version>.mjs
echo "<sha256>  library-fetch-<version>.mjs" | sha256sum -c -
```

- `fetch` writes `<out>/<id>/` for every Contract and Library of the Lock, and `<out>/library.lock.json`. A cached file with a wrong
  digest is rejected, not downloaded again: delete it.
- `lock` replaces an existing Lock: this is how an Application moves to other versions. With `--ledger`, an Artifact whose digest
  differs from the Ledger is rejected, and a version the Ledger does not list gives a warning.

## Releasing a version

1. Raise the version (`common/libraryRelease/registry.ts`, or `fetch/version.ts` for library-fetch).
2. Append the entry printed by `run.ts digests` to `common/libraryRelease/ledger.json` and run
   `tools/primitive-app-editor/library-release-resources/generate.ts`.
3. The pull request is a dry run. Merging it to main publishes one GitHub Release per new entry; a published version is never
   changed or deleted. If publishing stops part way, run the failed job again: existing tags are verified and skipped.

A published `library-fetch` contains the bundled Lock / Artifact modules, so a change of those modules or of the pinned esbuild
version also needs a new `library-fetch` version.
