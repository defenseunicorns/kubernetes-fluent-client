// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import * as baseline from "kfc-baseline";
import * as root from "kubernetes-fluent-client";
import baselinePackage from "kfc-baseline/package.json" with { type: "json" };
import candidatePackage from "kubernetes-fluent-client/package.json" with { type: "json" };
import transition from "./release-compatibility.json" with { type: "json" };
import { compareRuntimeExports } from "./compare-runtime-exports.mjs";

const problems = compareRuntimeExports(
  baseline,
  root,
  baselinePackage.version,
  candidatePackage.version,
  transition,
);
if (problems.length) {
  console.error(
    `Public API runtime incompatibility:\n${baselinePackage.version} → ${candidatePackage.version}\n${problems.join("\n")}`,
  );
  process.exitCode = 1;
}
