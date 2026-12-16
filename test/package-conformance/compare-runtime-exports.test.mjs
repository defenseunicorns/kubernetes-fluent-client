// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import assert from "node:assert/strict";
import { test } from "node:test";
import { compareRuntimeExports } from "./compare-runtime-exports.mjs";

const baseline = { keep() {}, models: { Removed() {}, Retained() {} } };
const candidate = { keep() {}, models: { Retained() {} } };
const transition = {
  fromMajor: 3,
  toMajor: 4,
  removedModels: ["Removed"],
};
const compare = (
  actual = candidate,
  baselineVersion = "3.12.8",
  candidateVersion = "0.0.0-development",
) => compareRuntimeExports(baseline, actual, baselineVersion, candidateVersion, transition);

test("allows only the approved model removal during the 3-to-4 transition", () => {
  assert.deepEqual(compare(), []);
  assert.deepEqual(compare(candidate, "3.12.8", "4.0.0"), []);
});

test("still rejects unapproved model and root removals", () => {
  assert.deepEqual(compare({ models: {} }), [
    "root.keep: missing export",
    "models.Retained: missing export",
  ]);
});

test("approval for removal does not allow category changes", () => {
  assert.deepEqual(compare({ ...candidate, models: { ...candidate.models, Removed: {} } }), [
    "models.Removed: expected function, received object",
  ]);
});

test("allows additions", () => {
  assert.deepEqual(compare({ ...candidate, added: 1 }), []);
});

for (const [baselineVersion, candidateVersion] of [
  ["4.0.0", "0.0.0-development"],
  ["4.0.0", "4.1.0"],
  ["3.12.8", "3.13.0"],
  ["3.12.8", "5.0.0"],
  ["2.9.0", "4.0.0"],
]) {
  test(`does not waive removals comparing ${baselineVersion} to ${candidateVersion}`, () => {
    assert.deepEqual(compare(candidate, baselineVersion, candidateVersion), [
      "models.Removed: missing export",
    ]);
  });
}

// Publication must not ship this approved major transition as a 3.x release.
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

for (const version of ["3.13.0", "4.0.0", "5.0.0"]) {
  test(`release version ${version} ${version.startsWith("3.") ? "is rejected" : "is accepted"}`, () => {
    const cwd = mkdtempSync(join(tmpdir(), "kfc-release-version-"));
    try {
      writeFileSync(join(cwd, "package.json"), JSON.stringify({ version: "0.0.0-development" }));
      writeFileSync(
        join(cwd, "package-lock.json"),
        JSON.stringify({
          version: "0.0.0-development",
          packages: { "": { version: "0.0.0-development" } },
        }),
      );
      const result = spawnSync(
        process.execPath,
        [fileURLToPath(new URL("../../scripts/set-version.cjs", import.meta.url)), version],
        { cwd, encoding: "utf8" },
      );
      const rejected = version.startsWith("3.");
      assert.equal(result.status, rejected ? 1 : 0, result.stderr);
      if (rejected) assert.match(result.stderr, /requires major version 4 or later/);
      const actual = JSON.parse(readFileSync(join(cwd, "package.json"))).version;
      assert.equal(actual, rejected ? "0.0.0-development" : version);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
}

for (const [latest, nightly, expected] of [
  ["3.12.8", "3.12.8-nightly.6", "4.0.0-nightly.0"],
  ["4.1.0", "4.1.0-nightly.3", "4.1.0-nightly.4"],
]) {
  test(`nightly uses ${expected} when latest is ${latest}`, () => {
    const cwd = mkdtempSync(join(tmpdir(), "kfc-nightly-version-"));
    try {
      mkdirSync(join(cwd, "bin"));
      mkdirSync(join(cwd, "scripts"));
      copyFileSync(
        fileURLToPath(new URL("../../scripts/set-version.cjs", import.meta.url)),
        join(cwd, "scripts/set-version.cjs"),
      );
      copyFileSync(
        fileURLToPath(new URL("../../release-compatibility.json", import.meta.url)),
        join(cwd, "release-compatibility.json"),
      );
      writeFileSync(join(cwd, "package.json"), JSON.stringify({ version: "0.0.0-development" }));
      writeFileSync(
        join(cwd, "package-lock.json"),
        JSON.stringify({
          version: "0.0.0-development",
          packages: { "": { version: "0.0.0-development" } },
        }),
      );
      // Stub all npm operations, including publication; only local version stamping runs.
      writeFileSync(join(cwd, "bin/npm"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      writeFileSync(
        join(cwd, "bin/npx"),
        '#!/bin/sh\ncase "$*" in *"@latest"*) echo "$KFC_TEST_LATEST" ;; *) echo "$KFC_TEST_NIGHTLY" ;; esac\n',
        { mode: 0o755 },
      );
      const result = spawnSync(
        "bash",
        [fileURLToPath(new URL("../../scripts/nightlies.sh", import.meta.url))],
        {
          cwd,
          encoding: "utf8",
          timeout: 10000,
          env: {
            ...process.env,
            PATH: `${join(cwd, "bin")}:${process.env.PATH}`,
            GITHUB_ENV: join(cwd, "github-env"),
            KFC_TEST_LATEST: latest,
            KFC_TEST_NIGHTLY: nightly,
          },
        },
      );
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(readFileSync(join(cwd, "package.json"))).version, expected);
      assert.equal(JSON.parse(readFileSync(join(cwd, "package-lock.json"))).version, expected);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
}
