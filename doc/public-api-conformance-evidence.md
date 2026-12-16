# Public API conformance evidence

Recorded on 2026-12-16. Stack: [prerequisite #1394](https://github.com/defenseunicorns/kubernetes-fluent-client/pull/1394)
→ [client-node upgrade #1274](https://github.com/defenseunicorns/kubernetes-fluent-client/pull/1274).

## Revisions and conditions

- Previously reviewed base: `6b1b799f58fdad5aa32d26e92c1dabb4f1e1f086`.
- Packed baseline / current main when work began: `05232a0b30d943f051ac2d411dd82fe8ea41afa3`, client-node 1.4.0.
- Prerequisite implementation: `98cc8875b11d41bd3c7de1fed7e80fdd4269875d`.
- Original upper head: `4044200ca3c821eb95363b25c6d479931f146bec`.
- Upper validation merge: `cfd9ac2911764ee3e00a0903209c736a9feaf5a6`.
- Final evidence-only commits do not change the tested harness, fixtures, baseline, or dependencies. Full published heads are available on the linked PRs.
- Node 24.20.0, npm 11.19.0, TypeScript 6.0.3 on both comparisons. All fixtures, compiler flags, baseline JSON and package-conformance test are byte-identical between layers (`git diff prerequisite upper -- src/test/package-conformance.test.ts test/package-conformance` is empty).
- Local runs use `NPM_CONFIG_USERCONFIG=/dev/null`: the machine's user npm config otherwise injects `allow-scripts=oh-my-codex` into nested npm installs, which npm rejects with EALLOWSCRIPTS. That initial setup failure is not negative compatibility proof.
- The temporary upper checkout initially selected Node 22.14.0 through shell tool-version discovery, causing an undici import failure. It was discarded as runtime/setup evidence. All claimed candidate results below explicitly select the same Node 24.20.0 binary directory in `PATH` as the prerequisite. No polyfills, dependency substitutions, or test changes were used.

## Commands and outcomes

Run from the indicated checkout, with the environment above. Each command has its own exit code; candidate conformance is an ordinary failure, never inverted into a green test.

| Revision                    | Command                                                                                                                                                                                                                                     | Exit / observation                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Baseline                    | `npm ci && npm run build`                                                                                                                                                                                                                   | 0; captures packed 1.4.0 surface with the documented manual procedure       |
| Prerequisite implementation | `npm run build`                                                                                                                                                                                                                             | 0, TypeScript declaration build and pack                                    |
| Prerequisite implementation | `npx tsc --noEmit`                                                                                                                                                                                                                          | 0                                                                           |
| Prerequisite implementation | `npm run lint:package`                                                                                                                                                                                                                      | 0                                                                           |
| Prerequisite implementation | `npx eslint --max-warnings 0 src/test/package-conformance.test.ts`                                                                                                                                                                          | 0                                                                           |
| Prerequisite implementation | `npx prettier --check .github/workflows/commitlint.yml .github/workflows/node.js.yml eslint.config.mjs doc/public-api-conformance.md scripts/capture-public-api-baseline.mjs src/test/package-conformance.test.ts test/package-conformance` | 0                                                                           |
| Prerequisite implementation | `npm run test:unit`                                                                                                                                                                                                                         | 0; 271 tests in 17 files                                                    |
| Prerequisite implementation | `npm run test:conformance`                                                                                                                                                                                                                  | 0; 39 tests in 4 files, including both independently compiled type fixtures |
| Upper validation merge      | `npm ci`                                                                                                                                                                                                                                    | 0; real dependency installation                                             |
| Upper validation merge      | `npm run build`                                                                                                                                                                                                                             | 0                                                                           |
| Upper validation merge      | `npm run test:conformance`                                                                                                                                                                                                                  | 1; precisely the four new tests fail, all existing conformance tests pass   |

Full-tree `npx prettier --check .` exits 1 on 24 existing files outside this diff;
changed files pass. No unrelated formatting was applied. The local system Bash
lacks `mapfile` and Homebrew Bash is absent, so changed-file formatting was checked
with the explicit equivalent commands above; CI's Ubuntu Bash runs the existing
changed-file script.

### Upper diagnostics

The runtime assertion reports these missing model exports in deterministic order:

```text
models.V1alpha1GroupVersionResource: missing export
models.V1alpha1MigrationCondition: missing export
models.V1alpha1PodCertificateRequest: missing export
models.V1alpha1PodCertificateRequestList: missing export
models.V1alpha1PodCertificateRequestSpec: missing export
models.V1alpha1PodCertificateRequestStatus: missing export
models.V1alpha1StorageVersionMigration: missing export
models.V1alpha1StorageVersionMigrationList: missing export
models.V1alpha1StorageVersionMigrationSpec: missing export
models.V1alpha1StorageVersionMigrationStatus: missing export
models.V1alpha1VolumeAttributesClass: missing export
models.V1alpha1VolumeAttributesClassList: missing export
models.V1alpha3CELDeviceSelector: missing export
models.V1alpha3DeviceSelector: missing export
```

Other independent failures (temporary path prefixes omitted):

```text
model-constructors.mjs: TypeError: models.V1alpha1PodCertificateRequest is not a constructor
cronjob.ts(7,7): error TS2741: Property 'spec' is missing in type '{ metadata: { name: string; }; }' but required in type 'V1CronJob'.
token-review.ts(7,7): error TS2741: Property 'token' is missing in type '{ audiences: string[]; }' but required in type 'V1TokenReviewSpec'.
```

Both compiler invocations return 2 with actual TS diagnostics; Vitest returns 1.
They are labeled `Public API incompatibility`, rather than launch failures.

## Controlled package mutations

Each control starts independently from a disposable copy of the prerequisite's
`src`, `dist`, `test`, and `package.json` after building; the repository's
`node_modules` is linked only for the runner/compiler. The test still runs npm
pack and installs that tarball into a separate temporary consumer. There are no
mock export objects or fixture/assertion edits. The copies are removed afterward.
The command in each copy is:

```sh
node /path/to/prerequisite/node_modules/vitest/vitest.mjs run src/test/package-conformance.test.ts
```

| Independent mutation to disposable package output                                          | Exit | Assertion / isolation                                                    |
| ------------------------------------------------------------------------------------------ | ---- | ------------------------------------------------------------------------ |
| In `dist/index.js`, replace `export { fromEnv, waitForCluster }` with `export { fromEnv }` | 1    | `root.waitForCluster: missing export`; other 17 package tests pass       |
| Same removal, then append `export const waitForCluster = {};`                              | 1    | `root.waitForCluster: expected function, received object`; other 17 pass |
| Replace only the declaration's `models` re-export with the tightening shim below           | 1    | Only `cronjob.ts` fails TS2741 for missing `spec`; other 17 pass         |
| Append `export const unrelatedConformanceControl = 1;` to `dist/index.js`                  | 0    | All 18 package tests pass; additions are allowed                         |

The type control changes `dist/index.d.ts` from
`export * as models from "@kubernetes/client-node/dist/gen/models/all.js";` to
`export * as models from "./control-models.js";` and creates this declaration:

```ts
export * from "@kubernetes/client-node/dist/gen/models/all.js";
import { V1CronJob as Base, V1CronJobSpec } from "@kubernetes/client-node/dist/gen/models/all.js";
export declare class V1CronJob extends Base {
  spec: V1CronJobSpec;
}
```

This deliberately tightens the packed public declaration while preserving runtime
exports; the consumer fixture still imports only KFC. All four control installs
succeeded. Repeated controls after correcting classification of TypeScript exit
code 2 returned the same intended assertions, with the correct diagnostic label.

## Engineering review

**Approve prerequisite implementation — no actionable findings remain.** The lead
reviewed the actual diff and delegated a bounded independent implementation review
of `05232a0…98cc8875`. That reviewer inspected source, baseline/capture procedure,
package exports/compiler flags, deterministic diagnostics and workflow integration;
the lead owned builds, controls, candidate execution and final synthesis.

The baseline is fixed independently of the candidate; the tests protect installed
consumer behavior and allow additions. Existing CI runs the same tests on both
stack layers with the original conformance names and Node 22/24/26 coverage.
The tightening control exposed misclassification of TypeScript exit 2; this was
resolved before the reviewed implementation commit and the controls were rerun.
No host review was published. At review time #1274 had no inline comments or
submitted reviews to duplicate; its two issue comments concern Dependabot only.

Remaining limits: representative fixtures and `typeof` export categories do not
prove all TypeScript consumer programs, all constructor semantics, or transport
compatibility. Local proof uses Node 24; CI supplies the full supported matrix.
Neither breaking-release metadata nor this evidence accepts #1274's breaks.
After #1394 merges, #1274 must target main again and rerun required checks.
