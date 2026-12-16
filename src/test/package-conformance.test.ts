// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
const compilers = [
  { version: "5.7.3", entry: "baseline/node_modules/typescript/bin/tsc" },
  { version: "6.0.3", entry: "typescript/bin/tsc6" },
  { version: "7.1.1-rc", entry: "@typescript/native/bin/tsc" },
];

const allowedRootFiles = new Set(["LICENSE", "README.md", "package.json"]);
const implementationTestFile = /\.(?:test|spec)\.(?:d\.)?[cm]?[jt]sx?(?:\.map)?$/;

describe("published package", () => {
  let packageWorkspace: string | undefined;
  let consumerRoot: string;
  let tarballPath: string;
  let baselineCompiler: string;
  let packResult: PackResult;

  beforeAll(async () => {
    packageWorkspace = await mkdtemp(join(tmpdir(), "kfc-package-check-"));
    consumerRoot = join(packageWorkspace, "consumer");
    const packDestination = join(packageWorkspace, "pack");
    await mkdir(packDestination);
    const { stdout } = await run(
      "npm",
      ["pack", "--ignore-scripts", "--json", "--pack-destination", packDestination],
      { cwd: packageRoot, encoding: "utf8", timeout: packTimeoutMs },
    );
    [packResult] = Object.values(JSON.parse(stdout)) as PackResult[];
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
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
        tarballPath,
        `@types/ws@${packageJson.devDependencies["@types/ws"]}`,
      ],
      { cwd: consumerRoot, encoding: "utf8", timeout: installTimeoutMs },
    );
    await symlink(
      join(packageRoot, "node_modules", "vitest"),
      join(consumerRoot, "node_modules", "vitest"),
      "dir",
    );
    const baselineRoot = join(packageWorkspace, "baseline");
    await run(
      "npm",
      [
        "install",
        "--ignore-scripts",
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
        "--prefix",
        baselineRoot,
        "typescript@5.7.3",
      ],
      { cwd: packageWorkspace, encoding: "utf8", timeout: installTimeoutMs },
    );
    baselineCompiler = join(baselineRoot, "node_modules/typescript/bin/tsc");
  }, setupTimeoutMs);

  afterAll(async () => {
    if (packageWorkspace) await rm(packageWorkspace, { recursive: true, force: true });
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

  it.each(compilers)(
    "checks the packed NodeNext consumer with TypeScript $version and full declaration checking",
    async ({ version, entry }) => {
      const consumerConfig = join(consumerRoot, "vitest.config.ts");
      const consumerSource = join(consumerRoot, "consumer.ts");
      await writeFile(
        consumerConfig,
        'import { defineKubernetesTestConfig } from "kubernetes-fluent-client/test/vitest";\n' +
          "export default defineKubernetesTestConfig();\n",
      );
      await writeFile(
        consumerSource,
        'import { K8s, kind, WatchEvent, WatchPhase, Watcher, type K8sInit, type KubernetesListObject, type WatchCfg, type WatcherType } from "kubernetes-fluent-client";\n' +
          'import { waitFor } from "kubernetes-fluent-client/test";\n' +
          'import { setupKubernetesPreflight } from "kubernetes-fluent-client/test/vitest/setup";\n' +
          'import { K8s as LegacyK8s } from "kubernetes-fluent-client/dist";\n' +
          'import { fetch as LegacyFetch } from "kubernetes-fluent-client/dist/fetch.js";\n' +
          'import { WatchPhase as LegacyWatchPhase } from "kubernetes-fluent-client/dist/fluent/shared-types";\n' +
          'import type { WatcherType as LegacyWatcherType } from "kubernetes-fluent-client/dist/fluent/types";\n' +
          'const client = K8s(kind.ConfigMap).InNamespace("consumer-check");\n' +
          'const fetched: Promise<kind.ConfigMap> = client.Get("example");\n' +
          "const listed: Promise<KubernetesListObject<kind.ConfigMap>> = client.Get();\n" +
          "void fetched; void listed; void waitFor; void setupKubernetesPreflight;\n" +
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
      const compiler =
        version === "5.7.3" ? baselineCompiler : join(packageRoot, "node_modules", entry);
      const actual = await run(process.execPath, [compiler, "--version"], { encoding: "utf8" });
      expect(actual.stdout.trim()).toBe(`Version ${version}`);
      await run(
        process.execPath,
        [
          compiler,
          "--pretty",
          "false",
          "--noEmit",
          "--strict",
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
      ).catch((error: Error & { stdout?: string; stderr?: string }) => {
        throw new Error([error.message, error.stdout, error.stderr].filter(Boolean).join("\n"));
      });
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
