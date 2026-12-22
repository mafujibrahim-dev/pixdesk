import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __dirname = dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({ baseDirectory: __dirname });

const config = [
  {
    ignores: [
      ".next/**",
      ".next-e2e/**",
      ".next-build/**",
      "dist/**",
      "node_modules/**",
      "drizzle/**",
      "playwright-report/**",
      "test-results/**",
      "next-env.d.ts",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript", "prettier"),
  {
    // Started by the server's Node directly: plain CommonJS, no build step.
    files: ["deploy/server/*.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
];

export default config;
