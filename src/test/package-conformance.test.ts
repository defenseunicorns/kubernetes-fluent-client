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

interface ConsumerDiagnostic {
  file: string;
  code: string;
  message: string;
  origin: "package" | "third-party" | "consumer";
}

/**
 * Collect strict diagnostics while preserving their ownership and full compiler output.
 *
 * @param compiler - Compiler executable.
 * @param cwd - Isolated consumer directory.
 * @returns Structured diagnostics and the complete compiler output.
 */
async function checkConsumer(compiler: string, cwd: string) {
  const args = [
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
    "consumer.ts",
    "vitest.config.ts",
  ];
  let output: string;
  try {
    const result = await run(process.execPath, args, {
      cwd,
      encoding: "utf8",
      timeout: compileTimeoutMs,
    });
    output = result.stdout + result.stderr;
  } catch (error) {
    const failure = error as { code?: number | string; stdout?: string; stderr?: string };
    if (typeof failure.code !== "number") throw error;
    output = (failure.stdout ?? "") + (failure.stderr ?? "");
    if (!output.includes("error TS")) throw error;
  }
  const diagnostics: ConsumerDiagnostic[] = [
    ...output.matchAll(/^(.*?)\(\d+,\d+\): error (TS\d+): (.*)$/gm),
  ].map(([, file, code, message]) => ({
    file,
    code,
    message,
    origin: file.includes("node_modules/kubernetes-fluent-client/")
      ? "package"
      : file.includes("node_modules/")
        ? "third-party"
        : "consumer",
  }));
  const globalErrors = output
    .split("\n")
    .filter(line => /\berror TS\d+:/.test(line) && !/^.*?\(\d+,\d+\): error TS\d+:/.test(line));
  if (output.trim() && diagnostics.length === 0 && globalErrors.length === 0)
    throw new Error(output);
  return { diagnostics, globalErrors, output };
}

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

describe("published package", () => {
  let packageWorkspace: string | undefined;
  let consumerRoot: string;
  let tarballPath: string;
  let strictConsumerRoot: string;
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
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
        tarballPath,
      ],
      { cwd: consumerRoot, encoding: "utf8", timeout: installTimeoutMs },
    );
    await symlink(
      join(packageRoot, "node_modules", "vitest"),
      join(consumerRoot, "node_modules", "vitest"),
      "dir",
    );
    strictConsumerRoot = join(packageWorkspace, "strict-consumer");
    await mkdir(strictConsumerRoot);
    await writeFile(
      join(strictConsumerRoot, "package.json"),
      JSON.stringify({ private: true, type: "module" }),
    );
    await run(
      "npm",
      [
        "install",
        "--ignore-scripts",
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
        tarballPath,
        `@types/ws@${packageJson.devDependencies["@types/ws"]}`,
      ],
      { cwd: strictConsumerRoot, encoding: "utf8", timeout: installTimeoutMs },
    );
    await symlink(
      join(packageRoot, "node_modules/vitest"),
      join(strictConsumerRoot, "node_modules/vitest"),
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
      for (const file of ["consumer.ts", "vitest.config.ts"]) {
        await writeFile(join(strictConsumerRoot, file), await readFile(join(consumerRoot, file)));
      }
      const compiler =
        version === "5.7.3" ? baselineCompiler : join(packageRoot, "node_modules", entry);
      const actual = await run(process.execPath, [compiler, "--version"], { encoding: "utf8" });
      expect(actual.stdout.trim()).toBe(`Version ${version}`);
      const raw = await checkConsumer(compiler, consumerRoot);
      const complete = await checkConsumer(compiler, strictConsumerRoot);
      const reportRoot = join(packageRoot, "coverage/compiler-compatibility");
      await mkdir(reportRoot, { recursive: true });
      await writeFile(
        join(reportRoot, `consumer-${version}.json`),
        JSON.stringify(
          {
            version,
            skipLibCheck: false,
            supplementalTypes: { "@types/ws": packageJson.devDependencies["@types/ws"] },
            raw,
            complete,
          },
          null,
          2,
        ) + "\n",
      );
      expect(raw.globalErrors).toEqual([]);
      // Track the existing dependency's missing ws types without ignoring any other errors.
      expect(
        raw.diagnostics.filter(
          diagnostic =>
            !(
              diagnostic.origin === "third-party" &&
              diagnostic.file === "node_modules/isomorphic-ws/index.d.ts" &&
              diagnostic.code === "TS7016" &&
              diagnostic.message.includes("'ws'")
            ),
        ),
        raw.output,
      ).toEqual([]);
      expect(complete.globalErrors).toEqual([]);
      expect(complete.diagnostics, complete.output).toEqual([]);
    },
    compileTimeoutMs * 2 + 5_000,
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
