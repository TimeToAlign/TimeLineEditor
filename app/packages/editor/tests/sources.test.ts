/** Folders the user grants; the cases are derived in `README.md` ("Folders"). */

import type { FolderListing } from "@timetoalign/tilie-client";
import { ServerError } from "@timetoalign/tilie-client";
import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import { openFolder } from "../src/files.ts";
import {
  FolderSourceError,
  fromDroppedEntries,
  fromFileList,
  fromServer,
  fromZip,
  resolveIn,
  sha256Of,
} from "../src/sources.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

/** A `File` named after the last segment of `path`, its `webkitRelativePath` `path`. */
function inFolder(path: string, text = path): File {
  const file = new File([text], path.slice(path.lastIndexOf("/") + 1));
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
}

const WORK = [
  "work/a.tts.yaml",
  "work/Z.json",
  "work/sub/b.yaml",
  "work/.git/config",
  "work/sub/.hidden.yaml",
  "work/node_modules/x/y.json",
].map((path) => inFolder(path));

/** The code of the `FolderSourceError` `run` throws. */
function refusedCode(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof FolderSourceError) return error.code;
    throw error;
  }
  throw new Error("nothing was refused");
}

describe("a file list", () => {
  it("is the folder its files lie in, hidden places and node_modules left out", async () => {
    const source = fromFileList(WORK);
    expect(source.name).toBe("work");
    expect(await source.files()).toEqual(["Z.json", "a.tts.yaml", "sub/b.yaml"]);
    expect(await source.read("sub/b.yaml")).toBe(WORK[2]);
    expect(await source.read("missing.yaml")).toBe(null);
    expect(await source.read(".git/config")).toBe(null);
    expect(await source.read("node_modules/x/y.json")).toBe(null);
  });

  it("is refused where its files lie in no folder or in several", () => {
    const alone = new File(["a"], "a.yaml");
    Object.defineProperty(alone, "webkitRelativePath", { value: "" });
    expect(refusedCode(() => fromFileList([alone]))).toBe("no_folder");
    expect(refusedCode(() => fromFileList([inFolder("one/a.yaml"), inFolder("two/b.yaml")]))).toBe(
      "several_folders",
    );
    expect(refusedCode(() => fromFileList([]))).toBe("no_folder");
  });

  it("is what the folder dialog gives, null when it is cancelled", async () => {
    const opening = openFolder();
    const input = document.querySelector<HTMLInputElement>("input[type=file]");
    if (input === null) throw new Error("no file input is waiting");
    expect([input.webkitdirectory, input.hidden]).toEqual([true, true]);
    Object.defineProperty(input, "files", { value: WORK });
    input.dispatchEvent(new Event("change"));
    expect((await opening)?.name).toBe("work");
    expect(document.querySelector("input[type=file]")).toBe(null);

    const cancelled = openFolder();
    document.querySelector("input[type=file]")?.dispatchEvent(new Event("cancel"));
    expect(await cancelled).toBe(null);
    expect(document.querySelector("input[type=file]")).toBe(null);
  });
});

/** A zip file named `name` holding `entries` (path → text; a path ending `/` a folder). */
function zipOf(name: string, entries: Record<string, string>): File {
  const packed = zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([path, text]) => [
        path,
        path.endsWith("/") ? new Uint8Array() : strToU8(text),
      ]),
    ),
  );
  return new File([packed], name);
}

