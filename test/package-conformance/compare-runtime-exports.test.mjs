// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import assert from "node:assert/strict";
import { test } from "node:test";
import { compareRuntimeExports, requiresCompatibility } from "./compare-runtime-exports.mjs";

const baseline = { keep() {}, models: { Removed() {}, Retained() {} } };
const candidate = { keep() {}, models: { Retained() {} } };

test("reports every model removal without an exception list", () => {
  assert.deepEqual(compareRuntimeExports(baseline, candidate), ["models.Removed: missing export"]);
});

test("reports root removals and category changes", () => {
  assert.deepEqual(
    compareRuntimeExports(baseline, { models: { ...baseline.models, Retained: {} } }),
    ["root.keep: missing export", "models.Retained: expected function, received object"],
  );
});

test("allows additional exports", () => {
  assert.deepEqual(compareRuntimeExports(baseline, { ...baseline, added: 1 }), []);
});

for (const [previous, next, blocking] of [
  ["3.12.8", "3.13.0", true],
  ["3.12.8", "4.0.0", false],
  ["3.12.8", "4.0.0-rc.1", false],
  ["4.0.0", "4.0.1", true],
  ["4.0.0", "4.1.0+build", true],
  ["4.1.0", "5.0.0", false],
]) {
  test(`${previous} → ${next} is ${blocking ? "blocking" : "informational"}`, () => {
    assert.equal(requiresCompatibility(previous, next), blocking);
  });
}

test("rejects a candidate from an older major instead of waiving failures", () => {
  assert.throws(() => requiresCompatibility("4.0.0", "3.13.0"), /older than baseline/);
});

test("rejects missing or malformed version metadata", () => {
  for (const invalid of ["", "4", "unknown", "NaN.0.0"]) {
    assert.throws(() => requiresCompatibility("3.12.8", invalid), /Invalid compatibility version/);
    assert.throws(() => requiresCompatibility(invalid, "4.0.0"), /Invalid compatibility version/);
  }
});
