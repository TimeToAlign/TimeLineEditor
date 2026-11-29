import { defineConfig } from "vitest/config";

/** The layout's budgets alone, so no other test shares the machine. */
export default defineConfig({
  test: {
    name: "layout-budget",
    root: import.meta.dirname,
    environment: "node",
    include: ["tests/budget.test.ts"],
    fileParallelism: false,
  },
});
