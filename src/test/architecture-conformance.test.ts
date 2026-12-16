// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026-Present The Kubernetes Fluent Client Authors

import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const eslint = new ESLint();

const cases = [
  {
    name: "runtime imports test helpers",
    code: 'import "../test/index.js";',
    filePath: "src/fluent/index.ts",
    restricted: true,
  },
  {
    name: "core test helpers import Vitest",
    code: 'import "vitest";',
    filePath: "src/test/index.ts",
    restricted: true,
  },
  {
    name: "Vitest adapter imports Vitest",
    code: 'import "vitest";',
    filePath: "src/test/vitest/index.ts",
    restricted: false,
  },
  {
    name: "core test helpers import runtime code",
    code: 'import "../index.js";',
    filePath: "src/test/index.ts",
    restricted: false,
  },
];

describe("test-helper architecture boundaries", () => {
  beforeAll(
    async () => {
      for (const filePath of new Set(cases.map(testCase => testCase.filePath))) {
        expect(await eslint.calculateConfigForFile(filePath)).toBeDefined();
      }
    },
    process.env.CI ? 60_000 : 30_000,
  );

  it.each(cases)(
    "$name",
    async ({ code, filePath, restricted }) => {
      const [result] = await eslint.lintText(code, { filePath });
      expect(result.fatalErrorCount).toBe(0);
      const hasRestrictedImport = result.messages.some(
        message => message.ruleId === "no-restricted-imports" && message.severity === 2,
      );

      expect(hasRestrictedImport).toBe(restricted);
    },
    15_000,
  );
});

describe("native TypeScript typed linting", () => {
  it.each([
    { expression: "run();", floating: true },
    { expression: "void run();", floating: false },
  ])(
    "checks $expression using project type information",
    async ({ expression, floating }) => {
      const [result] = await eslint.lintText(
        `const run = () => Promise.resolve(1); ${expression}`,
        { filePath: "src/fluent/index.ts" },
      );
      expect(result.fatalErrorCount).toBe(0);
      expect(
        result.messages.some(
          message => message.ruleId === "@typescript-eslint/no-floating-promises",
        ),
      ).toBe(floating);
    },
    15_000,
  );
});
