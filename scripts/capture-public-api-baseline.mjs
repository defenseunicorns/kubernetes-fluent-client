// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

// Deliberate maintenance tool; never called by tests. See doc/public-api-conformance.md.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [consumer, tarball, revision] = process.argv.slice(2);
if (!consumer || !tarball || !/^[a-f0-9]{40}$/.test(revision ?? "")) {
  throw new Error(
    "Usage: node scripts/capture-public-api-baseline.mjs CONSUMER TARBALL FULL_BASE_SHA",
  );
}
const require = createRequire(resolve(consumer, "package.json"));
const entry = await import(pathToFileURL(require.resolve("kubernetes-fluent-client")).href);
const packageJson = JSON.parse(
  await readFile(require.resolve("kubernetes-fluent-client/package.json"), "utf8"),
);
const categories = exports =>
  Object.fromEntries(
    Object.keys(exports)
      .sort()
      .map(name => [name, typeof exports[name]]),
  );
console.log(
  JSON.stringify(
    {
      provenance: {
        revision,
        clientNode: packageJson.dependencies["@kubernetes/client-node"],
        tarballSha256: createHash("sha256")
          .update(await readFile(tarball))
          .digest("hex"),
        node: process.version,
        generator: "scripts/capture-public-api-baseline.mjs",
      },
      root: categories(entry),
      models: categories(entry.models),
    },
    null,
    2,
  ),
);
