import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "core",
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // A store's commands are deep-frozen when dispatched, so a test changing one afterwards fails.
    setupFiles: ["tests/setup.ts"],
    // The budgets time the code and run on their own: `pnpm test:budget`.
    exclude: ["tests/budget.test.ts", "tests/matches-budget.test.ts"],
  },
});
