// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const run = promisify(execFile);
const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
const timeout = process.env.CI ? 120_000 : 60_000;

/**
 * Compile with one pinned toolchain to an isolated output directory.
 *
 * @param compiler - Compiler entry point relative to node_modules.
 * @param outDir - Temporary destination for emitted files.
 * @returns The compiler version used for the build.
 */
async function compile(compiler: string, outDir: string): Promise<string> {
  const executable = join(packageRoot, "node_modules", compiler);
  const { stdout } = await run(process.execPath, [executable, "--version"]);
  await run(process.execPath, [executable, "--outDir", outDir], {
    cwd: packageRoot,
    timeout,
  });
  return stdout.trim();
}

/**
 * Read the actual package file allowlist without publishing or running scripts.
 *
 * @returns Published JavaScript and declaration paths relative to dist.
 */
async function publishedOutputs(): Promise<string[]> {
  const { stdout } = await run("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
    cwd: packageRoot,
    timeout,
  });
  const [pack] = Object.values(JSON.parse(stdout)) as { files: { path: string }[] }[];
  return pack.files
    .map(file => file.path)
    .filter(file => file.startsWith("dist/") && /\.(?:js|d\.ts)$/.test(file))
    .map(file => file.slice("dist/".length))
    .sort();
}

/**
 * List emitted JavaScript and declarations, excluding implementation tests.
 *
 * @param outDir - Compiler output directory.
 * @returns Sorted output paths relative to the output directory.
 */
async function emittedOutputs(outDir: string): Promise<string[]> {
  return (await readdir(outDir, { recursive: true }))
    .filter(file => /\.(?:js|d\.ts)$/.test(file) && !/\.(?:test|spec)\./.test(file))
    .sort();
}

interface OutputDifference {
  file: string;
  classic: string | null;
  native: string | null;
}

/**
 * Compare complete file contents without normalizing compiler differences.
 *
 * @param classic - Classic compiler output directory.
 * @param native - Native compiler output directory.
 * @returns All missing or changed output files.
 */
async function compareOutputs(classic: string, native: string): Promise<OutputDifference[]> {
  const classicFiles = await emittedOutputs(classic);
  const nativeFiles = await emittedOutputs(native);
  const differences: OutputDifference[] = [];
  for (const file of new Set([...classicFiles, ...nativeFiles])) {
    const before = classicFiles.includes(file) ? await readFile(join(classic, file), "utf8") : null;
    const after = nativeFiles.includes(file) ? await readFile(join(native, file), "utf8") : null;
    if (before !== after) differences.push({ file, classic: before, native: after });
  }
  return differences;
}

it(
  "preserves published JavaScript and declarations between TS6 and TS7.1",
  async () => {
    const workspace = await mkdtemp(join(tmpdir(), "kfc-compiler-output-"));
    const reportPath = join(packageRoot, "coverage/compiler-compatibility/emitted-output.json");
    try {
      const classic = join(workspace, "ts6");
      const native = join(workspace, "ts71");
      const classicVersion = await compile("typescript/bin/tsc6", classic);
      const nativeVersion = await compile("@typescript/native/bin/tsc", native);
      const published = await publishedOutputs();
      const classicFiles = await emittedOutputs(classic);
      const nativeFiles = await emittedOutputs(native);
      const differences = await compareOutputs(classic, native);
      await mkdir(dirname(reportPath), { recursive: true });
      await writeFile(
        reportPath,
        JSON.stringify(
          { classicVersion, nativeVersion, published, classicFiles, nativeFiles, differences },
          null,
          2,
        ) + "\n",
      );
      await writeFile(
        join(dirname(reportPath), "emitted-output.txt"),
        differences.length
          ? differences
              .map(
                change =>
                  `--- TS6: ${change.file}\n${change.classic ?? "(missing)"}\n+++ TS7.1: ${change.file}\n${change.native ?? "(missing)"}`,
              )
              .join("\n\n")
          : `${classicVersion} and ${nativeVersion}: ${published.length} published files are byte-identical.\nSource maps and implementation test outputs are excluded; emitted JavaScript and declaration contents are compared without normalization.\n`,
      );
      expect(published.length).toBeGreaterThan(0);
      expect(classicFiles, `Published file set changed; see ${reportPath}`).toEqual(published);
      expect(nativeFiles, `Published file set changed; see ${reportPath}`).toEqual(published);
      expect(differences, `Compiler output differs; see ${reportPath}`).toEqual([]);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  },
  timeout * 3,
);
