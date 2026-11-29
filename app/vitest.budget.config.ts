import { defineConfig } from "vitest/config";

/**
 * Every timing budget in one run, one file at a time, so no other test shares
 * the machine. A budget that fails does not stop
 * the others; the run reports every figure and fails if any budget did:
 * core's, the layout's, the writers' and the arranger's, in the order of
 * the package ladder.
 */
export default defineConfig({
  test: {
    projects: [
      "packages/core/vitest.budget.config.ts",
      "packages/layout/vitest.budget.config.ts",
      "packages/writers/vitest.budget.config.ts",
      "packages/arranger/vitest.budget.config.ts",
    ],
    fileParallelism: false,
    maxWorkers: 1,
  },
});
