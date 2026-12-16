// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

interface PackResult {
  filename: string;
  files: { path: string }[];
}

const packageJson = JSON.parse(
  await readFile(new URL("../../package.json", import.meta.url), "utf8"),
);
const run = promisify(execFile);
const isCI = Boolean(process.env.CI);
const packTimeoutMs = isCI ? 60_000 : 30_000;
const installTimeoutMs = isCI ? 180_000 : 60_000;
const importTimeoutMs = isCI ? 30_000 : 10_000;
const compileTimeoutMs = isCI ? 60_000 : 30_000;
const setupTimeoutMs = isCI ? 300_000 : 120_000;
const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
const conformanceRoot = fileURLToPath(new URL("../../test/package-conformance/", import.meta.url));
const allowedRootFiles = new Set(["LICENSE", "README.md", "package.json"]);
const implementationTestFile = /\.(?:test|spec)\.(?:d\.)?[cm]?[jt]sx?(?:\.map)?$/;
const requiredFiles = [
  "dist/index.js",
  "dist/index.d.ts",
  "dist/test/index.js",
  "dist/test/index.d.ts",
  "dist/test/vitest/index.js",
  "dist/test/vitest/index.d.ts",
  "dist/test/vitest/setup.js",
  "dist/test/vitest/setup.d.ts",
];

/**
 * Separates consumer diagnostics from failed tooling or process setup.
 *
 * @param error - Rejected subprocess execution.
 * @param fixture - Committed consumer filename.
 * @param compiler - Whether this probe invokes TypeScript.
 * @returns An error retaining fixture diagnostics and the original cause.
 */
function fixtureFailure(error: Error, fixture: string, compiler: boolean) {
  const diagnostics = [
    "stdout" in error ? String(error.stdout) : "",
    "stderr" in error ? String(error.stderr) : "",
  ]
    .join("\n")
    .trim();
  const exited = "code" in error && [1, 2].includes(Number(error.code));
  const incompatible =
    exited &&
    (compiler
      ? /error TS\d+:/.test(diagnostics)
      : /Public API runtime incompatibility:|is not a constructor/.test(diagnostics));
  return new Error(
    `${incompatible ? "Public API incompatibility" : "Conformance probe/launch failure"} in ${fixture}:\n${diagnostics || error.message}`,
    { cause: error },
  );
}

