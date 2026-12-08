# Workspace tests

Tests at this level prove properties of the workspace as a whole, not of one
package. The package tests live in `packages/*/tests`.

## The package ladder is enforced (`ladder.test.ts`)

`.dependency-cruiser.cjs` is the only encoding of the ladder, and `pnpm lint`
runs it. A configuration that silently matched nothing would pass every lint
run, so the test must show that the rules *fire*, not merely that the current
tree is clean.

What proves it:

1. A scratch workspace in a temporary directory holds a copy of the real
   `.dependency-cruiser.cjs` and `tsconfig.base.json` and two minimal
   packages, `packages/core/src/index.ts` and `packages/layout/src/index.ts`,
   each exporting its name and nothing else. Run on this tree, the real
   configuration reports **zero** violations (the positive control).
2. One forbidden import is written into `core` (`import
   "@timetoalign/tilie-layout"`). The same run now reports **exactly one**
   violation whose rule name is `core-imports-no-workspace-package`, whose
   `from` is `packages/core/src/index.ts` and whose `to` is the forbidden
   specifier, and the process exits with a non-zero status.
3. The forbidden import is replaced by `import "svelte"`. The run reports
   exactly one violation, `no-svelte-outside-arranger-and-editor`, and the
   process exits with a non-zero status.
4. The canvas engine belongs to the arranger alone. A scratch `arranger`
   package importing `@xyflow/svelte` and `@xyflow/system` reports **zero**
   violations. The same two imports written into `layout` instead report
   exactly two violations, both `no-xyflow-outside-arranger`, from
   `packages/layout/src/index.ts` to `@xyflow/svelte` and to
   `@xyflow/system`, and the process exits with status 2. A package outside
   the ladder's rows is covered too: the same imports from `editor` report
   the same two violations.
5. The editor's inspector modules (`packages/editor/src/inspector/**/*.ts`,
   its components excepted) read the model and may not import the arranger,
   the canvas package. A scratch module
   `packages/editor/src/inspector/reading.ts` importing core, layout, writers,
   client and the editor's own entry (`../index.ts`) reports **zero**
   violations. The same module importing `@timetoalign/tilie-arranger` as
   well reports exactly one violation,
   `inspector-modules-never-import-the-arranger`, from that module to
   `@timetoalign/tilie-arranger`, and the process exits with status 1; the
   editor's entry importing the arranger reports none.

The check runs the real `depcruise` executable as a subprocess with the
scratch directory as its working directory. The JSON reporter supplies named
violations but always exits successfully; a second invocation with the default
reporter proves the failing exit status that `pnpm lint` depends on. Together
these cover configuration, resolver settings and enforcement. The directory is removed after
each test; nothing in the real tree is touched.

Additional controls cover relative imports both with and without the target
file, installed Svelte and unresolved Svelte subpaths, DOM-only modules, and
every allowed and forbidden edge of the six-package ladder. A circular pair
inside core must fire `no-circular` even though both files share a package.
The installed-Svelte case links the real package into the scratch workspace.

Exact values only: rule names and exit statuses are compared against the
expected results; the full edge table is independent of the configuration.

Each case runs `depcruise` twice as a subprocess, which a loaded machine
slows past Vitest's default limit of 5 s. Measured alone, five times one
after the other at load averages of 1 to 3 on 12 cores, a case took 1.6
to 2.2 s; inside two whole `pnpm test` runs, at load averages of 2 to 6.5,
2.0 to 3.3 s; alone at load averages of 10 to 14, one case took 5.7 s, and at
load averages of 10 to 22 cases exceeded 5 s. The suite therefore gives
every case the explicit timeout `CRUISE_TIMEOUT` of 18 s, about three
times the slowest measurement.

## The end-to-end container sees the schema package (`container.ts`)

`e2e/run.ts` starts Playwright in a podman container that mounts only
`app/`. The packages resolve `@timetoalign/timetoshare` either from the
registry (its real directory then lies in `app/node_modules/.pnpm`, inside
the mount) or from a schema package linked from a sibling checkout, whose
real directory lies outside `app/` and would be missing in the container.
The packages reach a linked package through relative symbolic links
(`packages/<p>/node_modules/@timetoalign/timetoshare`), which the container
resolves lexically: when the sibling checkout is itself reached through a
symbolic link, the linked path is not the real one and exists in the
container only if it is mounted. `podmanArguments` (`e2e/container.ts`)
builds the `podman run` arguments from the app directory, that real
directory, the linked path (the link's target resolved lexically from the
link's directory, or none when the package is not a symbolic link), the
image, the names of the host variables to pass into the container (`CI`,
`TILIE_E2E_WORKERS` and `MUSICAL_THEMES_DATASET`, each only when set), a data
directory to mount (the dataset's, or none) and the Playwright arguments; it is
a pure function, so every case is pinned without starting a container.

What proves it, with app directory `/w/app` and image `img`:

1. **Package inside `app/`** (`/w/app/node_modules/.pnpm/x/node_modules/y`,
   no linked path):
   the arguments are exactly `run --rm --init --network=host --ipc=host
   --volume=/w/app:/w/app:z --workdir=/w/app img node e2e/run.ts
   --project=chromium`, the command line `run.ts` built before the schema
   package could be linked. Each passed variable adds exactly one member
   `--env=<name>` (the name alone, so podman copies the host's value),
   right after `--workdir`, in the order given: with `CI` and
   `TILIE_E2E_WORKERS`, `--env=CI --env=TILIE_E2E_WORKERS`; with
   `TILIE_E2E_WORKERS` alone, only `--env=TILIE_E2E_WORKERS`, so a worker
   count set on the host reaches Playwright inside the container without CI
   being claimed.
2. **Package outside `app/`** (`/w/TimeToShare/js`, linked at that same
   path, a sibling reached directly): the same list with
   exactly one more member, `--volume=/w/TimeToShare/js:/w/TimeToShare/js:ro,z`,
   right after the app's volume: read-only, at the identical absolute path,
   so the links in `node_modules` resolve unchanged, and relabelled for the
   container (`z`) as the app's volume is, so that a host enforcing SELinux
   lets the container read it.
3. **A sibling whose name extends the app directory's** (`/w/app-schema`)
   is outside `app/` and is mounted; a prefix test on strings would miss it.
4. **A sibling reached through a symbolic link** (real directory
   `/w/TimeToShare/js`, linked path `/w/link/TimeToShare/js`): the real
   directory is mounted at both paths, read-only and relabelled, right after
   the app's volume, the real path first:
   `--volume=/w/TimeToShare/js:/w/TimeToShare/js:ro,z
   --volume=/w/TimeToShare/js:/w/link/TimeToShare/js:ro,z`. Mounted at its
   real path alone, the links in `node_modules` would name a directory the
   container does not have.
5. **A data directory outside `app/`** (`/data/themes`, the musical themes
   dataset `bundle.spec.ts` reads, its variable `MUSICAL_THEMES_DATASET`
   passed): exactly one more volume, `--volume=/data/themes:/data/themes:ro,z`,
   after the app's (and any schema package's) and before `--workdir`, and
   `--env=MUSICAL_THEMES_DATASET` after it, so the spec finds the directory
   where the host's variable names it; a data directory inside `app/`
   (`/w/app/data`) or none adds nothing.
