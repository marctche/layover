import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Other agents' worktrees live here and are not part of this project.
    ".claude/worktrees/**",
    // The v11 mockup scripts are served as static files, not application source.
    "public/v11/**",
  ]),
  // Only the data and service layers may talk to Supabase.
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["src/db/**", "src/server/**", "tests/db/**", "tests/auth/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["@supabase/*"], message: "Import Supabase only in src/db or src/server." }] },
      ],
    },
  },
]);

export default eslintConfig;
