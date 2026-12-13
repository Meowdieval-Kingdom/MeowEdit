import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    // Use Vitest's default forks pool. Earlier hangs were caused by dangling
    // timeout handles in the auth bootstrap, now cleared; no pool override needed.
    include: ["tests/**/*.test.ts", "tests/**/*.test.mjs"],
    // jsdom + TypeScript transform can exceed the 5s default under parallel load,
    // which produced intermittent failures in timing-sensitive editor tests.
    // 30s absorbs coverage instrumentation overhead on slower machines/CI.
    testTimeout: 30000,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.ts"],
      // The editor shell (main.ts, ~1.7k lines after handler/binding/transfer/drag
      // extraction) is measured periodically but excluded from the aggregate gate:
      // including it would force the project-wide floors down for every other file.
      // Measured 2026-12-13 when included: 36.0 stmts / 32.7 branches / 35.2 funcs /
      // 40.8 lines. Revisit inclusion once the remaining chrome/render shell shrinks
      // or editor.test coverage grows. Screens are exercised by editor.test.ts and
      // the Playwright harness; extracted modules are held to the gate below.
      // pointer.ts is likewise excluded: it needs real browser geometry and is
      // covered by the Playwright editor-layout hover/drag tests instead.
      exclude: ["src/editor/main.ts", "src/editor/pointer.ts"],
      thresholds: {
        // Project-wide floors cover the content editor, restored editor modules and authenticated bootstrap.
        statements: 82,
        branches: 71,
        functions: 85,
        lines: 88,
      }
    }
  }
});
