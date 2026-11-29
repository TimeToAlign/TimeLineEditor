import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "writers",
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // The budget times the code and runs on its own: `vitest.budget.config.ts`.
    exclude: ["tests/budget.test.ts"],
  },
});