describe("a zip", () => {
  it("is the folder its entries share, read lazily", async () => {
    const source = await fromZip(
      zipOf("release-1.0.zip", {
        "release-1.0/": "",
        "release-1.0/package.yaml": "p",
        "release-1.0/m/a.tts.yaml": "a",
        "release-1.0/.github/x.yml": "x",
        "release-1.0/node_modules/q/r.json": "r",
      }),
    );
    expect(source.name).toBe("release-1.0");
    expect(await source.files()).toEqual(["m/a.tts.yaml", "package.yaml"]);
    expect(await (await source.read("m/a.tts.yaml"))?.text()).toBe("a");
    expect(await (await source.read("package.yaml"))?.text()).toBe("p");
    expect(await source.read("release-1.0/package.yaml")).toBe(null);
    expect(await source.read(".github/x.yml")).toBe(null);
  });

  it("keeps its paths where its entries share no folder", async () => {
    const source = await fromZip(zipOf("flat.zip", { "a.yaml": "a", "b/c.yaml": "c" }));
    expect([source.name, await source.files()]).toEqual(["flat", ["a.yaml", "b/c.yaml"]]);
  });

  it("leaves macOS's metadata folder out, so its one folder stays the root", async () => {
    const source = await fromZip(
      zipOf("mac.zip", {
        "pkg/package.yaml": "p",
        "pkg/a.tts.yaml": "a",
        "__MACOSX/pkg/._a.tts.yaml": "m",
        "__MACOSX/._pkg": "m",
      }),
    );
    expect(await source.files()).toEqual(["a.tts.yaml", "package.yaml"]);
    expect(await source.read("__MACOSX/pkg/._a.tts.yaml")).toBe(null);
  });

  it("leaves out entries outside the folder and entries that name no POSIX path", async () => {
    const source = await fromZip(
      zipOf("odd.zip", { "ok.yaml": "o", "../x": "x", "/x": "x", "a\\b": "b" }),
    );
    expect(await source.files()).toEqual(["ok.yaml"]);
    expect([await source.read("../x"), await source.read("/x"), await source.read("a\\b")]).toEqual(
      [null, null, null],
    );
  });
});

describe("the server's folder", () => {
  const TREE: Record<string, FolderListing["entries"]> = {
    "": [
      { name: "story", kind: "folder" },
      { name: "w.tle.json", kind: "file" },
    ],
    story: [
      { name: "deep", kind: "folder" },
      { name: "a.yaml", kind: "file" },
    ],
    "story/deep": [{ name: "b.parquet", kind: "file" }],
  };

  function served() {
    const listed: string[] = [];
    const bytes = new Blob(["a"]);
    const server = {
      listFolder: async (path: string): Promise<FolderListing> => {
        listed.push(path);
        return { path, entries: TREE[path] ?? [] };
      },
      readFile: async (path: string): Promise<Blob> => {
        if (path === "story/a.yaml") return bytes;
        if (path === "gone.yaml") throw new ServerError("status", 404, "no such file");
        throw new ServerError("unreachable", null, "Failed to fetch");
      },
    };
    return { server, listed, bytes };
  }

  it("lists every file below its root, and reads them", async () => {
    const { server, listed, bytes } = served();
    const source = fromServer(server, "LayerIt");
    expect(source.name).toBe("LayerIt");
    expect(await source.files()).toEqual(["story/a.yaml", "story/deep/b.parquet", "w.tle.json"]);
    expect(listed).toEqual(["", "story", "story/deep"]);
    expect(await source.files()).toEqual(["story/a.yaml", "story/deep/b.parquet", "w.tle.json"]);
    expect(listed).toEqual(["", "story", "story/deep"]);
    expect(await source.read("story/a.yaml")).toBe(bytes);
    expect(await source.read("gone.yaml")).toBe(null);
    await expect(source.read("w.tle.json")).rejects.toThrow("Failed to fetch");
  });

  it("lists again after a listing that failed", async () => {
    const { server, listed } = served();
    let failing = true;
    const source = fromServer(
      {
        ...server,
        listFolder: (path) => {
          if (failing) {
            failing = false;
            return Promise.reject(new ServerError("unreachable", null, "Failed to fetch"));
          }
          return server.listFolder(path);
        },
      },
      "LayerIt",
    );
    await expect(source.files()).rejects.toThrow("Failed to fetch");
    expect(await source.files()).toEqual(["story/a.yaml", "story/deep/b.parquet", "w.tle.json"]);
    expect(listed).toEqual(["", "story", "story/deep"]);
  });
});

/** A dropped file entry of `file`. */
function fileEntry(file: File): FileSystemFileEntry {
  // A stand-in for the browser's entry: only what the reader calls.
  return {
    name: file.name,
    isFile: true,
    isDirectory: false,
    file: (resolve: (file: File) => void) => resolve(file),
  } as unknown as FileSystemFileEntry;
}

