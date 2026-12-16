# Maintaining the public API baseline

The package conformance tests install a packed KFC tarball into a temporary consumer.
They check baseline root and `models` export names and runtime categories, representative
model constructors, and consumer assignments that omit CronJob `spec` or token-review
`token`. Additional runtime exports are allowed. These checks cover representative
compatibility cases; they do not prove all TypeScript signatures or transport behavior.
See [CONTRIBUTING](../CONTRIBUTING.md#running-tests) for test commands.

## Reproducing the baseline

The source revision, client-node version, Node version, and tarball SHA-256 are recorded
in [runtime-exports.json](../test/package-conformance/runtime-exports.json). The baseline
was captured from client-node 1.4.0 using Node 24.20.0, npm 11.19.0, and TypeScript 6.0.3.
Tests read this baseline; they never regenerate it.

Use a clean disposable checkout of the recorded revision and the maintained
`scripts/capture-public-api-baseline.mjs` script. Run from that checkout with fresh
temporary paths:

```sh
npm ci
npm run build
mkdir -p /tmp/kfc-contract/pack /tmp/kfc-contract/consumer
npm pack --ignore-scripts --json --pack-destination /tmp/kfc-contract/pack
printf '%s\n' '{"private":true,"type":"module"}' > /tmp/kfc-contract/consumer/package.json
npm install --prefix /tmp/kfc-contract/consumer --ignore-scripts --package-lock=false --prefer-offline --no-audit --no-fund /tmp/kfc-contract/pack/kubernetes-fluent-client-0.0.0-development.tgz
node /path/to/current/scripts/capture-public-api-baseline.mjs /tmp/kfc-contract/consumer /tmp/kfc-contract/pack/kubernetes-fluent-client-0.0.0-development.tgz 05232a0b30d943f051ac2d411dd82fe8ea41afa3 > /tmp/kfc-contract/runtime-exports.json
```

Compare the output with the committed baseline and compile the consumer fixtures against
the installed package using the same compiler and options as the conformance tests.
Remove the temporary checkout and consumer afterward.

## Accepting compatibility changes

Do not regenerate the baseline or weaken fixtures as part of routine dependency updates.
Accepting a break requires an explicitly reviewed breaking release and migration notes
covering removed exports, constructor replacements, or newly required fields.

After that decision, use the capture procedure with the accepted release's full source
revision. Review every removed or recategorized export, update affected fixtures, and
record provenance and before/after test results in the PR. A breaking-release title,
version, or label does not bypass these tests.
