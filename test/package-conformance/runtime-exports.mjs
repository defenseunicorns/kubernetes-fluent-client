// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import { readFile } from "node:fs/promises";
import * as root from "kubernetes-fluent-client";

const baseline = JSON.parse(
  await readFile(new URL("./runtime-exports.json", import.meta.url), "utf8"),
);
const problems = [];
for (const [scope, actual] of [
  ["root", root],
  ["models", root.models],
]) {
  for (const name of Object.keys(baseline[scope]).sort()) {
    if (!actual || !Object.hasOwn(actual, name)) {
      problems.push(`${scope}.${name}: missing export`);
    } else if (typeof actual[name] !== baseline[scope][name]) {
      problems.push(
        `${scope}.${name}: expected ${baseline[scope][name]}, received ${typeof actual[name]}`,
      );
    }
  }
}
if (problems.length) {
  console.error(`Public API runtime incompatibility:\n${problems.join("\n")}`);
  process.exitCode = 1;
}
