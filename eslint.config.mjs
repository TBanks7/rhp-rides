/** Lint rules: Next.js and accessibility defaults, plus the "no any" rule from SPEC.md. */
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  prettier,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "react/no-danger": "error",
      // Inline styles are blocked by our Content Security Policy in production.
      "react/forbid-dom-props": ["error", { forbid: ["style"] }],
      // A stray console.log is the easiest way to leak personal data into logs.
      "no-console": "error",
    },
  },
  {
    // Command-line scripts talk to the person running them.
    files: ["scripts/**"],
    rules: { "no-console": "off" },
  },
  globalIgnores([
    ".next/**",
    // The local database, whose files come and go while tests run.
    ".postgres/**",
    "next-env.d.ts",
    "drizzle/**",
    "playwright-report/**",
    "test-results/**",
  ]),
]);
