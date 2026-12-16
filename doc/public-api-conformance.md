# Public API compatibility contract

`npm run build && npm run test:conformance` builds and packs KFC, installs the
local tarball into an isolated temporary consumer, and exercises its public
imports. No cluster is required. Existing root, legacy deep imports, fluent,
watcher, runner-neutral test helpers, and Vitest adapter checks remain enabled.
CI runs the existing `conformance (22)`, `(24)`, and `(26)` jobs on both `main`
and the `test/public-api-conformance` stacked base.

| Contract                                                                  | Committed consumer / assertion                                                                                                                           |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing root and `models` runtime names retain their `typeof` categories | `test/package-conformance/runtime-exports.mjs` compares the installed package to `runtime-exports.json`, in sorted order; additional exports are allowed |
| Baseline model constructors remain usable                                 | `model-constructors.mjs` constructs Pod, CronJob, TokenReviewSpec, and V1alpha1PodCertificateRequest via KFC's `models`                                  |
| CronJob inputs may omit `spec`                                            | `cronjob.ts` assigns a metadata-only object to `models.V1CronJob`                                                                                        |
| Token review inputs may omit `token`                                      | `token-review.ts` assigns audiences without a token to `models.V1TokenReviewSpec`                                                                        |

Each new type fixture is compiled separately using the repository's pinned
TypeScript (6.0.3 when introduced), with `--noEmit --strict --skipLibCheck --target
ES2022 --module NodeNext --moduleResolution NodeNext`. Fixtures are copied unchanged
to the consumer. `skipLibCheck` avoids checking dependencies' own declarations;
assignments in consumer code are still checked. There are no source aliases,
direct upstream imports, type assertions, or suppression directives in these
fixtures. Compiler output includes the fixture filename, TS diagnostic, and
missing field. Subprocesses have bounded timeouts and consumers are removed in
`afterAll`. Setup/registry failures and probe/launch failures are labeled separately
from demonstrated API incompatibility. Any of these failures makes the ordinary
conformance command nonzero; no candidate is treated as an expected green failure.

This is a compatibility floor, not a proof for every TypeScript program. Runtime
categories do not prove signatures, nested object shape, or all constructor
behavior. Only representative constructors and consumer assignments are covered.
Transport behavior and every upstream API change require separate review.

## Baseline provenance

The committed baseline was captured once from the **packed prerequisite base**:
`05232a0b30d943f051ac2d411dd82fe8ea41afa3`, with client-node **1.4.0**, Node
24.20.0, npm 11.19.0, and TypeScript 6.0.3. Its tarball SHA-256 and source revision
are stored in `runtime-exports.json`. It contains 13 root exports and the complete
baseline `models` runtime namespace. Tests never execute the capture script.

The previously reviewed base was `6b1b799f58fdad5aa32d26e92c1dabb4f1e1f086`.
The intervening main commit replaces the archived ESLint configuration and
removes its development dependency/override; production dependencies and exports
are unchanged. The previously reviewed #1274 head was
`4044200ca3c821eb95363b25c6d479931f146bec`.

To reproduce the capture, use a clean disposable checkout of the recorded base
and the committed capture script from this prerequisite. With the base as cwd:

```sh
npm ci
npm run build
mkdir -p /tmp/kfc-contract/pack /tmp/kfc-contract/consumer
npm pack --ignore-scripts --json --pack-destination /tmp/kfc-contract/pack
printf '%s\n' '{"private":true,"type":"module"}' > /tmp/kfc-contract/consumer/package.json
npm install --prefix /tmp/kfc-contract/consumer --ignore-scripts --package-lock=false --prefer-offline --no-audit --no-fund /tmp/kfc-contract/pack/kubernetes-fluent-client-0.0.0-development.tgz
node /path/to/prerequisite/scripts/capture-public-api-baseline.mjs /tmp/kfc-contract/consumer /tmp/kfc-contract/pack/kubernetes-fluent-client-0.0.0-development.tgz 05232a0b30d943f051ac2d411dd82fe8ea41afa3 > /tmp/kfc-contract/runtime-exports.json
```

Use fresh temporary paths; remove the checkout and consumer after comparison.
Review the source revision, locked dependency, tarball contents/hash, and captured
names/categories independently. Compile the committed fixtures against that
installed package before comparing a candidate with the same compiler/options.

## Deliberately accepting a breaking release

The JSON and consumer fixtures are independently reviewed compatibility contracts.
Do not regenerate them during tests or as part of routine dependency updates.
Acceptance requires a separate reviewed change explicitly classifying KFC's release
as breaking (a major release under SemVer for a stable package), with migration
notes naming removed exports, constructor replacements, and newly required fields.
For a pre-1.0 package, document the project's chosen breaking-release classification
explicitly rather than assuming a patch is acceptable.

Only after that decision, capture the accepted packed release with the manual
procedure above, review every removed/recategorized export, and deliberately revise
fixtures to reflect the approved migration. Record the new full revision,
dependency/compiler versions, tarball hash, commands, and red/green evidence.
A breaking PR title, version number, or label must never skip or automatically
update these assertions. In particular, marking #1274 as breaking does not make
these tests pass. Accepting its breaks is separate work.

## Stack lifecycle

The intended order is `main ← prerequisite conformance PR ← #1274`. The upper PR
includes the prerequisite by merge so its existing migration history is preserved.
Its comparison against the prerequisite should show only dependency/migration
changes. It is intentionally blocked by runtime and consumer-type incompatibilities.
After the lower PR merges, retarget #1274 to `main` and rerun all required checks
before merging. Neither PR is merged as part of this prerequisite task.

Upstream [2.0.0 release notes](https://github.com/kubernetes-client/javascript/releases/tag/2.0.0)
announce the transport migration and regenerated Kubernetes 1.36 models; the
package-boundary checks, rather than that description, establish the compatibility
failures in KFC's re-exported public surface.
