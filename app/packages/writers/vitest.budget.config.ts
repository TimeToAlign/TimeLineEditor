import { defineConfig } from "vitest/config";

/** The writers' budget alone, so no other test shares the machine. */
export default defineConfig({
  test: {
    name: "writers-budget",
    root: import.meta.dirname,
    environment: "node",
    include: ["tests/budget.test.ts"],
    fileParallelism: false,
  },
});
