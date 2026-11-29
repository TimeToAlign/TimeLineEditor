/**
 * The drawing's two fonts and their licences, as the schema package ships
 * them, for an export to carry: embedded in an SVG as base64, or beside a
 * TikZ document in a ZIP. Each font is an asset of the build, fetched the
 * first time an export needs it and kept; each licence is text in a chunk of
 * its own, imported then and encoded as UTF-8, which gives back the file's
 * bytes (both are UTF-8 without a byte order mark).
 */

import type { EmbeddedFonts } from "@timetoalign/tilie-writers";
import textFontUrl from "@timetoalign/timetoshare/fonts/DejaVuSans.ttf?url";
import musicFontUrl from "@timetoalign/timetoshare/fonts/NotoMusic-Regular.ttf?url";

/** A file an export carries: its name and its bytes. */
export interface BundledFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Where an export finds the fonts: as base64 for an SVG, as files for a ZIP. */
export interface FontSource {
  embedded(): Promise<EmbeddedFonts>;
  /** The text font, the music font, then their licences, in this order. */
  files(): Promise<readonly BundledFile[]>;
}

/** How one file's bytes are loaded, given its name for the error. */
type Load = (name: string) => Promise<Uint8Array>;

/** An asset of the build, fetched from `url`. */
function fetchedFrom(url: string): Load {
  return async (name) => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`the font file ${name} could not be loaded (HTTP ${response.status}).`);
    }
    return new Uint8Array(await response.arrayBuffer());
  };
}

/** A text the build serves as a module, imported by `text` and encoded as UTF-8. */
function encodedFrom(text: () => Promise<{ readonly default: string }>): Load {
  return async (name) => {
    try {
      return new TextEncoder().encode((await text()).default);
    } catch (cause) {
      throw new Error(`the font file ${name} could not be loaded.`, { cause });
    }
  };
}

/** The four files, by name, in the order a ZIP lists them. */
const FILES: readonly (readonly [string, Load])[] = [
  ["DejaVuSans.ttf", fetchedFrom(textFontUrl)],
  ["NotoMusic-Regular.ttf", fetchedFrom(musicFontUrl)],
  [
    "DejaVuSans-LICENSE",
    encodedFrom(() => import("@timetoalign/timetoshare/fonts/DejaVuSans-LICENSE?raw")),
  ],
  [
    "NotoMusic-LICENSE",
    encodedFrom(() => import("@timetoalign/timetoshare/fonts/NotoMusic-LICENSE?raw")),
  ],
];

/** The bytes the encoder turns into one string at a time, a multiple of 3 below the argument limit. */
const CHUNK = 0x8000 - (0x8000 % 3);

/** `bytes` as standard padded base64 without line breaks. */
export function base64Of(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let start = 0; start < bytes.length; start += CHUNK) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(start, start + CHUNK))));
  }
  return parts.join("");
}

async function loaded(name: string, load: Load): Promise<BundledFile> {
  return { name, bytes: await load(name) };
}

/** The fonts of the build: each file loaded once, a failed load tried again next time. */
export function bundledFonts(): FontSource {
  let files: Promise<readonly BundledFile[]> | null = null;
  const load = (): Promise<readonly BundledFile[]> => {
    if (files === null) {
      files = Promise.all(FILES.map(([name, load]) => loaded(name, load)));
      files.catch(() => {
        files = null;
      });
    }
    return files;
  };
  let encoded: Promise<EmbeddedFonts> | null = null;
  const encode = async (): Promise<EmbeddedFonts> => {
    const [text, music] = await load();
    if (text === undefined || music === undefined) throw new Error("the font files are missing.");
    return { text: base64Of(text.bytes), music: base64Of(music.bytes) };
  };
  return {
    files: load,
    embedded() {
      if (encoded === null) {
        encoded = encode();
        encoded.catch(() => {
          encoded = null;
        });
      }
      return encoded;
    },
  };
}

/** The fonts of this build, shared by every export section. */
export const BUNDLED_FONTS: FontSource = bundledFonts();
