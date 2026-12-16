import typescriptEslint from "@typescript-eslint/eslint-plugin";
import globals from "globals";
import tsParser from "@typescript-eslint/parser";
import path from "node:path";
import { fileURLToPath } from "node:url";
import js from "@eslint/js";
import { FlatCompat } from "@eslint/eslintrc";
import jsdocPlugin from "eslint-plugin-jsdoc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
  allConfig: js.configs.all,
});

export default [
  // Preserve the former strict preset locally, with the parser rooted in this repo.
  {
    files: ["**/*.cts", "**/*.mts", "**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.mjs"],
        },
        tsconfigRootDir: __dirname,
        sourceType: "module",
      },
    },
    rules: {
      eqeqeq: "error",
    },
  },
  {
    files: ["**/*.cjs", "**/*.mjs", "**/*.js", "**/*.jsx"],
    languageOptions: {
      parserOptions: {
        program: null,
        project: false,
        projectService: false,
      },
    },
    rules: {
      eqeqeq: "error",
    },
  },
  {
    ignores: [
      "**/node_modules",
      "**/dist",
      "**/__mocks__",
      // Consumer fixtures are typechecked against the installed tarball, outside this project.
      "test/package-conformance/fixtures/*.ts",
      ".github/workflows/matrix.js",
      "**/e2e/crds/**",
    ],
  },
  ...compat.extends("eslint:recommended", "plugin:@typescript-eslint/recommended"),
  {
    plugins: {
      jsdoc: jsdocPlugin,
    },
    rules: {
      ...jsdocPlugin.configs["recommended-typescript"].rules,
    },
  },
  {
    plugins: {
      "@typescript-eslint": typescriptEslint,
    },

    languageOptions: {
      globals: {
        ...Object.fromEntries(Object.entries(globals.browser).map(([key]) => [key, "off"])),
      },

      parser: tsParser,
      ecmaVersion: 2022,
      sourceType: "script",
    },

    rules: {
      "@typescript-eslint/no-floating-promises": "warn",
      "class-methods-use-this": "warn",
      complexity: [
        "warn",
        {
          max: 10,
        },
      ],
      "consistent-this": "warn",
      "max-depth": [
        "warn",
        {
          max: 3,
        },
      ],
      "max-nested-callbacks": [
        "warn",
        {
          max: 4,
        },
      ],
      "max-params": [
        "warn",
        {
          max: 4,
        },
      ],
      "max-statements": [
        "warn",
        {
          max: 20,
        },
        {
          ignoreTopLevelFunctions: true,
        },
      ],
      "no-invalid-this": "warn",
      "class-methods-use-this": "warn",
      "consistent-this": "warn",
      "no-invalid-this": "warn",
      "@typescript-eslint/no-floating-promises": [
        "warn",
        {
          ignoreVoid: true,
        },
      ],

      "jsdoc/tag-lines": [
        "error",
        "any",
        {
          startLines: 1,
        },
      ],
    },
  },
  {
    files: ["**/*.test.ts"],

    rules: {
      "max-nested-callbacks": [
        "warn",
        {
          max: 8,
        },
      ],
    },
  },
  {
    files: ["src/**/*.ts"],
    ignores: ["src/test/**/*.ts", "src/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "^(?:kubernetes-fluent-client/test(?:/|$)|(?:\\.\\.?/)+(?:[^/]+/)*test(?:/|$))",
              message:
                "Test helpers are test-only and must not be reachable from runtime code. Move this import into test code; see ADR 0002.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/test/**/*.ts"],
    ignores: ["src/test/vitest/**/*.ts", "src/test/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "vitest",
              message:
                "Core test helpers must remain runner-neutral. Move Vitest integration under src/test/vitest; see ADR 0002.",
            },
          ],
          patterns: [
            {
              group: ["vitest/*", "@vitest/*"],
              message:
                "Core test helpers must remain runner-neutral. Move Vitest integration under src/test/vitest; see ADR 0002.",
            },
          ],
        },
      ],
    },
  },
];
