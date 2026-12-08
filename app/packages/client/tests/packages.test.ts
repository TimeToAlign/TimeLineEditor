/** A package's export; the cases are derived in `README.md`, item 11. */

import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connect, type PackageHeader, ServerError } from "../src/index.ts";
import { recorded, recordedFileAnswer } from "./recordings.ts";

const header: PackageHeader = {
  name: null,
  manifests: [{ file: "a.tts.yaml", text: 1, source: null, path: null }],
  sources: [],
};
const HEADER =
  '{"name":null,"manifests":[{"file":"a.tts.yaml","text":1,"source":null,"path":null}],"sources":[]}';
const text = "name: Café\n";

/** TimeToShare's package fixture, in the checkout beside the repository. */
const SHARED = new URL(
  "../../../../../TimeToShare/fixtures/packages/0.2.0/shared/",
  import.meta.url,
);

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(answer: () => Promise<Response>) {
  const stub = vi.fn(async (_input: string, _init: RequestInit) => answer());
  vi.stubGlobal("fetch", stub);
  return stub;
}

const call = (token: string | null = "t") =>
  connect({ url: "api/", token }).exportPackage(header, [new Blob([text])]);

async function rejection(promise: Promise<unknown>): Promise<ServerError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ServerError);
    return error as ServerError;
  }
  throw new Error("the call resolved");
}

function u32(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff];
}

/** The stored entries of a zip, by their local file headers, in order. */
function entries(zip: Uint8Array): [string, Uint8Array][] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const found: [string, Uint8Array][] = [];
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    expect(view.getUint16(at + 8, true)).toBe(0);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const extraLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(zip.subarray(at + 30, at + 30 + nameLength));
    const start = at + 30 + nameLength + extraLength;
    found.push([name, zip.subarray(start, start + size)]);
    at = start + size;
  }
  return found;
}

describe("exportPackage", () => {
  it("posts the header, then each part behind its length", async () => {
    const stub = stubFetch(async () => recordedFileAnswer("packages"));
    await call();
    const [input, init] = stub.mock.calls[0] as [string, RequestInit];
    expect(input).toBe("api/packages");
    expect([init.method, init.headers]).toEqual([
      "POST",
      { Authorization: "Bearer t", "Content-Type": "application/octet-stream" },
    ]);
    const body = new Uint8Array(await (init.body as Blob).arrayBuffer());
    const encoded = [...new TextEncoder().encode(HEADER)];
    expect(Array.from(body)).toEqual([
      ...u32(encoded.length),
      ...encoded,
      0x0c,
      0,
      0,
      0,
      ...new TextEncoder().encode(text),
    ]);
  });

  it("sends no token header without a token", async () => {
    const stub = stubFetch(async () => recordedFileAnswer("packages"));
    await call(null);
    const [, init] = stub.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({ "Content-Type": "application/octet-stream" });
  });

  it("hands on the recorded answer unchanged, the fixture's files stored", async () => {
    stubFetch(async () => recordedFileAnswer("packages"));
    const zip = await call();
    expect(zip.type).toBe("application/zip");
    const bytes = new Uint8Array(await zip.arrayBuffer());
    expect(bytes).toEqual(recorded("packages"));
    const names = [
      "package.yaml",
      "bach.tts.yaml",
      "handel.tts.yaml",
      "bach/alignment.csv",
      "registry.parquet",
      "tables/MatchClaim/part_a.parquet",
      "tables/MidiNote/part_a.parquet",
      "tables/ScoreNote/part_a.parquet",
      "tables/ScoreNote/part_b.parquet",
      "tables/parses.parquet",
    ];
    const found = entries(bytes);
    expect(found.map(([name]) => name)).toEqual(names);
    for (const [name, data] of found) {
      expect(data, name).toEqual(new Uint8Array(readFileSync(new URL(name, SHARED))));
    }
  });

  it("rejects an answer that is no zip", async () => {
    stubFetch(async () => new Response(Uint8Array.of(80, 65, 82, 49), { status: 200 }));
    const error = await rejection(call());
    expect([error.code, error.status, error.message]).toEqual([
      "status",
      200,
      "the package answer is not a zip",
    ]);
  });

  it("rejects a refusal with the check's problems and their files", async () => {
    const problem = {
      code: "duplicate_id",
      file: "registry.parquet",
      row: 3,
      column: ["id"],
      message: "m",
    };
    const refusal = { path: [], message: "registry.parquet: m", problems: [problem] };
    stubFetch(async () => new Response(JSON.stringify({ detail: refusal }), { status: 422 }));
    const error = await rejection(call());
    expect(error.refusal).not.toHaveProperty("needed");
    expect([error.code, error.status, error.message, error.refusal]).toEqual([
      "status",
      422,
      "registry.parquet: m",
      refusal,
    ]);
  });

  it("rejects a refusal with the files the export needs", async () => {
    const needed = [{ source: 0, path: "bach/alignment.csv" }];
    stubFetch(
      async () =>
        new Response(JSON.stringify({ detail: { path: ["sources"], message: "m", needed } }), {
          status: 422,
        }),
    );
    const error = await rejection(call());
    expect(error.refusal).toStrictEqual({ path: ["sources"], message: "m", problems: [], needed });
  });

  it.each([[{ source: "0", path: "x" }], [{ source: 0, path: 1 }]])(
    "reads no refusal whose needed file is malformed: %o",
    async (file) => {
      stubFetch(
        async () =>
          new Response(
            JSON.stringify({ detail: { path: ["sources"], message: "m", needed: [file] } }),
            { status: 422 },
          ),
      );
      const error = await rejection(call());
      expect([error.message, error.refusal]).toEqual(["422", null]);
    },
  );

  it("reads no refusal whose problem names a file that is no string", async () => {
    const problem = { code: "c", file: 1, row: null, column: [], message: "m" };
    stubFetch(
      async () =>
        new Response(JSON.stringify({ detail: { path: [], message: "m", problems: [problem] } }), {
          status: 422,
        }),
    );
    const error = await rejection(call());
    expect([error.code, error.status, error.message, error.refusal]).toEqual([
      "status",
      422,
      "422",
      null,
    ]);
  });
});
