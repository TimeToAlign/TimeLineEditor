import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "layout",
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // The budgets time the code and run on their own: `vitest.budget.config.ts`.
    exclude: ["tests/budget.test.ts"],
  },
});