describe("published package", () => {
  let packageWorkspace: string | undefined;
  let consumerRoot: string;
  let tarballPath: string;
  let packResult: PackResult;

  beforeAll(async () => {
    try {
      packageWorkspace = await mkdtemp(join(tmpdir(), "kfc-package-check-"));
      consumerRoot = join(packageWorkspace, "consumer");
      const packDestination = join(packageWorkspace, "pack");
      await mkdir(packDestination);
      const { stdout } = await run(
        "npm",
        ["pack", "--ignore-scripts", "--json", "--pack-destination", packDestination],
        { cwd: packageRoot, encoding: "utf8", timeout: packTimeoutMs },
      );
      [packResult] = JSON.parse(stdout) as PackResult[];
      tarballPath = join(packDestination, packResult.filename);

      await mkdir(consumerRoot);
      await writeFile(
        join(consumerRoot, "package.json"),
        JSON.stringify({ private: true, type: "module" }),
      );
      await run(
        "npm",
        [
          "install",
          "--ignore-scripts",
          "--package-lock=false",
          "--prefer-online",
          "--no-audit",
          "--no-fund",
          tarballPath,
          // Compare the unreleased candidate with the latest published release.
          "kfc-baseline@npm:kubernetes-fluent-client@latest",
        ],
        { cwd: consumerRoot, encoding: "utf8", timeout: installTimeoutMs },
      );
      await symlink(
        join(packageRoot, "node_modules", "vitest"),
        join(consumerRoot, "node_modules", "vitest"),
        "dir",
      );
      await copyFile(join(packageRoot, "version.txt"), join(consumerRoot, "version.txt"));
      await copyFile(
        join(conformanceRoot, "compare-runtime-exports.mjs"),
        join(consumerRoot, "compare-runtime-exports.mjs"),
      );
    } catch (error: unknown) {
      throw new Error("Package conformance setup/registry failure (not API incompatibility)", {
        cause: error,
      });
    }
  }, setupTimeoutMs);

  afterAll(async () => {
    if (packageWorkspace) await rm(packageWorkspace, { recursive: true, force: true });
  });

  /**
   * Runs a consumer check or fixture against the installed tarball.
   *
   * @param fixture - Consumer file path relative to the conformance directory.
   * @param compiler - Whether this probe invokes TypeScript.
   * @param missingField - Field whose absence must cause the sole TS2741 diagnostic.
   * @returns Subprocess diagnostics for successful checks.
   */
  async function checkConsumer(fixture: string, compiler = false, missingField?: string) {
    const source = join(consumerRoot, basename(fixture));
    await copyFile(join(conformanceRoot, fixture), source);
    const command = compiler ? join(packageRoot, "node_modules", ".bin", "tsc") : "node";
    const args = compiler
      ? [
          "--noEmit",
          "--strict",
          "--skipLibCheck",
          "--target",
          "ES2022",
          "--module",
          "NodeNext",
          "--moduleResolution",
          "NodeNext",
          source,
        ]
      : [source];
    let output: string | undefined;
    try {
      const { stderr } = await run(command, args, {
        cwd: consumerRoot,
        encoding: "utf8",
        timeout: compiler ? compileTimeoutMs : importTimeoutMs,
      });
      output = stderr;
    } catch (error: unknown) {
      if (!(error instanceof Error)) throw error;
      if (missingField) {
        expect(error).toMatchObject({ code: 2, killed: false });
        const diagnostics = ("stdout" in error ? String(error.stdout) : "")
          .split("\n")
          .filter(line => /error TS\d+:/.test(line));
        expect(diagnostics).toHaveLength(1);
        expect(diagnostics[0]).toContain(basename(fixture));
        expect(diagnostics[0]).toMatch(
          new RegExp(`error TS2741: Property '+${missingField}'+ is missing`),
        );
        return;
      }
      throw fixtureFailure(error, fixture, compiler);
    }
    if (missingField) throw new Error(`${fixture} unexpectedly compiled without ${missingField}`);
    return output;
  }

  it("checks runtime export comparisons within and across major versions", async () => {
    await run("node", ["--test", join(conformanceRoot, "compare-runtime-exports.test.mjs")], {
      timeout: importTimeoutMs,
    });
  });

  it(
    "checks published root and model exports under semantic versioning",
    async () => {
      const diagnostics = await checkConsumer("runtime-exports.mjs");
      if (diagnostics) process.stderr.write(diagnostics);
    },
    importTimeoutMs + 5_000,
  );

  it(
    "constructs representative supported models through the public API",
    async () => {
      await checkConsumer("fixtures/model-constructors.mjs");
    },
    importTimeoutMs + 5_000,
  );

  it.each(["fixtures/cronjob.ts", "fixtures/token-review.ts"])(
    "compiles supported consumer fixture %s",
    async fixture => {
      await checkConsumer(fixture, true);
    },
    compileTimeoutMs + 5_000,
  );

  it.each([
    ["fixtures/cronjob-without-spec.ts", "spec"],
    ["fixtures/token-review-without-token.ts", "token"],
  ])(
    "rejects the pre-4.0 input in %s for missing %s",
    async (fixture, field) => {
      await checkConsumer(fixture, true, field);
    },
    compileTimeoutMs + 5_000,
  );

  it("declares Vitest 4 and 5 as an optional peer dependency", () => {
    expect(packageJson.peerDependencies?.vitest).toBe("^4.1.10 || ^5.0.4");
    expect(packageJson.peerDependenciesMeta?.vitest?.optional).toBe(true);
  });

  it(
    "loads every intentional public entry point and preserves existing deep imports",
    async () => {
      const { stdout } = await run(
        "node",
        [
          "--input-type=module",
          "--eval",
          `
          import * as rootEntry from ${JSON.stringify(packageJson.name)};
          import * as legacyDistEntry from ${JSON.stringify(`${packageJson.name}/dist`)};
          import ${JSON.stringify(`${packageJson.name}/test`)};
          import * as vitestConfigEntry from ${JSON.stringify(`${packageJson.name}/test/vitest`)};
          import * as vitestSetupEntry from ${JSON.stringify(`${packageJson.name}/test/vitest/setup`)};
          import ${JSON.stringify(`${packageJson.name}/dist/fetch.js`)};
          import * as legacySharedTypesEntry from ${JSON.stringify(`${packageJson.name}/dist/fluent/shared-types`)};

          if (rootEntry.WatchPhase.Added !== "ADDED") throw new Error("WatchPhase is unavailable");
          if (legacyDistEntry.WatchPhase !== rootEntry.WatchPhase) throw new Error("Legacy dist entry does not export the root API");
          if (legacySharedTypesEntry.WatchPhase !== rootEntry.WatchPhase) throw new Error("Legacy extensionless deep import does not export WatchPhase");
          if (typeof rootEntry.Watcher !== "function") throw new Error("Watcher is unavailable");
          if (typeof vitestConfigEntry.defineKubernetesTestConfig !== "function") throw new Error("Vitest config helper is unavailable");
          if ("setupKubernetesPreflight" in vitestConfigEntry) throw new Error("Vitest config entry exports setup helpers");
          if (typeof vitestSetupEntry.setupKubernetesPreflight !== "function") throw new Error("Vitest setup helper is unavailable");
        `,
        ],
        { cwd: consumerRoot, encoding: "utf8", timeout: importTimeoutMs },
      );

      expect(stdout).toBe("");
    },
    importTimeoutMs + 5_000,
  );

  it(
    "warns consumers to replace the legacy dist entry point",
    async () => {
      const { stderr } = await run(
        "node",
        ["--input-type=module", "--eval", `import ${JSON.stringify(`${packageJson.name}/dist`)};`],
        { cwd: consumerRoot, encoding: "utf8", timeout: importTimeoutMs },
      );

      expect(stderr).toContain("[KFC_LEGACY_IMPORT] DeprecationWarning");
    },
    importTimeoutMs + 5_000,
  );

  it.each(requiredFiles)("includes %s", file => {
    const packedFiles = new Set(packResult.files.map(entry => entry.path));
    expect(packedFiles).toContain(file);
  });

  it(
    "compiles a NodeNext consumer using the public fluent API",
    async () => {
      const consumerConfig = join(consumerRoot, "vitest.config.ts");
      const consumerSource = join(consumerRoot, "consumer.ts");
      await writeFile(
        consumerConfig,
        'import { defineKubernetesTestConfig } from "kubernetes-fluent-client/test/vitest";\n' +
          "export default defineKubernetesTestConfig();\n",
      );
      await writeFile(
        consumerSource,
        'import { WatchEvent, WatchPhase, Watcher, type K8sInit, type KubernetesListObject, type WatchCfg, type WatcherType } from "kubernetes-fluent-client";\n' +
          'import { K8s as LegacyK8s } from "kubernetes-fluent-client/dist";\n' +
          'import { fetch as LegacyFetch } from "kubernetes-fluent-client/dist/fetch.js";\n' +
          'import { WatchPhase as LegacyWatchPhase } from "kubernetes-fluent-client/dist/fluent/shared-types";\n' +
          'import type { WatcherType as LegacyWatcherType } from "kubernetes-fluent-client/dist/fluent/types";\n' +
          "const phase = WatchPhase.Added;\n" +
          "const event = WatchEvent.CONNECT;\n" +
          "void phase;\n" +
          "void event;\n" +
          "void Watcher;\n" +
          "void LegacyK8s;\n" +
          "void LegacyFetch;\n" +
          "void LegacyWatchPhase;\n" +
          "type PublicFluentTypes = [K8sInit<any, any>, KubernetesListObject<any>, WatchCfg, WatcherType<any>, LegacyWatcherType<any>];\n" +
          "void (null as unknown as PublicFluentTypes);\n",
      );
      await run(
        join(packageRoot, "node_modules", ".bin", "tsc"),
        [
          "--noEmit",
          "--strict",
          "--skipLibCheck",
          "--target",
          "ES2022",
          "--module",
          "NodeNext",
          "--moduleResolution",
          "NodeNext",
          consumerConfig,
          consumerSource,
        ],
        { cwd: consumerRoot, encoding: "utf8", timeout: compileTimeoutMs },
      );
    },
    compileTimeoutMs + 5_000,
  );

  it("includes files only from intentional package paths", () => {
    const unexpectedFiles = packResult.files
      .map(entry => entry.path)
      .filter(
        file =>
          !allowedRootFiles.has(file) && !file.startsWith("src/") && !file.startsWith("dist/"),
      );

    expect(unexpectedFiles).toEqual([]);
  });

  it("excludes implementation test files", () => {
    const testFiles = packResult.files
      .map(entry => entry.path)
      .filter(file => implementationTestFile.test(file));

    expect(testFiles).toEqual([]);
  });
});