/** A dropped folder entry named `name` whose reader answers `batches`, then nothing. */
function folderEntry(name: string, batches: FileSystemEntry[][]): FileSystemDirectoryEntry {
  // A stand-in for the browser's entry: only what the reader calls.
  return {
    name,
    isFile: false,
    isDirectory: true,
    createReader: () => {
      const left = [...batches];
      return {
        readEntries: (resolve: (entries: FileSystemEntry[]) => void) => resolve(left.shift() ?? []),
      };
    },
  } as unknown as FileSystemDirectoryEntry;
}

/** A list of dropped items: each an entry and its file (`null` for a folder), or a dragged text. */
function dropped(
  items: ({ entry: FileSystemEntry; file: File | null } | "text")[],
): DataTransferItemList {
  interface Item {
    readonly kind: string;
    webkitGetAsEntry(): FileSystemEntry | null;
    getAsFile(): File | null;
  }
  const list = items.map(
    (item): Item =>
      item === "text"
        ? { kind: "string", webkitGetAsEntry: () => null, getAsFile: () => null }
        : { kind: "file", webkitGetAsEntry: () => item.entry, getAsFile: () => item.file },
  );
  // A stand-in for the browser's list: its length and its items by index.
  return Object.assign(list, { length: list.length }) as unknown as DataTransferItemList;
}

describe("a drop", () => {
  it("gives a source for each folder and zip, and the other files", async () => {
    const loose = new File(["l"], "loose.tts.yaml");
    const zip = zipOf("bundle.zip", { "x.yaml": "x" });
    const sub = folderEntry("sub", [[fileEntry(new File(["b"], "b.yaml"))]]);
    const drop = folderEntry("drop", [[fileEntry(new File(["a"], "a.tts.yaml")), sub], []]);
    const { sources, files } = await fromDroppedEntries(
      dropped([
        { entry: drop, file: null },
        { entry: fileEntry(loose), file: loose },
        { entry: fileEntry(zip), file: zip },
        "text",
      ]),
    );
    expect(
      await Promise.all(sources.map(async (source) => [source.name, await source.files()])),
    ).toEqual([
      ["drop", ["a.tts.yaml", "sub/b.yaml"]],
      ["bundle", ["x.yaml"]],
    ]);
    expect(files).toEqual([loose]);
  });
});

describe("a location in a folder", () => {
  it("resolves against the file stating it, never above the folder", () => {
    expect([
      resolveIn("pkg/package.yaml", "a.tts.yaml"),
      resolveIn("a.yaml", "./x/../b.parquet"),
      resolveIn("s/m.yaml", "../t.parquet"),
      resolveIn("s/m.yaml", "t.parquet?v=1#f"),
      resolveIn("s/m.yaml", "tables/MatchClaim/"),
      resolveIn("m.yaml", "./"),
    ]).toEqual([
      "pkg/a.tts.yaml",
      "b.parquet",
      "t.parquet",
      "s/t.parquet",
      "s/tables/MatchClaim",
      "",
    ]);
    expect([
      resolveIn("m.yaml", "../x"),
      resolveIn("m.yaml", "/x"),
      resolveIn("m.yaml", "https://h/x"),
      resolveIn("m.yaml", "a\\b"),
    ]).toEqual([null, null, null, null]);
  });

  it("decodes each segment as the server and TimeToShare do", () => {
    expect([
      resolveIn("s/m.yaml", "sub%20dir/t.parquet"),
      resolveIn("s/m.yaml", "M%C3%BCller.parquet"),
      resolveIn("s/m.yaml", "sub dir/t.parquet"),
      resolveIn("s/m.yaml", "%2E%2E/t.parquet"),
    ]).toEqual(["s/sub dir/t.parquet", "s/Müller.parquet", "s/sub dir/t.parquet", "t.parquet"]);
    expect([
      resolveIn("s/m.yaml", "a%2Fb.parquet"),
      resolveIn("s/m.yaml", "a%5Cb.parquet"),
      resolveIn("s/m.yaml", "%E0%A4%A.parquet"),
      resolveIn("s/m.yaml", "%2E%2E/%2E%2E/t.parquet"),
    ]).toEqual([null, null, null, null]);
  });
});

describe("the digest", () => {
  it("is the SHA-256 of the bytes in lower-case hexadecimal", async () => {
    expect(await sha256Of(new Blob(["abc"]))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
