// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import * as baseline from "kfc-baseline";
import * as root from "kubernetes-fluent-client";

const problems = [];
for (const [scope, actual, expected] of [
  ["root", root, baseline],
  ["models", root.models, baseline.models],
]) {
  for (const name of Object.keys(expected).sort()) {
    if (!actual || !Object.hasOwn(actual, name)) {
      problems.push(`${scope}.${name}: missing export`);
    } else if (typeof actual[name] !== typeof expected[name]) {
      problems.push(
        `${scope}.${name}: expected ${typeof expected[name]}, received ${typeof actual[name]}`,
      );
    }
  }
}
if (problems.length) {
  console.error(`Public API runtime incompatibility:\n${problems.join("\n")}`);
  process.exitCode = 1;
}
