// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import { readFile } from "node:fs/promises";
import * as baseline from "kfc-baseline";
import * as root from "kubernetes-fluent-client";
import baselinePackage from "kfc-baseline/package.json" with { type: "json" };
import candidatePackage from "kubernetes-fluent-client/package.json" with { type: "json" };
import { compareRuntimeExports, requiresCompatibility } from "./compare-runtime-exports.mjs";

// release-please's simple strategy owns version.txt; package.json stays a placeholder in source.
const candidateVersion =
  candidatePackage.version === "0.0.0-development"
    ? (await readFile(new URL("./version.txt", import.meta.url), "utf8")).trim()
    : candidatePackage.version;
const blocking = requiresCompatibility(baselinePackage.version, candidateVersion);
const problems = compareRuntimeExports(baseline, root);
if (problems.length) {
  console.error(
    `${blocking ? "Public API runtime incompatibility" : "Major-release API changes (informational)"}:\n${baselinePackage.version} → ${candidateVersion}\n${problems.join("\n")}`,
  );
  if (blocking) process.exitCode = 1;
}
