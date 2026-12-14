// Lint: only rules that catch real bugs, nothing about style (formatting is a separate decision).
//  - react-hooks: hooks called conditionally (error) and effects with missing dependencies (warning; the existing
//    `eslint-disable-line react-hooks/exhaustive-deps` comments now mean something and are checked for staleness).
//  - src/core stays pure: no React, no Tauri, no imports from ui/ or platform/ (it runs in tests and in every window).
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  { ignores: ["dist/**", "src-tauri/**", "site/**", "node_modules/**", "tools/**"] },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "react-hooks": reactHooks },
    linterOptions: { reportUnusedDisableDirectives: "warn" },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    files: ["src/core/**/*.ts"],
    ignores: ["src/core/**/*.test.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        { group: ["react", "react-dom", "react/*", "react-dom/*"], message: "src/core is plain logic: no React." },
        { group: ["@tauri-apps/*"], message: "src/core must not talk to Tauri: use src/platform." },
        { group: ["../ui/*", "../platform/*"], message: "src/core must not depend on ui/ or platform/." },
      ] }],
    },
  },
);
